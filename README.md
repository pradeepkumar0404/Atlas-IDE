<p align="center">
  <img src="public/logo/logo.png" width="96" alt="Atlas IDE logo">
</p>

<h1 align="center">Atlas IDE</h1>

<p align="center"><strong>Code, notes, and local web previews in one desktop workspace.</strong></p>

<p align="center">
  <a href="https://atlas-ide.pages.dev/">Website</a> ·
  <a href="https://atlas-ide-marketplace.pages.dev/">Extension marketplace</a> ·
  <a href="https://github.com/pradeepkumar0404/Atlas-IDE/releases/latest">Downloads</a> ·
  <a href="docs/extensions/creating-an-extension.md">Create an extension</a>
</p>

Atlas IDE brings project files, a code editor, an integrated terminal, Markdown notes, source control, and local web preview together. Open a workspace, move between code and notes, and keep build output and previews nearby.

![Atlas IDE editor with a project navigator, code editor, integrated terminal, and inspector](WebSite/images/atlas-editor.png)

## What you can do

- **Edit projects:** browse folders, open multiple files, search within a project, use language-aware editor tools, and inspect symbols.
- **Build and run:** use the integrated terminal and project build/run actions. Available commands depend on the project files and installed toolchains.
- **Write linked Markdown notes:** use note links, backlinks, search, rendered Markdown, and a graph view to connect related material.
- **Preview web projects:** open supported HTML and PHP workspaces in a preview tab with the local Live Server extension.
- **Use source control:** inspect repository state and work with common Git operations from the IDE.
- **Extend Atlas:** install local `.atlas-ext` packages or extension folders, and develop with the Atlas Extension SDK and CLI.

### Markdown notes and knowledge graph

Write project documentation or study notes in Markdown. Link related files with note links, then use backlinks and graph view to navigate those connections.

<p align="center">
  <img src="WebSite/images/markdown-notes.png" width="49%" alt="Rendered Markdown note open in Atlas IDE">
  <img src="WebSite/images/note-graph.png" width="49%" alt="Graph view connecting linked notes">
</p>

### Local web preview

Open an HTML file and use Live Preview to display the local site in an editor tab. Preview processes only projects you choose to run; review project code before starting a server.

![A website rendered inside an Atlas IDE editor tab](WebSite/images/live-preview.png)

## Download Atlas IDE 2.0.0

Choose a package for your operating system. The current Linux packages are for **x86_64**. A Linux ARM build is not available in this release.

| Platform | Package | Download |
| --- | --- | --- |
| Windows 10/11 x64 | NSIS setup installer | [Download `.exe`](https://github.com/pradeepkumar0404/Atlas-IDE/releases/download/v2.0.0/Atlas-IDE-2.0.0-win-x64.exe) |
| Windows ARM64 | Setup installer | [Download `.exe`](https://github.com/pradeepkumar0404/Atlas-IDE/releases/download/v2.0.0/Atlas-IDE-2.0.0-win-arm64.exe) |
| Ubuntu / Debian | `.deb` | [Download](https://github.com/pradeepkumar0404/Atlas-IDE/releases/download/v2.0.0/Atlas-IDE-2.0.0-linux-amd64.deb) |
| Fedora / RHEL | `.rpm` | [Download](https://github.com/pradeepkumar0404/Atlas-IDE/releases/download/v2.0.0/Atlas-IDE-2.0.0-linux-x86_64.rpm) |
| Arch Linux | `.pacman` | [Download](https://github.com/pradeepkumar0404/Atlas-IDE/releases/download/v2.0.0/Atlas-IDE-2.0.0-linux-x86_64.pacman) |
| Most Linux distributions | AppImage | [Download](https://github.com/pradeepkumar0404/Atlas-IDE/releases/download/v2.0.0/Atlas-IDE-2.0.0-linux-x86_64.AppImage) |

Arch users can install from the AUR with `paru -S atlas-ide` once the AUR package is published. Until then, use the direct `.pacman` download above.

See the [release page](https://github.com/pradeepkumar0404/Atlas-IDE/releases/tag/v2.0.0) for release notes and checksums. Windows installers in v2.0.0 are unsigned, so Windows may show a SmartScreen warning.

## Extensions

Atlas extensions are local packages described by `atlas-extension.json`. They run in a separate process and use Atlas APIs to contribute supported commands and views. Users review requested permissions when enabling an extension.

- [Read the extension creation tutorial](docs/extensions/creating-an-extension.md)
- [Review the extension API and its implementation status](docs/extensions/README.md)
- [Browse extension development documentation](docs/extensions/)
- [Visit the Atlas Extensions Marketplace](https://atlas-ide-marketplace.pages.dev/)

Example extension code is in [`Atlas-Extension/`](Atlas-Extension/) and [`extensions/examples/`](extensions/examples/).

## Run from source

Requirements: Node.js 22.12 or newer and npm. Some extension process features on Linux also require Bubblewrap.

```bash
npm ci
npm run desktop
```

To run the local web interface without packaging Electron:

```bash
npm start
```

Then open <http://127.0.0.1:4173>.

## Build installers

```bash
npm run dist:linux
npm run dist:win
```

Linux builds produce x86_64 packages. Windows installers can be built for x64 and ARM64; Windows cross-builds from Linux require Wine. Read the [production release guide](docs/PRODUCTION_RELEASE_GUIDE.md) for signing, checksums, packaging, and publishing details.

## Project status

Atlas IDE is actively developed. Language intelligence and build/run actions depend on the language servers, compilers, interpreters, and project configuration available on the user’s machine. Extension contributions are documented individually; some planned API areas are not yet connected to runtime behavior.
