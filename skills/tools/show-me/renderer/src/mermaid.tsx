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
        primaryColor: cssColor("--chart-1", "#888"),
        primaryTextColor: cssColor("--foreground", "#333"),
        secondaryTextColor: cssColor("--muted-foreground", "#888"),
        lineColor: cssColor("--border", "#ccc"),
        textColor: cssColor("--foreground", "#333"),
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
