# Atlas IDE

Atlas IDE is a desktop workspace for editing projects, navigating files, searching code, using an integrated terminal, managing source control, and running supported project toolchains.

## Download and install

Get the latest release from [GitHub Releases](https://github.com/pradeepkumar0404/Atlas-IDE/releases/latest).

- **Windows 10/11, x64:** download `Atlas-IDE-Setup-0.1.0.exe`, run it, and follow the setup prompts.
- **Arch Linux and other Linux distributions, x86_64:** download `Atlas-IDE-0.1.0-linux-x86_64.tar.gz`, extract it, open the extracted `Atlas-IDE` folder in a terminal, then run `chmod +x install.sh && ./install.sh`. The installer adds Atlas IDE to your user application menu. AppImage support and FUSE compatibility may be required by your distribution.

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

A Windows NSIS installer is built on Windows with `npm run package:windows`. From Linux, `npm run package:windows:portable` creates a portable Windows archive. The GitHub Actions workflow in `.github/workflows/build-installers.yml` builds Linux and Windows artifacts on native runners.

To run the browser interface, use `npm start` and visit `http://127.0.0.1:4173`.

## Current capabilities

Atlas IDE includes project navigation, file editing, search, syntax coloring, completion and language intelligence integrations, an integrated terminal, output and run actions, source control tools, toolchain discovery, and settings. Language features and run actions depend on the supported language tools available to the application and selected project. Extension management is not available in this release.
