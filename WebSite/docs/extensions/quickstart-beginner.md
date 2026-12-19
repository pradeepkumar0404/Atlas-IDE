# Your first Atlas extension: a beginner's guide

This guide creates a small extension that adds a command and a sidebar panel. You do not need to publish it or set up a marketplace account.

## What you will make

When enabled, **Hello Atlas** adds a sidebar view with a button. Clicking the button runs an extension command and shows a greeting.

## 1. Create the extension folder

Open a terminal in the Atlas IDE project directory and run:

```sh
node extensions/sdk/bin/atlas-ext.mjs create hello-atlas --template basic
```

This creates a new `hello-atlas/` folder. The basic template includes:

```text
hello-atlas/
├── atlas-extension.json   # extension identity, permissions, and contributions
├── index.cjs              # code Atlas loads when the extension activates
└── README.md              # notes for you and other developers
```

Keep the manifest and entry point together in the extension folder. The manifest's `entryPoint` must name the JavaScript file you provide.

## 2. Add a command and a sidebar panel

Open `atlas-extension.json`. Give the extension your own unique ID and publisher name. Add the command and view contributions shown here:

```json
{
  "manifestVersion": 1,
  "apiVersion": "1.0.0",
  "minimumAtlasVersion": "2.0.0",
  "id": "yourname.hello-atlas",
  "name": "Hello Atlas",
  "publisher": "Your Name",
  "version": "1.0.0",
  "description": "A first Atlas IDE extension.",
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

Now put the implementation in `index.cjs`:

```js
exports.activate = ({ atlas }) => {
  atlas.commands.register(
    'helloAtlas.greet',
    'Hello Atlas: Greet',
    async () => 'Hello from my first Atlas extension!'
  );

  atlas.views.register(
    { id: 'hello-atlas.panel', title: 'Hello Atlas' },
    () => ({
      type: 'group',
      title: 'My first extension',
      children: [
        { type: 'text', text: 'The extension is running.' },
        { type: 'button', label: 'Say hello', command: 'helloAtlas.greet' }
      ]
    })
  );
};
```

The `atlas` object is the public extension API passed to your activation function. Register contributions there; do not import Atlas IDE internal modules.

## 3. Validate and install it locally

Validate the manifest and entry point:

```sh
node extensions/sdk/bin/atlas-ext.mjs validate ./hello-atlas
```

In Atlas IDE, open **Extensions → Install → Folder**, select `hello-atlas`, review its permissions, and enable it. Open the contributed **Hello Atlas** sidebar panel and click **Say hello**.

To make changes while developing, run this with Atlas IDE open:

```sh
ATLAS_IDE_URL=http://127.0.0.1:4173 \
  node extensions/sdk/bin/atlas-ext.mjs dev ./hello-atlas
```

The development command validates and installs the folder, then watches for changes and reinstalls it. Set `ATLAS_IDE_URL` to your IDE's local API address if it differs.

## 4. Package it when you are ready

Create an installable `.atlas-ext` package:

```sh
node extensions/sdk/bin/atlas-ext.mjs package \
  ./hello-atlas ./hello-atlas-1.0.0.atlas-ext
```

In Atlas IDE, use **Extensions → Install → Package** to install that file. A package can be shared locally. Publishing it to the Atlas Extensions Marketplace is a separate step.

## Common terms

- **Manifest**: `atlas-extension.json`, which describes the extension and what it contributes.
- **Entry point**: the JavaScript file named by `entryPoint`; Atlas loads it when the extension activates.
- **Contribution**: an item registered through the extension API, such as a command or panel.
- **Permission**: access an extension must explicitly request. This example needs none.
- **Package**: the `.atlas-ext` file made by the CLI for installation or sharing.

Next: [CLI commands](extension-cli.md), [manifest reference](extension-manifest.md), or [more working examples](examples/README.md).
