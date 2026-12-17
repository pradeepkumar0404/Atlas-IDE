# Atlas IDE production release guide

This guide covers preparing, signing, checking, and publishing Atlas IDE for Windows and Linux from this project. Run commands from the project root: `/home/eren/Music/Atlas IDE`.

## Current release status

The project currently says version `2.0.0`. Build artifacts already present in `dist/` are:

- Windows NSIS installers: x64, arm64, and a combined installer in `dist/windows-installer/`.
- Linux x86_64: AppImage, `.deb`, `.rpm`, and `.pacman` in `dist/linux/`.

The Windows installers were built **unsigned**. They can be installed, but Windows cannot verify the publisher from a trusted code-signing certificate. The output also has not been confirmed by installing and running it on clean Windows 10/11 and Ubuntu/Debian/Fedora machines. Treat the current files as build artifacts, not a fully production-verified release.

The `aur/PKGBUILD` is pinned to the exact 2.0.0 Pacman package and hash. It will only work once that exact file is attached to the GitHub release tagged `v2.0.0`. If you rebuild the package, its checksum will change and the PKGBUILD must be updated.

## 1. Prepare the release

1. Finish and review the code you intend to ship. Make sure the app starts, files can be opened and saved, and the features listed in the release notes work.
2. Choose a version. Use a new version for a public release; for example, change `2.0.0` to `2.0.1` in `package.json` and `package-lock.json` together. Do not reuse a published version or tag.
3. Update `RELEASE_NOTES.md` with user-visible changes and known limitations.
4. Check that you are building the intended source revision and that no credentials, private keys, test projects, or personal workspace files will be distributed.

Install the Arch Linux build dependencies and project packages:

```bash
sudo pacman -Syu --needed base-devel git nodejs npm wine rpm-tools fuse2 libxcrypt-compat
npm ci
```

The Linux packages currently install under `/opt/Atlas IDE/`, add `/usr/bin/atlas-ide`, and register a desktop launcher and icon. The AppImage is portable and does not install the system `atlas-ide` command.

## 2. Sign the Windows installers

For a publicly distributed Windows installer, obtain a trusted Windows code-signing certificate from a certificate provider and export it as a password-protected PFX/P12 file with its private key. A self-signed certificate may be useful for private testing, but Windows users will still see it as untrusted. Signing identifies the publisher and detects tampering; it does not promise that SmartScreen warnings disappear immediately.

Keep the certificate outside this repository. Never commit the PFX or put its password in `package.json`, a script, a screenshot, or a public issue. electron-builder reads the certificate path and password from `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD`. Its [code-signing guide](https://www.electron.build/docs/features/code-signing/) documents these settings and `forceCodeSigning`.

In Fish, substitute the real PFX path, then enter its password at the hidden prompt:

```fish
set -gx WIN_CSC_LINK "$HOME/.local/share/atlas-release/atlas-ide.pfx"
read --silent --prompt-str='PFX password: ' WIN_CSC_KEY_PASSWORD
set -gx WIN_CSC_KEY_PASSWORD "$WIN_CSC_KEY_PASSWORD"
npm run dist:win -- --config.forceCodeSigning=true
set -e WIN_CSC_LINK WIN_CSC_KEY_PASSWORD
```

The build should fail if it cannot sign. Do not publish the resulting files unless the build log confirms signing succeeded and the installers verify as signed. If you do not yet have a trusted certificate, you may build unsigned installers, but label the release unsigned and do not describe it as a trusted signed Windows release.

## 3. Build the release files

Build Linux and Windows separately so the Windows build can require signing:

```bash
npm run dist:linux
# Run this after setting the Windows certificate variables above:
npm run dist:win -- --config.forceCodeSigning=true
```

If you intentionally accept unsigned Windows installers, use `npm run dist:win` and clearly disclose that fact. `npm run dist:all` is a convenience build but does not itself require Windows signing.

Expected output names for version `2.0.0` (the version component changes with each release):

```text
dist/linux/Atlas-IDE-2.0.0-linux-x86_64.AppImage
dist/linux/Atlas-IDE-2.0.0-linux-amd64.deb
dist/linux/Atlas-IDE-2.0.0-linux-x86_64.rpm
dist/linux/Atlas-IDE-2.0.0-linux-x86_64.pacman
dist/windows-installer/Atlas-IDE-2.0.0-win-x64.exe
dist/windows-installer/Atlas-IDE-2.0.0-win-arm64.exe
dist/windows-installer/Atlas-IDE-2.0.0-win.exe
```

The `.exe` installers use an interactive NSIS wizard, allow choosing the install directory, create Desktop and Start Menu shortcuts, and include an uninstaller. Publish the combined installer and the architecture-specific installers if you want to offer explicit downloads.

## 4. Inspect and verify the artifacts

Check that the expected files exist and identify their formats:

```bash
find dist/linux -maxdepth 1 -type f \( -name '*.AppImage' -o -name '*.deb' -o -name '*.rpm' -o -name '*.pacman' \) -printf '%f\n'
find dist/windows-installer -maxdepth 1 -type f -name '*.exe' -printf '%f\n'
file dist/linux/*.AppImage dist/linux/*.deb dist/linux/*.rpm dist/linux/*.pacman dist/windows-installer/*.exe
```

Inspect Linux package contents and metadata:

```bash
APPIMAGE=$(find dist/linux -maxdepth 1 -name '*.AppImage' -print -quit)
chmod +x "$APPIMAGE"
APPIMAGELAUNCHER_DISABLE=1 "$APPIMAGE" --appimage-version
pacman -Qip dist/linux/*.pacman
rpm -qip dist/linux/*.rpm
bsdtar -tf dist/linux/*.deb | head
bsdtar -tf dist/linux/*.pacman | grep -E 'opt/Atlas IDE/atlas-ide|usr/bin/atlas-ide|usr/share/applications/atlas-ide.desktop|usr/share/icons/hicolor'
```

`file` and package metadata checks only confirm package structure; they do not prove the application works on another distribution. Test actual installation and launch on each supported operating system (see the checklist below). Test the AppImage on the oldest Linux distribution you intend to support because Linux system-library compatibility varies.

Verify Windows signatures after building. Install `osslsigncode` if needed, then run:

```bash
osslsigncode verify -in dist/windows-installer/Atlas-IDE-2.0.0-win-x64.exe
osslsigncode verify -in dist/windows-installer/Atlas-IDE-2.0.0-win-arm64.exe
osslsigncode verify -in dist/windows-installer/Atlas-IDE-2.0.0-win.exe
```

On Windows, you can also check each installer in PowerShell:

```powershell
Get-AuthenticodeSignature .\Atlas-IDE-2.0.0-win-x64.exe | Format-List Status,SignerCertificate
```

The signature status should be `Valid` and show the expected publisher. Use filenames for your actual version.

Generate SHA-256 checksums from the final files you plan to publish:

```bash
sha256sum \
  dist/linux/Atlas-IDE-2.0.0-linux-x86_64.AppImage \
  dist/linux/Atlas-IDE-2.0.0-linux-amd64.deb \
  dist/linux/Atlas-IDE-2.0.0-linux-x86_64.rpm \
  dist/linux/Atlas-IDE-2.0.0-linux-x86_64.pacman \
  dist/windows-installer/Atlas-IDE-2.0.0-win-x64.exe \
  dist/windows-installer/Atlas-IDE-2.0.0-win-arm64.exe \
  dist/windows-installer/Atlas-IDE-2.0.0-win.exe > dist/SHA256SUMS
cat dist/SHA256SUMS
```

Keep `SHA256SUMS` with the release. If you rebuild or modify any artifact, regenerate the checksums and retest it.

## 5. Install and smoke-test on real target systems

Before announcing a production release, test at least:

- **Windows 10/11 x64:** install to the default directory and a chosen directory; verify Start Menu/Desktop shortcuts, launch, open/save a project, terminal, and uninstall. Confirm user settings remain if that is intended.
- **Windows ARM64:** install and launch on an ARM64 Windows device or a suitable VM. Building an ARM64 installer on Linux does not prove it runs correctly on ARM64 Windows.
- **Ubuntu/Debian x86_64:** install the `.deb` with `sudo apt install ./Atlas-IDE-<version>-linux-amd64.deb`; launch from the menu and with `atlas-ide`; remove it with `sudo apt remove atlas-ide`.
- **Fedora/RHEL-compatible x86_64:** install the `.rpm` with `sudo dnf install ./Atlas-IDE-<version>-linux-x86_64.rpm`; launch it, then remove it with `sudo dnf remove atlas-ide`.
- **Arch x86_64:** install the `.pacman` using `sudo pacman -U ./Atlas-IDE-<version>-linux-x86_64.pacman`; check the launcher and `atlas-ide`, then remove with `sudo pacman -R atlas-ide`.
- **AppImage:** run it as a normal user on a clean supported Linux system, test launch and core workflows, and confirm no build-machine-only dependency is required.

Check that the app icon and menu entry appear, no shell window unexpectedly appears, and uninstall does not delete user projects. Record any known limitation in the release notes. Do not claim a platform was tested unless you actually tested it.

## 6. Publish a GitHub release

The configured source repository is `https://github.com/pradeepkumar0404/Atlas-IDE`. You need permission to create releases there. Create a release only after the version, source commit, artifacts, signatures, checksums, and release notes are final.

You can use GitHub's website: open the repository, select **Releases → Draft a new release**, create a tag `v<version>` at the tested commit, attach the Linux packages, Windows installers, and `SHA256SUMS`, then publish. The tag must match the version in `package.json` and artifact filenames. GitHub's [release documentation](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository) explains draft releases and attached assets.

Alternatively, with GitHub CLI installed and authenticated (`gh auth login`), explicitly list the assets (adjust the version):

```bash
gh release create v2.0.0 \
  dist/linux/Atlas-IDE-2.0.0-linux-x86_64.AppImage \
  dist/linux/Atlas-IDE-2.0.0-linux-amd64.deb \
  dist/linux/Atlas-IDE-2.0.0-linux-x86_64.rpm \
  dist/linux/Atlas-IDE-2.0.0-linux-x86_64.pacman \
  dist/windows-installer/Atlas-IDE-2.0.0-win-x64.exe \
  dist/windows-installer/Atlas-IDE-2.0.0-win-arm64.exe \
  dist/windows-installer/Atlas-IDE-2.0.0-win.exe \
  dist/SHA256SUMS \
  --title "Atlas IDE 2.0.0" \
  --notes-file RELEASE_NOTES.md
```

Do not upload `builder-debug.yml`, unpacked build directories, or `.blockmap`/`latest.yml` updater metadata unless a future, configured auto-update system explicitly requires them.

## 7. Publish the Arch AUR package (optional)

The AUR package is separate from the GitHub release. First publish the GitHub release with the exact `.pacman` filename and version used in `aur/PKGBUILD`. For version `2.0.0`, the file is `Atlas-IDE-2.0.0-linux-x86_64.pacman`. The current recipe has a fixed SHA-256; if your package differs, calculate the published file's hash and update `sha256sums` in `aur/PKGBUILD` before submitting. Never put a guessed checksum in the recipe.

Test the recipe after its source release is available:

```bash
cd aur
makepkg --verifysource
makepkg -si
```

To submit or update it, create an AUR account and add your SSH public key in its account settings. For a first submission, check that `atlas-ide-bin` is available, clone the AUR package repository, copy in `PKGBUILD`, generate `.SRCINFO`, then commit and push:

```bash
git clone ssh://aur@aur.archlinux.org/atlas-ide-bin.git
cd atlas-ide-bin
cp "/home/eren/Music/Atlas IDE/aur/PKGBUILD" .
makepkg --printsrcinfo > .SRCINFO
git add PKGBUILD .SRCINFO
git commit -m 'Initial release: atlas-ide-bin 2.0.0'
git push
```

The generated `.SRCINFO` must be committed alongside `PKGBUILD` and regenerated whenever package metadata changes.

For later versions, update `pkgver`, verify the release artifact hash, regenerate `.SRCINFO`, and push the changes. Read the [Arch Linux AUR submission guidelines](https://wiki.archlinux.org/title/AUR_submission_guidelines) before publishing; AUR recipes are community-maintained build instructions and users should inspect them.

## Production release checklist

- [ ] Version and lockfile agree; release tag and filenames use that version.
- [ ] Intended source revision reviewed; release notes updated.
- [ ] Windows x64 and ARM64 installers built; signatures verify as `Valid` for a signed release.
- [ ] AppImage, DEB, RPM, and Pacman packages built and structurally inspected.
- [ ] Install, launch, core workflows, shortcuts, and uninstall checked on actual target systems.
- [ ] SHA-256 checksums generated from the final release files.
- [ ] GitHub release published with only user-facing files and clear known limitations.
- [ ] AUR recipe points to the published Pacman asset and its verified checksum (if publishing to AUR).

Until the Windows installers are signed with a trusted certificate and platform smoke tests are completed, describe this as a **pre-release/unsigned build**, not a fully production-ready release.

## Reference links

- [electron-builder code signing](https://www.electron.build/docs/features/code-signing/)
- [electron-builder Windows configuration](https://www.electron.build/docs/win/)
- [electron-builder Linux targets](https://www.electron.build/docs/targets/)
- [GitHub release management](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)
- [Arch Linux AUR submission guidelines](https://wiki.archlinux.org/title/AUR_submission_guidelines)
