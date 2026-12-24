// CSS 变量 → 实际 rgb 色值：ECharts / mermaid 不认 oklch 等现代色格式，经 1×1 像素采样强制归一化
// 一张 mermaid 图要取五十多个色值，每次都让浏览器重算样式会卡住长报告：同一套配色只取一次
const cv = typeof document === "object" ? document.createElement("canvas") : null
const seen = new Map<string, string>()
let at = ""
export function cssColor(name: string, fallback: string) {
  if (!cv) return fallback
  const now = [document.documentElement.dataset.theme, matchMedia("(prefers-color-scheme: dark)").matches, matchMedia("print").matches].join()
  if (now !== at) { at = now; seen.clear() }
  const key = name + fallback, hit = seen.get(key)
  if (hit) return hit
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
  cv.width = cv.height = 1
  const ctx = cv.getContext("2d", { willReadFrequently: true })!
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = v
  ctx.fillRect(0, 0, 1, 1)
  const d = ctx.getImageData(0, 0, 1, 1).data, out = `rgb(${d[0]},${d[1]},${d[2]})`
  seen.set(key, out)
  return out
}
