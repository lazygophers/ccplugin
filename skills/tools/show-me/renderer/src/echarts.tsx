import { useEffect, useRef, useState } from "react"
import { STYLE, type ChartBlock } from "@/types"

/* ECharts 图表块：运行时读 window.echarts（CLI 按需内联官方 dist，未装时降级数据表）。
   配色必须传实际色值：zrender 不认 var(--x)，经 canvas 归一化后传 rgb；深浅切换时重渲。 */

declare global {
  interface Window {
    echarts?: { init: (el: HTMLElement, t: unknown, o: { renderer: string }) => EChartsInst }
    svg2roughjs?: { OutputType: { SVG: number }; Svg2Roughjs: new (t: HTMLElement, o?: number, c?: object) => RoughInst }
  }
}
type EChartsInst = { setOption: (o: object) => void; dispose: () => void; getDom: () => HTMLElement }
type RoughInst = { svg: SVGSVGElement; backgroundColor: string | null; roughConfig: object; sketch: () => Promise<unknown> }

const cv = typeof document === "object" ? document.createElement("canvas") : null
// CSS 变量 → 实际 rgb 色值：ECharts / mermaid 不认 oklch 等现代色格式，经 1×1 像素采样强制归一化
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

// 深浅切换（data-theme 属性或系统 prefers-color-scheme）时 +1，触发重渲
export function useThemeTick() {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const mo = new MutationObserver(() => setTick(t => t + 1))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })
    const mq = matchMedia("(prefers-color-scheme: dark)")
    const fn = () => setTick(t => t + 1)
    mq.addEventListener("change", fn)
    return () => { mo.disconnect(); mq.removeEventListener("change", fn) }
  }, [])
  return tick
}

// 五数概括（boxplot）：min、Q1、中位、Q3、max，分位数线性插值
function box(vals: number[]): number[] {
  const s = [...vals].sort((a, b) => a - b)
  const q = (p: number) => { const i = (s.length - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo) }
  return [+s[0].toFixed(4), +q(0.25).toFixed(4), +q(0.5).toFixed(4), +q(0.75).toFixed(4), +s[s.length - 1].toFixed(4)]
}

// kind → ECharts option；配色读当前主题实际色值。
// 桑基 / 关系图的数据在 nodes + links，series / data 缺省：全部取数都收进函数，用到才取。
export function buildOption(b: ChartBlock): object {
  const cs = [1, 2, 3, 4, 5].map(k => cssColor(`--chart-${k}`, "#888"))
  const fg = cssColor("--foreground", "#333"), muted = cssColor("--muted-foreground", "#888"), line = cssColor("--border", "#ccc")
  const cats = () => b.data.map(d => String(d.stage))
  const vals = () => b.series.map(s => b.data.map(d => Number(d[s.key])))
  const axes = () => ({
    color: cs, textStyle: { color: fg },
    legend: b.series.length > 1 ? { textStyle: { color: muted } } : undefined,
    tooltip: {},
    grid: { left: 8, right: 16, top: 24, bottom: 8, containLabel: true },
    xAxis: { type: "category", data: cats(), axisLabel: { color: muted }, axisLine: { lineStyle: { color: line } } },
    yAxis: { type: "value", name: b.unit || undefined, nameTextStyle: { color: muted }, axisLabel: { color: muted }, splitLine: { lineStyle: { color: line } } },
  })
  const firstRow = () => b.data[0] ?? {}
  const bySeries = () => b.series.map(s => ({ name: s.label, value: Number(firstRow()[s.key]) || 0 }))
  switch (b.kind) {
    case "line":
    case "area":
      return { ...axes(), series: b.series.map((s, j) => ({ name: s.label, type: "line", data: vals()[j], symbolSize: 6, areaStyle: b.kind === "area" ? { opacity: 0.25 } : undefined })) }
    case "pie":
    case "donut":
      return { color: cs, textStyle: { color: fg }, tooltip: {}, series: [{ type: "pie", radius: b.kind === "donut" ? ["38%", "68%"] : "68%", label: { color: muted }, data: b.data.map(d => ({ name: String(d.stage), value: Number(d[b.series[0].key]) || 0 })) }] }
    case "radar":
      return { color: cs, textStyle: { color: fg }, tooltip: {}, radar: { indicator: b.series.map(s => ({ name: s.label })), axisName: { color: muted }, splitLine: { lineStyle: { color: line } } }, series: [{ type: "radar", data: b.data.map(d => ({ name: String(d.stage), value: b.series.map(s => Number(d[s.key])) })) }] }
    case "scatter":
      return { ...axes(), legend: undefined, yAxis: { ...axes().yAxis, type: "value" }, series: [{ type: "scatter", symbolSize: 10, data: b.data.map(d => [Number(d[b.series[0].key]), Number(d[b.series[1]?.key ?? b.series[0].key])]) }] }
    case "heatmap":
      return { color: cs, textStyle: { color: fg }, tooltip: {}, grid: axes().grid,
        xAxis: { ...axes().xAxis, data: cats() }, yAxis: { type: "category", data: b.series.map(s => s.label), axisLabel: { color: muted } },
        visualMap: { min: Math.min(...b.data.flatMap(d => b.series.map(s => Number(d[s.key])))), max: Math.max(...b.data.flatMap(d => b.series.map(s => Number(d[s.key])))), calculable: true, orient: "horizontal", left: "center", textStyle: { color: muted }, inRange: { color: [cssColor("--muted", "#eee"), cs[0], cs[4]] } },
        series: [{ type: "heatmap", data: b.data.flatMap((d, i) => b.series.map((s, j) => [i, j, Number(d[s.key])])) }] }
    case "funnel":
      return { color: cs, textStyle: { color: fg }, tooltip: {}, series: [{ type: "funnel", label: { color: fg }, data: bySeries() }] }
    case "gauge":
      return { textStyle: { color: fg }, series: [{ type: "gauge", axisLine: { lineStyle: { color: [[1, line]] } }, axisLabel: { color: muted }, detail: { color: fg }, data: [{ value: Number(firstRow()[b.series[0].key]) || 0, name: b.series[0].label }] }] }
    case "treemap":
    case "sunburst":
      return { color: cs, textStyle: { color: fg }, series: [{ type: b.kind, label: { color: fg }, data: bySeries() }] }
    case "boxplot":
      return { ...axes(), legend: undefined, series: [{ type: "boxplot", data: vals().map(box), itemStyle: { color: cs[0], borderColor: fg } }] }
    case "candlestick":
      // series 键按 [开, 收, 低, 高] 顺序取用（不足时重复第 0 个）
      return { ...axes(), legend: undefined, series: [{ type: "candlestick", itemStyle: { color: cs[0], color0: cs[1], borderColor: fg, borderColor0: fg }, data: b.data.map(d => [0, 1, 2, 3].map(i => Number(d[b.series[i]?.key ?? b.series[0].key]))) }] }
    case "themeRiver":
      return { color: cs, textStyle: { color: fg }, tooltip: {}, series: [{ type: "themeRiver", label: { show: false }, emphasis: { focus: "series" }, data: b.data.flatMap((d, i) => b.series.map(s => [String(d.stage), Number(d[s.key]), s.label])) }] }
    case "sankey":
      return { color: cs, textStyle: { color: fg }, series: [{ type: "sankey", layout: "none", emphasis: { focus: "adjacency" }, nodeGap: 12, lineStyle: { color: "gradient", opacity: 0.4 }, data: (b.nodes ?? []).map(n => ({ name: n.name })), links: (b.links ?? []).map(l => ({ source: l.source, target: l.target, value: l.value ?? 1 })) }] }
    case "graph":
      return { color: cs, textStyle: { color: fg }, series: [{ type: "graph", layout: "force", roam: false, force: { repulsion: 260, edgeLength: 90 }, label: { show: true, color: fg }, lineStyle: { color: line, curveness: 0.15 }, data: (b.nodes ?? []).map(n => ({ name: n.name })), links: (b.links ?? []).map(l => ({ source: l.source, target: l.target, value: l.value })) }] }
    default:
      return { ...axes(), series: b.series.map((s, j) => ({ name: s.label, type: "bar", data: vals()[j] })) }
  }
}

// 降级数据表：echarts / svg2roughjs 未安装时显示；桑基 / 关系图用 links，其余用 data × series
function FallbackTable({ b }: { b: ChartBlock }) {
  const rel = b.kind === "sankey" || b.kind === "graph" || !b.series?.length || !b.data?.length
  const cols = rel ? ["起点", "终点", "量"] : ["分类", ...b.series.map(s => s.label)]
  const rows = rel
    ? (b.links ?? []).map(l => [l.source, "→ " + l.target, l.value == null ? "" : String(l.value) + " " + b.unit])
    : b.data.map(d => [String(d.stage), ...b.series.map(s => `${d[s.key]} ${b.unit}`)])
  return (
    <div data-chart-fallback className="px-2 py-3 text-sm">
      <table className="w-full border-collapse text-left text-[13px]">
        <thead><tr>{cols.map((c, k) => <th key={k} className="border-b px-3 py-1.5 font-semibold">{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-border/40">{r.map((v, j) => <td key={j} className="px-3 py-1.5">{v}</td>)}</tr>)}</tbody>
      </table>
      <p className="px-3 pt-2 text-xs opacity-70">第三方图表库未安装，显示为数据表。</p>
    </div>
  )
}

// ECharts 图表；sketch 风且 svg2roughjs 可用时把 ECharts 的 SVG 转成手绘线条
export function EChartsView({ block }: { block: ChartBlock }) {
  const ref = useRef<HTMLDivElement>(null)
  const [sketched, setSketched] = useState(false)
  const tick = useThemeTick()
  useEffect(() => {
    const el = ref.current
    if (!el || !window.echarts) return
    el.innerHTML = ""
    setSketched(false)
    const chart = window.echarts.init(el, null, { renderer: "svg" })
    chart.setOption(buildOption(block))
    if (STYLE === "sketch" && window.svg2roughjs) {
      const src = el.querySelector("svg")
      const target = document.createElement("div")
      target.setAttribute("data-rough", "")
      el.appendChild(target)
      const s2r = new window.svg2roughjs.Svg2Roughjs(target, window.svg2roughjs.OutputType.SVG, { seed: 1 })
      s2r.backgroundColor = null
      // svg2roughjs v3 的转绘入口是 sketch()（v2 时代叫 render()）
      if (src) { s2r.svg = src; void s2r.sketch().then(() => setSketched(true)) }
    }
    return () => chart.dispose()
    // tick 变化（深浅切换）时按新配色重渲
  }, [block, tick])
  if (!window.echarts) return <FallbackTable b={block} />
  // sketched 后隐藏 ECharts 原生 svg（直接子元素；手绘 svg 在 data-rough 容器内）
  return <div ref={ref} data-echarts="on" className={`h-72 w-full ${sketched ? "[&>svg]:hidden" : ""}`} />
}
