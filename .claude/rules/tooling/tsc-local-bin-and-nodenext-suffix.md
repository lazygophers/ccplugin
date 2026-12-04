# TS 构建别 npx tsc（mise shim 会截走）；.mts 源里 import 写 .mjs 后缀

两条：

1. **`npx tsc` 被 mise shim 截走**，报 `No version is set for shim: tsc`。本仓库 Node 工具链
   版本不走 mise。用 skill 目录里的 `node_modules/.bin/tsc`，或
   `npm --prefix <skill-dir> run build`。
2. **`module: NodeNext` 下 `.mts` 源文件的相对 import 必须写编译后的 `.mjs` 后缀**
   （`import { log } from './log.mjs'`）。不用 sed 把 import 后缀批量改成
   `.mts`。
3. **独立调 `tsc` 报 `TS2688: Cannot find type definition file for 'node'`**：
   tsc 没找到 @types。加 `--typeRoots <装了依赖的目录>/node_modules/@types
   --types node`（先例：show-me 指向 `renderer/node_modules/@types`）。

## worktree 里跑 skill 自测/构建：先补齐 gitignored 产物，tsc 用主仓 @types

新建 worktree 没有 gitignored 的构建产物，skill 自测会大面积假失败（先例：
show-me self-test 29 fail、tsc 127 errors）。验证前确认主仓产物与待测源码
匹配；仅供读取的缺失产物可从主 checkout 软链补齐：

```sh
ln -s <主仓>/skills/tools/show-me/assets/renderer-*.html <worktree>/skills/tools/show-me/assets/
ln -s <主仓>/skills/tools/show-me/scripts/*.mjs <worktree>/skills/tools/show-me/scripts/
ln -s <主仓>/skills/tools/show-me/renderer/node_modules <worktree>/skills/tools/show-me/renderer/node_modules
```

先核对来源存在且目标缺失，禁止覆盖已有文件；构建可能写入的产物应在 worktree
独立生成，避免经软链改写主仓。各 skill 按其 gitignored 清单类推。show-me
使用 `renderer/node_modules/.bin/tsc`；报 TS2688 时 `--typeRoots` 指向主仓的
`renderer/node_modules/@types`。

## skill 源码变动（合并或会话内编辑）后：先重建该 skill 产物再跑自测

gitignored 的编译产物（.mjs 等）不随 git merge 更新，也不会随会话内的源码编辑自动
重建：**任何使产物过期的源码变动**——合并进主检出、或会话内 `npm run build` 之后
又改了该 skill 的 `.mts`（测试文件 `scripts/test-*.mts` 算源码，改它同样使测试产物
过期）——之后跑自测，skill 入口脚本（先例：ask-me.sh）的产物过期自动重建在自测
用例的受限 PATH 下会失败（`npm not found`），报空输出假失败。固定动作：源码变动后、
跑该 skill 自测前，先 `npm --prefix skills/tools/<name> run build` 重建产物（先例：
ask-me 24h 过期批次 `ba6c591` 合并后自测假失败；另一次是会话内 build 后改
test-node-routing.mts 再跑 self-test 假失败，两次重建后均 EXIT=0）。

## show-me 根目录无 package.json：`npm --prefix <show-me> run build` 报 ENOENT

`skills/tools/show-me/` 根目录没有 package.json（先例：`npm error enoent ... show-me/package.json`）。
改 `scripts/*.mts` 后用 `skills/tools/show-me/renderer/node_modules/.bin/tsc -p skills/tools/show-me/tsconfig.scripts.json`
构建，不用 `npm --prefix`。
