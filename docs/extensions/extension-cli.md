# Atlas Extension CLI

The CLI is `extensions/sdk/bin/atlas-ext.mjs`, exposed as package bin `atlas-ext`.

- `atlas-ext create <name> [--template <name>]` creates a manifest, entry, and README.
- `atlas-ext dev <directory>` validates, installs locally, then watches and reinstalls changes.
- `atlas-ext validate [directory]` validates manifest, entry point, API major, and Atlas minimum version.
- `atlas-ext build [directory]` runs local TypeScript compilation when `tsconfig.json` exists; otherwise validates JavaScript without a compile step.
- `atlas-ext package [directory] [output.atlas-ext]` builds the safe ZIP package and reports SHA-256.
- `atlas-ext test [directory]` runs Node tests from the extension's `tests/` directory; it errors if none exist.

Templates are listed in [getting started](getting-started.md). The CLI never installs arbitrary dependencies or runs package lifecycle scripts.
