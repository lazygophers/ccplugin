# skein assets/nextjs 双锁文件：package-lock.json 是死副本但必须同步维护

`plugins/tools/skein/assets/nextjs/package-lock.json` 是死副本（活的锁文件是
`pnpm-lock.yaml`，见 `plugins/tools/skein/scripts/tests/test_serve_frontend_build.py:41`
「本仓前端用 pnpm lockfile」），被跟踪且保留，不删。

依赖升级清告警的固定动作：

1. `package.json` 顶版本 → `pnpm update`（不用 `pnpm install`）
2. `npm update <pkg>` 同步重生成 `package-lock.json`（只动锁文件，不碰 pnpm
   装的 node_modules）。不用 `npm install`
3. `pnpm audit` 与 `npm audit` 双跑。本机 npm 配的 npmmirror 镜像不支持 audit
   endpoint（404 NOT_IMPLEMENTED），`npm audit` 必须加
   `--registry=https://registry.npmjs.org`
4. 判定标准是「本单不得新增漏洞」，不是双 0：既有告警非 0 时，先锁文件比对
   证明非本单引入，经主对话拍板记录后放行；high 及以上顺手用 overrides 定点
   修复。先例：Dependabot #23 零新增漏洞，master 既有告警放行，
   systeminformation 用 overrides 清 high
5. 本检出 pytest 不可用（缺 `lib` 本地包、`.venv` 空、`uv sync` 被沙箱挡），
   skein 前端验证用等效替代 `pnpm run build` EXIT=0；不重试装 pytest
