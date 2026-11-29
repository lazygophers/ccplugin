# 开发：TS 源码与编译产物

- **改代码只改 `scripts/**/*.mts` 和 `assets/app/*.ts`**。同名 `.mjs` / `.js` 是 tsc 编译产物，一起进仓库（`~/.agents` 的安装副本直接跑编译产物，不带构建步骤）；手改编译产物会在下次编译时被覆盖。
- CLI 推荐通过 `sh <ASK_ME_SKILL_DIR>/scripts/ask-me.sh` 启动，依次选择 mise Node 24、nvm Node 24、PATH 中的 Node；旧的 `node scripts/ask-me.mjs` 入口仍可用。
- CLI 缺少渲染依赖时按 PATH 探测包管理器，优先 pnpm，其次 yarn，最后 npm，并在 stderr 输出安装命令；页面仍可降级运行。首次安装分别运行 `pnpm --dir <ASK_ME_SKILL_DIR> install`、`yarn --cwd <ASK_ME_SKILL_DIR> install` 或 `npm --prefix <ASK_ME_SKILL_DIR> install`。构建分别运行 `pnpm --dir <ASK_ME_SKILL_DIR> run build`、`yarn --cwd <ASK_ME_SKILL_DIR> build` 或 `npm --prefix <ASK_ME_SKILL_DIR> run build`；构建同时执行 strict 类型检查。
- 运行时要求 Node ≥ 18（`fetch` / `AbortSignal.timeout`）；package.json 的 `engines` 已声明。
- 浏览器资产 `assets/app/*.ts`（app / conditions / view-state）由 `assets/tsconfig.json` 编译成同目录同名 `.js`，`index.html` 与 http-server 的 `/app.js` 等路径不变；Node 侧（answers、test-answers）直接 import 同一批编译产物。`npm --prefix <ASK_ME_SKILL_DIR> test` 先跑 `tsc` 再跑 `tsc -p assets/tsconfig.json`，两侧都是 strict（`noImplicitAny`）检查。
- 验队列清单等「多条目」UI 时用占位表单凑数：`create` 一张只有一题的占位表单让队列有两行，即可实测列表渲染（2026-11-06 验队列清单剥 markdown 用的就是这手法，用户实测确认奏效）。
