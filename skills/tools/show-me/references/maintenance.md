读者：维护者修改渲染器源码后重建 assets/renderer-<风格>.html 时读。

## 维护：重建渲染器

渲染器源码在 `renderer/`（Vite + React + Tailwind + shadcn，单文件输出）。风格是构建期常量 `VITE_STYLE`（`renderer/src/types.ts::STYLE`），每种风格单独构建一份，只打包该风格的组件。改源码后：

```bash
pnpm -C <本目录>/renderer install --frozen-lockfile
pnpm -C <本目录>/renderer build   # 按 tiles / paper / reader / sketch / terminal 各构建一次，产物复制为 assets/renderer-<风格>.html
node <本目录>/scripts/self-test.mjs
```

配色在 `renderer/src/themes/<风格>.css`，模板只带当前风格那一份；共用样式在 `renderer/src/index.css`。

CLI 依赖 Node 内置模块；页面里有公式时另用 `renderer/node_modules/katex` 在生成时转成 MathML，页面不带它。`renderer/` 其余 npm 依赖只用于构建模板与按需内联。

## 维护：CLI 源码（TypeScript）

CLI 的 TS 源是 `scripts/*.mts`（`show-me.mts`、`self-test.mts`、`test-node-routing.mts`），编译产物 `scripts/*.mjs` 不入库（.gitignore 已忽略）；**改源码后必须重新编译再跑自测**。入口 `show-me.sh` 检测产物缺失/过期会自动编译（renderer 缺依赖时先 `pnpm/yarn/npm install`）。编译用 `renderer/node_modules` 里的 tsc（配置在 `tsconfig.scripts.json`：ES2022 + NodeNext + strict + noImplicitAny，产出与源同目录）：

```bash
<本目录>/renderer/node_modules/.bin/tsc -p <本目录>/tsconfig.scripts.json   # 编译产出 scripts/*.mjs
<本目录>/renderer/node_modules/.bin/tsc --noEmit -p <本目录>/tsconfig.scripts.json   # 全目录类型检查
node <本目录>/scripts/test-node-routing.mjs   # show-me.sh 选路 + pm 探测自测（7 例）
```

Node 选路用 `sh <本目录>/scripts/show-me.sh`（mise exec node@24 > nvm exec 24 > PATH node；`sh scripts/show-me.sh pm` 按 pnpm > yarn > npm 打印包管理器）。改 `scripts/show-me.sh` 后跑 `test-node-routing.mjs`。
