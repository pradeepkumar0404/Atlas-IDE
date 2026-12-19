# Local development

Install a source directory in Atlas Extensions → Install → Folder. For iterative work, `atlas-ext dev ./extension-folder` installs it and watches source changes; updates preserve granted permissions/settings and reactivate enabled extensions. `ATLAS_IDE_URL` overrides `http://127.0.0.1:4173`.

The watcher excludes `.git` and `node_modules`; Atlas folder installation also rejects symlinks and skips `.git`, `node_modules`, and `.DS_Store`. Compile dependencies before packaging and include built files. Reload is available on each enabled extension card.
