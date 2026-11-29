#!/bin/sh
# Use the same Node executable for the CLI and its detached server.
if command -v mise >/dev/null 2>&1; then
  exec mise exec node@24 -- node "$(dirname "$0")/ask-me.mjs" "$@"
fi
if command -v nvm >/dev/null 2>&1; then
  nvm exec 24 node "$(dirname "$0")/ask-me.mjs" "$@"
  exit $?
fi
nvm_script="${NVM_DIR:-$HOME/.nvm}/nvm.sh"
if [ -s "$nvm_script" ]; then
  . "$nvm_script"
  nvm exec 24 node "$(dirname "$0")/ask-me.mjs" "$@"
  exit $?
fi
exec node "$(dirname "$0")/ask-me.mjs" "$@"
