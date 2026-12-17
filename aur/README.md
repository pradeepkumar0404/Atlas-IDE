# atlas-ide-bin AUR package

This PKGBUILD repackages the x86_64 Pacman artifact produced by `npm run dist:linux`.

The PKGBUILD pins the SHA-256 of the version 2.0.0 Pacman artifact. Publish the exact file named by `_pkgfile` as a GitHub Release asset at the configured tag URL before submitting the recipe to AUR. The package contains the `atlas-ide` desktop entry, hicolor icons, and `/usr/bin/atlas-ide` launcher.

Build locally with `makepkg -si`. For a new release, update `pkgver` and `pkgrel`, calculate the checksum of that release's exact `.pacman` artifact, update `sha256sums`, then verify with `makepkg -si`.
