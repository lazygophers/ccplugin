// 扩展包注册：装官方 installer（如有），把选项构建函数挂到 window.showmeExt[key]，chart-option.ts::buildOption 按 key 取用
import type { ChartBlock } from "../types"

// buildOption 传给扩展构建函数的上下文（主题实际色值与常用坐标系片段）
export type Ctx = {
  b: ChartBlock
  has: (v: string) => boolean
  cs: string[]; fg: string; muted: string; line: string; bg: string; bad: string
  cats: () => string[]
  raw: () => number[][]
  items: () => { name: string; value: number }[]
  catAxis: (data: string[], o?: Record<string, unknown>) => Record<string, unknown>
  valAxis: (o?: Record<string, unknown>) => Record<string, unknown>
  base: Record<string, unknown>
  grid: Record<string, unknown>
  legend: (on?: boolean) => unknown
}
export type Builder = (c: Ctx) => object
type W = { echarts: { use: (i: unknown) => void }; showmeExt?: Record<string, Builder> }

export function register(key: string, build: Builder, installer?: unknown): void {
  const w = window as unknown as W
  if (installer) w.echarts.use(installer)
  // 标记串供自测统计页面内联了几个扩展包（无扩展图表的页面应为 0）
  ;(w.showmeExt ??= {})[key] = build
  ;((w as unknown as { showmeExtMarks?: string[] }).showmeExtMarks ??= []).push("showme-ext:" + key)
}
