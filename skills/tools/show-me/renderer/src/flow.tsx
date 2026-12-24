import { useEffect, useId, useRef } from "react"
import { Zoomable } from "@/diagram-tools"
import { BoxText, Pulses, figWidth, nodeBox, textW } from "@/figures"
import { motionOn } from "@/motion"
import { Steps, usePlayback } from "@/playback"
import { SOFT, STYLE, TILES, type FlowEdge, type FlowNode } from "@/types"

/* flow 块：渲染器内自绘 SVG，布局交给 dagre（按需包 lib-dagre，运行时读 window.showmeDagre）。
   只画源里存在的边；边标签是 dagre 边 label，参与布局。
   形状按源语法：shape=decision（或标题以 ? / ？ 结尾）六边形，shape=terminal 胶囊，fail 红框。
   线型：主线实线；否 / 失败类标签虚线；回边（目标层级 <= 起点层级）点线；fail 边警示色。 */

const FS: [number, number] = SOFT ? [16, 14] : [15, 13], LH: [number, number] = SOFT ? [21, 18] : [19, 16], LF = SOFT ? 13.5 : 12, M = 20, R = 10, LBH = SOFT ? 24 : 22

type Pt = { x: number; y: number }
type LNode = { x: number; y: number }
type LEdge = { points: Pt[]; x: number; y: number }
type G = {
  setGraph: (o: object) => void; setDefaultEdgeLabel: (f: () => object) => void
  setNode: (id: string, o: object) => void; setEdge: (v: string, w: string, o: object, name: string) => void
  node: (id: string) => LNode; edge: (v: string, w: string, name: string) => LEdge; graph: () => { width: number; height: number }
}
type Dagre = { graphlib: { Graph: new (o: object) => G }; layout: (g: G) => void }

const NEG = /^(否|否则|不是|不通过|失败|no|n|false|fail|failed)$/i
export const isDecision = (n: FlowNode) => n.shape === "decision" || (!n.shape && /[?？]$/.test(n.label.trim()))

// 折线转圆角路径：每个拐点前后各退 min(R, 半段长)，用二次曲线过拐点
export function roundedPath(pts: Pt[]): string {
  let d = "M" + pts[0]!.x + "," + pts[0]!.y
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1]!, c = pts[i]!, q = pts[i + 1]!
    const l1 = Math.hypot(c.x - p.x, c.y - p.y), l2 = Math.hypot(q.x - c.x, q.y - c.y)
    if (!l1 || !l2) continue
    const r = Math.min(R, l1 / 2, l2 / 2)
    d += " L" + (c.x + (p.x - c.x) * r / l1) + "," + (c.y + (p.y - c.y) * r / l1) + " Q" + c.x + "," + c.y + " " + (c.x + (q.x - c.x) * r / l2) + "," + (c.y + (q.y - c.y) * r / l2)
  }
  const e = pts[pts.length - 1]!
  return d + " L" + e.x + "," + e.y
}

export function FlowSvg({ block }: { block: { caption: string; nodes: FlowNode[]; edges?: FlowEdge[] } }) {
  const { nodes } = block
  // 逐步播放按源里的节点顺序走；两步以内没有必要播放
  const p = usePlayback(nodes.length, 1600), idx = (id: string) => nodes.findIndex(n => n.id === id)
  // 走到的节点在屏幕外就滚过去；步进按钮粘在屏幕底部（index.css），不会从手底下移走
  const box0 = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = SOFT && p.at >= 0 && box0.current?.querySelectorAll("[data-flow-node]")[p.at]
    if (!el) return
    const r = el.getBoundingClientRect(), bar = box0.current!.querySelector("[data-steps-bar]")!.getBoundingClientRect()
    if (r.top < 76 || r.bottom > Math.min(innerHeight, bar.top) - 12) el.scrollIntoView({ block: "center", behavior: motionOn() ? "smooth" : "instant" })
  }, [p.at])
  const mark = (i: number) => (p.at < 0 ? undefined : i === p.at ? "on" : i < p.at ? "done" : "todo")
  // edges 缺省（旧内容 JSON）：按 nodes 顺序连成单链；写了 edges 就只画写出的边
  const given: FlowEdge[] = block.edges?.length ? block.edges : nodes.slice(1).map((n, i) => ({ from: nodes[i]!.id, to: n.id }))
  const edges = given.filter(e => nodes.some(n => n.id === e.from) && nodes.some(n => n.id === e.to))
  const uid = useId().replace(/:/g, "")
  const sketch = STYLE === "sketch"
  const dagre = (window as unknown as { showmeDagre?: Dagre }).showmeDagre
  if (!dagre) {
    return (
      <div data-flow data-flow-fallback className="text-sm">
        <ul className="list-disc pl-5">{edges.map((e, i) => <li key={i}>{nodes.find(n => n.id === e.from)!.label} → {nodes.find(n => n.id === e.to)!.label}{e.label ? "（" + e.label + "）" : ""}</li>)}</ul>
      </div>
    )
  }
  const box = nodeBox(nodes, { minW: 150, maxW: 300, h: 64, fs: FS, lh: LH, pad: 12 }), { w, h } = box
  const out = new Map<string, number>(), inn = new Map<string, number>()
  for (const e of edges) { out.set(e.from, (out.get(e.from) ?? 0) + 1); inn.set(e.to, (inn.get(e.to) ?? 0) + 1) }
  const chain = nodes.length <= 5 && [...out.values(), ...inn.values()].every(v => v <= 1)
  const g = new dagre.graphlib.Graph({ multigraph: true })
  g.setGraph({ rankdir: chain ? "LR" : "TB", nodesep: 40, ranksep: 70, edgesep: 24, marginx: M, marginy: M })
  g.setDefaultEdgeLabel(() => ({}))
  for (const n of nodes) g.setNode(n.id, { width: w, height: h })
  const lw = (e: FlowEdge) => (e.label ? textW(e.label, LF) + 16 : 0)
  edges.forEach((e, i) => g.setEdge(e.from, e.to, e.label ? { width: lw(e), height: LBH, labelpos: "c" } : {}, String(i)))
  dagre.layout(g)
  const { width: W, height: H } = g.graph()
  const rankY = chain ? "x" : "y"

  const stroke = STYLE === "terminal" ? "var(--primary)" : SOFT ? "var(--muted-foreground)" : "var(--foreground)"
  const sw = sketch ? 2 : 1.2
  const mk = (fail: boolean) => uid + (fail ? "-f" : "-n")
  return (
    <div ref={box0} className="w-full">
    <Zoomable caption={block.caption}>
    <div data-flow className="flex w-full justify-center">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible" style={{ maxWidth: figWidth(W, H, 0.93) }} role="img" aria-label={`${block.caption}：${edges.map(e => nodes.find(n => n.id === e.from)!.label + " → " + nodes.find(n => n.id === e.to)!.label + (e.label ? "（" + e.label + "）" : "")).join("；")}`}>
        <defs>
          {[false, true].map(f => (
            <marker key={String(f)} id={mk(f)} viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" orient="auto">
              <path d="M0,0 L10,5 L0,10 z" fill={f ? "var(--destructive)" : stroke} />
            </marker>
          ))}
        </defs>
        {edges.map((e, i) => {
          const le = g.edge(e.from, e.to, String(i)), neg = !e.fail && !!e.label && NEG.test(e.label.trim())
          const back = g.node(e.to)[rankY] <= g.node(e.from)[rankY]
          const dash = back ? "2 5" : neg ? "7 4" : undefined
          return <path key={i} d={roundedPath(le.points)} fill="none" stroke={e.fail ? "var(--destructive)" : stroke} strokeWidth={e.fail ? sw + 1 : sw}
            strokeDasharray={dash} strokeLinecap="round" strokeLinejoin="round" markerEnd={`url(#${mk(!!e.fail)})`}
            data-flow-edge data-at={mark(Math.max(idx(e.from), idx(e.to)))} data-i={i} data-from={e.from} data-to={e.to} data-fail={e.fail || undefined} data-neg={neg || undefined} data-back={back || undefined} />
        })}
        <Pulses paths={edges.map((e, i) => roundedPath(g.edge(e.from, e.to, String(i)).points))} />
        {SOFT && p.fwd && p.at > 0 && edges.map((e, i) => idx(e.to) === p.at && idx(e.from) < p.at && <path key={p.at + "-" + i} data-walk aria-hidden d={roundedPath(g.edge(e.from, e.to, String(i)).points)} pathLength={100} fill="none" stroke="var(--primary)" strokeWidth={6} strokeLinecap="round" />)}
        {nodes.map((n, i) => {
          const p = g.node(n.id), x = p.x - w / 2, y = p.y - h / 2, dec = isDecision(n), c = n.fail ? "var(--destructive)" : stroke
          const shape = dec
            ? <polygon points={`${x + 14},${y} ${x + w - 14},${y} ${x + w},${y + h / 2} ${x + w - 14},${y + h} ${x + 14},${y + h} ${x},${y + h / 2}`} />
            : <rect x={x} y={y} width={w} height={h} rx={n.shape === "terminal" ? h / 2 : sketch ? 14 : TILES ? 18 : STYLE === "reader" ? 12 : STYLE === "terminal" ? 0 : 2} />
          return (
            <g key={n.id} data-flow-node data-at={mark(i)} data-decision={dec || undefined} data-terminal={n.shape === "terminal" || undefined} data-fail={n.fail || undefined}>
              <g fill={n.fail ? "color-mix(in oklab, var(--destructive) 12%, var(--card))" : SOFT ? "var(--background)" : "var(--card)"} stroke={c} strokeWidth={n.fail ? sw + 1 : sw} strokeLinejoin="round">{shape}</g>
              <BoxText b={box} i={i} cx={p.x} y={y} y0={box.detail[i].length ? 28 : box.h / 2 + 5 - (box.label[i].length - 1) * box.lh[0] / 2} gap={20} fs={FS}
                labelProps={{ className: n.fail ? "fill-destructive" : "fill-foreground", fontWeight: STYLE === "paper" ? 500 : 600 }} detailProps={{ className: "fill-muted-foreground" }} />
            </g>
          )
        })}
        {edges.map((e, i) => {
          if (!e.label) return null
          const le = g.edge(e.from, e.to, String(i)), bw = lw(e)
          return (
            <g key={i} data-edge-label-box>
              <rect x={le.x - bw / 2} y={le.y - LBH / 2} width={bw} height={LBH} rx={LBH / 2} fill="var(--card)" stroke={e.fail ? "var(--destructive)" : "var(--border)"} strokeWidth={1} data-edge-label-rect data-i={i} />
              <text x={le.x} y={le.y + 4} textAnchor="middle" fontSize={LF} data-edge-label data-fail={e.fail || undefined} className={e.fail ? "fill-destructive" : "fill-muted-foreground"}>{e.label}</text>
            </g>
          )
        })}
      </svg>
    </div>
    </Zoomable>
    {nodes.length > 2 && <Steps p={p} steps={nodes} />}
    </div>
  )
}
