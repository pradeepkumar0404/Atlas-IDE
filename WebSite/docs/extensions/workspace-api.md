# Workspace API

`getRoot()` and `readDirectory(path)` / `readFile(path)` require `workspace.read`. `writeFile(path,content)` requires `workspace.write`. Paths are relative to the active workspace, traversal and escaping symlinks are rejected, reads are capped at 2 MB, directory listing at 1,000 entries, and writes create parent directories. Do not assume workspace root paths remain stable when a user changes workspaces.
