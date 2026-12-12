# Atlas IDE language intelligence

Atlas IDE uses one LSP manager for language servers. It finds the language server executables bundled in `node_modules/.bin` and starts them when a matching file opens, so typing does not pay the process startup cost. Bundled servers are enabled by default; users do not need to approve each one or configure its path in Toolchains. Toolchains remains available for choosing a custom executable or disabling automatic startup. The editor requests completions after two typed characters with a 35 ms debounce, filters the last real server result immediately as the prefix grows, and refreshes it from the active language server. The first completion in a newly opened workspace can still be slower while the language server indexes that project.

## Included providers

Atlas IDE bundles language servers for JavaScript/TypeScript, Python (Pyright), Bash, HTML, CSS, JSON, YAML, and PHP. When Java 21 or later is present, dependency setup also downloads the checksum-verified Eclipse JDT Language Server 1.50 into the app's private server directory. This Java server release is selected to run on the installed Java 21 runtime. During dependency setup, Forge installs `gopls` into the application's own `node_modules/.bin` when the Go SDK is already installed. On this development machine, Forge detects clangd, rust-analyzer, and sourcekit-lsp from the system. The native providers are discovered automatically when available.

The Python editor provider combines Pyright with Atlas IDE's Python-runtime introspection for quick completions of keywords, built-ins, installed modules, standard-library imports, and local symbols, plus built-in hover documentation. Python runtime completions return promptly while Pyright starts or indexes a workspace.

## Languages requiring a server

Profiles for C#, Kotlin, Lua, Ruby, Dart, Markdown, and SQL still need a compatible server or SDK. If Go is present, `gopls` is set up automatically; otherwise Go support remains unavailable until the SDK is installed. Atlas IDE reports unavailable profiles rather than returning fabricated language-server results. Automatic setup for the remaining servers is not implemented yet.

## Limits

- The editor is currently a textarea with Prism syntax coloring; Monaco is not integrated.
- Tree-sitter, DAP debugging, semantic-token rendering, inlay hints, code lenses, and advanced refactorings are not implemented in the editor.
- LSP requests are wired for completion, hover, definition, references, rename, formatting, code actions, signature help, and diagnostics; a feature is only available when the active server advertises it.
- Workspace-wide rename edits are restricted to files inside the selected workspace.
- VS Code extensions are not activated through a partial compatibility shim. Atlas IDE uses its own extension API and language-server registry.

## Verification

The automated language integration tests use the real installed clangd server and a temporary C file to verify completion, hover, definition, references, rename edits, formatting, and diagnostics; the TypeScript language server is tested against an actual TSX file. I also smoke-tested Go and Java completion against gopls and Eclipse JDT LS. Their first workspace request can take several seconds; subsequent requests in the same workspace were under 250 ms in these checks. The API test exercises Python completion and hover using the active Python runtime. Detecting an executable does not by itself prove every feature for every language.
