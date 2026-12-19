# Atlas IDE Extension Platform

Atlas extensions are versioned packages running in a separate Node.js process. The public API is `@atlas-ide/extension-api` (v1); packages declare `atlas-extension.json` and may be installed from a folder or `.atlas-ext` ZIP archive. The [Atlas Extensions Marketplace](https://atlas-ide-marketplace.pages.dev/) provides web listings and publishing. Marketplace browsing and remote install inside the IDE are not connected to this local extension manager yet.

New extension authors: start with [Your first Atlas extension](quickstart-beginner.md), a step-by-step guide with the generated file structure and a working command and sidebar panel. Continue with the [full creation tutorial](creating-an-extension.md) when you want more detail.

## Current implementation

| Capability | Status |
|---|---|
| Manifest validation, local folder/package install, SHA-256 integrity, safe ZIP extraction | Implemented |
| Isolated Node host, activation/deactivation, enable/disable/reload/uninstall, crash reporting | Implemented; Linux uses Bubblewrap when available; process permission is Linux-only |
| Commands, toolbar/editor action buttons, status-bar items, and extension-owned declarative sidebar views | Implemented |
| Workspace read/write/list, private state, settings, log, HTTPS host allowlist, AI providers | Implemented with permission checks |
| File and folder icon mappings; selectable contributed themes | Implemented using built-in Atlas icon assets and CSS tokens |
| Completion and hover provider adapters | Implemented |
| Menus, custom editor tabs, inspector/bottom panels, language transformations, debugger/LSP/DAP, diagnostics, code actions, Git, build/run, file watchers, and arbitrary UI | Manifest contribution metadata only; runtime adapters are not connected |
| Marketplace browsing and remote install inside Atlas IDE | Not connected to the local extension manager |

Use the `atlas-ext` command for create, validate, build, package, local development watch, and test workflows. See [Getting started](getting-started.md), [Architecture](architecture.md), [Manifest](extension-manifest.md), [Security](security-api.md), and the [API reference](api-reference.md).

The [example extensions guide](examples/README.md) describes the seven sample extensions included with Atlas IDE. The basic starter template is generated with `atlas-ext create hello-atlas --template basic`.
