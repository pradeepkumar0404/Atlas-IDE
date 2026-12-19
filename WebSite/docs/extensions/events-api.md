# Events API

`atlas.events.on(name, handler)` subscribes to `applicationStartup`, `workspaceOpened`, `fileOpened`, `languageDetected`, `commandExecuted`, and `panelRequested`; it returns a `Disposable`. The payload currently contains a `value` string where applicable (workspace-relative file, language, command ID, or `extensionId:viewId`). Startup/workspace events do not reveal the absolute workspace path; use `atlas.workspace.getRoot()` with `workspace.read` if needed. Handler failures are written to the extension log and do not crash Atlas. Listeners are removed when disposed or the host stops.

Events are dispatched only to active extensions. Declare a matching activation event to start on demand (`onFile:<path-or-glob>`, `onWorkspace`, `onLanguage:<id>`, `onCommand:<id>`, `onView:<view-id>`). Startup is automatic for enabled extensions that declare `onStartupFinished` or `onApplicationStartup`. General document-change/UI events are not available.
