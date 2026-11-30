#!/bin/sh
# Use the same Node executable for the CLI and its detached server.
SKILL_DIR="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"

# 构建产物不入库：缺失（chunks/ 目录或任一产物）或源码比产物新时自动构建。
stale=0
[ -d "$SKILL_DIR/assets/app/chunks" ] || stale=1
for src in "$SKILL_DIR"/scripts/*.mts "$SKILL_DIR"/scripts/adapters/*.mts "$SKILL_DIR"/assets/app/*.ts; do
  [ "$stale" -eq 1 ] && break
  [ -e "$src" ] || continue
  case "$src" in
    *.d.ts) out="$SKILL_DIR/assets/app/app.js" ;;   # 声明文件无独立产物，挂到主包
    *.mts)  out="${src%.mts}.mjs" ;;
    *)      out="${src%.ts}.js" ;;
  esac
  [ -f "$out" ] || stale=1
  [ "$stale" -eq 0 ] && [ "$src" -nt "$out" ] && stale=1
done
if [ "$stale" -eq 1 ]; then
  # 运行副本被多会话共享：mkdir 目录锁串行化安装+构建，避免并行 npm ci 互删 node_modules
  lock="$SKILL_DIR/.ask-me/install.lock"
  mkdir -p "$SKILL_DIR/.ask-me"
  waited=0
  until mkdir "$lock" 2>/dev/null; do
    waited=$((waited + 1))
    if [ "$waited" -ge 120 ]; then
      echo "ask-me: 依赖安装等待超时（可能被并行会话占用）" >&2
      exit 1
    fi
    sleep 1
  done
  release_lock() { rmdir "$lock" 2>/dev/null; }
  trap release_lock EXIT INT TERM
  if [ -d "$SKILL_DIR/node_modules" ]; then
    echo "ask-me: 依赖已由并行会话安装，复用现有 node_modules" >&2
  else
    npm --prefix "$SKILL_DIR" ci --no-fund --no-audit >&2 || { echo "ask-me: 依赖安装失败" >&2; exit 1; }
  fi
  echo "ask-me: 产物缺失或过期，自动构建…" >&2
  npm --prefix "$SKILL_DIR" run build >&2 || { echo "ask-me: 自动构建失败" >&2; exit 1; }
  trap - EXIT INT TERM
  release_lock
fi

if command -v mise >/dev/null 2>&1; then
  exec mise exec node@24 -- node "$SKILL_DIR/scripts/ask-me.mjs" "$@"
fi
if command -v nvm >/dev/null 2>&1; then
  nvm exec 24 node "$SKILL_DIR/scripts/ask-me.mjs" "$@"
  exit $?
fi
nvm_script="${NVM_DIR:-$HOME/.nvm}/nvm.sh"
if [ -s "$nvm_script" ]; then
  . "$nvm_script"
  nvm exec 24 node "$SKILL_DIR/scripts/ask-me.mjs" "$@"
  exit $?
fi
exec node "$SKILL_DIR/scripts/ask-me.mjs" "$@"
