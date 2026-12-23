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

    # 构建产物不入库：scripts/*.mjs、renderer-*.html 缺失或源码更新时自动构建。
    need_build=0
    need_vite=0
    for src in "$SKILL_DIR"/scripts/*.mts "$SKILL_DIR"/renderer/scripts/*.mts; do
      [ "$need_build" -eq 1 ] && break
      [ -e "$src" ] || continue
      out="${src%.mts}.mjs"
      [ -f "$out" ] || need_build=1
      [ "$need_build" -eq 0 ] && [ "$src" -nt "$out" ] && need_build=1
    done
    for style in tiles paper reader sketch terminal; do
      out="$SKILL_DIR/assets/renderer-$style.html"
      if [ ! -f "$out" ] || [ -n "$(find "$SKILL_DIR/renderer/src" "$SKILL_DIR/renderer/index.html" "$SKILL_DIR/renderer/vite.config.ts" "$SKILL_DIR/renderer/vite.lib.config.ts" -type f -newer "$out" -print -quit 2>/dev/null)" ]; then
        need_vite=1
        break
      fi
    done
    [ -f "$SKILL_DIR/renderer/dist/lib-echarts.js" ] || need_vite=1
    if [ "$need_build" -eq 1 ] || [ "$need_vite" -eq 1 ]; then
      if [ ! -x "$SKILL_DIR/renderer/node_modules/.bin/tsc" ] || [ ! -d "$SKILL_DIR/renderer/node_modules/katex" ]; then
        echo "show-me: 缺 renderer 依赖，自动安装…" >&2
        pm=""
        for p in pnpm yarn npm; do
          if command -v "$p" >/dev/null 2>&1; then pm="$p"; break; fi
        done
        [ -n "$pm" ] || { echo "show-me: 未找到 pnpm / yarn / npm，无法自动构建" >&2; exit 1; }
        (cd "$SKILL_DIR/renderer" && "$pm" install) >&2 || { echo "show-me: 依赖安装失败" >&2; exit 1; }
      fi
      TSC="$SKILL_DIR/renderer/node_modules/.bin/tsc"
      if [ "$need_build" -eq 1 ]; then
        echo "show-me: 产物缺失或过期，自动编译…" >&2
        "$TSC" -p "$SKILL_DIR/tsconfig.scripts.json" >&2 || { echo "show-me: 自动构建失败" >&2; exit 1; }
        "$TSC" -p "$SKILL_DIR/renderer/tsconfig.scripts.json" >&2 || { echo "show-me: 自动构建失败" >&2; exit 1; }
      fi
      if [ "$need_vite" -eq 1 ]; then
        echo "show-me: 渲染页模板缺失或过期，自动 vite 构建（分钟级）…" >&2
        (cd "$SKILL_DIR/renderer" && PATH="$PWD/node_modules/.bin:$PATH" node scripts/build.mjs) >&2 || { echo "show-me: 渲染页自动构建失败" >&2; exit 1; }
      fi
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
