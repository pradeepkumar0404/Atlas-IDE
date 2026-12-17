# Implemented API reference (v1)

`activate(context: AtlasExtensionContext)` is called once per host lifetime. Context has `atlas`, `subscriptions`, `extensionPath`, and `asAbsolutePath(relativePath)`. Return a cleanup function or export `deactivate()`. Subscriptions with `dispose()` are disposed on host shutdown.

- `atlas.commands.register(id, title, handler)` registers an extension-local command; handler arguments/results must be JSON serializable. Returns `Disposable`.
- `atlas.events.on(name, handler)` subscribes to startup, workspace, file, language, command, and panel-request events; returns `Disposable`.
- `atlas.views.register({id,title,description?}, render)` registers a view. Render returns the safe declarative `AtlasView` tree. Returns `Disposable`.
- `atlas.workspace.getRoot()` requires `workspace.read`; `readDirectory(path='.')` lists at most 1,000 entries; `readFile(path)` reads a workspace-relative file up to 2 MB; `writeFile(path, content)` requires `workspace.write` and rejects traversal/symlink escape.
- `atlas.storage.get(key)`, `set(key, JSON value)`, and `delete(key)` operate in private per-extension state. Values are limited to 100 KB each.
- `atlas.configuration.get(key?)` and `set(key,value)` access only declared settings and validate primitive types.
- `atlas.network.request({url,method?,headers?,body?})` is HTTPS only, exact-host allowlisted in the manifest, rejects redirects, and bounds request/response size and time.
- `atlas.secrets.get/set/delete(key)` require `secrets`; currently backed by Linux Secret Service (`secret-tool`). Other platforms return an unavailable error.
- `atlas.terminal.run(command,args?)` requires `terminal`, uses no shell and has a 30-second timeout.
- `atlas.process.start(command,args?)` / `stop(id)` require `process`; on Linux these run in Bubblewrap. Managed process count is capped at five. This capability permits arbitrary executable invocation and is high trust.
- `atlas.ai.registerProvider({id,name,chat})` and `registerAgent` contribute AI providers/agents; invoking a provider requires `ai`.
- `atlas.languages.register`, `registerCompletionProvider`, and `registerHoverProvider` register metadata or provider functions. Completion and hover are connected to Atlas language request adapters.
- `atlas.window.showMessage(message,level?)` writes an extension diagnostic/log entry. `registerView` aliases the declarative view API.
- `atlas.log.info/warn/error` writes bounded logs shown in extension details.

All methods may throw on permission denial, invalid input, unavailable platform support, missing extension activation, or host timeout. The JSON broker reports failures as rejected promises. See the topic-specific pages and [permissions](permissions.md).
