// 深浅主题：读者在工具栏选过就用选的，否则用生成页面时写在 <html data-theme> 的（dark | light | auto）
import { load, save } from "@/store"

const KEY = "showme-theme"
// 换色时先关掉过渡（index.css 的 [data-switching]）：成千上万个元素一起渐变，浏览器每读一次尺寸都要把它们重算一遍，长报告会卡住十几秒
function quiet() {
  const root = document.documentElement
  root.dataset.switching = ""
  // 恢复前先让新颜色生效，否则过渡会补着播一遍；用定时器，页面在后台标签页里也能恢复
  setTimeout(() => { void document.body.offsetHeight; delete root.dataset.switching }, 100)
}
export function initTheme() {
  const saved = load(KEY)
  if (saved === "dark" || saved === "light") document.documentElement.dataset.theme = saved
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", quiet)
}
export const isDark = () => { const v = document.documentElement.dataset.theme; return v === "dark" || (v === "auto" && matchMedia("(prefers-color-scheme: dark)").matches) }
export function setTheme(v: "dark" | "light") {
  save(KEY, v)
  quiet()
  document.documentElement.dataset.theme = v
}
