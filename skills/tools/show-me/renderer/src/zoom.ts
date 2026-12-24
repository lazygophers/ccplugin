// 阅读字号倍数：工具栏 A− / A+ 写入 <html> 的 --showme-zoom，根字号、图表与流程图里的字都按它缩放；读者的选择记在 localStorage
import { load, save } from "@/store"

const KEY = "showme-zoom", STEP = 0.15
export const ZOOM_MIN = 0.8, ZOOM_MAX = 1.4

export const zoomLevel = () => parseFloat(document.documentElement.style.getPropertyValue("--showme-zoom")) || 1
function setZoom(v: number) {
  document.documentElement.style.setProperty("--showme-zoom", String(v))
  save(KEY, String(v))
}
export function initZoom() {
  const v = parseFloat(load(KEY) ?? "")
  setZoom(v >= ZOOM_MIN && v <= ZOOM_MAX ? v : 1)
}
export const stepZoom = (dir: 1 | -1) => setZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, +(zoomLevel() + dir * STEP).toFixed(2))))
