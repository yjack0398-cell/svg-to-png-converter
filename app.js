const MAX_SVG_BYTES = 10 * 1024 * 1024;
const MAX_CANVAS_EDGE = 8192;
const MAX_CANVAS_PIXELS = 33_554_432;
const DEFAULT_BASE_SIZE = 512;
const ALLOWED_SCALES = new Set([1, 2, 4]);

/**
 * Validate an uploaded SVG file before reading it into memory.
 * @param {File | { name?: string, type?: string, size?: number } | null | undefined} file
 * @returns {{ valid: boolean, error?: string }}
 */
export function validateSvgFile(file) {
  if (!file) {
    return { valid: false, error: "No SVG file selected." };
  }
  const fileName = typeof file.name === "string" ? file.name.toLowerCase() : "";
  const isSvgMime = file.type === "image/svg+xml";
  const hasSvgExt = fileName.endsWith(".svg");

  if (!isSvgMime && !hasSvgExt) {
    return {
      valid: false,
      error: "Unsupported file type. Please choose a valid .svg file.",
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { valid: false, error: "The selected SVG file is empty." };
  }
  if (file.size > MAX_SVG_BYTES) {
    return {
      valid: false,
      error: "SVG exceeds the 10 MB size limit. Please choose a smaller vector file.",
    };
  }
  return { valid: true };
}

/**
 * Normalize and validate a #RGB or #RRGGBB hex color string.
 * @param {string} rawHex
 * @returns {string | null}
 */
export function validateHexColor(rawHex) {
  if (typeof rawHex !== "string") {
    return null;
  }
  const trimmed = rawHex.trim();
  const shortMatch = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split("");
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  return null;
}

/**
 * Format byte count into human-readable units.
 * @param {number} bytes
 * @returns {string}
 */
export function formatByteSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Build PNG download filename preserving original base name and chosen scale.
 * @param {string} originalName
 * @param {number} scale
 * @returns {string}
 */
export function buildPngFilename(originalName, scale) {
  const safeInput = typeof originalName === "string" ? originalName.trim() : "";
  const withoutExt = safeInput.replace(/\.svg$/i, "") || "vector-export";
  const multiplier = ALLOWED_SCALES.has(scale) ? scale : 2;
  return `${withoutExt}-${multiplier}x.png`;
}

/**
 * Parse a numeric SVG length attribute (ignoring relative % values).
 * @param {string} attrs
 * @param {string} attrName
 * @returns {number | null}
 */
function parseNumericLengthAttr(attrs, attrName) {
  const pattern = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]+)"|'([^']+)')`, "i");
  const match = pattern.exec(attrs);
  if (!match) {
    return null;
  }
  const raw = (match[1] ?? match[2] ?? "").trim();
  if (!raw || raw.endsWith("%")) {
    return null;
  }
  const numMatch = /^(\d+(?:\.\d+)?)(?:px)?$/i.exec(raw);
  if (!numMatch) {
    return null;
  }
  const value = Number.parseFloat(numMatch[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Parse positive width and height from an SVG viewBox attribute.
 * @param {string} attrs
 * @returns {{ width: number, height: number } | null}
 */
function parseViewBoxDimensions(attrs) {
  const match = /\bviewBox\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(attrs);
  if (!match) {
    return null;
  }
  const parts = (match[1] ?? match[2] ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    return null;
  }
  const [, , vbWidth, vbHeight] = parts;
  if (vbWidth <= 0 || vbHeight <= 0) {
    return null;
  }
  return { width: vbWidth, height: vbHeight };
}

/**
 * Validate, sanitize, and inspect raw SVG markup for safe client-side rendering.
 * @param {string} rawText
 * @returns {{ normalizedSvg: string, baseWidth: number, baseHeight: number, hasExternalHref: boolean }}
 */
export function parseAndNormalizeSvg(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) {
    throw new Error("Please upload an SVG file or paste valid <svg> markup.");
  }
  if (rawText.length > MAX_SVG_BYTES) {
    throw new Error("SVG markup exceeds the 10 MB limit.");
  }

  // Strip executable script blocks and inline event handlers before blob rendering.
  let cleaned = rawText
    .replace(/^\uFEFF/, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");

  const svgTagMatch = /<svg\b([^>]*)>/i.exec(cleaned);
  if (!svgTagMatch || !/<\/svg\s*>/i.test(cleaned)) {
    throw new Error("Invalid SVG markup: missing root <svg>...</svg> element.");
  }

  let openAttrs = svgTagMatch[1] || "";
  if (!/\bxmlns\s*=/i.test(openAttrs)) {
    openAttrs = `${openAttrs} xmlns="http://www.w3.org/2000/svg"`;
    cleaned = cleaned.replace(/<svg\b([^>]*)>/i, `<svg${openAttrs}>`);
  }

  const attrWidth = parseNumericLengthAttr(openAttrs, "width");
  const attrHeight = parseNumericLengthAttr(openAttrs, "height");
  const viewBoxDims = parseViewBoxDimensions(openAttrs);

  let baseWidth = DEFAULT_BASE_SIZE;
  let baseHeight = DEFAULT_BASE_SIZE;

  if (attrWidth && attrHeight) {
    baseWidth = Math.round(attrWidth);
    baseHeight = Math.round(attrHeight);
  } else if (viewBoxDims) {
    baseWidth = Math.round(viewBoxDims.width);
    baseHeight = Math.round(viewBoxDims.height);
  } else if (attrWidth) {
    baseWidth = Math.round(attrWidth);
    baseHeight = Math.round(attrWidth);
  } else if (attrHeight) {
    baseWidth = Math.round(attrHeight);
    baseHeight = Math.round(attrHeight);
  }

  baseWidth = Math.max(1, baseWidth);
  baseHeight = Math.max(1, baseHeight);

  const hasExternalHref = /\b(?:xlink:)?href\s*=\s*["']\s*https?:/i.test(cleaned);

  return {
    normalizedSvg: cleaned.trim(),
    baseWidth,
    baseHeight,
    hasExternalHref,
  };
}

/**
 * Compute target PNG pixel dimensions at the chosen scale with safe canvas clamping.
 * @param {number} baseWidth
 * @param {number} baseHeight
 * @param {number} scale
 * @returns {{ width: number, height: number, clamped: boolean }}
 */
export function computeTargetDimensions(baseWidth, baseHeight, scale) {
  if (!Number.isFinite(baseWidth) || !Number.isFinite(baseHeight) || baseWidth <= 0 || baseHeight <= 0) {
    throw new Error("SVG base dimensions must be positive numbers.");
  }
  if (!ALLOWED_SCALES.has(scale)) {
    throw new Error("Scale must be 1, 2, or 4.");
  }

  let width = Math.round(baseWidth * scale);
  let height = Math.round(baseHeight * scale);
  let clamped = false;

  const maxEdge = Math.max(width, height);
  if (maxEdge > MAX_CANVAS_EDGE) {
    const ratio = MAX_CANVAS_EDGE / maxEdge;
    width = Math.max(1, Math.floor(width * ratio));
    height = Math.max(1, Math.floor(height * ratio));
    clamped = true;
  }

  const totalPixels = width * height;
  if (totalPixels > MAX_CANVAS_PIXELS) {
    const ratio = Math.sqrt(MAX_CANVAS_PIXELS / totalPixels);
    width = Math.max(1, Math.floor(width * ratio));
    height = Math.max(1, Math.floor(height * ratio));
    clamped = true;
  }

  return { width, height, clamped };
}

/**
 * Inject explicit pixel width and height on the root <svg> element so rasterization renders cleanly at scale.
 * @param {string} svgText
 * @param {number} targetWidth
 * @param {number} targetHeight
 * @returns {string}
 */
export function injectSvgDimensions(svgText, targetWidth, targetHeight) {
  return svgText.replace(/<svg\b([^>]*)>/i, (_full, attrs) => {
    const stripped = attrs
      .replace(/\s+\bwidth\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/\s+\bheight\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    return `<svg${stripped} width="${targetWidth}" height="${targetHeight}">`;
  });
}

/**
 * Generate a built-in geometric vector badge SVG for instant sample testing.
 * @returns {string}
 */
export function createSampleSvgMarkup() {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">',
    "  <defs>",
    '    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">',
    '      <stop offset="0%" stop-color="#2563EB"/>',
    '      <stop offset="100%" stop-color="#7C3AED"/>',
    "    </linearGradient>",
    '    <linearGradient id="ribbonGrad" x1="0%" y1="0%" x2="100%" y2="100%">',
    '      <stop offset="0%" stop-color="#FFFFFF"/>',
    '      <stop offset="100%" stop-color="#DBEAFE"/>',
    "    </linearGradient>",
    "  </defs>",
    '  <rect x="24" y="24" width="464" height="464" rx="108" fill="url(#bgGrad)"/>',
    '  <circle cx="256" cy="256" r="154" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="14"/>',
    '  <path d="M158 318 L236 168 L286 246 L354 192 L354 318 Z" fill="url(#ribbonGrad)" opacity="0.95"/>',
    '  <circle cx="332" cy="164" r="24" fill="#FACC15"/>',
    "</svg>",
  ].join("\n");
}

function loadSvgImage(svgText) {
  return new Promise((resolve, reject) => {
    const svgBlob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
    const objectUrl = URL.createObjectURL(svgBlob);
    const image = new Image();

    image.onload = () => {
      resolve({ image, objectUrl });
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Browser failed to decode the SVG. Check syntax and nested tags."));
    };
    image.src = objectUrl;
  });
}

async function rasterizeSvgToPng(svgText, width, height, backgroundHex) {
  const scaledSvg = injectSvgDimensions(svgText, width, height);
  const { image, objectUrl } = await loadSvgImage(scaledSvg);

  try {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Could not initialize HTML5 2D Canvas context.");
    }

    if (backgroundHex) {
      context.fillStyle = backgroundHex;
      context.fillRect(0, 0, width, height);
    }

    context.drawImage(image, 0, 0, width, height);

    const pngBlob = await new Promise((resolve, reject) => {
      try {
        canvas.toBlob((blob) => {
          if (!blob) {
            reject(new Error("Canvas failed to encode PNG output."));
            return;
          }
          resolve(blob);
        }, "image/png");
      } catch (error) {
        reject(error);
      }
    });

    return pngBlob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function initSvgConverterApp() {
  const tabFileBtn = document.getElementById("tabFileBtn");
  const tabCodeBtn = document.getElementById("tabCodeBtn");
  const fileInputPanel = document.getElementById("fileInputPanel");
  const codeInputPanel = document.getElementById("codeInputPanel");
  const dropZone = document.getElementById("dropZone");
  const fileInput = document.getElementById("fileInput");
  const svgCodeInput = document.getElementById("svgCodeInput");
  const renderCodeBtn = document.getElementById("renderCodeBtn");
  const sampleBtn = document.getElementById("sampleBtn");
  const errorBanner = document.getElementById("errorBanner");
  const scaleButtons = Array.from(document.querySelectorAll(".scale-btn"));
  const backgroundMode = document.getElementById("backgroundMode");
  const customColorRow = document.getElementById("customColorRow");
  const customColorPicker = document.getElementById("customColorPicker");
  const customHexInput = document.getElementById("customHexInput");
  const workspacePanel = document.getElementById("workspacePanel");
  const originalPreview = document.getElementById("originalPreview");
  const convertedPreview = document.getElementById("convertedPreview");
  const originalMeta = document.getElementById("originalMeta");
  const convertedMeta = document.getElementById("convertedMeta");
  const exportSummary = document.getElementById("exportSummary");
  const resetBtn = document.getElementById("resetBtn");
  const downloadBtn = document.getElementById("downloadBtn");

  if (!dropZone || !fileInput || !backgroundMode) {
    return;
  }

  let currentSvgState = null;
  let currentSourceName = "vector-export.svg";
  let currentScale = 2;
  let currentPngBlob = null;
  let originalObjectUrl = "";
  let convertedObjectUrl = "";
  let activeRenderToken = 0;

  function showError(message) {
    errorBanner.textContent = message;
    errorBanner.hidden = false;
  }

  function clearError() {
    errorBanner.textContent = "";
    errorBanner.hidden = true;
  }

  function revokePreviewUrls() {
    if (originalObjectUrl) {
      URL.revokeObjectURL(originalObjectUrl);
      originalObjectUrl = "";
    }
    if (convertedObjectUrl) {
      URL.revokeObjectURL(convertedObjectUrl);
      convertedObjectUrl = "";
    }
  }

  function setInputMode(mode) {
    const isFileMode = mode === "file";
    tabFileBtn.classList.toggle("is-active", isFileMode);
    tabCodeBtn.classList.toggle("is-active", !isFileMode);
    tabFileBtn.setAttribute("aria-selected", String(isFileMode));
    tabCodeBtn.setAttribute("aria-selected", String(!isFileMode));
    fileInputPanel.hidden = !isFileMode;
    codeInputPanel.hidden = isFileMode;
  }

  function resolveBackgroundHex() {
    if (backgroundMode.value === "white") {
      return "#FFFFFF";
    }
    if (backgroundMode.value === "custom") {
      const normalized = validateHexColor(customHexInput.value);
      return normalized || customColorPicker.value.toUpperCase();
    }
    return null;
  }

  async function renderCurrentSvg() {
    if (!currentSvgState) {
      return;
    }

    const renderToken = ++activeRenderToken;
    clearError();
    downloadBtn.disabled = true;
    exportSummary.textContent = "Rendering PNG locally...";

    try {
      const target = computeTargetDimensions(
        currentSvgState.baseWidth,
        currentSvgState.baseHeight,
        currentScale,
      );
      const bgHex = resolveBackgroundHex();
      const pngBlob = await rasterizeSvgToPng(
        currentSvgState.normalizedSvg,
        target.width,
        target.height,
        bgHex,
      );

      if (renderToken !== activeRenderToken) {
        return;
      }

      if (convertedObjectUrl) {
        URL.revokeObjectURL(convertedObjectUrl);
      }
      convertedObjectUrl = URL.createObjectURL(pngBlob);
      currentPngBlob = pngBlob;

      convertedPreview.src = convertedObjectUrl;
      convertedMeta.textContent = `${target.width} × ${target.height} px · ${formatByteSize(pngBlob.size)}`;

      const bgLabel = bgHex ? `solid ${bgHex}` : "transparent alpha";
      const clampNote = target.clamped ? " (clamped to safe Canvas limit)" : "";
      const externalWarn = currentSvgState.hasExternalHref
        ? " · External <image> links may require CORS."
        : "";
      exportSummary.textContent = `Ready: ${currentScale}x PNG with ${bgLabel}${clampNote}${externalWarn}`;
      downloadBtn.disabled = false;
    } catch (error) {
      if (renderToken !== activeRenderToken) {
        return;
      }
      currentPngBlob = null;
      convertedMeta.textContent = "—";
      exportSummary.textContent = "Conversion failed";
      const message =
        error instanceof Error
          ? error.message
          : "Unable to export PNG from this SVG. Check for tainted external links.";
      showError(message);
    }
  }

  async function loadRawSvgSource(rawMarkup, sourceName) {
    clearError();
    try {
      const parsed = parseAndNormalizeSvg(rawMarkup);
      currentSvgState = parsed;
      currentSourceName = sourceName;

      revokePreviewUrls();
      const svgBlob = new Blob([parsed.normalizedSvg], { type: "image/svg+xml;charset=utf-8" });
      originalObjectUrl = URL.createObjectURL(svgBlob);
      originalPreview.src = originalObjectUrl;
      originalMeta.textContent = `${parsed.baseWidth} × ${parsed.baseHeight} · ${formatByteSize(svgBlob.size)}`;

      workspacePanel.hidden = false;
      await renderCurrentSvg();
    } catch (error) {
      showError(error instanceof Error ? error.message : "Failed to parse SVG input.");
    }
  }

  async function handleFileSelection(file) {
    const validation = validateSvgFile(file);
    if (!validation.valid) {
      showError(validation.error);
      return;
    }
    try {
      const text = await file.text();
      svgCodeInput.value = text;
      await loadRawSvgSource(text, file.name);
    } catch {
      showError("Could not read the selected file.");
    }
  }

  function resetWorkspace() {
    activeRenderToken++;
    revokePreviewUrls();
    currentSvgState = null;
    currentPngBlob = null;
    fileInput.value = "";
    svgCodeInput.value = "";
    originalPreview.removeAttribute("src");
    convertedPreview.removeAttribute("src");
    originalMeta.textContent = "—";
    convertedMeta.textContent = "—";
    exportSummary.textContent = "Ready to export";
    downloadBtn.disabled = true;
    workspacePanel.hidden = true;
    clearError();
  }

  tabFileBtn.addEventListener("click", () => setInputMode("file"));
  tabCodeBtn.addEventListener("click", () => setInputMode("code"));

  dropZone.addEventListener("click", () => fileInput.click());
  dropZone.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      fileInput.click();
    }
  });

  dropZone.addEventListener("dragover", (event) => {
    event.preventDefault();
    dropZone.classList.add("is-dragover");
  });
  dropZone.addEventListener("dragleave", () => {
    dropZone.classList.remove("is-dragover");
  });
  dropZone.addEventListener("drop", (event) => {
    event.preventDefault();
    dropZone.classList.remove("is-dragover");
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      void handleFileSelection(file);
    }
  });

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) {
      void handleFileSelection(file);
    }
  });

  renderCodeBtn.addEventListener("click", () => {
    void loadRawSvgSource(svgCodeInput.value, "pasted-vector.svg");
  });

  sampleBtn.addEventListener("click", () => {
    const sampleSvg = createSampleSvgMarkup();
    svgCodeInput.value = sampleSvg;
    void loadRawSvgSource(sampleSvg, "pixelshift-sample.svg");
  });

  for (const button of scaleButtons) {
    button.addEventListener("click", () => {
      const nextScale = Number(button.dataset.scale);
      if (!ALLOWED_SCALES.has(nextScale) || nextScale === currentScale) {
        return;
      }
      currentScale = nextScale;
      for (const btn of scaleButtons) {
        const active = Number(btn.dataset.scale) === currentScale;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", String(active));
      }
      void renderCurrentSvg();
    });
  }

  backgroundMode.addEventListener("change", () => {
    customColorRow.hidden = backgroundMode.value !== "custom";
    void renderCurrentSvg();
  });

  customColorPicker.addEventListener("input", () => {
    customHexInput.value = customColorPicker.value.toUpperCase();
    if (backgroundMode.value === "custom") {
      void renderCurrentSvg();
    }
  });

  customHexInput.addEventListener("input", () => {
    const valid = validateHexColor(customHexInput.value);
    if (valid) {
      customColorPicker.value = valid;
      if (backgroundMode.value === "custom") {
        void renderCurrentSvg();
      }
    }
  });

  resetBtn.addEventListener("click", resetWorkspace);

  downloadBtn.addEventListener("click", () => {
    if (!currentPngBlob) {
      return;
    }
    const downloadUrl = URL.createObjectURL(currentPngBlob);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = buildPngFilename(currentSourceName, currentScale);
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
  });
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initSvgConverterApp);
  } else {
    initSvgConverterApp();
  }
}
