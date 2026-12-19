# Tutorial: package and install locally

1. Compile your extension to the entry point declared by `atlas-extension.json`.
2. Run `atlas-ext validate ./my-extension`.
3. Run `atlas-ext package ./my-extension` to create `<id>-<version>.atlas-ext` and record its SHA-256.
4. In Atlas Extensions → Install, choose **Package…** and select that archive.
5. Review requested permissions before enabling.

Atlas validates package paths, CRCs, sizes, and the manifest before activation. It does not verify publisher signatures or install dependencies.
