# Example extensions

Atlas IDE includes sample extensions that demonstrate the public API. Install an example from **Extensions → Install → Folder**, review its requested permissions, and enable it from the extension manager.

| Example | What it demonstrates | Requirements |
|---|---|---|
| Live Server | Starts and stops a local preview server for a workspace | Python 3; `process` and `workspace.read` permissions |
| File Icon Theme | Maps file extensions, file names, and folders to Atlas icons | None |
| Markdown Tools | Creates a Markdown note through the workspace write API | `workspace.write` permission |
| Project Explorer | Displays workspace information in an extension view | `workspace.read` permission |
| JSON Formatter | Formats a selected workspace-relative JSON file | `workspace.read` and `workspace.write` permissions |
| AI Assistant | Calls the OpenAI Chat Completions API using a key from the system keyring | OpenAI API key, keyring support, and `network` permission; API use may be billed |
| Security Scanner | Scans local text for common secret patterns | `workspace.read` permission; results are heuristic |

Use `atlas-ext validate <folder>` to validate a sample manifest before you install it. Treat third-party extension code as executable software and inspect it before granting permissions.
