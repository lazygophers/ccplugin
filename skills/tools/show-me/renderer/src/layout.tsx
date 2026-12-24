import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { SOFT, STYLE, TILES, type Block, type Kpi, type Page } from "@/types"
import { cn } from "@/lib/utils"
import { contentLang, t } from "@/lang"
import { RawText, Safe } from "@/safe"
import { hashId, load, save } from "@/store"

// lead：带标题节的第一块是 paragraph，即本节结论句（写作规则「每节第一句写本节结论」），渲染加粗；kids：嵌入的 Markdown 里的块
export type Item = { b: Block; i: number; n: number; lead?: boolean; kids?: Item[] }
export type Section = { title?: string; n: number | string; items: Item[]; part?: boolean; appendix?: boolean }

// 图、表、清单、公式各自编号；各风格共用同一套编号。嵌入的 Markdown 里的图表接着外面的号往下排，它的标题不占节号
const KIND: Partial<Record<Block["type"], "fig" | "tab" | "lst" | "eq">> = { flow: "fig", graph: "fig", chart: "fig", stack: "fig", wireframe: "fig", image: "fig", mermaid: "fig", diff: "lst", table: "tab", kv: "tab", code: "lst", codes: "lst", math: "eq" }

// 按 heading 切节；正文单栏，节按顺序纵向排列
export function sections(blocks: Block[]): Section[] {
  const c = { fig: 0, tab: 0, lst: 0, eq: 0 }
  let sec = 0
  const item = (b: Block, i: number): Item => { const k = KIND[b.type]; return { b, i, n: k ? ++c[k] : 0, ...(b.type === "embed" ? { kids: b.blocks.map(item) } : {}) } }
  const out: Section[] = []
  blocks.forEach((b, i) => {
    if (b.type === "heading") { if (b.level !== 1) sec++; out.push({ title: b.text.replace(/^#{1,6}\s+/, ""), n: b.num ?? (b.level === 1 ? 0 : sec), items: [], part: b.level === 1, appendix: b.appendix }) }
    else {
      if (!out.length) out.push({ n: 0, items: [] })
      const s = out[out.length - 1]
      s.items.push({ ...item(b, i), lead: !!s.title && !s.items.length && b.type === "paragraph" })
    }
  })
  return out
}

// 正文面板单栏纵排（替代原先 ≥1440px 两列网格，阅读顺序唯一）
export function SectionGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-8", className)}>{children}</div>
}

// 附录节（heading.appendix）默认折叠：节标题放进 <summary>，点开才显示正文；从目录或 #地址 进来时由 reveal 展开，打印时由 useReveal 全部展开
// 标题里已写「附录」就不再重复；开合文字与箭头随 <details open> 切换，不另存状态
export function Fold({ s, head, className, children }: { s: Section; head: React.ReactNode; className?: string; children: React.ReactNode }) {
  const body = <Safe fallback={<RawText of={s.items.map(x => x.b)} />}>{children}</Safe>
  if (!s.appendix) return <>{head}{body}</>
  return (
    <details data-appendix className="group">
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">{head}<span className="inline-flex items-center gap-1 text-sm opacity-80 print:hidden"><Chevron className="group-open:rotate-90" />{!/附录|appendix/i.test(s.title ?? "") && t("附录 · ", "Appendix · ")}<span className="group-open:hidden">{t("点击展开", "Click to open")}</span><span className="hidden group-open:inline">{t("点击收起", "Click to close")}</span></span></summary>
      <div className={className}>{body}</div>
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

// 行内公式：LaTeX → MathML，由 CLI 转好写进 page.math，App 渲染前登记
let inlineMath: Record<string, string> = {}
export const setInlineMath = (m: Page["math"]) => { inlineMath = m ?? {} }

// 不安全链接和不成对的语法保持原文；代码片段内不解析其他语法。
export type MdSeg = { t: "text" | "strong" | "em" | "code" | "math"; v: string } | { t: "link"; v: string; href: string }
export function mdSegments(text: string): MdSeg[] {
  // 暂存零宽水印以免拆散语法，再放回可见文字中，保留复制溯源。
  const marks = text.match(/⁠[​‌]{8,}⁠/g) ?? []
  const clean = text.replace(/⁠[​‌]{8,}⁠/g, "")
  const out: MdSeg[] = []
  let last = 0
  const pattern = /`([^`\n]+)`|\[([^\]\n]+)\]\(([^()\s]+)\)|\*\*([^*\n]+)\*\*|(?<!\w)__([^_\n]+)__(?!\w)|(?<!\*)\*([^*\n]+)\*(?!\*)|(?<!\w)_([^_\n]+)_(?!\w)|\$(?![\s$])((?:\\.|[^$\\\n`])+?)(?<![\s\\])\$(?![\w$])/g
  for (const m of clean.matchAll(pattern)) {
    if (m[3] && (m[3].startsWith("//") || (/^[a-z][a-z0-9+.-]*:/i.test(m[3]) && !/^https?:\/\//i.test(m[3])))) continue
    if (m[8] && !inlineMath[m[8]]) continue
    if (m.index > last) out.push({ t: "text", v: clean.slice(last, m.index) })
    if (m[8]) out.push({ t: "math", v: m[8] })
    else if (m[1]) out.push({ t: "code", v: m[1] })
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

// 大标题按词换行：在词与词之间放可断点，配合 word-break: keep-all，避免「季 / 度」这样拆开；标点前不放，不会落到行首
const words = typeof Intl === "object" && "Segmenter" in Intl ? new Intl.Segmenter("zh", { granularity: "word" }) : null
// 这些字跟着前面的词走，不放到下一行开头：「结账排队 / 的原因」「数据 / 库」
const TAIL = /^[的了着过地得们吗呢吧库表率数量器端层页性化者员]$/
export function Phrase({ text }: { text: string }) {
  if (!words) return <InlineText text={text} />
  return <span className="break-keep [overflow-wrap:anywhere]">{mdSegments(text).map((s, i) => <Fragment key={i}>{s.t === "text"
    ? [...words.segment(s.v)].map((w, j) => <Fragment key={j}>{j > 0 && w.isWordLike && !TAIL.test(w.segment) && <wbr />}{w.segment}</Fragment>)
    : <InlineSeg s={s} />}</Fragment>)}</span>
}

// 节标题：带状态徽标的照旧，其余按词换行
export const HeadText = ({ text }: { text: string }) => (/^[✓✗!] /.test(text) ? <CellText text={text} /> : <Phrase text={text} />)

// 第一句在哪里结束：跳过代码、链接与粗体里面的句号；不足 6 个字的开头（如「结论。」）并入下一句
export function firstSentence(text: string): [string, string] {
  for (const m of text.matchAll(/`[^`\n]*`|\$[^$\n]+\$|\[[^\]\n]*\]\([^()\s]*\)|\*\*[^*\n]+\*\*|[。！？][」』”）]*(?:\[\^\d+\]\(#ref-\d+\))*|[.!?](?=\s)/g)) {
    const end = m.index + m[0].length, seen = text.slice(0, end).replace(/[\u200b-\u200d\u2060]/g, "").length // 隐水印字符不算字数
    if (/^[。！？.!?]|[。！？]\*\*$/.test(m[0]) && seen >= 6) return [text.slice(0, end), text.slice(end)]
  }
  return [text, ""]
}

function segmentContent(s: MdSeg) {
  if (s.t === "strong") return <strong>{colorChips(s.v)}</strong>
  if (s.t === "em") return <em>{colorChips(s.v)}</em>
  if (s.t === "math") return <span data-math-inline dangerouslySetInnerHTML={{ __html: inlineMath[s.v]! }} />
  if (s.t === "code") return <code>{colorChips(s.v)}</code>
  return colorChips(s.v)
}

// 表格单元格与表头里的行内 Markdown 渲染
// 状态徽标：单元格以「✓ / ✗ / ! 」前缀标记状态（JSON 仍是纯字符串），渲染成 ok / bad / warn 徽标，徽标后跟剩余文本
export function CellText({ text }: { text: string }) {
  const m = /^([✓✗!]) ([\s\S]+)$/.exec(text)
  // 没有空格的长串在串中间断开，否则一格就能把整张表撑到屏幕外
  if (!m) return /[^\s\u2e80-\uffef]{31,}/.test(text) ? <span data-longword><InlineText text={text} /></span> : <InlineText text={text} />
  const tone = m[1] === "✓" ? "ok" : m[1] === "✗" ? "bad" : "warn"
  return <span data-badge={tone}><InlineText text={m[2]} /></span>
}

// 正文文字载体的行内 Markdown（粗体/斜体/行内码/链接）：各风格共用；text 缺省不渲染
export function InlineText({ text }: { text?: string }) {
  if (!text) return null
  return <>{mdSegments(text).map((s, i) => <InlineSeg key={i} s={s} />)}</>
}
// 脚注标记（CLI 写成 [^1](#ref-1)）：上标数字，点了跳到文末那条出处；出处在收起的附录里就先展开
const InlineSeg = ({ s }: { s: MdSeg }) => s.t === "link" && s.href.startsWith("#ref-")
  ? <sup data-cite><a href={s.href} onClick={() => reveal(s.href.slice(1))} aria-label={t("出处 ", "Source ") + s.v.slice(1)}>{s.v.slice(1)}</a></sup>
  : s.t === "link"
  ? <a href={s.href} target="_blank" rel="noreferrer" className="underline underline-offset-2">{s.v}</a>
  : <>{segmentContent(s)}</>

// 证据状态徽标：文字由 CSS 的 attr() 画出，不进正文文本节点（复制与读屏取正文时不夹带）
export function Evidence({ v }: { v?: string }) {
  if (!v) return null
  const text = t(v, ({ 代码事实: "From code", 官方契约: "Official docs", 未证实: "Unverified" } as Record<string, string>)[v] ?? v)
  return <span data-evidence={v} data-text={text} role="note" aria-label={t("证据状态：", "Evidence: ") + text} />
}

// 安全 HTML 片段：CLI 已按白名单清理（见 scripts/sanitize-html.mts），这里原样插入
export function HtmlFragment({ html }: { html: string }) {
  return <div data-html className="show-me-html" dangerouslySetInnerHTML={{ __html: html }} />
}

// 公式块：太长时自己横向滚动；指到（或用键盘停在）说明里的符号，公式里同一个符号跟着亮
export function MathView({ b }: { b: Extract<Block, { type: "math" }> }) {
  const [hot, setHot] = useState<number>()
  return (
    <div data-math data-hot={hot}>
      <div data-eq tabIndex={0} role="group" aria-label={t("公式", "Formula")} dangerouslySetInnerHTML={{ __html: b.html }} />
      {b.vars && <ul data-vars aria-label={t("符号说明", "Symbols")}>{b.vars.map((v, i) => (
        <li key={i} tabIndex={0} onPointerEnter={() => setHot(v.n)} onPointerLeave={() => setHot(undefined)} onFocus={() => setHot(v.n)} onBlur={() => setHot(undefined)}>
          <span data-v={v.n} dangerouslySetInnerHTML={{ __html: v.html }} /><span><InlineText text={v.text} /></span>
        </li>))}</ul>}
    </div>
  )
}

// 嵌入的 Markdown：左侧一条竖线与文件名标明范围，里面的块按本风格照常画
export function Embed({ it, render }: { it: Item; render: (x: Item) => ReactNode }) {
  const b = it.b as Extract<Block, { type: "embed" }>
  return (
    <section data-embed aria-label={t("嵌入的文档：", "Embedded document: ") + (b.caption ?? b.filename ?? "")}>
      {(b.caption || b.filename) && <p data-embed-name>{b.caption && <b><InlineText text={b.caption} /></b>}{b.filename && <code>{b.filename}</code>}</p>}
      {it.kids!.map(x => x.b.type === "heading"
        ? <p key={x.i} role="heading" aria-level={x.b.num?.includes(".") ? 5 : 4} data-embed-heading={x.b.num?.includes(".") ? "sub" : ""}><InlineText text={x.b.text} /></p>
        : <div key={x.i} data-block={x.b.type}>{(STYLE === "paper" || STYLE === "terminal") && pointOf(x.b) && <p data-point className="mb-2 font-semibold"><InlineText text={pointOf(x.b)} /></p>}{render(x)}</div>)}
      {b.note && <p data-note><InlineText text={b.note} /></p>}
    </section>
  )
}

// 节锚点：目录链接 href="#sec-<序号>" 对应各风格 <section id>；文末结论固定 sec-end
export const secId = (si: number) => "sec-" + si
export const END_ID = "sec-end"
// 状态写着「待…」时，页头的状态标签跳到标题写明要读者决定的那一节；没有这样的节就不跳
export function decisionId(page: Page) {
  if (!/待|需|pending|open|review/i.test(page.meta.status ?? "")) return
  const i = sections(page.blocks).findIndex(s => /待(确认|决定|拍板|定|[你您])|[你您]来?(定|决定|确认|拍板|选)|需要?[你您]|decision|decide|need.{0,8}you/i.test(s.title ?? ""))
  return i < 0 ? undefined : secId(i)
}
// 节层级：节号里的点数（"3.1" → 1），目录缩进与各风格标题字号共用
export const depthOf = (n: number | string) => String(n).split(".").length - 1
// depth：节号里的点数（"3.1" → 1），目录按它缩进；part 为 level:1 分部标题
export const Heading = ({ n, className, children }: { n: number | string; className: string; children: ReactNode }) => {
  const Tag = (["h2", "h3", "h4"] as const)[Math.min(depthOf(n), 2)]!
  return <Tag className={className}>{children}</Tag>
}
// 锚点落点：窄屏给固定在顶端的目录栏让位
export const anchor = TILES ? "" : "scroll-mt-[56px] lg:scroll-mt-[24px]"
export type TocEntry = { id: string; num: string; label: string; depth?: number; part?: boolean }
// 文末结论放在第几节之前：阅读风与拼图风放在末尾那几个附录之前，读者不会把附录当成结尾；其余风格放在最后
export const endAt = (secs: Section[]) => (SOFT ? secs.findLastIndex(s => !s.appendix) + 1 : secs.length)
export function tocEntries(page: Page): TocEntry[] {
  const secs = sections(page.blocks), end = page.conclusion ? [{ id: END_ID, num: "", label: t("结论", "Conclusion") }] : []
  const list = secs.map((s, si) => (s.title ? [{ id: secId(si), num: s.n ? s.n + "　" : "", label: s.title, depth: depthOf(s.n), part: s.part }] : []))
  return [...list.slice(0, endAt(secs)).flat(), ...end, ...list.slice(endAt(secs)).flat()]
}

// 当前节：已滚过视口顶部 LINE 像素处的最后一节；还没到第一节时为 undefined。每次滚动重算，点目录、往回滚、跳转都准确
// 滚到页底时靠后的短节到不了顶部：刚点过的那一节优先，否则算最后一节
const LINE = TILES ? 90 : 64
function useActive(ids: string[]) {
  const [active, setActive] = useState<string>()
  useEffect(() => {
    const top = (id: string) => document.getElementById(id)?.getBoundingClientRect().top ?? Infinity
    const pick = () => {
      let cur = ids.filter(id => top(id) <= LINE).pop()
      if (scrollY + innerHeight >= document.documentElement.scrollHeight - 2) {
        const hash = hashId()
        if (ids.includes(hash) && top(hash) > LINE && top(hash) < innerHeight) cur = hash
        else if (scrollY > 0) cur = ids[ids.length - 1]
      }
      setActive(cur)
    }
    pick()
    const events = ["scroll", "resize", "hashchange"]
    events.forEach(e => addEventListener(e, pick, { passive: true }))
    return () => events.forEach(e => removeEventListener(e, pick))
  }, [ids.join()])
  return active
}

// 到某一节：那一节是收起的附录就展开
export const reveal = (id: string) => { const el = document.getElementById(id), d = el?.querySelector<HTMLDetailsElement>("details[data-appendix]") ?? el?.closest<HTMLDetailsElement>("details[data-appendix]"); if (d) d.open = true }
// 带 #节 的地址首次打开或刷新时，正文由脚本画出，浏览器自己跳不到：画好后补跳；上方的图随后画完会把这一节推走，3 秒内跟着重新对齐，读者一操作就停。打印前展开全部附录，打印后恢复
function useReveal() {
  useEffect(() => {
    const id = hashId, onHash = () => reveal(id())
    const target = id() ? document.getElementById(id()) : null, stops = ["wheel", "touchstart", "pointerdown", "keydown"]
    const ro = new ResizeObserver(() => target?.scrollIntoView())
    const stop = () => { ro.disconnect(); stops.forEach(k => removeEventListener(k, stop)) }
    if (target) { onHash(); ro.observe(document.getElementById("main")!); stops.forEach(k => addEventListener(k, stop, { passive: true })); setTimeout(stop, 3000) }
    let opened: HTMLDetailsElement[] = []
    const before = () => { opened = [...document.querySelectorAll<HTMLDetailsElement>("details[data-appendix]:not([open])")]; opened.forEach(d => { d.open = true }) }
    const after = () => { opened.forEach(d => { d.open = false }); opened = [] }
    const on = { hashchange: onHash, beforeprint: before, afterprint: after }
    Object.entries(on).forEach(([k, f]) => addEventListener(k, f))
    return () => { stop(); Object.entries(on).forEach(([k, f]) => removeEventListener(k, f)) }
  }, [])
}

// 目录项里的节标题可含 Markdown 链接：普通文字段锚到节，链接段直达目标（<a> 不嵌套，样式上移到 li）
// 有下级的条目右侧带折叠按钮；当前节被收起时，高亮落在还看得见的上级条目上
function TocList({ entries, active }: { entries: TocEntry[]; active?: string }) {
  const [shut, setShut] = useState<string[]>([])
  const level = (e: TocEntry) => (e.part ? -1 : e.depth ?? 0)
  // 每一项的上级链：往前找层级更浅的最近一项，逐级向上
  const ups = entries.map((e, i) => {
    const out: string[] = []
    for (let k = i - 1, l = level(e); k >= 0; k--) if (level(entries[k]!) < l && entries[k]!.id !== END_ID) { out.unshift(entries[k]!.id); l = level(entries[k]!) }
    return e.id === END_ID ? [] : out
  })
  const at = entries.findIndex(e => e.id === active)
  const shown = at < 0 ? active : ups[at]!.find(id => shut.includes(id)) ?? active
  // 目录比屏幕高时，跟着当前节滚动；只滚目录自己，底部避开工具栏
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const li = list.current!.querySelector("[aria-current]")?.closest("li"), nav = list.current!.closest("nav")!
    if (!li?.offsetParent) return
    const a = li.getBoundingClientRect(), n = nav.getBoundingClientRect()
    if (a.top < n.top + 8) nav.scrollTop -= n.top + 8 - a.top
    else if (a.bottom > n.bottom - 96) nav.scrollTop += a.bottom - n.bottom + 96
  }, [shown])
  return (
    <ol ref={list} className="flex flex-col gap-1">
      {entries.map((e, i) => {
        if (ups[i]!.some(id => shut.includes(id))) return null
        const open = !shut.includes(e.id), kids = ups[i + 1]?.includes(e.id)
        const segs = mdSegments(e.label)
        if (!segs.some(s => s.t === "text")) segs.unshift({ t: "text", v: "" })
        let numDone = false
        return (
          <li key={e.id} style={e.depth ? { marginLeft: e.depth * 1.25 + "rem" } : undefined} className={cn("relative rounded-sm border-l-2 border-transparent px-2 leading-5 opacity-75 lg:py-1 hover:opacity-100", kids && "pr-11 lg:pr-7", e.part && "font-bold opacity-100", e.id === shown && "border-primary font-bold text-primary opacity-100")}>
            {segs.map((sg, i) => {
              if (sg.t === "link") return <a key={i} href={sg.href} target="_blank" rel="noreferrer" className="relative underline underline-offset-2">{sg.v}</a>
              const num = numDone ? "" : e.num, first = !numDone
              numDone = true
              return <a key={i} href={"#" + e.id} onClick={() => reveal(e.id)} className={cn("inline-block py-3 lg:inline lg:py-0", first && "before:absolute before:inset-0")} aria-current={e.id === shown ? "location" : undefined}>{num}{segmentContent(sg)}</a>
            })}
            {kids && <button type="button" data-toc-branch aria-expanded={open} aria-label={t(open ? "收起下级：" : "展开下级：", open ? "Collapse: " : "Expand: ") + mdSegments(e.label).map(s => s.v).join("")} onClick={() => setShut(open ? [...shut, e.id] : shut.filter(x => x !== e.id))} className="absolute top-0 right-0 grid place-items-center hover:bg-muted lg:size-7"><Chevron className={open ? "rotate-90" : ""} /></button>}
          </li>
        )
      })}
    </ol>
  )
}

const Chevron = ({ className }: { className: string }) => <svg aria-hidden viewBox="0 0 16 16" className={cn("size-4 transition-transform motion-reduce:transition-none", className)}><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>

// 宽屏左栏收起后只留一条窄边；宽度由 index.css 的 --toc 决定，目录、工具栏、页脚共用。读者的选择记在 localStorage
const TOC_KEY = "showme-toc"
function useRail() {
  const [rail, setRail] = useState(() => load(TOC_KEY) === "closed")
  useLayoutEffect(() => {
    document.documentElement.dataset.rail = rail ? "closed" : "open"
    save(TOC_KEY, rail ? "closed" : "open")
  }, [rail])
  return [rail, () => setRail(!rail)] as const
}

// 左侧目录 + 正文（参考 GitHub Docs / mdBook）：≥1024px 目录固定在左栏、随滚动高亮当前节；窄屏收进正文顶部可展开的「目录」
export function TocLayout({ page, tools, children }: { page: Page; tools: React.ReactNode; children: React.ReactNode }) {
  useReveal()
  const entries = tocEntries(page)
  const active = useActive(entries.map(e => e.id))
  const now = entries.find(e => e.id === active)
  const [rail, toggle] = useRail()
  return (
    <div data-toclayout className="lg:grid lg:grid-cols-[var(--toc)_minmax(0,1fr)]">
      <aside className="hidden border-r border-current/15 lg:block">
        {/* 底部留白给固定在左下角的工具栏 */}
        <nav data-toc="side" aria-label={t("目录", "Contents")} className={cn("sticky top-0 max-h-svh overflow-y-auto pt-6 pb-24 font-heading text-sm", rail ? "px-2" : "px-4")}>
          <div className={cn("mb-2 flex items-center", rail ? "justify-center" : "justify-between pl-2")}>
            <p className={rail ? "sr-only" : "text-xs tracking-widest opacity-80"}>{t("目录", "Contents")}</p>
            <button type="button" data-toc-rail aria-expanded={!rail} aria-label={rail ? t("展开目录", "Show contents") : t("收起目录", "Hide contents")} title={rail ? t("展开目录", "Show contents") : t("收起目录", "Hide contents")} onClick={toggle} className="grid size-7 place-items-center rounded-sm hover:bg-muted"><Chevron className={rail ? "" : "rotate-180"} /></button>
          </div>
          <div hidden={rail}><TocList entries={entries} active={active ?? entries[0]?.id} /></div>
        </nav>
      </aside>
      <div className="min-w-0">
        {/* 窄屏：固定在屏幕顶端并显示当前节名，点选后收起 */}
        <details data-toc="top" className="sticky top-0 z-40 border-b border-current/15 bg-background px-4 font-heading text-sm lg:hidden">
          <summary className="cursor-pointer truncate py-3 pr-14 leading-5">{t("目录", "Contents")}{now && <span data-toc-now className="opacity-80"> · {now.num}{mdSegments(now.label).map(s => s.v).join("")}</span>}</summary>
          <nav aria-label={t("目录", "Contents")} className="max-h-[70svh] overflow-y-auto pb-2" onClick={e => { const a = (e.target as Element).closest("a"); if (a) a.closest("details")!.open = false }}><TocList entries={entries} active={active} /></nav>
        </details>
        {/* 工具栏在目录之后、正文之前，键盘不必先走完整页 */}
        {tools}
        <main id="main" tabIndex={-1} lang={contentLang(page.title + page.summary.point)} className="outline-none">{children}</main>
      </div>
    </div>
  )
}

// 拼图风的目录：一条在页面最上方、随滚动固定在顶端的栏。左边「目录」点开是完整目录（可折叠各级），中间是各大节，右边是工具
export function TileNav({ page, tools }: { page: Page; tools: ReactNode }) {
  useReveal()
  const entries = tocEntries(page), active = useActive(entries.map(e => e.id))
  const at = entries.findIndex(e => e.id === active), now = entries[at]
  const tops = entries.filter(e => !e.depth), cur = entries.slice(0, at + 1).filter(e => !e.depth).pop()?.id
  const menu = useRef<HTMLDetailsElement>(null), strip = useRef<HTMLElement>(null)
  useEffect(() => {
    const away = (e: Event) => {
      const box = menu.current, esc = e instanceof KeyboardEvent
      if (!box?.open || (esc ? e.key !== "Escape" : box.contains(e.target as Node))) return
      if (esc && box.contains(document.activeElement)) box.querySelector("summary")!.focus()
      box.open = false
    }
    const on = ["pointerdown", "keydown", "focusin"]
    on.forEach(k => addEventListener(k, away))
    return () => on.forEach(k => removeEventListener(k, away))
  }, [])
  // 大节多到一行放不下时，跟着当前节左右滚动；只滚这一条
  useEffect(() => {
    const a = strip.current?.querySelector<HTMLElement>("[aria-current]"), box = strip.current!
    if (a) box.scrollTo({ left: a.offsetLeft - (box.clientWidth - a.offsetWidth) / 2 })
  }, [cur])
  // 当前节的底色是单独一块，位置与宽度跟着当前节走
  useLayoutEffect(() => {
    const a = strip.current!.querySelector<HTMLElement>("[aria-current]"), mark = strip.current!.querySelector<HTMLElement>("[data-strip-at]")!
    mark.style.opacity = a ? "1" : "0"
    if (a) { mark.style.width = a.offsetWidth + "px"; mark.style.translate = a.offsetLeft + "px" }
  })
  const plain = (s: string) => mdSegments(s).map(x => x.v).join("")
  const pill = "flex min-h-11 items-center rounded-full px-4 whitespace-nowrap"
  return (
    <div data-tilenav className="sticky top-0 z-40 -mx-3 flex items-center gap-1 bg-background px-3 py-2 text-[0.86em] sm:-mx-5 sm:px-5 print:hidden">
      <details ref={menu} data-toc="top" className="relative min-w-0 shrink-0 max-lg:shrink">
        <summary className={cn(pill, "cursor-pointer list-none gap-2 bg-card font-semibold [&::-webkit-details-marker]:hidden")}><Chevron className="shrink-0 rotate-90" /><span className="truncate">{t("目录", "Contents")}{now && <span data-toc-now className="font-normal lg:hidden"> · {now.num}{plain(now.label)}</span>}</span></summary>
        <nav aria-label={t("目录", "Contents")} className="absolute top-full left-0 mt-2 max-h-[70svh] w-[min(26rem,88vw)] overflow-y-auto rounded-3xl bg-card p-4 shadow-2xl" onClick={e => { if ((e.target as Element).closest("a")) menu.current!.open = false }}><TocList entries={entries} active={active} /></nav>
      </details>
      <nav ref={strip} data-toc="strip" aria-label={t("各节", "Sections")} className="relative hidden min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] lg:flex">
        <span aria-hidden data-strip-at />
        {tops.map(e => <a key={e.id} href={"#" + e.id} onClick={() => reveal(e.id)} aria-current={e.id === cur ? "location" : undefined} className={cn(pill, "relative", e.id === cur ? "font-semibold text-background" : "text-muted-foreground hover:text-foreground")}><span className="max-w-[18em] truncate">{plain(e.label)}</span></a>)}
      </nav>
      {tools}
    </div>
  )
}

// 长表。手机：每行竖排成一组，列越多占得越高，所以按列数决定先显示几行（隐藏规则在 index.css，打印时全部显示）
// 宽屏：横向放得下时表头随页面固定在顶端；放不下时表格自己横向滚动，表头不固定（滚动容器里的 sticky 对页面滚动无效）
export function LongTable({ rows, cols, children }: { rows: number; cols: number; children: ReactNode }) {
  const [all, setAll] = useState(false), [wide, setWide] = useState(false), box = useRef<HTMLDivElement>(null)
  const keep = cols <= 3 ? 10 : cols <= 6 ? 5 : 3
  useLayoutEffect(() => {
    const el = box.current, table = el?.querySelector("table")
    if (!el || !table) return
    const ro = new ResizeObserver(() => setWide(table.offsetWidth > el.clientWidth + 1))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  if (rows <= keep) return children
  return (
    <div ref={box} data-long={all ? "open" : "short"} data-keep={keep} data-wide={wide || undefined}>
      {children}
      <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="w-full border-t border-current/30 px-3 text-sm font-semibold underline underline-offset-4 sm:hidden print:hidden">
        {all ? t(`只看前 ${keep} 行`, `Show the first ${keep} rows`) : t(`展开全部 ${rows} 行（还有 ${rows - keep} 行）`, `Show all ${rows} rows (${rows - keep} more)`)}
      </button>
    </div>
  )
}

// 一句话要点：当作这块图表的小标题；阅读风放在图框标题下，其余风格放在图表上方
export const pointOf = (b: Block) => ("point" in b && b.point) || undefined

// 正文不限宽（用户要求）：measure 保留为空串占位，调用点模板引用不需逐处删
export const measure = ""

// 指标卡只取内容显式给出的 kpis；缺省或 [] 不显示
export const kpis = (page: Page): Kpi[] => page.kpis ?? []
