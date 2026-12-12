#!/usr/bin/env sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
APPIMAGE=$(find "$ROOT/dist/linux" -maxdepth 1 -type f -name 'Atlas-IDE-*-linux-*.AppImage' -print -quit 2>/dev/null || true)
if [ -z "$APPIMAGE" ]; then
  printf '%s\n' "Atlas IDE AppImage not found." "Build it first with: npm run package:linux"
  exit 1
fi
APP_DIR="${HOME:?HOME is not set}/Applications"
APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICON_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/512x512/apps"
mkdir -p "$APP_DIR" "$APPS_DIR" "$ICON_DIR"
INSTALLED_APP="$APP_DIR/Atlas IDE.AppImage"
cp "$APPIMAGE" "$INSTALLED_APP"
chmod +x "$INSTALLED_APP"
cp "$ROOT/public/logo/logo.png" "$ICON_DIR/atlas-ide.png"
cat > "$APPS_DIR/atlas-ide.desktop" <<DESKTOP
[Desktop Entry]
Name=Atlas IDE
Comment=Desktop development environment
Exec="$INSTALLED_APP" %U
Terminal=false
Type=Application
Categories=Development;IDE;
StartupWMClass=atlas-ide
Icon=atlas-ide
DESKTOP
chmod 644 "$APPS_DIR/atlas-ide.desktop"
printf 'Installed Atlas IDE to %s\nLauncher: %s\n' "$INSTALLED_APP" "$APPS_DIR/atlas-ide.desktop"
