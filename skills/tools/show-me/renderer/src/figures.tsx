import hljs from "highlight.js/lib/core"
import typescript from "highlight.js/lib/languages/typescript"
import bash from "highlight.js/lib/languages/bash"
import json from "highlight.js/lib/languages/json"
import sql from "highlight.js/lib/languages/sql"
import diff from "highlight.js/lib/languages/diff"
import yaml from "highlight.js/lib/languages/yaml"
import python from "highlight.js/lib/languages/python"
import go from "highlight.js/lib/languages/go"
import java from "highlight.js/lib/languages/java"
import xml from "highlight.js/lib/languages/xml"
import markdown from "highlight.js/lib/languages/markdown"
import css from "highlight.js/lib/languages/css"
import c from "highlight.js/lib/languages/c"
import cpp from "highlight.js/lib/languages/cpp"
import rust from "highlight.js/lib/languages/rust"
import shell from "highlight.js/lib/languages/shell"
import { useLayoutEffect, useRef, useState } from "react"
import { Zoomable } from "@/diagram-tools"
import { t } from "@/lang"
import { SOFT, type DiffBlock, type GraphBlock } from "@/types"

hljs.registerLanguage("typescript", typescript)
hljs.registerLanguage("bash", bash)
hljs.registerLanguage("json", json)
hljs.registerLanguage("sql", sql)
// diff 一个包同时覆盖 diff / patch 两种扩展名语义
hljs.registerLanguage("diff", diff)
hljs.registerLanguage("yaml", yaml)
hljs.registerLanguage("python", python)
hljs.registerLanguage("go", go)
hljs.registerLanguage("java", java)
hljs.registerLanguage("xml", xml)
hljs.registerLanguage("markdown", markdown)
hljs.registerLanguage("css", css)
hljs.registerLanguage("c", c)
hljs.registerLanguage("cpp", cpp)
hljs.registerLanguage("rust", rust)
hljs.registerLanguage("shell", shell)

// flow 块自绘在 flow.tsx::FlowSvg（不依赖 mermaid）

const H = 64

// 有向图：LR 横排缩放后说明字号低于 12px 时改为 TB 竖排
export function fitGraph(block: GraphBlock, w: number, h: number, gMain: number, gCross: number, avail: number, minScale: number) {
  const g = graphLayout(block, w, h, gMain, gCross)
  return block.direction !== "TB" && avail > 0 && avail / g.width < minScale ? graphLayout({ ...block, direction: "TB" }, w, h, gMain, gCross) : g
}

// 文字宽度估算：CJK 与全角符号按 1em，其余按 0.62em（等宽字体 0.6em，留余量）
const charW = (ch: string, fs: number) => (/[\u2e80-\uffef]/.test(ch) ? fs : fs * 0.62)
export const textW = (s: string, fs: number) => [...s].reduce((a, ch) => a + charW(ch, fs), 0)

// 自绘图的最大宽度：最多放大到 1.25 倍；高图缩到一屏能看全，但不小于 min 倍（保证图里最小的字 ≥12px）。用 rem，跟随工具栏的字号
export const figWidth = (w: number, h: number, min: number) => `min(${w * 1.25 / 16}rem, max(${w * min / 16}rem, ${80 * w / h}svh))`

// 按宽度折行：ASCII 词整体换行，CJK 逐字可断；单词超宽时先在 / . _ : - 之后断，仍超宽才按字符硬断
export function wrap(text: string, maxW: number, fs: number): string[] {
  const lines: string[] = []
  let cur = ""
  const push = () => { if (cur.trim()) lines.push(cur.trim()); cur = "" }
  for (const tok of text.match(/[\u2e80-\uffef]|\s+|[^\s\u2e80-\uffef]+/g) ?? []) {
    // 行首避头：句读标点超宽也留在上一行末
    if (textW(cur + tok, fs) <= maxW || /^[，。、；：！？）」』,.;:!?)]$/.test(tok)) { cur += tok; continue }
    if (/^\s+$/.test(tok)) { push(); continue }
    push()
    for (const part of tok.match(/[^/._:-]*[/._:-]+|[^/._:-]+/g) ?? []) {
      if (textW(cur + part, fs) > maxW) push()
      for (const ch of part) { if (textW(cur + ch, fs) > maxW) push(); cur += ch }
    }
  }
  push()
  return lines.length ? lines : [""]
}

export type NodeBox = { w: number; h: number; label: string[][]; detail: string[][]; lh: [number, number] }
// 节点统一尺寸：宽度按最长标题加宽（上限 maxW），标题与说明超宽折行，高度取各节点最多行数
// 说明文字只把宽度撑到 detailCap（缺省 minW × 1.25），再长就折行，避免节点过宽把整图缩小
export function nodeBox(items: { label: string; detail?: string }[], o: { minW: number; maxW: number; h: number; fs: [number, number]; lh: [number, number]; pad: number; detailCap?: number }): NodeBox {
  const cap = o.detailCap ?? o.minW * 1.25
  const need = (n: { label: string; detail?: string }) => Math.max(textW(n.label, o.fs[0]), Math.min(textW(n.detail ?? "", o.fs[1]), cap - o.pad * 2)) + o.pad * 2
  // 取整：小数相加的误差会让刚好放得下的文字被判为超宽
  const w = Math.min(o.maxW, Math.ceil(Math.max(o.minW, ...items.map(need))))
  const label = items.map(n => wrap(n.label, w - o.pad * 2, o.fs[0]))
  const detail = items.map(n => (n.detail ? wrap(n.detail, w - o.pad * 2, o.fs[1]) : []))
  const L = Math.max(...label.map(l => l.length)), D = Math.max(1, ...detail.map(d => d.length))
  return { w, h: o.h + (L - 1) * o.lh[0] + (D - 1) * o.lh[1], label, detail, lh: o.lh }
}

// 节点文字：标题首行基线 y0，说明首行基线在标题末行下 gap 处
export function BoxText({ b, i, cx, y, y0, gap, fs, labelProps, detailProps }: {
  b: NodeBox; i: number; cx: number; y: number; y0: number; gap: number; fs: [number, number]
  labelProps?: React.SVGProps<SVGTextElement>; detailProps?: React.SVGProps<SVGTextElement>
}) {
  const L = b.label[i].length, dy = y + y0 + (L - 1) * b.lh[0] + gap
  return <>
    <text x={cx} y={y + y0} textAnchor="middle" fontSize={fs[0]} {...labelProps}>
      {b.label[i].map((t, k) => <tspan key={k} x={cx} dy={k ? b.lh[0] : 0}>{t}</tspan>)}
    </text>
    {b.detail[i].length > 0 && <text x={cx} y={dy} textAnchor="middle" fontSize={fs[1]} {...detailProps}>
      {b.detail[i].map((t, k) => <tspan key={k} x={cx} dy={k ? b.lh[1] : 0}>{t}</tspan>)}
    </text>}
  </>
}

// 有向图分层：层号 = 最长前驱链长度；层内按「车道」排布，节点优先沿用第一个（车道最小的）前驱的车道，被占则取最小空闲车道。
// shortcut: 跨层的长边不绕开中间节点，同车道跨层边可能穿过中间节点；需要时再引入虚拟节点做绕行。
export function graphLayout(block: GraphBlock, w: number, h: number, gMain: number, gCross: number, m = 20) {
  const ids = block.nodes.map(n => n.id), idx = new Map(ids.map((id, i) => [id, i]))
  const es = block.edges.filter(e => idx.has(e.from) && idx.has(e.to)).map(e => ({ ...e, a: idx.get(e.from)!, b: idx.get(e.to)! }))
  const layer = ids.map(() => 0)
  for (let k = 0; k < ids.length; k++) for (const e of es) if (layer[e.a] + 1 > layer[e.b] && layer[e.a] + 1 < ids.length) layer[e.b] = layer[e.a] + 1
  const lane = ids.map(() => -1), used = new Map<number, Set<number>>()
  const order = ids.map((_, i) => i).sort((p, q) => layer[p] - layer[q] || p - q)
  for (const v of order) {
    const taken = used.get(layer[v]) ?? new Set<number>()
    const pre = es.filter(e => e.b === v && lane[e.a] >= 0).map(e => lane[e.a]).sort((p, q) => p - q)
    let l = pre.find(x => !taken.has(x)) ?? 0
    while (taken.has(l)) l++
    lane[v] = l; taken.add(l); used.set(layer[v], taken)
  }
  const tb = block.direction === "TB"
  const pos = ids.map((_, i) => tb
    ? { x: m + lane[i] * (w + gCross), y: m + layer[i] * (h + gMain) }
    : { x: m + layer[i] * (w + gMain), y: m + lane[i] * (h + gCross) })
  const nL = Math.max(...layer) + 1, nC = Math.max(...lane) + 1
  const width = m * 2 + (tb ? nC * w + (nC - 1) * gCross : nL * w + (nL - 1) * gMain)
  const height = m * 2 + (tb ? nL * h + (nL - 1) * gMain : nC * h + (nC - 1) * gCross)
  // 连线：LR 从右边中点到左边中点，TB 从下边中点到上边中点；不同车道用三次贝塞尔，切线沿主方向
  const edges = es.map(e => {
    const p = pos[e.a], q = pos[e.b], g = 6
    const [x1, y1, x2, y2] = tb ? [p.x + w / 2, p.y + h + g, q.x + w / 2, q.y - g] : [p.x + w + g, p.y + h / 2, q.x - g, q.y + h / 2]
    const d = tb ? `M${x1},${y1} C${x1},${(y1 + y2) / 2} ${x2},${(y1 + y2) / 2} ${x2},${y2}` : `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`
    // bend：跨车道的弯曲边，标签放在曲线中点旁，避免压线
    return { d, x1, y1, x2, y2, mx: (x1 + x2) / 2, my: (y1 + y2) / 2, label: e.label, tb, bend: tb ? x1 !== x2 : y1 !== y2 }
  })
  return { pos, lane, layer, edges, width, height }
}

// 沿连线移动的光点，提示走向；只有阅读风与拼图风画，静止时不可见（index.css「阅读风动效」）
export const Pulses = ({ paths }: { paths: string[] }) => SOFT && paths.map((d, i) => <path key={i} d={d} data-pulse aria-hidden pathLength={100} fill="none" stroke="var(--primary)" strokeWidth={3.5} strokeLinecap="round" style={{ "--i": i } as React.CSSProperties} />)

// 科研风 / 程序员风 / 阅读风有向图：科研风细线框，程序员风绿色框线、卡片底色
export function Graph({ block, style }: { block: GraphBlock; style: "paper" | "reader" | "terminal" }) {
  const fs: [number, number] = SOFT ? [16, 14] : [15, 12], box = nodeBox(block.nodes, { minW: 120, maxW: 260, h: H, fs, lh: SOFT ? [21, 18] : [19, 16], pad: 12 })
  const [ref, cw] = useWidth<HTMLDivElement>()
  const g = fitGraph(block, box.w, box.h, 64, 28, cw, 1)
  const stroke = { paper: "var(--foreground)", reader: "var(--muted-foreground)", terminal: "var(--primary)" }[style]
  const id = `garrow-${style}`
  return (
    <Zoomable caption={block.caption}>
    <div ref={ref} className="flex w-full justify-center">
    <svg viewBox={`0 0 ${g.width} ${g.height}`} className="w-full" style={{ maxWidth: figWidth(g.width, g.height, 1) }} role="img" aria-label={block.edges.map(e => `${e.from} → ${e.to}`).join("，")}>
      <defs>
        <marker id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill={stroke} />
        </marker>
      </defs>
      {g.edges.map((e, i) => <path key={i} d={e.d} fill="none" stroke={stroke} strokeWidth={1.2} markerEnd={`url(#${id})`} />)}
      <Pulses paths={g.edges.map(e => e.d)} />
      {g.edges.map((e, i) => e.label && (
        <text key={i} x={e.mx} y={e.bend || e.tb ? e.my + 4 : e.my - 6} dx={e.bend || e.tb ? 8 : 0} textAnchor={e.bend || e.tb ? "start" : "middle"} fontSize={SOFT ? 13.5 : 12} className="fill-muted-foreground">{e.label}</text>
      ))}
      {block.nodes.map((n, i) => (
        <g key={n.id}>
          <rect x={g.pos[i].x} y={g.pos[i].y} width={box.w} height={box.h} rx={{ paper: 2, reader: 12, terminal: 0 }[style]}
            fill={style === "terminal" ? "var(--card)" : "var(--background)"} stroke={stroke} strokeWidth={1} />
          <BoxText b={box} i={i} cx={g.pos[i].x + box.w / 2} y={g.pos[i].y} y0={box.detail[i].length ? 28 : box.h / 2 + 5 - (box.label[i].length - 1) * box.lh[0] / 2} gap={20} fs={fs}
            labelProps={{ className: "fill-foreground", fontWeight: style === "paper" ? 500 : 600 }} detailProps={{ className: "fill-muted-foreground" }} />
        </g>
      ))}
    </svg>
    </div>
    </Zoomable>
  )
}


export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current!
    // 首帧前同步取宽：ResizeObserver 回调异步，到达前宽度为 0 会让 flow/graph 按单排缩成小字
    setW(el.clientWidth)
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}


// 复制文字，返回是否成功；file:// 下 navigator.clipboard 可能不存在或被拒，退回 execCommand
export async function copyText(text: string) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true }
  } catch { /* 走下面的退路 */ }
  const ta = document.createElement("textarea")
  ta.value = text
  ta.style.position = "fixed"
  ta.style.opacity = "0"
  document.body.appendChild(ta)
  try { ta.select(); return document.execCommand("copy") } catch { return false } finally { ta.remove() }
}

// 复制按钮：文字短暂换成结果再还原，读屏软件会读出
export function CopyButton({ text, label, className = "rounded border border-current/40 px-2 py-1 text-xs text-foreground", ...rest }: { text: () => string; label: string; className?: string; "data-copy-source"?: boolean }) {
  const [ok, setOk] = useState<boolean>()
  const timer = useRef(0)
  const copy = async () => {
    const done = await copyText(text())
    setOk(done)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setOk(undefined), done ? 2000 : 6000)
  }
  return <button type="button" className={className} onClick={copy} aria-live="polite" {...rest}>{ok === undefined ? label : ok ? t("已复制", "Copied") : t("没复制成，请手动选中", "Not copied: select it by hand")}</button>
}
const CopyRow = ({ items }: { items: [label: string, text: string][] }) => <div data-copyrow={items.length} className="flex flex-wrap justify-end gap-2 bg-(--code-bg) px-2 pt-2">{items.map(([label, text]) => <CopyButton key={label} text={() => text} label={label} />)}</div>

// 高亮后的 HTML 按行拆开；跨行的标签（多行注释、字符串）在行尾补上闭合、下一行重新打开
function htmlLines(html: string): string[] {
  let open: string[] = []
  return html.split("\n").map(line => {
    const head = open.join("")
    for (const m of line.matchAll(/<span[^>]*>|<\/span>/g)) if (m[0] === "</span>") open = open.slice(0, -1); else open = [...open, m[0]]
    return head + line + "</span>".repeat(open.length)
  })
}

// mark：要突出的行号（从 1 起）
export function Code({ code, lang, mark }: { code: string; lang: string; mark?: number[] }) {
  const html = lang === "text" ? code.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    : hljs.getLanguage(lang) ? hljs.highlight(code, { language: lang }).value : hljs.highlightAuto(code).value
  return (
    <><CopyRow items={[[t("复制", "Copy"), code]]} /><pre className="overflow-x-auto whitespace-pre-wrap bg-(--code-bg) p-4 font-mono text-[13px] leading-relaxed [overflow-wrap:anywhere]">
      <code dangerouslySetInnerHTML={{ __html: mark ? htmlLines(html).map((l, i) => mark.includes(i + 1) ? `<mark data-line>${l || " "}</mark>` : l + "\n").join("") : html }} />
    </pre></>
  )
}

// 叠放图：上层压住下层，最上层（layers[0]）用强调色描边；右侧箭头标注覆盖方向。手机上图会缩到看不清字，改成从上到下的竖排
export function StackFig({ layers, note }: { layers: { label: string; detail: string }[]; note?: string }) {
  const n = layers.length, w = 460, h = 64, step = 48, dx = 28, top = 34
  const arrowX = 20 + (n - 1) * dx + w + 36, H = top + (n - 1) * step + h + 12
  return (
    <>
    <ol data-stack-list className="flex flex-col gap-2 sm:hidden">
      {note && <li className="text-sm text-muted-foreground">↑ {note}</li>}
      {layers.map((l, i) => <li key={i} className={"border bg-background px-4 py-2 " + (SOFT ? "rounded-xl " : "rounded-sm ") + (i ? "border-foreground/60" : "border-2 border-primary")}><p className={"font-semibold" + (i ? "" : " text-primary")}>{l.label}</p><p className="text-sm text-muted-foreground">{l.detail}</p></li>)}
    </ol>
    <svg viewBox={`0 0 ${arrowX + 30} ${H}`} className="mx-auto w-full max-w-[44rem] max-sm:hidden" role="img" aria-label={layers.map(l => l.label).join(" > ")}>
      {layers.map((_, k) => n - 1 - k).map(i => {
        const x = 20 + i * dx, y = top + i * step
        return (
          <g key={i}>
            <rect x={x} y={y} width={w} height={h} rx={SOFT ? 12 : 3} className="fill-background" stroke={i ? "var(--foreground)" : "var(--primary)"} strokeWidth={i ? 1 : 2} />
            <text x={x + 14} y={y + 36} fontSize={15} fontWeight={600} className={i ? "fill-foreground" : "fill-primary"}>{layers[i].label}</text>
            <text x={x + 14} y={y + 55} fontSize={12} className="fill-muted-foreground">{layers[i].detail}</text>
          </g>
        )
      })}
      <defs>
        <marker id="stack-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--foreground)" />
        </marker>
      </defs>
      <line x1={arrowX} y1={H - 14} x2={arrowX} y2={top + 4} stroke="var(--foreground)" strokeWidth={1.2} markerEnd="url(#stack-arrow)" />
      {note && <text x={arrowX} y={18} textAnchor="middle" fontSize={12} className="fill-muted-foreground">{note}</text>}
    </svg>
    </>
  )
}

// 指标卡里的迷你柱：最大值用强调色
export function Spark({ values, className }: { values: number[]; className?: string }) {
  const max = Math.max(...values), w = 6, g = 3
  return (
    <svg viewBox={`0 0 ${values.length * (w + g)} 24`} className={className} aria-hidden>
      {values.map((v, i) => {
        const h = Math.max(1, (v / max) * 22)
        return <rect key={i} x={i * (w + g)} y={24 - h} width={w} height={h} className={v === max ? "fill-primary" : "fill-foreground/70"} />
      })}
    </svg>
  )
}

export const circled = (i: number) => String.fromCodePoint(0x2460 + i)

// 整页线框示意：八个区域按页面结构固定排布，编号 ①–⑧ 与图例一一对应
export function Wireframe({ regions }: { regions: { label: string; detail: string }[] }) {
  const W = 380, H = 500
  const box = (x: number, y: number, w: number, h: number, k: number) =>
    <rect key={`${k}-${x}-${y}`} x={x} y={y} width={w} height={h} rx={2} className="fill-muted" stroke="var(--foreground)" strokeOpacity={0.45} />
  const mark = (x: number, y: number, i: number) => i < regions.length && (
    <g key={`m${i}`}>
      <circle cx={x} cy={y} r={11} fill="var(--primary)" />
      <text x={x} y={y + 4.5} textAnchor="middle" fontSize={13} fontWeight={700} fill="var(--primary-foreground)">{i + 1}</text>
    </g>)
  return (
    <svg viewBox={`0 0 ${W + 30} ${H}`} className="w-full max-w-[26rem]" role="img" aria-label={regions.map((r, i) => circled(i) + r.label).join("，")}>
      <rect x={10} y={6} width={W} height={H - 12} rx={4} className="fill-background" stroke="var(--foreground)" strokeWidth={1.5} />
      {/* ⑧ 水印：斜向平铺 */}
      {[0, 1, 2, 3].map(r => (
        <text key={r} x={40} y={140 + r * 100} fontSize={14} className="fill-foreground" fillOpacity={0.12} transform={`rotate(-30 40 ${140 + r * 100})`}>watermark · watermark · watermark</text>
      ))}
      {box(26, 22, 348, 50, 0)}
      <rect x={38} y={34} width={26} height={26} rx={2} className="fill-background" stroke="var(--foreground)" strokeOpacity={0.45} />
      <rect x={74} y={36} width={170} height={10} className="fill-foreground" fillOpacity={0.55} />
      <rect x={74} y={52} width={230} height={6} className="fill-foreground" fillOpacity={0.25} />
      {box(26, 82, 348, 40, 1)}
      {[0, 1, 2, 3].map(k => box(26 + k * 89, 132, 81, 34, 2))}
      {box(26, 176, 170, 110, 3)}{box(204, 176, 170, 110, 3)}{box(26, 294, 348, 54, 3)}
      {box(26, 358, 348, 36, 4)}
      {box(26, 404, 348, 30, 5)}
      <line x1={10} y1={446} x2={W + 10} y2={446} stroke="var(--foreground)" strokeOpacity={0.45} />
      {[0, 1, 2].map(k => <rect key={k} x={26 + k * 120} y={458} width={100} height={8} className="fill-foreground" fillOpacity={0.3} />)}
      {[[374, 22], [374, 82], [374, 132], [374, 176], [374, 358], [374, 404], [W + 10, 446], [W + 10, 230]].map(([x, y], i) => mark(x, y, i))}
    </svg>
  )
}

// 多栏并排代码块：栏数 = 面板数，窄屏单列
export function CodePanes({ panes, wrap }: { panes: { title: string; lang: string; code: string }[]; wrap: (title: string, lang: string, body: React.ReactNode, i: number) => React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-(--cols)" style={{ "--cols": `repeat(${panes.length}, minmax(0, 1fr))` } as React.CSSProperties}>
      {panes.map((p, i) => <div key={i} className="min-w-0">{wrap(p.title, p.lang, <Code code={p.code} lang={p.lang} />, i)}</div>)}
    </div>
  )
}

// 表格单元格：mono 列等宽显示（kv 缺省第 0 列）
export const cellMono = (b: { type: string; mono?: number[] }) => new Set(b.mono ?? (b.type === "kv" ? [0] : []))

// ---------- diff 块 ----------
// 行：t 为行型；a / b 为旧 / 新文件行号（该侧无此行时 null）
export type DiffRow = { t: "ctx" | "add" | "del" | "gap"; a: number | null; b: number | null; text: string }

// jsdiff 不打包进模板：CLI 按需内联官方 dist（window.Diff），未装时降级为无高亮原文
declare global { interface Window { Diff?: { parsePatch: (s: string) => { hunks: { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[] }[] }[]; diffLines: (a: string, b: string) => { value: string; added?: boolean; removed?: boolean }[] } } }

// unified patch 文本或 before/after 现算，产出统一行序列（data-diff 断言用）；patch 解析失败退回逐行原文
export function diffRows(b: { patch?: string; before?: string; after?: string }): DiffRow[] {
  const rows: DiffRow[] = []
  const add = (t: DiffRow["t"], a: number | null, b: number | null, text: string) => rows.push({ t, a, b, text })
  const D = typeof window === "object" ? window.Diff : undefined
  if (b.patch != null) {
    let files: ReturnType<NonNullable<typeof D>["parsePatch"]>
    try {
      if (!D) throw new Error("未安装")
      files = D.parsePatch(b.patch)
    } catch {
      b.patch.replace(/\n$/, "").split("\n").forEach(text => add("ctx", null, null, text))
      return rows
    }
    for (const f of files) for (const h of f.hunks) {
      let a = h.oldStart, n = h.newStart
      add("gap", null, null, `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`)
      for (const l of h.lines) {
        if (l.startsWith("\\")) continue
        if (l.startsWith("+")) add("add", null, n++, l.slice(1))
        else if (l.startsWith("-")) add("del", a++, null, l.slice(1))
        else add("ctx", a++, n++, l.slice(1))
      }
    }
  } else if (D) {
    let a = 1, n = 1
    for (const c of D.diffLines(b.before ?? "", b.after ?? "")) {
      for (const text of c.value.replace(/\n$/, "").split("\n")) {
        if (c.added) add("add", null, n++, text)
        else if (c.removed) add("del", a++, null, text)
        else add("ctx", a++, n++, text)
      }
    }
  } else {
    // 降级：无 jsdiff 时不现算差异，before 全记删、after 全记增（不识别共同行）
    ;(b.before ?? "").replace(/\n$/, "").split("\n").forEach(text => add("del", rows.length ? null : 1, null, text))
    ;(b.after ?? "").replace(/\n$/, "").split("\n").forEach(text => add("add", null, null, text))
  }
  return rows
}

const SIGN = { add: "+", del: "-", ctx: " ", gap: "" } as const

// side 缺省：单栏，旧、新行号各占一列
function DiffCell({ r, side }: { r?: DiffRow; side?: "a" | "b" }) {
  if (!r) return <div data-diff="empty" className="px-2 py-0 [background:var(--code-bg)]" />
  const nos = side ? [r[side]] : [r.a, r.b]
  return (
    <div data-diff={r.t} className={`flex h-full min-w-0 gap-2 px-2 font-mono text-[13px] leading-6 ${r.t === "add" ? "bg-(--diff-add-bg) text-(--diff-add)" : r.t === "del" ? "bg-(--diff-del-bg) text-(--diff-del)" : r.t === "gap" ? "text-muted-foreground" : ""}`}>
      {nos.map((no, i) => <span key={i} data-no className="min-w-6 shrink-0 select-none text-right text-muted-foreground tabular-nums">{no ?? ""}</span>)}
      <span className="w-2 shrink-0 select-none">{SIGN[r.t]}</span>
      <span className="whitespace-pre-wrap break-all [overflow-wrap:anywhere]">{r.text || " "}</span>
    </div>
  )
}

// diff 块渲染：view 缺省 unified（单栏行序），split 每行一对、左旧右新：连着的一段删除与紧随的一段新增按顺序配对
export function DiffView({ block }: { block: DiffBlock }) {
  const rows = diffRows(block)
  const copy = <CopyRow items={block.patch != null ? [[t("复制", "Copy"), block.patch]] : [[t("复制修改前", "Copy before"), block.before ?? ""], [t("复制修改后", "Copy after"), block.after ?? ""]]} />
  if (!rows.length) return <>{copy}<div className="bg-(--code-bg) p-4 font-mono text-[13px] text-muted-foreground">{t("（无差异）", "(No differences)")}</div></>
  if (block.view !== "split") return <>{copy}{(
    <div className="overflow-x-auto bg-(--code-bg) p-2 font-mono text-[13px] leading-6">
      {rows.map((r, i) => <DiffCell key={i} r={r} />)}
    </div>
  )}</>
  const cells: { a?: DiffRow; b?: DiffRow }[] = []
  for (let i = 0; i < rows.length;) {
    const take = (k: DiffRow["t"]) => { const out: DiffRow[] = []; while (rows[i]?.t === k) out.push(rows[i++]!); return out }
    const del = take("del"), add = take("add")
    for (let k = 0; k < Math.max(del.length, add.length); k++) cells.push({ a: del[k], b: add[k] })
    if (!del.length && !add.length) { const r = rows[i++]!; cells.push({ a: r, b: r }) }
  }
  return <>{copy}{(
    <div className="overflow-x-auto bg-(--code-bg) p-2 font-mono text-[13px] leading-6">
      <div>
        {cells.map((c, i) => <div key={i} data-diff-pair className="flex min-w-0"><div className="min-w-0 flex-1 border-r border-border/40"><DiffCell r={c.a} side="a" /></div><div className="min-w-0 flex-1"><DiffCell r={c.b} side="b" /></div></div>)}
      </div>
    </div>
  )}</>
}
