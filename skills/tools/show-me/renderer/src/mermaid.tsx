import { useEffect, useMemo, useRef, useState } from "react"
import { cssColor, useThemeTick } from "@/echarts"
import { STYLE, type FlowEdge, type FlowNode, type MermaidBlock } from "@/types"

/* mermaid 图块：运行时读 window.mermaid（CLI 按需内联官方 dist，未装时降级显示源码）。
   theme base + themeVariables 实际色值跟随三风格深浅；sketch 用 look: "handDrawn"。 */

declare global {
  interface Window {
    mermaid?: { initialize: (o: object) => void; run: (o?: { nodes?: HTMLElement[] }) => Promise<unknown> }
  }
}

// 多图页并发 run 会互相丢图：全页共享一条渲染队列，initialize + run 串行执行
let mermaidQueue: Promise<unknown> = Promise.resolve()

export function MermaidView({ block, preview = false }: { block: MermaidBlock; preview?: boolean }) {
  const ref = useRef<HTMLPreElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [opened, setOpened] = useState(false)
  const tick = useThemeTick()
  useEffect(() => {
    const el = ref.current
    if (!el || !window.mermaid) return
    mermaidQueue = mermaidQueue.then(() => {
      const m = window.mermaid!
      m.initialize({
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
      return m.run({ nodes: [el] }).then(() => {
        const svg = el.querySelector("svg")
        if (svg?.viewBox.baseVal.width) {
          svg.style.width = `${svg.viewBox.baseVal.width * (preview ? 1.25 : 1)}px`
          svg.style.maxWidth = "none"
          svg.style.margin = "auto"
        }
      }).catch(() => {})
    })
  }, [block, tick])
  if (!window.mermaid) return <div data-mermaid="off" className="px-2 py-3 [background:var(--code-bg)] font-mono text-[13px] leading-6 whitespace-pre-wrap">{block.code}</div>
  // 图源放 pre 文本里，mermaid.run 读 textContent 渲染并替换内容
  return <>
    <pre ref={ref} data-mermaid="on" tabIndex={0} aria-label={`${block.caption}，可横向滚动`} className="mermaid overflow-auto py-2">{block.code}</pre>
    {!preview && <>
      <button type="button" className="px-3 py-1 border border-current" onClick={() => { setOpened(true); dialog.current?.showModal() }}>放大查看</button>
      <dialog ref={dialog} aria-label={`${block.caption}放大预览`} onClose={() => setOpened(false)} className="fixed inset-0 m-auto max-w-[95vw] max-h-[90vh] w-full p-4 bg-background text-foreground border border-current backdrop:bg-black/60">
        <div className="flex justify-end"><button type="button" className="px-3 py-1 border border-current" onClick={() => dialog.current?.close()}>关闭</button></div>
        {opened && <MermaidView block={block} preview />}
      </dialog>
    </>}
  </>
}

// flow 块转 mermaid flowchart 图源：相邻节点连主线（带标注 / fail 走 marked 边），非相邻边由 dagre 自动绕行，
// 不再手写布局、连线与标注定位（穿框、压字由图库保证）。节点 id 用位置号 n0…，内容 id 不进图源免转义。
// fail 节点 / 警示边用运行时取的主题 destructive 色值：classDef / linkStyle 需字面色，CSS 变量在图内不生效
// cssColor 产出的 rgb(r,g,b) 带括号，mermaid classDef / linkStyle 的解析器不认（PS token 报错）：转成 #rrggbb 字面色
const hexColor = (rgb: string) => {
  const m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(rgb)
  return m ? "#" + m.slice(1).map(v => (+v).toString(16).padStart(2, "0")).join("") : "#cc3333"
}

export function flowCode(b: { nodes: FlowNode[]; edges?: FlowEdge[] }, fail: string) {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  const idx = new Map(b.nodes.map((n, i) => [n.id, i]))
  const mAt = (a: number, t: number) => (b.edges ?? []).find(e => idx.get(e.from) === a && idx.get(e.to) === t)
  // 长链走 TB 竖排：LR 整链宽超容器时 mermaid 等比缩字，说明文字会低于 12px（手写版的蛇形折行 mermaid 无对应）
  const lines = [`flowchart ${b.nodes.length > 5 ? "TB" : "LR"}`]
  b.nodes.forEach((n, i) => lines.push(`    n${i}["${esc(n.label)}${n.detail ? `<br/><small>${esc(n.detail)}</small>` : ""}"]`))
  const edges: { a: number; t: number; label?: string; fail?: boolean }[] = []
  for (let i = 1; i < b.nodes.length; i++) {
    const m = mAt(i - 1, i)
    // 相邻边的 fail 语义与手写版一致：边自身 fail，或两端节点都 fail
    edges.push({ a: i - 1, t: i, label: m?.label, fail: m?.fail || (!!b.nodes[i - 1].fail && !!b.nodes[i].fail) || undefined })
  }
  for (const e of b.edges ?? []) {
    const a = idx.get(e.from)!, t = idx.get(e.to)!
    if (t !== a + 1) edges.push({ a, t, label: e.label, fail: e.fail })
  }
  const failE: number[] = [], failN: string[] = []
  edges.forEach((e, i) => {
    lines.push(`    n${e.a} ${e.label ? `-->|"${esc(e.label)}"|` : "-->"} n${e.t}`)
    if (e.fail) failE.push(i)
  })
  b.nodes.forEach((n, i) => { if (n.fail) failN.push(`n${i}`) })
  if (failN.length) lines.push(`    class ${failN.join(",")} smFail`, `    classDef smFail stroke:${fail},color:${fail},fill:${fail},fill-opacity:0.12,stroke-width:2px`)
  if (failE.length) lines.push(`    linkStyle ${failE.join(",")} stroke:${fail},color:${fail},stroke-width:2.5px`)
  return lines.join("\n")
}

// flow 块：转 mermaid flowchart 走统一渲染通道（主题变量 / handDrawn 由 MermaidView 承担）；fail 色随深浅切换重取
export function FlowMermaid({ block }: { block: { caption: string; nodes: FlowNode[]; edges?: FlowEdge[] } }) {
  const tick = useThemeTick()
  const code = useMemo(() => flowCode(block, hexColor(cssColor("--destructive", "#cc3333"))), [block, tick])
  return <MermaidView block={{ type: "mermaid", caption: block.caption, code }} />
}
