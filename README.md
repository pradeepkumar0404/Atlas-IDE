# Atlas IDE

Atlas IDE is a desktop workspace for editing projects, navigating files, searching code, using an integrated terminal, managing source control, and running supported project toolchains.

## Download and install

Get the latest release from [GitHub Releases](https://github.com/pradeepkumar0404/Atlas-IDE/releases/latest).

- **Windows 10/11, x64:** download `Atlas-IDE-2.0.0-win.exe` (or the x64/ARM64 installer for your device), run it, and follow the setup prompts.
- **Arch Linux and other Linux distributions, x86_64:** download the AppImage for a portable install, or choose the `.deb`, `.rpm`, or `.pacman` package for your distribution. These packages install the `atlas-ide` command and application menu launcher.

The application package includes its desktop runtime. Project compilers and interpreters remain system tools and can be configured in Atlas IDE settings.

## Build from source

Requirements: Node.js 22.12+ and npm.

```bash
npm ci
npm run desktop
```

To build an x64 Linux AppImage:

```bash
npm run package:linux
```

Windows NSIS installers and Linux AppImage, DEB, RPM, and Pacman packages are built with `npm run dist:win` and `npm run dist:linux`. See [the production release guide](docs/PRODUCTION_RELEASE_GUIDE.md) for signing, checksums, testing, GitHub Releases, and AUR publishing.

To run the browser interface, use `npm start` and visit `http://127.0.0.1:4173`.

## Current capabilities

Atlas IDE includes project navigation, file editing, search, syntax coloring, completion and language intelligence integrations, an integrated terminal, output and run actions, source control tools, toolchain discovery, and settings. Language features and run actions depend on the supported language tools available to the application and selected project. Atlas IDE also includes a local extension platform with a developer SDK, extension manager, and contribution APIs.
