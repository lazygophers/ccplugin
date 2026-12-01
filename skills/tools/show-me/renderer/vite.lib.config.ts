// echarts 按需包构建：IIFE 产物 dist/lib-echarts.js 供 CLI 按需内联（页面模板构建走 vite.config.ts，两者不共用）
import path from "node:path"
import { defineConfig } from "vite"

if (process.env.SHOW_ME_LIB !== "echarts") throw new Error("SHOW_ME_LIB 必须是 echarts")

export default defineConfig({
  // echarts 6 源码直接引用 process.env.NODE_ENV；lib 产物走 <script> 内联，无 Node 环境，构建期替换
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    lib: {
      entry: path.resolve(import.meta.dirname, "src/lib-echarts.ts"),
      formats: ["iife"],
      name: "__showme_echarts",
      fileName: () => "lib-echarts.js",
    },
    outDir: path.resolve(import.meta.dirname, "dist"),
    emptyOutDir: false,
    sourcemap: false,
  },
})
