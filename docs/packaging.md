# Desktop packaging

Atlas IDE uses electron-builder for desktop releases.

## Build targets

- `npm run dist:linux` builds x86_64 AppImage, DEB, RPM, and Pacman packages in `dist/linux/`.
- `npm run dist:win` builds x64 and arm64 NSIS installers in `dist/windows-installer/`.
- `npm run dist:all` builds Linux packages first, then Windows installers.

The Windows installer uses an interactive NSIS wizard, allows choosing the install directory, creates Start Menu and Desktop shortcuts, and registers an uninstaller. Linux packages use the PNG icon set in `build/icons/`, create an `atlas-ide.desktop` launcher, and install the `atlas-ide` command at `/usr/bin/atlas-ide`. AppImage stays portable and does not install a system command.

## Arch Linux build dependencies

Install the toolchain and platform helpers:

```bash
sudo pacman -Syu --needed base-devel git nodejs npm wine rpm-tools fuse2 libxcrypt-compat
```

`libxcrypt-compat` supplies `libcrypt.so.1` required by electron-builder's bundled FPM on current Arch. `rpm-tools` supplies RPM build tools. `wine` is needed for Windows resource editing during cross-builds, and `fuse2` allows testing AppImage on the build machine.

From the Atlas IDE project directory:

```bash
npm ci
npm run dist:linux
npm run dist:win
# or build both platforms:
npm run dist:all
```

## Verify the artifacts

```bash
find dist/linux -maxdepth 1 -type f -printf '%f\n'
find dist/windows-installer -maxdepth 1 -type f -printf '%f\n'
file dist/linux/*.AppImage dist/linux/*.deb dist/linux/*.rpm dist/linux/*.pacman
chmod +x dist/linux/*.AppImage
APPIMAGELAUNCHER_DISABLE=1 ./dist/linux/*.AppImage --appimage-version
bsdtar -tf dist/linux/*.deb
bsdtar -xOf dist/linux/*.deb control.tar.xz | bsdtar -tf -
bsdtar -xOf dist/linux/*.deb data.tar.xz | bsdtar -tf -
rpm -qip dist/linux/*.rpm
pacman -Qip dist/linux/*.pacman
bsdtar -tf dist/linux/*.pacman | grep -E 'opt/Atlas IDE/atlas-ide|usr/bin/atlas-ide|usr/share/applications/atlas-ide.desktop|usr/share/icons/hicolor'
```

The DEB, RPM, and Pacman packages install the executable under `/opt/Atlas IDE/` and use install/remove hooks to maintain `/usr/bin/atlas-ide`. They include the generated desktop entry and hicolor icons.

## AUR binary package

`aur/PKGBUILD` repackages the x86_64 Pacman release asset for `atlas-ide-bin` and pins the SHA-256 of version 2.0.0. Upload the exact Pacman artifact to a GitHub release matching the tag and filename in the PKGBUILD before publishing the recipe to AUR. Then install locally with:

```bash
cd aur
makepkg -si
```

The AUR package cannot be installed until that release asset exists. For later versions, update `pkgver`, download the exact release artifact, and update `sha256sums` to its verified hash.
