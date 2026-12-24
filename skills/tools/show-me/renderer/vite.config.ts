import path from "node:path"
import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { viteSingleFile } from "vite-plugin-singlefile"

export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src"), ...(process.env.VITE_STYLE === "sketch" ? {} : { roughjs: path.resolve(import.meta.dirname, "./src/no-rough.ts") }), "@theme-css": path.resolve(import.meta.dirname, "./src/themes", (process.env.VITE_STYLE ?? "paper") + ".css") } },
})
