# ubahin

Single PWA starter with three integrated tools:
- Document Scanner: OpenCV.js quadrilateral detection and perspective correction, scan filters, JPG/PDF output.
- Photos to PDF: multiple photos to one PDF, reorder and set output name.
- PDF to Photos: render PDF pages to PNG files in a ZIP.

## Run in GitHub Codespaces

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

## Important implementation notes
- All file processing runs in the browser; no application upload endpoint is used.
- Scanner auto-detection uses OpenCV.js. It detects the largest four-corner contour; if it cannot find a clear page boundary, it reports an error rather than silently cropping incorrectly.
- Scanner currently supports auto-detection and perspective correction, but does not yet include draggable manual corner handles.
- Scan filters: enhanced color, grayscale, and threshold black & white; brightness and contrast are adjustable.
- iOS saving uses Web Share API when the browser supports sharing files, otherwise falls back to browser download behavior.
- Offline support is a basic app-shell service worker. OpenCV WASM and PDF.js worker assets require explicit caching/testing before claiming full offline readiness.
- Large photos/PDFs may use substantial browser memory. Test on target iPhones and Android devices.

## Scope clarification
This build includes Document Scanner, Photos to PDF, and PDF to PNG (ZIP).
It does NOT yet include general image format conversion (JPG/PNG/WEBP), image compression, resize, crop editor, or manual draggable scanner corners.


## Scanner repair
OpenCV initialization now supports both the callback-based OpenCV.js 4.10 runtime and Promise-based package builds. The project pins `@techstark/opencv-js` to `4.10.0-release.1` to keep the runtime/API consistent. The scanner still requires a clear four-edge paper contour for automatic perspective correction; manual draggable corner correction is not included yet.
