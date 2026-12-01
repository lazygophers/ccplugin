// 依次按三种风格构建并拷到 ../assets/renderer-<风格>.html；用 node 而非 sh 循环，Windows 也能跑
import { execSync } from "node:child_process"
import { copyFileSync } from "node:fs"

for (const s of ["paper", "sketch", "terminal"]) {
  execSync(`vite build --outDir dist/${s} --emptyOutDir`, { stdio: "inherit", env: { ...process.env, VITE_STYLE: s } })
  copyFileSync(`dist/${s}/index.html`, `../assets/renderer-${s}.html`)
}
// echarts 按需包：单独 lib 构建，产物 dist/lib-echarts.js 供 CLI 内联（vite.lib.config.ts）
execSync(`vite build -c vite.lib.config.ts`, { stdio: "inherit", env: { ...process.env, SHOW_ME_LIB: "echarts" } })
