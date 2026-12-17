#!/bin/sh
set -eu
app_bin='/opt/Atlas IDE/atlas-ide'
command_path='/usr/bin/atlas-ide'
if [ ! -x "$app_bin" ]; then
  echo "Atlas IDE executable not found at: $app_bin" >&2
  exit 1
fi
if [ -e "$command_path" ] && [ ! -L "$command_path" ]; then
  echo "$command_path exists and is not a symlink; refusing to replace it." >&2
  exit 1
fi
if [ -L "$command_path" ] && [ "$(readlink "$command_path")" != "$app_bin" ]; then
  echo "$command_path is a symlink owned by another target; refusing to replace it." >&2
  exit 1
fi
ln -sfn "$app_bin" "$command_path"
