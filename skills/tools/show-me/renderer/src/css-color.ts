// CSS 变量 → 实际 rgb 色值：ECharts / mermaid 不认 oklch 等现代色格式，经 1×1 像素采样强制归一化
const cv = typeof document === "object" ? document.createElement("canvas") : null
export function cssColor(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
  if (!cv) return fallback
  cv.width = cv.height = 1
  const ctx = cv.getContext("2d", { willReadFrequently: true })!
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = v
  ctx.fillRect(0, 0, 1, 1)
  const d = ctx.getImageData(0, 0, 1, 1).data
  return `rgb(${d[0]},${d[1]},${d[2]})`
}
