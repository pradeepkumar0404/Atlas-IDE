# Atlas IDE extensions

Atlas IDE loads extensions from the user data directory (`~/.local/share/forge-ide/extensions` on Linux). Use the Extensions navigator to search the live Open VSX registry, install a `.vsix`, or install a local extension folder. Newly installed extensions are disabled. Review the requested capabilities and grant only what the extension needs before enabling it. Settings are stored separately under `extension-data/<publisher.name>` and survive uninstall.

## Create an extension

Start from `extensions/templates/hello`. The manifest is `forge-extension.json`; `entryPoint` must be inside the extension folder. The `contributes` object supports `commands`, `views`, `toolbar`, `editorActions`, `menus`, `statusBar`, `themes`, `languages`, `completionProviders`, `debuggers`, `sourceControl`, `terminal`, `aiProviders`, `aiAgents`, and `configuration`. Contributions are registered from manifest data when the extension is enabled, and runtime registrations are merged on activation.

An extension entry point exports `activate(context)` from CommonJS (`.cjs`) or ESM (`.mjs`). The context contains `forge`, `subscriptions`, `extensionPath`, and `asAbsolutePath`. TypeScript declarations are in `extensions/sdk/index.d.ts`. Forge API v1 methods and examples are also shown in the Hello Forge template.

Atlas IDE API extensions can add contextual completions from their isolated runtime. Atlas IDE also adapts direct `vscode.languages.registerCompletionItemProvider` calls into this provider path:

```js
forge.languages.registerCompletionProvider('java', {
  id: 'sample.java-completion',
  provideCompletionItems: ({ prefix }) => [
    { label: 'String', kind: 'class', detail: 'java.lang' },
    { label: 'System.out.println()', insertText: 'System.out.println()', kind: 'method' }
  ].filter(item => item.label.toLowerCase().startsWith(prefix.toLowerCase()))
});
```

The provider is called after a three-character prefix. Atlas IDE’s built-in lists supply common language keywords and symbols; enabled Atlas IDE API extensions can add contextual items. A VS Code extension that starts a separate language server is not automatically adapted into this provider API.

For local development, install the working folder using **Extensions → Install Folder…**. Editing a source folder does not hot-reload an installed copy; reinstall the folder to pick up changes. Use the extension's Details section to inspect contribution data and captured host logs. Commands, panels, toolbar actions, themes, and AI provider chat handlers are invoked through the isolated host.

## Permissions and isolation

Extensions run in a separate Node process with Node's Permission Model. On Linux, Atlas IDE additionally uses Bubblewrap to isolate network and process namespaces and mounts only the extension (read-only), its private storage, and the host bridge. Workspace reads/writes, HTTPS requests, terminal commands, and keyring operations are brokered and require the corresponding user grant. Network access is limited to the exact HTTPS hostnames declared in `networkHosts`; redirects are rejected. Terminal access accepts an executable and argument list, not a shell command string. VS Code extensions that declare language contributions request workspace-read and isolated-process permissions; child processes run only when Linux Bubblewrap is available, with the workspace mounted read-only. Denied permissions remain denied at each API call.

VSIX archive paths and entry points are validated; local folder symlinks are rejected. Open VSX downloads are checked against the registry SHA-256 when available. Registry packages are not signed by Atlas IDE, and publisher verification is displayed as registry metadata rather than treated as a cryptographic signature. Failed update activation restores the previous package. Crashed extension hosts are stopped and reported in the installed extension card.

## Compatibility and limits

Forge's API is a small, explicit subset and adapter for common VS Code extension contributions; it is not the VS Code Extension Host. Many VS Code extensions require APIs or native dependencies Forge does not provide and will not work. Atlas IDE accepts and retains additional VS Code contribution families such as grammars, keybindings, breakpoints, walkthroughs, and language model tools instead of rejecting the entire extension. Contributions with a working Forge equivalent are connected; others remain visible as metadata until Atlas IDE has an equivalent editor or runtime service. VS Code menu contribution objects are normalized and supported when their actions map to Forge commands. The Microsoft Python extension can be installed and its language/grammar/debug declarations are retained. However, the extension depends on VS Code language client APIs, and Atlas IDE’s editor provides basic Python keyword, built-in, and locally available module suggestions plus syntax coloring, but has no LSP or context-aware completion provider yet; installing this extension will not add Pylance-level Python IntelliSense or debugging. Webview UI contributions are intentionally not run in the privileged renderer. Current extension secret storage is supported on Linux systems with Secret Service (`secret-tool`); macOS and Windows keyring bridges are not implemented. Atlas IDE API extensions can register completion providers with `forge.languages.registerCompletionProvider(language, provider)`. They receive the current prefix and cursor context; full document text is passed only when the extension has `workspace.read`. Forge does not yet host the complete VS Code Extension Host or Language Server Protocol client. Extensions that start Java/Python language-server processes may fail during activation even after the process and workspace permissions are granted; the Java Red Hat extension still requires more VS Code APIs than the current adapter provides. Debugger, terminal, and source control contributions register metadata, but do not replace Forge's built-in debugger/terminal/Git implementations. Extension package dependencies must already be installed; the manager does not run package managers or install arbitrary dependency scripts. Bubblewrap isolation is only enabled on Linux when installed; other platforms use Node's permission model and API brokering, which is a weaker boundary.
