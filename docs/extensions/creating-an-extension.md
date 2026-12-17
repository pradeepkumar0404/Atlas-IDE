# Create an Atlas IDE extension

This tutorial creates, validates, installs, and packages a local extension with Atlas Extension API 1.0. Atlas extensions are independent packages that contribute commands and interface items through documented host APIs.

## Requirements

- Atlas IDE 2.0.0 or later.
- Node.js 22.13 or later for the bundled extension CLI.
- Linux Bubblewrap when an extension requests process execution. Process execution is denied if the isolation broker is unavailable.

## Create a project

From a terminal in the Atlas IDE source directory, run:

```sh
node extensions/sdk/bin/atlas-ext.mjs create hello-atlas --template basic
```

The CLI supports templates `basic`, `sidebar`, `custom-editor`, `toolbar`, `theme`, `language-support`, `lsp`, `debugger`, `ai-provider`, and `security-tool`. Each generated extension has a manifest, a JavaScript entry point, and a README.

## Add a command and view

Update `atlas-extension.json` with a stable extension ID, activation event, and declared contributions:

```json
{
  "manifestVersion": 1,
  "apiVersion": "1.0.0",
  "minimumAtlasVersion": "2.0.0",
  "id": "example.hello-atlas",
  "name": "Hello Atlas",
  "publisher": "Your Name",
  "version": "1.0.0",
  "description": "A sample Atlas IDE extension.",
  "entryPoint": "index.cjs",
  "activationEvents": ["onStartupFinished"],
  "permissions": [],
  "contributes": {
    "commands": [
      { "command": "helloAtlas.greet", "title": "Hello Atlas: Greet" }
    ],
    "views": [
      { "id": "hello-atlas.panel", "title": "Hello Atlas", "location": "sidebar" }
    ]
  }
}
```

Implement the contributions in `index.cjs` using the Atlas API provided to `activate`:

```js
exports.activate = ({ atlas }) => {
  atlas.commands.register(
    'helloAtlas.greet',
    'Hello Atlas: Greet',
    async () => 'Hello from Atlas IDE!'
  );

  atlas.views.register(
    { id: 'hello-atlas.panel', title: 'Hello Atlas' },
    () => ({
      type: 'group',
      title: 'Your first extension',
      children: [
        { type: 'text', text: 'This view is rendered by Atlas.' },
        { type: 'button', label: 'Say hello', command: 'helloAtlas.greet' }
      ]
    })
  );
};
```

Atlas renders the supported view model; extensions should not provide arbitrary HTML. Use stable IDs and unregister resources or clean up processes during deactivation.

## Permissions

Declare only permissions the extension needs. The user grants these permissions when enabling it. Manifest requests do not imply consent.

| Permission | Use |
|---|---|
| `workspace.read` | Read project files and directories through the workspace API. |
| `workspace.write` | Write project files through the workspace API. |
| `process` | Start/stop local child processes through the isolated broker. |
| `network` | Send requests using the Atlas network API. |
| `terminal` | Request terminal command execution through Atlas. |
| `secrets` | Use the platform secret store where supported. |
| `ai` | Register AI provider and agent contributions. |

On Linux, extensions with `process` permission need Bubblewrap. The extension host and process broker enforce a workspace/storage sandbox; process and network capabilities have separate permission checks. Review [permissions](permissions.md) and [security](security-api.md) for implementation limits.

## Validate and run locally

Run the CLI from the Atlas IDE repository:

```sh
node extensions/sdk/bin/atlas-ext.mjs validate ./hello-atlas
node extensions/sdk/bin/atlas-ext.mjs build ./hello-atlas
```

With Atlas IDE running, `atlas-ext dev` installs the directory as a local development extension and watches changes:

```sh
ATLAS_IDE_URL=http://127.0.0.1:4173 \
  node extensions/sdk/bin/atlas-ext.mjs dev ./hello-atlas
```

Alternatively, in Atlas open **Extensions → Install → Folder**, select `hello-atlas`, review requested permissions, and enable it. The extension’s diagnostics and logs appear in its details.

## Package it

Create a local `.atlas-ext` archive:

```sh
node extensions/sdk/bin/atlas-ext.mjs package \
  ./hello-atlas ./hello-atlas-1.0.0.atlas-ext
```

Install it using **Extensions → Install → Package**. Package validation checks the manifest and archive paths before extraction. Do not include secrets, credentials, or unrelated project files.

## API and examples

- [Extension API and SDK reference](sdk-reference.md)
- [Manifest format](extension-manifest.md)
- [Lifecycle](lifecycle.md)
- [Contribution points](contribution-points.md)
- [UI API](ui-api.md)
- [Permissions](permissions.md)
- [Local development](local-development.md)
- [Live Server source](https://github.com/pradeepkumar0404/Atlas-IDE/tree/main/Atlas-Extension)

The [Atlas Extensions Marketplace](https://atlas-ide-marketplace.pages.dev/) accepts web listings and extension package uploads. The IDE's local extension manager does not yet browse that catalogue or install packages remotely; users can still install a downloaded `.atlas-ext` package locally.
