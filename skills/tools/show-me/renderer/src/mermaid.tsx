import { useEffect, useRef, useState } from "react"
import { cssColor, useThemeTick } from "@/echarts"
import { DiagramTools } from "@/diagram-tools"
import { t } from "@/lang"
import { useLib } from "@/libs"
import { SOFT, STYLE, TILES, type MermaidBlock } from "@/types"
import { zoomLevel } from "@/zoom"

/* mermaid 图块：运行时读 window.mermaid（CLI 按需内联官方 dist，未装时降级显示源码）。
   theme base + themeVariables 实际色值跟随各风格深浅；sketch 用 look: "handDrawn"。 */

declare global {
  interface Window {
    mermaid?: { initialize: (o: object) => void; run: (o?: { nodes?: HTMLElement[] }) => Promise<unknown> }
  }
}

// 多图页并发 run 会互相丢图：全页共享一条渲染队列，initialize + run 串行执行
let mermaidQueue: Promise<unknown> = Promise.resolve()

// 程序员风与阅读风的 --border 是卡片边线用的弱色，拿来画图看不清，图里的线和框改用灰字色
const READER = SOFT
const LINE = STYLE === "terminal" || READER ? "--muted-foreground" : "--border"

export function MermaidView({ block }: { block: MermaidBlock }) {
  const ref = useRef<HTMLPreElement>(null)
  const [renderedSvg, setRenderedSvg] = useState<SVGSVGElement | null>(null)
  const [failed, setFailed] = useState(false), [pending, setPending] = useState(true), ok = useLib("mermaid")
  const tick = useThemeTick(), zoom = zoomLevel()
  useEffect(() => {
    const el = ref.current
    // 打印会让浏览器临时切到浅色并触发重画，而 mermaid 要异步画完，打印稿只会拍到半成品：打印期间保留原图，深色图由 index.css 反相
    if (!el || !window.mermaid || matchMedia("print").matches) return
    let cancelled = false
    mermaidQueue = mermaidQueue.then(async () => {
      if (cancelled) return
      const m = window.mermaid!
      m.initialize({
      startOnLoad: false,
      theme: "base",
      // 节点文字换行宽度：缺省 200px 会把中文短标签逐字折行，放宽到 360px
      flowchart: { wrappingWidth: 360 * zoom },
      // 阅读风：与自绘流程图（flow.tsx）同样的圆角、线宽与字重
      ...(READER ? { themeCSS: ".node rect{rx:12px;ry:12px}.node :is(rect,polygon,path,circle),.edgePaths path,.edgePath path{stroke-width:1.2px}.node .nodeLabel{font-weight:600}" } : {}),
      // 配色传实际色值（hex），随当前深浅取值；深浅切换时 tick 变化重渲
      themeVariables: {
        fontSize: (READER ? 15 : 16) * zoom + "px",
        ...(READER ? { fontFamily: getComputedStyle(document.body).fontFamily } : {}),
        darkMode: document.documentElement.dataset.theme === "dark" || matchMedia("(prefers-color-scheme: dark)").matches,
        background: cssColor("--background", "#fff"),
        primaryColor: cssColor(READER ? "--background" : "--card", "#f5f5f5"),
        secondaryTextColor: cssColor("--muted-foreground", "#888"),
        edgeLabelBackground: cssColor("--card", "#f5f5f5"),
        // timeline / gantt / sequence 的分区与任务配色：base 主题对这三类图的分区缺省值在深色下发黑，
        // 图是页面的一部分：分区/盒色只用主题表面色（卡片与 muted 面板交替），文字钉前景色，不用多色相糖果盘
        ...Object.fromEntries(["primaryBorderColor", "lineColor", "sectionBorderColor", "taskBorderColor", "activeTaskBorderColor", "doneTaskBorderColor", "gridColor", "actorBorder", "actorLineColor", "activationBorderColor", "labelBoxBorderColor", "noteBorderColor"].map(k => [k, cssColor(LINE, "#888")])),
        ...Object.fromEntries(["primaryTextColor", "textColor", "taskTextColor", "taskTextDarkColor", "taskTextOutsideColor", "actorTextColor", "signalTextColor", "labelTextColor", "loopTextColor", "noteTextColor"].map(k => [k, cssColor("--foreground", "#333")])),
        ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => ["cScale" + i, cssColor(i % 2 ? "--muted" : "--card", "#f5f5f5")])),
        ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => ["cScaleLabel" + i, cssColor("--foreground", "#333")])),
        sectionBkgColor: cssColor("--muted", "#eee"),
        sectionBkgColor2: cssColor("--muted", "#eee"),
        sectionBkgColor3: cssColor("--muted", "#eee"),
        taskBkgColor: cssColor("--card", "#222"),
        taskTextClickableColor: cssColor("--primary", "#888"),
        activeTaskBkgColor: cssColor("--muted", "#eee"),
        doneTaskBkgColor: cssColor("--muted", "#555"),
        critBkgColor: cssColor("--muted", "#eee"),
        critBorderColor: cssColor("--destructive", "#c33"),
        todayLineColor: cssColor("--primary", "#888"),
        actorBkg: cssColor(TILES ? "--soft" : "--card", "#222"),
        activationBkgColor: cssColor("--muted", "#eee"),
        labelBoxBkgColor: cssColor("--card", "#222"),
        noteBkgColor: cssColor("--muted", "#eee"),
      },
      look: STYLE === "sketch" ? "handDrawn" : "classic",
      })
      // 每次用原始图源重渲，深浅切换时 pre 里可能已是 SVG。
      el.textContent = block.code
      delete el.dataset.processed
      await m.run({ nodes: [el] })
      if (cancelled) return
      const svg = el.querySelector("svg")
      if (!svg || !svg.viewBox.baseVal.width || !svg.viewBox.baseVal.height) return
      // 屏幕放不下时整张缩小，不切掉右侧；高图缩到一屏能看全，但不小于 0.8 倍；看字用「放大查看」
      svg.style.width = "100%"
      svg.dataset.dark = String(getComputedStyle(document.documentElement).colorScheme === "dark" || (document.documentElement.dataset.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches))
      const { width: w, height: h } = svg.viewBox.baseVal
      svg.style.maxWidth = `min(${w}px, max(${w * 0.8}px, ${80 * w / h}svh))`
      svg.style.height = "auto"
      svg.style.margin = "auto"
      setRenderedSvg(svg)
      setFailed(false)
    }).catch(() => {
      if (!cancelled) {
        el.textContent = block.code
        setRenderedSvg(null)
        setFailed(true)
      }
    }).finally(() => { if (!cancelled) setPending(false) })
    return () => { cancelled = true }
  }, [block, tick, zoom, ok])
  const missing = ok && !window.mermaid
  return <>
    <DiagramTools svg={() => renderedSvg} caption={block.caption} background={cssColor("--background", "#fff")} />
    {(failed || missing) && <p role="status" className="py-2 text-sm">{t("图没有画出来，下面是它的文字描述。", "The diagram could not be drawn. Its text source is shown below.")}</p>}
    {!missing
      ? <pre ref={ref} data-mermaid="on" role="group" aria-label={block.caption} aria-busy={pending} className={"mermaid overflow-auto py-2 print:overflow-visible" + (pending ? " invisible" : "")}>{block.code}</pre>
      : <div data-mermaid="off" className="px-2 py-3 [background:var(--code-bg)] font-mono text-[13px] leading-6 whitespace-pre-wrap">{block.code}</div>}
  </>
}
