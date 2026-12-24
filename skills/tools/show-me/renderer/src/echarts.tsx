import { useEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { lang, t } from "@/lang"
import { drawNow, drawSoon } from "@/draw"
import { useLib } from "@/libs"
import { motionOn } from "@/motion"
import { mdSegments } from "@/layout"
import { PlayButton, usePlayback } from "@/playback"
import { zoomLevel } from "@/zoom"
import { SOFT, STYLE, type ChartBlock, type TreeNode } from "@/types"

/* ECharts 图表块：运行时读 window.echarts + window.showmeOption（CLI 按需内联 lib-echarts 包，未装时降级数据表）。
   选项构建在 chart-option.ts（只进按需包，不进页面模板）；配色传实际色值，深浅切换时重渲。 */

declare global {
  interface Window {
    echarts?: { init: (el: HTMLElement, t: unknown, o: { renderer: string }) => EChartsInst }
    showmeOption?: (b: ChartBlock, width: number, height: number) => object
    svg2roughjs?: { OutputType: { SVG: number }; Svg2Roughjs: new (t: HTMLElement, o?: number, c?: object) => RoughInst }
  }
}
type EChartsInst = { setOption: (o: object, replace?: boolean) => void; dispose: () => void; resize: () => void; getDom: () => HTMLElement; dispatchAction: (o: object) => void }
type RoughInst = { svg: SVGSVGElement; backgroundColor: string | null; roughConfig: object; sketch: () => Promise<unknown> }

export { cssColor } from "./css-color"

// 深浅切换（data-theme 属性或系统 prefers-color-scheme）时 +1，触发重渲
export function useThemeTick() {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const mo = new MutationObserver(() => setTick(t => t + 1))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })
    const mq = matchMedia("(prefers-color-scheme: dark)")
    const fn = () => setTick(t => t + 1)
    mq.addEventListener("change", fn)
    // 打印用浅色：图里的颜色是写死的，要赶在浏览器排版前同步重画
    const paper = matchMedia("print"), print = () => { flushSync(fn); drawNow() }
    paper.addEventListener("change", print)
    return () => { mo.disconnect(); mq.removeEventListener("change", fn); paper.removeEventListener("change", print) }
  }, [])
  return tick
}

// 图里的数据排成表：「数据」页与降级时共用。桑基 / 关系图用 links，树形图展开成路径，饼图这类「一项一个系列」的转成一项一行
export function chartTable(b: ChartBlock): { cols: string[]; rows: string[][] } {
  const first = b.axis || t("分类", "Category"), num = (v: unknown) => (v == null || v === "" ? "" : `${v} ${b.unit}`.trim())
  const flat = (ns: TreeNode[], p = ""): string[][] => ns.flatMap(n => [[p + n.name, num(n.value)], ...flat(n.children ?? [], p + n.name + " / ")])
  if (b.tree?.length) return { cols: [t("节点", "Node"), t("值", "Value")], rows: flat(b.tree) }
  if (!b.series?.length || !b.data?.length) return { cols: [t("起点", "From"), t("终点", "To"), t("量", "Amount")], rows: (b.links ?? []).map(l => [l.source, "→ " + l.target, num(l.value)]) }
  if (b.data.length === 1 && b.series.length > 1 && ["pie", "donut", "funnel", "treemap", "liquid"].includes(b.kind ?? "")) return { cols: [first, String(b.data[0]!.stage)], rows: b.series.map(s => [s.label, num(b.data[0]![s.key])]) }
  return { cols: [first, ...b.series.map(s => s.label)], rows: b.data.map(d => [String(d.stage), ...b.series.map(s => num(d[s.key]))]) }
}

// 降级数据表：echarts / svg2roughjs 未安装或画不出来时显示
function FallbackTable({ b, failed }: { b: ChartBlock; failed: boolean }) {
  const { cols, rows } = chartTable(b)
  return (
    <div data-chart-fallback className="px-2 py-3 text-sm">
      <table className="w-full border-collapse text-left text-[13px]">
        <thead><tr>{cols.map((c, k) => <th key={k} className="border-b px-3 py-1.5 font-semibold">{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-border/40">{r.map((v, j) => <td key={j} className="px-3 py-1.5">{v}</td>)}</tr>)}</tbody>
      </table>
      <p className="px-3 pt-2 text-xs opacity-70">{failed ? t("这张图没有画出来，显示为数据表。", "This chart could not be drawn, so the data is shown as a table.") : t("第三方图表库未安装，显示为数据表。", "The chart library is not installed, so the data is shown as a table.")}</p>
    </div>
  )
}

// ECharts 图表；sketch 风且 svg2roughjs 可用时把 ECharts 的 SVG 转成手绘线条
export function EChartsView({ block }: { block: ChartBlock }) {
  const ref = useRef<HTMLDivElement>(null), inst = useRef<() => EChartsInst>(undefined), stop = useRef<() => void>(undefined)
  const tick = useThemeTick(), l = lang(), motion = motionOn(), zoom = zoomLevel(), [width, setWidth] = useState(0), ok = useLib("echarts"), [failed, setFailed] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || !window.echarts) return
    // 换色、换语言时旧图留到新图画好的那一刻，中间不闪空白
    return drawSoon(el, () => { stop.current?.(); stop.current = paint(el) })
    // tick 变化（深浅切换）、切换语言、字号或开关动效时重渲
  }, [block, tick, l, motion, zoom, width, ok])
  useEffect(() => () => stop.current?.(), [])
  const paint = (el: HTMLDivElement) => {
    el.innerHTML = ""
    const draw = (extra = {}) => {
      const c = window.echarts!.init(el, null, { renderer: "svg" })
      try { c.setOption({ ...window.showmeOption?.(block, el.clientWidth, el.clientHeight), ...extra }) } catch (e) { console.error(e); setFailed(true) } // 数据有问题时只降级这一张图
      return c
    }
    // 阅读风与拼图风：先画好静态图，图进入屏幕时再从零长出来一次；动效关闭时保持静态
    const grow = SOFT
    inst.current = () => chart
    // 手绘风要拿画完的图去转绘，动画第一帧里还没有柱、线和环
    let chart = draw(grow || STYLE === "sketch" ? { animation: false } : {})
    const io = grow && motion && !matchMedia("print").matches && new IntersectionObserver(([e]) => {
      if (!e!.isIntersecting) return
      io && io.disconnect()
      chart.dispose()
      chart = draw({ animationDuration: 1100, animationEasing: "cubicOut" })
    })
    if (io) io.observe(el)
    if (STYLE === "sketch" && window.svg2roughjs) {
      const src = el.querySelector("svg")
      const target = document.createElement("div")
      target.setAttribute("data-rough", "")
      el.appendChild(target)
      const s2r = new window.svg2roughjs.Svg2Roughjs(target, window.svg2roughjs.OutputType.SVG, { seed: 1 })
      s2r.backgroundColor = null
      // svg2roughjs v3 的转绘入口是 sketch()（v2 时代叫 render()）
      if (src) { s2r.svg = src; void s2r.sketch().then(() => { if (src.parentElement) src.parentElement.style.display = "none" }) }
    }
    // 栏宽变化（收起目录、转屏、拉窗口）时重新适应；手绘风的线条是转绘出来的，只能整张重画
    const at = el.clientWidth
    let last = at
    const ro = new ResizeObserver(() => { if (el.clientWidth === at && STYLE === "sketch") return; if (STYLE === "sketch") setWidth(el.clientWidth); else { chart.resize(); if (el.clientWidth !== last) { last = el.clientWidth; try { chart.setOption({ ...window.showmeOption?.(block, last, el.clientHeight), animation: false }, true) } catch { /* 保留上一张 */ } } } })
    ro.observe(el)
    return () => { ro.disconnect(); if (io) io.disconnect(); chart.dispose() }
  }
  if (failed || (ok && !window.echarts)) return <FallbackTable b={block} failed={failed} />
  const chart = <div ref={ref} data-echarts="on" role="img" aria-label={mdSegments(block.caption).map(s => s.v).join("")} className={SOFT ? "h-72 w-full lg:h-96" : "h-72 w-full"} />
  // 手绘风的线条是转绘出来的，跟不上滑块
  const scrub = (block.kind === "line" || block.kind === "area") && !/range/.test(block.variant ?? "") && block.data.length > 3 && STYLE !== "sketch"
  return scrub ? <>{chart}<Scrub block={block} chart={inst} /></> : chart
}

// 折线图与面积图下方的滑块：拖到哪个位置，图上竖线与数值就到哪里
function Scrub({ block, chart }: { block: ChartBlock; chart: React.RefObject<(() => EChartsInst) | undefined> }) {
  const n = block.data.length, p = usePlayback(n, Math.max(150, Math.min(900, 6000 / n)), n - 1), d = block.data[p.at]!, first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    // 读数已写在滑块上方：拖动时只留竖线，不弹浮框盖住曲线；鼠标移到图上再恢复浮框
    const c = chart.current?.(), el = c?.getDom(), back = () => c!.setOption({ tooltip: { showContent: true } })
    c?.setOption({ tooltip: { showContent: false } })
    c?.dispatchAction({ type: "showTip", seriesIndex: 0, dataIndex: p.at })
    el?.addEventListener("pointerenter", back, { once: true })
    return () => el?.removeEventListener("pointerenter", back)
  }, [p.at])
  return (
    <div data-scrub className="mt-3 flex flex-col gap-2 print:hidden">
      <p className="flex flex-wrap gap-x-5 gap-y-1 text-[0.95em] tabular-nums">
        <b>{block.axis && block.axis + " "}{String(d.stage)}</b>
        {block.series.map((s, i) => <span key={s.key} className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-full" style={{ background: `var(--chart-${i % 5 + 1})` }} />{s.label} <b>{d[s.key]}{block.unit && " " + block.unit}</b></span>)}
      </p>
      <div className="flex items-center gap-3">
        <PlayButton p={p} />
        <input type="range" min={0} max={n - 1} value={p.at} onChange={e => p.go(Number(e.target.value))} aria-label={t("拖动查看每一点的数值", "Drag to read each point")} aria-valuetext={(block.axis ? block.axis + " " : "") + d.stage} className="h-11 min-w-0 flex-1 cursor-grab accent-primary" />
      </div>
    </div>
  )
}
