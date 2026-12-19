# Atlas IDE website

Static Atlas IDE landing page and extension authoring guide, hosted on Cloudflare Pages.

- Production site: https://atlas-ide.pages.dev/
- Extension marketplace: https://atlas-ide-marketplace.pages.dev/
- Landing page: `index.html`
- Extension authoring guide: `extensions.html`
- Screenshots: `images/`
- Logo and favicon: `logo.png`

The landing page is self-contained in `index.html`: its styles and interactions are inline, with Three.js loaded as an ES module from jsDelivr. It builds a procedural 3D scene on desktop and uses a static visual on mobile, low-power devices, or when WebGL is unavailable. The extension documentation portal at `extensions.html` renders the complete Markdown library from `docs/extensions/`, with search, topic navigation, and internal links. Its Markdown renderer and sanitizer are hosted locally in `assets/`.

## Preview locally

From this directory, run:

```bash
python -m http.server 8000
```

Then open http://127.0.0.1:8000.

## Deploy to Cloudflare Pages

The Cloudflare Pages project is `atlas-ide`. Authenticate Wrangler, then deploy this folder from the repository root:

```bash
npx wrangler pages deploy WebSite --project-name atlas-ide
```

For GitHub Actions deployment, add `CLOUDFLARE_API_TOKEN` (Pages edit permission) and `CLOUDFLARE_ACCOUNT_ID` as repository secrets, then run the **Deploy Atlas IDE website** workflow manually.

## Downloads

The page links to the public v2.0.0 GitHub release assets. Update the links in `index.html` when a new release is published. The RPM and current Linux packages are x86_64; Windows x64 and ARM64 installers are listed separately.
