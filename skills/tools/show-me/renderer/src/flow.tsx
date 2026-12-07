import { useId } from "react"
import { BoxText, nodeBox, textW } from "@/figures"
import { STYLE, type FlowEdge, type FlowNode } from "@/types"

/* flow 块：渲染器内自绘 SVG，不依赖 mermaid。
   主链按 nodes 顺序（> 5 个节点竖排，否则横排），相邻节点之间必有一条主线边（取 edges 中同向边的 label / fail）；
   非相邻边（含回边）走主链外侧的括号形折线，各占一条车道。出边 >= 2 的节点是判断节点，画成六边形。
   shortcut: 括号折线只避让主链，不避让彼此的标注；边数很多时车道标注可能相邻，需要时再引入布局库。 */

const FS: [number, number] = [15, 13], LH: [number, number] = [19, 16], M = 20, AR = 6

type E = { a: number; t: number; label?: string; fail?: boolean }

export function flowEdges(nodes: FlowNode[], edges: FlowEdge[] = []): { adj: E[]; extra: E[] } {
  const idx = new Map(nodes.map((n, i) => [n.id, i]))
  const adj: E[] = [], extra: E[] = []
  for (let i = 1; i < nodes.length; i++) {
    const m = edges.find(e => idx.get(e.from) === i - 1 && idx.get(e.to) === i)
    // 相邻边的 fail：边自身 fail，或两端节点都 fail
    adj.push({ a: i - 1, t: i, label: m?.label, fail: m?.fail || (!!nodes[i - 1].fail && !!nodes[i].fail) || undefined })
  }
  for (const e of edges) {
    const a = idx.get(e.from), t = idx.get(e.to)
    if (a !== undefined && t !== undefined && t !== a + 1) extra.push({ a, t, label: e.label, fail: e.fail })
  }
  return { adj, extra }
}

export function FlowSvg({ block }: { block: { caption: string; nodes: FlowNode[]; edges?: FlowEdge[] } }) {
  const { nodes } = block
  const uid = useId().replace(/:/g, "")
  const sketch = STYLE === "sketch"
  const box = nodeBox(nodes, { minW: 150, maxW: 300, h: 64, fs: FS, lh: LH, pad: 12 }), { w, h } = box
  const { adj, extra } = flowEdges(nodes, block.edges)
  const out = new Array(nodes.length).fill(0)
  for (const e of [...adj, ...extra]) out[e.a]++
  const tb = nodes.length > 5
  const lw = (e: E) => (e.label ? textW(e.label, 12) : 0)

  // 节点位置、边路径、标注位置
  const pos: { x: number; y: number }[] = []
  const paths: { d: string; fail?: boolean }[] = []
  const labels: { x: number; y: number; text: string; anchor: "start" | "middle"; fail?: boolean }[] = []
  let W: number, H: number
  if (tb) {
    const gap = 48, adjRight = Math.max(0, ...adj.map(e => (e.label ? w / 2 + 10 + lw(e) : 0)))
    nodes.forEach((_, i) => pos.push({ x: M, y: M + i * (h + gap) }))
    adj.forEach(e => {
      const x = M + w / 2, y1 = pos[e.a].y + h + 2, y2 = pos[e.t].y - AR
      paths.push({ d: `M${x},${y1} L${x},${y2}`, fail: e.fail })
      if (e.label) labels.push({ x: x + 8, y: (y1 + y2) / 2 + 4, text: e.label, anchor: "start", fail: e.fail })
    })
    let lane = M + Math.max(w, adjRight) + 24
    for (const e of extra) {
      const ya = pos[e.a].y + h / 2, yt = pos[e.t].y + h / 2, xr = M + w
      paths.push({ d: `M${xr},${ya} H${lane} V${yt} H${xr + AR}`, fail: e.fail })
      if (e.label) labels.push({ x: lane + 8, y: (ya + yt) / 2 + 4, text: e.label, anchor: "start", fail: e.fail })
      lane += 24 + (e.label ? lw(e) + 8 : 0)
    }
    W = Math.max(M + w + M, lane - 24 + M, M + w / 2 + 10 + Math.max(0, ...adj.map(lw)) + M)
    H = M * 2 + nodes.length * h + (nodes.length - 1) * gap
  } else {
    const gaps = adj.map(e => Math.max(56, lw(e) + 20))
    let x = M
    nodes.forEach((_, i) => { pos.push({ x, y: M + 14 }); x += w + (gaps[i] ?? 0) })
    adj.forEach(e => {
      const x1 = pos[e.a].x + w + 2, x2 = pos[e.t].x - AR, y = pos[e.a].y + h / 2
      paths.push({ d: `M${x1},${y} L${x2},${y}`, fail: e.fail })
      if (e.label) labels.push({ x: (x1 + x2) / 2, y: y - 8, text: e.label, anchor: "middle", fail: e.fail })
    })
    let yb = M + 14 + h + 26
    for (const e of extra) {
      const xa = pos[e.a].x + w / 2, xt = pos[e.t].x + w / 2, yn = pos[e.a].y + h
      paths.push({ d: `M${xa},${yn} V${yb} H${xt} V${yn + AR}`, fail: e.fail })
      if (e.label) labels.push({ x: (xa + xt) / 2, y: yb + 16, text: e.label, anchor: "middle", fail: e.fail })
      yb += 36
    }
    W = x + M
    H = extra.length ? yb - 36 + 16 + 12 + M : M + 14 + h + M
    // 标注可能越出主链宽度：按所有标注包围盒扩 viewBox
    const right = Math.max(W, ...labels.map(l => l.x + (l.anchor === "middle" ? lw({ label: l.text } as E) / 2 : lw({ label: l.text } as E)) + M))
    W = right
  }

  const stroke = sketch ? "var(--foreground)" : STYLE === "terminal" ? "var(--primary)" : "var(--foreground)"
  const sw = sketch ? 2 : 1.2
  const mk = (fail: boolean) => `${uid}-${fail ? "f" : "n"}`
  return (
    <div data-flow className="flex w-full justify-center">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible" style={{ maxWidth: W * 1.25 }} role="img" aria-label={`${block.caption}：${nodes.map(n => n.label).join(" → ")}`}>
        <defs>
          {[false, true].map(f => (
            <marker key={String(f)} id={mk(f)} viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" orient="auto">
              <path d="M0,0 L10,5 L0,10 z" fill={f ? "var(--destructive)" : stroke} />
            </marker>
          ))}
        </defs>
        {paths.map((p, i) => (
          <path key={i} d={p.d} fill="none" stroke={p.fail ? "var(--destructive)" : stroke} strokeWidth={p.fail ? sw + 1 : sw} strokeLinecap="round" strokeLinejoin="round"
            markerEnd={`url(#${mk(!!p.fail)})`} data-flow-edge data-fail={p.fail || undefined} />
        ))}
        {labels.map((l, i) => (
          <text key={i} x={l.x} y={l.y} textAnchor={l.anchor} fontSize={12} data-edge-label data-fail={l.fail || undefined}
            className={l.fail ? "fill-destructive" : "fill-muted-foreground"}>{l.text}</text>
        ))}
        {nodes.map((n, i) => {
          const p = pos[i], dec = out[i] >= 2, c = n.fail ? "var(--destructive)" : stroke
          const shape = dec
            ? <polygon points={`${p.x + 14},${p.y} ${p.x + w - 14},${p.y} ${p.x + w},${p.y + h / 2} ${p.x + w - 14},${p.y + h} ${p.x + 14},${p.y + h} ${p.x},${p.y + h / 2}`} />
            : <rect x={p.x} y={p.y} width={w} height={h} rx={sketch ? 14 : STYLE === "terminal" ? 0 : 2} />
          return (
            <g key={n.id} data-flow-node data-decision={dec || undefined} data-fail={n.fail || undefined}>
              <g fill={n.fail ? "color-mix(in oklab, var(--destructive) 12%, var(--card))" : "var(--card)"} stroke={c} strokeWidth={n.fail ? sw + 1 : sw} strokeLinejoin="round">{shape}</g>
              <BoxText b={box} i={i} cx={p.x + w / 2} y={p.y} y0={box.detail[i].length ? 28 : box.h / 2 + 5 - (box.label[i].length - 1) * box.lh[0] / 2} gap={20} fs={FS}
                labelProps={{ className: n.fail ? "fill-destructive" : "fill-foreground", fontWeight: STYLE === "paper" ? 500 : 600 }} detailProps={{ className: "fill-muted-foreground" }} />
            </g>
          )
        })}
      </svg>
    </div>
  )
}
