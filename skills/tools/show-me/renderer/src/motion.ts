// 阅读风动效开关：读者手动选过就用选的，否则跟随系统的「减少动态效果」；当前值放在 <html data-motion>，样式与脚本都看它
import { load, save } from "@/store"

const KEY = "showme-motion"

export function initMotion() {
  const saved = load(KEY)
  document.documentElement.dataset.motion = saved === "on" || saved === "off" ? saved : matchMedia("(prefers-reduced-motion: reduce)").matches ? "off" : "on"
}
export const motionOn = () => document.documentElement.dataset.motion === "on"
export function setMotion(on: boolean) {
  save(KEY, on ? "on" : "off")
  document.documentElement.dataset.motion = on ? "on" : "off"
}
