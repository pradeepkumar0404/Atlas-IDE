# Architecture

Atlas separates extension code from IDE internals through a versioned API and a JSON-lines broker.

```text
Atlas UI → localhost API → ExtensionManager → isolated Node child
                                  ├─ manifest / local registry
                                  ├─ permission broker
                                  ├─ private storage and settings
                                  ├─ contribution registry
                                  └─ package validator
```

`extensions/manager.mjs` owns lifecycle and broker policy. `extensions/host.cjs` loads the entry point and exposes the SDK facade. `extensions/platform/` contains event, permission, storage, and contribution registries. `extensions/package.mjs` implements `.atlas-ext` ZIP packaging. The SDK contract is under `packages/@atlas-ide/extension-api` and its declarations are mirrored in `extensions/sdk`.

The server exposes local `/api/extensions/*` routes consumed by `public/extensions.js`; Electron contributes native folder and package pickers through a narrow preload bridge. The extension manager does not access editor DOM or Electron APIs directly.

Contribution registration is owner scoped. Commands and views execute through the extension host. View output is declarative JSON (`text`, `markdown`, `list`, `group`, `button`, `input`) rendered by Atlas with text nodes; extension HTML and scripts are not injected. Many manifest contribution categories are currently metadata only, as listed in the README.

Future catalogue, package download, publisher identity, update, signature, authentication, and publishing provider interfaces are in `extensions/platform/providers.mjs`; they deliberately have no network implementation.
