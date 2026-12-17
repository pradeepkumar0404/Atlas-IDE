# Local example extensions

These are installable folders under [`extensions/examples`](../../../extensions/examples). Each uses the public Atlas API and `atlas-extension.json`.

- [Live Server](../../../extensions/examples/live-server): starts/stops a managed, sandboxed Python HTTP server. Requires `process` and `workspace.read`; Python 3 must be installed.
- [File Icon Theme](../../../extensions/examples/file-icon-theme): applies built-in Atlas icon mappings for extensions, file names, and folders.
- [Markdown Tools](../../../extensions/examples/markdown-tools): creates a Markdown note through the workspace write broker.
- [Project Explorer](../../../extensions/examples/project-explorer): renders the current workspace root in an extension-owned view.
- [JSON Formatter](../../../extensions/examples/code-formatter): formats a user-entered workspace relative JSON file.
- [OpenAI Assistant Example](../../../extensions/examples/ai-assistant): calls the OpenAI Chat Completions API with a user key stored in the system keyring. Linux keyring support and an API key are required; API usage may be billed.
- [Security Scanner](../../../extensions/examples/security-scanner): bounded local text scan for common secret patterns; heuristic only.

Install each from Atlas Extensions → Install → Folder. Review permissions. `atlas-ext validate <folder>` validates a sample before installation.
