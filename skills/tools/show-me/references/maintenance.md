读者：维护者修改渲染器源码后重建 assets/renderer-<风格>.html 时读。

## 维护：重建渲染器

渲染器源码在 `renderer/`（Vite + React + Tailwind + shadcn，单文件输出）。风格是构建期常量 `VITE_STYLE`（`renderer/src/types.ts::STYLE`），每种风格单独构建一份，只打包该风格的组件。改源码后：

```bash
pnpm -C <本目录>/renderer install --frozen-lockfile
pnpm -C <本目录>/renderer build   # 按 paper / sketch / terminal 各构建一次，产物复制为 assets/renderer-<风格>.html
node <本目录>/scripts/self-test.mjs
```

CLI 只依赖 Node 内置模块；`renderer/` 的 npm 依赖只用于构建模板，运行时不需要。
