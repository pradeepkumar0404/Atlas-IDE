# Getting started

1. Install the Atlas Extension CLI from the project root with `npm link` (or call `node extensions/sdk/bin/atlas-ext.mjs`).
2. Create a starter: `atlas-ext create hello-panel --template sidebar`.
3. Validate it: `atlas-ext validate hello-panel`.
4. Install the folder from Atlas IDE → Extensions → Install → Folder, then review permissions and enable it.
5. Open Extension views and select the contributed panel.

Available templates: `basic`, `sidebar`, `custom-editor`, `toolbar`, `theme`, `language-support`, `lsp`, `debugger`, `ai-provider`, and `security-tool`. Templates scaffold valid manifests and commands; a template name does not make an unimplemented runtime adapter available.

Use `atlas-ext dev ./hello-panel` to install once and watch source files. On changes the CLI reinstalls the local folder; enabled extensions are reactivated. Set `ATLAS_IDE_URL` if Atlas uses a different local API address.
