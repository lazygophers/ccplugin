// 按需包构建：IIFE 产物 dist/lib-<名>.js 供 CLI 按需内联（页面模板构建走 vite.config.ts，两者不共用）
// SHOW_ME_LIB=echarts：ECharts 按需核心（src/lib-echarts.ts）；其余取值 <名> 对应 src/ext/<名>.ts（官方扩展系列 / venn / bundle），
// 扩展包里的 `import ... from "echarts"` 改指向 window.echarts（src/ext/echarts-global.ts），不重复打包 ECharts
import path from "node:path"
import { existsSync } from "node:fs"
import { defineConfig } from "vite"

const name = process.env.SHOW_ME_LIB ?? ""
const here = import.meta.dirname
const entry = name === "echarts" ? path.resolve(here, "src/lib-echarts.ts") : path.resolve(here, "src/ext", name + ".ts")
if (!/^[a-z]+$/.test(name) || !existsSync(entry)) throw new Error("SHOW_ME_LIB 必须是 echarts 或 src/ext/ 下的扩展名，实际 " + JSON.stringify(name))

export default defineConfig({
  // echarts 6 源码直接引用 process.env.NODE_ENV；lib 产物走 <script> 内联，无 Node 环境，构建期替换
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  resolve: name === "echarts" ? {} : { alias: { echarts: path.resolve(here, "src/ext/echarts-global.ts") } },
  build: {
    lib: {
      entry,
      formats: ["iife"],
      name: "__showme_" + name,
      fileName: () => "lib-" + name + ".js",
    },
    outDir: path.resolve(here, "dist"),
    emptyOutDir: false,
    sourcemap: false,
  },
})
