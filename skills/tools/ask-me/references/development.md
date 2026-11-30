# 开发：TS 源码与编译产物

- **改代码只改 `scripts/**/*.mts` 和 `assets/app/*.ts`**。`scripts/**/*.mjs`、`assets/app/*.js` 与 `assets/app/chunks/` 是编译产物，不入库（.gitignore 已忽略）；入口 `ask-me.sh` 在产物缺失或源码更新时自动 `npm ci`（缺 node_modules 时）+ `npm run build`，克隆或装副本后首跑即自动构建；安装+构建用 `.ask-me/install.lock` 目录锁串行化，并行会话会等待（上限 120 秒）后复用先到者的产物。手改编译产物会在下次编译时被覆盖。
- CLI 推荐通过 `sh <ASK_ME_SKILL_DIR>/scripts/ask-me.sh` 启动，依次选择 mise Node 24、nvm Node 24、PATH 中的 Node；旧的 `node scripts/ask-me.mjs` 入口仍可用。
- **运行副本零 node_modules 依赖**：页面渲染组件（marked、dompurify、mermaid、highlight.js）在构建期由 esbuild 打进前端产物，服务端不做任何运行时组件供给；只有改前端源码、重新构建时才需要装 devDependencies（`npm --prefix <ASK_ME_SKILL_DIR> install`）。改完前端源码后必须跑一次 `npm --prefix <ASK_ME_SKILL_DIR> run build`，副本同步只需 rsync 构建产物（含 `assets/app/app.js` 与 `assets/app/chunks/`）。
- 构建一条命令：`npm --prefix <ASK_ME_SKILL_DIR> run build`，依次执行 scripts 的 tsc 编译、`assets/tsconfig.json` 的 tsc 编译（emit conditions.js/view-state.js）与 `build:app`（esbuild 把 `assets/app/app.ts` 打成 `assets/app/app.js`，marked/dompurify 静态进主包；mermaid/highlight 体积大，app.ts 里动态 `import()`，esbuild `--splitting` 拆成 `assets/app/chunks/chunk-*.js` 懒加载，离线可用、无 CDN；chunk 目录不叫 `dist/` 是为绕开仓库根 .gitignore 的全局 `dist/` 忽略）。tsc 会先 emit 一版 app.js，随后被 esbuild 产物覆盖，磁盘上最终的 app.js 以 esbuild 为准。
- 运行时要求 Node ≥ 18（`fetch` / `AbortSignal.timeout`）；package.json 的 `engines` 已声明。
- 浏览器资产 `assets/app/*.ts`（app / conditions / view-state）经 tsc 做 strict 类型检查（`assets/tsconfig.json`，emit conditions.js/view-state.js 供 Node 侧 import），`index.html` 与 http-server 的 `/app.js`、`/dist/<chunk>.js` 路径供给 esbuild 产物。
- 验队列清单等「多条目」UI 时用占位表单凑数：`create` 一张只有一题的占位表单让队列有两行，即可实测列表渲染（2026-11-06 验队列清单剥 markdown 用的就是这手法，用户实测确认奏效）。
