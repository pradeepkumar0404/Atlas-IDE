# Atlas IDE website

Static GitHub Pages landing page and public release download links for Atlas IDE.

- Main page: `index.html`
- Responsive stylesheet: `styles.css`
- Mobile navigation and platform selection: `site.js`
- Sanitized IDE preview: `ide-preview.png`

The page is served from this repository root with the GitHub Pages workflow in `.github/workflows/deploy-website.yml`.

## Preview locally

From this directory, run:

```bash
python -m http.server 8000
```

Then open http://127.0.0.1:8000.

## Releases

The Windows and Linux buttons link to the public v2.0.0 assets in the Atlas-IDE Releases page. Update those URLs in `index.html` when publishing later releases.
