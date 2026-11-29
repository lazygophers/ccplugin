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
    SKILL_DIR="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"

    # 构建产物不入库：任一产物缺失或源码比产物新时自动编译。
    need_build=0
    for src in "$SKILL_DIR"/scripts/*.mts "$SKILL_DIR"/renderer/scripts/*.mts; do
      [ "$need_build" -eq 1 ] && break
      [ -e "$src" ] || continue
      out="${src%.mts}.mjs"
      [ -f "$out" ] || need_build=1
      [ "$need_build" -eq 0 ] && [ "$src" -nt "$out" ] && need_build=1
    done
    if [ "$need_build" -eq 1 ]; then
      TSC="$SKILL_DIR/renderer/node_modules/.bin/tsc"
      if [ ! -x "$TSC" ]; then
        echo "show-me: 缺 renderer 依赖，自动安装…" >&2
        pm=""
        for p in pnpm yarn npm; do
          if command -v "$p" >/dev/null 2>&1; then pm="$p"; break; fi
        done
        [ -n "$pm" ] || { echo "show-me: 未找到 pnpm / yarn / npm，无法自动构建" >&2; exit 1; }
        (cd "$SKILL_DIR/renderer" && "$pm" install) >&2 || { echo "show-me: 依赖安装失败" >&2; exit 1; }
      fi
      echo "show-me: 产物缺失或过期，自动编译…" >&2
      "$TSC" -p "$SKILL_DIR/tsconfig.scripts.json" >&2 || { echo "show-me: 自动构建失败" >&2; exit 1; }
      "$TSC" -p "$SKILL_DIR/renderer/tsconfig.scripts.json" >&2 || { echo "show-me: 自动构建失败" >&2; exit 1; }
    fi

    if command -v mise >/dev/null 2>&1; then
      exec mise exec node@24 -- node "$SKILL_DIR/scripts/$script" "$@"
    fi
    if command -v nvm >/dev/null 2>&1; then
      nvm exec 24 node "$SKILL_DIR/scripts/$script" "$@"
      exit $?
    fi
    nvm_script="${NVM_DIR:-$HOME/.nvm}/nvm.sh"
    if [ -s "$nvm_script" ]; then
      . "$nvm_script"
      nvm exec 24 node "$SKILL_DIR/scripts/$script" "$@"
      exit $?
    fi
    exec node "$SKILL_DIR/scripts/$script" "$@"
    ;;
esac
