#!/bin/sh
set -eu
command_path='/usr/bin/atlas-ide'
if [ -L "$command_path" ] && [ "$(readlink "$command_path")" = '/opt/Atlas IDE/atlas-ide' ]; then
  rm -f "$command_path"
fi
