// 深浅主题：读者在工具栏选过就用选的，否则用生成页面时写在 <html data-theme> 的（dark | light | auto）
import { load, save } from "@/store"

const KEY = "showme-theme"
export function initTheme() {
  const saved = load(KEY)
  if (saved === "dark" || saved === "light") document.documentElement.dataset.theme = saved
}
export const isDark = () => { const v = document.documentElement.dataset.theme; return v === "dark" || (v === "auto" && matchMedia("(prefers-color-scheme: dark)").matches) }
export function setTheme(v: "dark" | "light") {
  save(KEY, v)
  document.documentElement.dataset.theme = v
}
