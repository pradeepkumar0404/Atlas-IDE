# Atlas Live Server

Atlas Live Server starts a localhost HTTP server for the currently opened workspace file.

- HTML, CSS, JavaScript, and other static files use Python's standard-library HTTP server.
- When the active file is `.php`, Auto mode uses PHP's built-in development server.
- The **Live Preview** action is shown for HTML and PHP files. Starting it opens the selected page in an embedded Atlas editor tab, not an external browser.
- Configure the port and server mode from **Atlas Extensions → Installed → Atlas Live Server → Settings**.
- Start and stop commands appear in the extension's toolbar action and sidebar view.
- It requests `workspace.read`, `process`, and `network` permissions. Review these before enabling it.

## Requirements

- Atlas IDE Extension API 1.x.
- Python 3 for static previews.
- PHP CLI on `PATH` for PHP previews.
- Linux with Bubblewrap, because the current Atlas extension process broker uses Bubblewrap isolation.

The process broker serves the selected workspace read-only. PHP files execute as local project code when PHP preview is started; only start that mode for source you trust.

## Install locally

Use **Atlas Extensions → Install → Folder…**, select this directory, then review and grant the requested permissions before enabling it.

## Package

From the Atlas IDE project root:

```sh
node --input-type=module -e "import {packExtension} from './extensions/package.mjs'; console.log(await packExtension('./Atlas-Extension','./Atlas-Extension/Atlas-Live-Server.atlas-ext'))"
```

The resulting `.atlas-ext` file is the package to upload. Do not upload a local test workspace or credentials with it.

Atlas IDE recognizes the preview URL returned by this command and opens it in its local, sandboxed preview tab. The extension remains responsible for starting and stopping the local server.
