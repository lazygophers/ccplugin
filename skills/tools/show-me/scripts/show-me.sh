#!/bin/sh
# show-me 工具链入口：Node 选路 mise exec node@24 > nvm exec 24 > PATH node；
# `pm` 子命令按 pnpm > yarn > npm 打印包管理器。用法：
#   sh scripts/show-me.sh show-me.mjs render <content.json>
#   sh scripts/show-me.sh self-test.mjs
#   sh scripts/show-me.sh pm
case "$1" in
  pm)
    for p in pnpm yarn npm; do
      if command -v "$p" >/dev/null 2>&1; then echo "$p"; exit 0; fi
    done
    echo "show-me: 未找到 pnpm / yarn / npm" >&2
    exit 1
    ;;
  *)
    script="$1"
    shift
    if command -v mise >/dev/null 2>&1; then
      exec mise exec node@24 -- node "$(dirname "$0")/$script" "$@"
    fi
    if command -v nvm >/dev/null 2>&1; then
      nvm exec 24 node "$(dirname "$0")/$script" "$@"
      exit $?
    fi
    nvm_script="${NVM_DIR:-$HOME/.nvm}/nvm.sh"
    if [ -s "$nvm_script" ]; then
      . "$nvm_script"
      nvm exec 24 node "$(dirname "$0")/$script" "$@"
      exit $?
    fi
    exec node "$(dirname "$0")/$script" "$@"
    ;;
esac
