import { Fragment, useEffect, useState } from "react"
import type { ReactNode } from "react"
import type { Block, Kpi, Page } from "@/types"
import { cn } from "@/lib/utils"

// 图、表、清单各自编号；三种风格共用同一套编号
export function numbering(blocks: Block[]) {
  const c = { fig: 0, tab: 0, lst: 0, sec: 0 }
  return blocks.map(b =>
    b.type === "flow" || b.type === "graph" || b.type === "chart" || b.type === "stack" || b.type === "wireframe" || b.type === "image" || b.type === "mermaid" || b.type === "diff" ? ++c.fig
    : b.type === "table" || b.type === "kv" ? ++c.tab
    : b.type === "code" || b.type === "codes" ? ++c.lst
    : b.type === "heading" ? ++c.sec : 0)
}

// lead：带标题节的第一块是 paragraph，即本节结论句（写作规则「每节第一句写本节结论」），渲染加粗
export type Item = { b: Block; i: number; n: number; lead?: boolean }
export type Section = { title?: string; n: number | string; items: Item[]; part?: boolean; appendix?: boolean }

// 按 heading 切节；正文单栏，节按顺序纵向排列
export function sections(blocks: Block[]): Section[] {
  const nums = numbering(blocks)
  const out: Section[] = []
  blocks.forEach((b, i) => {
    if (b.type === "heading") out.push({ title: b.text.replace(/^#{1,6}\s+/, ""), n: b.num ?? nums[i], items: [], part: b.level === 1, appendix: b.appendix })
    else {
      if (!out.length) out.push({ n: 0, items: [] })
      const s = out[out.length - 1]
      s.items.push({ b, i, n: nums[i], lead: !!s.title && !s.items.length && b.type === "paragraph" })
    }
  })
  return out
}

// 正文面板单栏纵排（替代原先 ≥1440px 两列网格，阅读顺序唯一）
export function SectionGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-8", className)}>{children}</div>
}

// 附录节（heading.appendix）默认折叠：节标题放进 <summary>，点开才显示正文；非附录节原样输出标题与正文
export function Fold({ s, head, className, children }: { s: Section; head: React.ReactNode; className?: string; children: React.ReactNode }) {
  if (!s.appendix) return <>{head}{children}</>
  return (
    <details data-appendix>
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">{head}<span className="text-sm opacity-70">附录 · 点击展开</span></summary>
      <div className={className}>{children}</div>
    </details>
  )
}

// 来源条目：http(s) 与本地路径都渲染成文字链接（条目标题作链接文字，不暴露裸 URL）；
// 浏览器无法探测 file:// 目标是否存在，本地链接只在生成方核实目标存在并写入 references[].link
// （相对 HTML 文件位置的路径）时生成，未给 link 的本地路径保持纯文本。source 字符串本身不变，兼容旧数据
export function SourceRef({ r, mono }: { r: Page["references"][number]; mono?: boolean }) {
  const href = /^https?:\/\//i.test(r.source) ? r.source : r.link
  return href
    ? <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-2">{r.text}</a>
    : <>{r.text} — <span className={mono ? "font-mono" : undefined}>{r.source}</span></>
}

// 不安全链接和不成对的语法保持原文；代码片段内不解析其他语法。
export type MdSeg = { t: "text" | "strong" | "em" | "code"; v: string } | { t: "link"; v: string; href: string }
export function mdSegments(text: string): MdSeg[] {
  // 暂存零宽水印以免拆散语法，再放回可见文字中，保留复制溯源。
  const marks = text.match(/⁠[​‌]{8,}⁠/g) ?? []
  const clean = text.replace(/⁠[​‌]{8,}⁠/g, "")
  const out: MdSeg[] = []
  let last = 0
  const pattern = /`([^`\n]+)`|\[([^\]\n]+)\]\(([^()\s]+)\)|\*\*([^*\n]+)\*\*|(?<!\w)__([^_\n]+)__(?!\w)|(?<!\*)\*([^*\n]+)\*(?!\*)|(?<!\w)_([^_\n]+)_(?!\w)/g
  for (const m of clean.matchAll(pattern)) {
    if (m[3] && (m[3].startsWith("//") || (/^[a-z][a-z0-9+.-]*:/i.test(m[3]) && !/^https?:\/\//i.test(m[3])))) continue
    if (m.index > last) out.push({ t: "text", v: clean.slice(last, m.index) })
    if (m[1]) out.push({ t: "code", v: m[1] })
    else if (m[2]) out.push({ t: "link", v: m[2], href: m[3] })
    else if (m[4] || m[5]) out.push({ t: "strong", v: m[4] || m[5] })
    else out.push({ t: "em", v: m[6] || m[7] })
    last = m.index + m[0].length
  }
  if (last < clean.length) out.push({ t: "text", v: clean.slice(last) })
  // 零宽水印放回末段，复制正文仍可 decode 溯源
  if (out.length && marks.length) out[out.length - 1].v += marks.join("")
  return out
}

// hex 色值（#D8F36A、#9EB9E5 这类）就地显示成实际颜色：小色块 + 原文本，所有行内文字载体共用
function colorChips(v: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const m of v.matchAll(/#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g)) {
    if (m.index > last) out.push(v.slice(last, m.index))
    out.push(
      <span key={m.index} data-color-chip style={{ display: "inline-flex", alignItems: "center", gap: "0.3em", whiteSpace: "nowrap" }}>
        <span aria-hidden style={{ display: "inline-block", width: "0.9em", height: "0.9em", borderRadius: "0.15em", boxShadow: "0 0 0 1px rgba(128,128,128,.5)", backgroundColor: m[0] }} />
        {m[0]}
      </span>
    )
    last = m.index + m[0].length
  }
  if (last < v.length) out.push(v.slice(last))
  return out
}

function segmentContent(s: MdSeg) {
  if (s.t === "strong") return <strong>{colorChips(s.v)}</strong>
  if (s.t === "em") return <em>{colorChips(s.v)}</em>
  if (s.t === "code") return <code>{colorChips(s.v)}</code>
  return colorChips(s.v)
}

// 表格单元格与表头里的行内 Markdown 渲染
// 状态徽标：单元格以「✓ / ✗ / ! 」前缀标记状态（JSON 仍是纯字符串），渲染成 ok / bad / warn 徽标，徽标后跟剩余文本
export function CellText({ text }: { text: string }) {
  const m = /^([✓✗!]) ([\s\S]+)$/.exec(text)
  if (!m) return <InlineText text={text} />
  const tone = m[1] === "✓" ? "ok" : m[1] === "✗" ? "bad" : "warn"
  return <span data-badge={tone}><InlineText text={m[2]} /></span>
}

// 正文文字载体的行内 Markdown（粗体/斜体/行内码/链接）：三风格共用；text 缺省不渲染
export function InlineText({ text }: { text?: string }) {
  if (!text) return null
  return <>{mdSegments(text).map((s, i) => <Fragment key={i}>{s.t === "link"
    ? <a href={s.href} target="_blank" rel="noreferrer" className="underline underline-offset-2">{s.v}</a>
    : segmentContent(s)}</Fragment>)}</>
}

// 证据状态徽标：文字由 CSS 的 attr() 画出，不进正文文本节点（复制与读屏取正文时不夹带）
export function Evidence({ v }: { v?: string }) {
  return v ? <span data-evidence={v} role="note" aria-label={"证据状态：" + v} /> : null
}

// 安全 HTML 片段：CLI 已按白名单清理（见 scripts/sanitize-html.mts），这里原样插入
export function HtmlFragment({ html }: { html: string }) {
  return <div data-html className="show-me-html" dangerouslySetInnerHTML={{ __html: html }} />
}

// 节锚点：目录链接 href="#sec-<序号>" 对应各风格 <section id>；文末结论固定 sec-end
export const secId = (si: number) => "sec-" + si
export const END_ID = "sec-end"
// 节层级：节号里的点数（"3.1" → 1），目录缩进与各风格标题字号共用
export const depthOf = (n: number | string) => String(n).split(".").length - 1
// depth：节号里的点数（"3.1" → 1），目录按它缩进；part 为 level:1 分部标题
export type TocEntry = { id: string; num: string; label: string; depth?: number; part?: boolean }
export const tocEntries = (page: Page): TocEntry[] => [
  ...sections(page.blocks).flatMap((s, si) => (s.title ? [{ id: secId(si), num: s.n ? s.n + "　" : "", label: s.title, depth: depthOf(s.n), part: s.part }] : [])),
  ...(page.conclusion ? [{ id: END_ID, num: "", label: "结论" }] : []),
]

// 当前节：视口上部 30% 内最靠上的节
function useActive(ids: string[]) {
  const [active, setActive] = useState(ids[0])
  useEffect(() => {
    const io = new IntersectionObserver(es => {
      const v = es.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
      if (v) setActive(v.target.id)
    }, { rootMargin: "0px 0px -70% 0px" })
    ids.forEach(id => { const el = document.getElementById(id); if (el) io.observe(el) })
    return () => io.disconnect()
  }, [ids.join()])
  return active
}

// 目录项里的节标题可含 Markdown 链接：普通文字段锚到节，链接段直达目标（<a> 不嵌套，样式上移到 li）
function TocList({ entries, active }: { entries: TocEntry[]; active?: string }) {
  return (
    <ol className="flex flex-col gap-1">
      {entries.map(e => {
        const segs = mdSegments(e.label)
        if (!segs.some(s => s.t === "text")) segs.unshift({ t: "text", v: "" })
        let numDone = false
        return (
          <li key={e.id} style={e.depth ? { marginLeft: e.depth * 1.25 + "rem" } : undefined} className={cn("rounded-sm border-l-2 border-transparent px-2 py-1 leading-5 opacity-75 hover:opacity-100", e.part && "font-bold opacity-100", e.id === active && "border-primary font-bold text-primary opacity-100")}>
            {segs.map((sg, i) => {
              if (sg.t === "link") return <a key={i} href={sg.href} target="_blank" rel="noreferrer" className="underline underline-offset-2">{sg.v}</a>
              const num = numDone ? "" : e.num
              numDone = true
              return <a key={i} href={"#" + e.id} aria-current={e.id === active ? "location" : undefined}>{num}{segmentContent(sg)}</a>
            })}
          </li>
        )
      })}
    </ol>
  )
}

// 左侧目录 + 正文（参考 GitHub Docs / mdBook）：≥1024px 目录固定在左栏、随滚动高亮当前节；窄屏收进正文顶部可展开的「目录」
export function TocLayout({ page, children }: { page: Page; children: React.ReactNode }) {
  const entries = tocEntries(page)
  const active = useActive(entries.map(e => e.id))
  return (
    <div data-toclayout className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="hidden border-r border-current/15 lg:block">
        <nav data-toc="side" aria-label="目录" className="sticky top-0 max-h-svh overflow-y-auto px-4 py-8 font-heading text-sm">
          <p className="mb-3 px-2 text-xs tracking-widest opacity-60">目录</p>
          <TocList entries={entries} active={active} />
        </nav>
      </aside>
      <div className="min-w-0">
        <details data-toc="top" className="border-b border-current/15 px-8 py-3 font-heading text-sm lg:hidden">
          <summary className="cursor-pointer">目录</summary>
          <nav aria-label="目录" className="pt-2"><TocList entries={entries} /></nav>
        </details>
        {children}
      </div>
    </div>
  )
}

// 正文不限宽（用户要求）：measure 保留为空串占位，调用点模板引用不需逐处删
export const measure = ""

// 指标卡只取内容显式给出的 kpis；缺省或 [] 不显示
export const kpis = (page: Page): Kpi[] => page.kpis ?? []
