// 依次按五种风格构建并拷到 ../assets/renderer-<风格>.html；用 node 而非 sh 循环，Windows 也能跑
import { execSync } from "node:child_process"
import { copyFileSync } from "node:fs"

for (const s of ["tiles", "paper", "reader", "sketch", "terminal"]) {
  execSync(`vite build --outDir dist/${s} --emptyOutDir`, { stdio: "inherit", env: { ...process.env, VITE_STYLE: s } })
  copyFileSync(`dist/${s}/index.html`, `../assets/renderer-${s}.html`)
}
// 按需包：每个单独 lib 构建，产物 dist/lib-<名>.js 供 CLI 内联（vite.lib.config.ts）；
// echarts 是核心，其余是扩展包（src/ext/<名>.ts，名单与 scripts/show-me.mts::LIB_FILES 的 ext- 项及 dagre 一致；dagre 是 flow 块的布局库，不是图表扩展）
const libs = ["echarts", "wordcloud", "liquid", "violin", "contour", "stage", "barrange", "linerange", "segdonut", "venn", "bundle", "dagre"]
for (const n of libs) execSync(`vite build -c vite.lib.config.ts`, { stdio: "inherit", env: { ...process.env, SHOW_ME_LIB: n } })
