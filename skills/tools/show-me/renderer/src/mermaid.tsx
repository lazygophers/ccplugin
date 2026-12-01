import { useEffect, useRef } from "react"
import { cssColor, useThemeTick } from "@/echarts"
import { STYLE, type MermaidBlock } from "@/types"

/* mermaid 图块：运行时读 window.mermaid（CLI 按需内联官方 dist，未装时降级显示源码）。
   theme base + themeVariables 实际色值跟随三风格深浅；sketch 用 look: "handDrawn"。 */

declare global {
  interface Window {
    mermaid?: { initialize: (o: object) => void; run: (o?: { nodes?: HTMLElement[] }) => Promise<unknown> }
  }
}

export function MermaidView({ block }: { block: MermaidBlock }) {
  const ref = useRef<HTMLPreElement>(null)
  const tick = useThemeTick()
  useEffect(() => {
    const el = ref.current
    if (!el || !window.mermaid) return
    window.mermaid.initialize({
      startOnLoad: false,
      theme: "base",
      // 配色传实际色值（hex），随当前深浅取值；深浅切换时 tick 变化重渲
      themeVariables: {
        darkMode: document.documentElement.dataset.theme === "dark" || matchMedia("(prefers-color-scheme: dark)").matches,
        background: cssColor("--background", "#fff"),
        primaryColor: cssColor("--card", "#f5f5f5"),
        primaryBorderColor: cssColor("--border", "#ccc"),
        primaryTextColor: cssColor("--foreground", "#333"),
        secondaryTextColor: cssColor("--muted-foreground", "#888"),
        lineColor: cssColor("--border", "#ccc"),
        textColor: cssColor("--foreground", "#333"),
        // timeline / gantt / sequence 的分区与任务配色：base 主题对这三类图的分区缺省值在深色下发黑，
        // 图是页面的一部分：分区/盒色只用主题表面色（卡片与 muted 面板交替），文字钉前景色，不用多色相糖果盘
        ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => ["cScale" + i, cssColor(i % 2 ? "--muted" : "--card", "#f5f5f5")])),
        ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => ["cScaleLabel" + i, cssColor("--foreground", "#333")])),
        sectionBkgColor: cssColor("--muted", "#eee"),
        sectionBkgColor2: cssColor("--muted", "#eee"),
        sectionBkgColor3: cssColor("--muted", "#eee"),
        sectionBorderColor: cssColor("--border", "#ccc"),
        taskBkgColor: cssColor("--card", "#222"),
        taskBorderColor: cssColor("--border", "#ccc"),
        taskTextColor: cssColor("--foreground", "#333"),
        taskTextDarkColor: cssColor("--foreground", "#333"),
        taskTextOutsideColor: cssColor("--foreground", "#333"),
        taskTextClickableColor: cssColor("--primary", "#888"),
        activeTaskBkgColor: cssColor("--muted", "#eee"),
        activeTaskBorderColor: cssColor("--border", "#ccc"),
        doneTaskBkgColor: cssColor("--muted", "#555"),
        doneTaskBorderColor: cssColor("--border", "#ccc"),
        critBkgColor: cssColor("--destructive", "#c33"),
        critBorderColor: cssColor("--border", "#ccc"),
        gridColor: cssColor("--border", "#ccc"),
        todayLineColor: cssColor("--primary", "#888"),
        actorBkg: cssColor("--card", "#222"),
        actorBorder: cssColor("--border", "#ccc"),
        actorTextColor: cssColor("--foreground", "#333"),
        actorLineColor: cssColor("--border", "#ccc"),
        signalTextColor: cssColor("--foreground", "#333"),
        activationBkgColor: cssColor("--muted", "#eee"),
        activationBorderColor: cssColor("--border", "#ccc"),
        labelBoxBkgColor: cssColor("--card", "#222"),
        labelBoxBorderColor: cssColor("--border", "#ccc"),
        labelTextColor: cssColor("--foreground", "#333"),
        loopTextColor: cssColor("--foreground", "#333"),
        noteBkgColor: cssColor("--muted", "#eee"),
        noteBorderColor: cssColor("--border", "#ccc"),
        noteTextColor: cssColor("--foreground", "#333"),
      },
      look: STYLE === "sketch" ? "handDrawn" : "classic",
    })
    // mermaid.run 跳过 data-processed 元素，深浅切换重渲前先清掉
    delete el.dataset.processed
    void window.mermaid.run({ nodes: [el] })
  }, [block, tick])
  if (!window.mermaid) return <div data-mermaid="off" className="px-2 py-3 [background:var(--code-bg)] font-mono text-[13px] leading-6 whitespace-pre-wrap">{block.code}</div>
  // 图源放 pre 文本里，mermaid.run 读 textContent 渲染并替换内容
  return <pre ref={ref} data-mermaid="on" className="mermaid flex justify-center overflow-x-auto py-2">{block.code}</pre>
}
