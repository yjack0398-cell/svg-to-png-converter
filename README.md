# PixelShift SVG — Free SVG to PNG Converter

A zero-build, 100% client-side SVG to PNG converter built with native HTML, CSS, ES Modules, and HTML5 Canvas. All vector parsing and rasterization run locally in the browser with zero server uploads.

## Features

- **Dual Input Modes**: Drag-and-drop `.svg` files (up to 10 MB) or paste raw `<svg>...</svg>` markup directly.
- **Try Sample SVG**: Instant one-click geometric badge generator for immediate testing.
- **True Vector Scaling**: Export crisp `1x`, `2x`, or `4x` PNGs with safe browser canvas limits.
- **Background Controls**: Preserve full alpha transparency, flatten to solid white (`#FFFFFF`), or pick any custom hex color.
- **SEO / GEO Ready**: Includes canonical + Open Graph tags, `robots.txt`, `sitemap.xml`, `WebApplication` + `FAQPage` JSON-LD, and standalone `privacy.html` / `terms.html`.

## Local Preview

Serve this folder with any static server, for example:

```bash
npx serve .
```

## Before Deploying to Your Own Domain (Vercel Checklist)

Replace the placeholder domain `https://svg-to-png.example` across:
- `index.html` (`canonical`, `og:url`, JSON-LD `url`)
- `privacy.html` & `terms.html` (`canonical`)
- `robots.txt` (`Sitemap:` URL)
- `sitemap.xml` (`<loc>` entries)
- Footer contact email `support@pixelshift.example` when you set up your domain email.
