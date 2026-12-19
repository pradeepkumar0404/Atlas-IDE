# Filesystem API

There is no general filesystem API. Extensions receive `extensionPath` and `asAbsolutePath()` for locating their own files, and the host restricts direct Node filesystem access to the extension directory and private storage. Workspace access must use `atlas.workspace`; other user files are not exposed by the public API. Symlinked extension folders are rejected.
