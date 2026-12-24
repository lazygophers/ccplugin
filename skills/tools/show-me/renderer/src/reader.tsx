import { Fragment, useEffect, useRef } from "react"
import { MetaLine, sameDay, WmImg } from "@/chrome"
import { ChartTabs, DataTable } from "@/data-table"
import { Code, CodePanes, DiffView, Graph, Spark, StackFig, Wireframe, cellMono, circled, textW } from "@/figures"
import { FlowSvg } from "@/flow"
import { Embed, END_ID, Evidence, Fold, HeadText, Heading, HtmlFragment, InlineText, MathView, Phrase, SectionGrid, SourceRef, anchor, depthOf, endAt, firstSentence, kpis, pointOf, secId, sections, type Item } from "@/layout"
import { MermaidView } from "@/mermaid"
import { t } from "@/lang"
import { motionOn } from "@/motion"
import { TILES, type Page } from "@/types"

/* 块的画法与动效标记由阅读风、拼图风（tiles.tsx）共用；拼图风每个图框是一块圆角色块。
   阅读风：无衬线大字号、宽行距、柔和底色，一屏只有一种强调色；荧光笔只划结论与每节首句。
   动效都由 index.css「阅读风动效」定义：这里只负责标记「还没读到」（data-wait）与「读到了」（data-seen）。
   等待状态只收起装饰（荧光、连线、圆点、标题线），文字始终可见，因此跳读、打印、查找都不受影响。 */

const WATCH = "[data-mark], [data-block], [data-steps] > li, [data-timeline] > li, [data-rule], [data-spark]"

export function useSeen() {
  const ref = useRef<HTMLElement>(null), on = motionOn()
  // 读者在工具栏打开动效时 on 变化，当前屏幕里的内容立即重放一遍
  useEffect(() => {
    if (!on) return
    const els = [...ref.current!.querySelectorAll<HTMLElement>(WATCH)]
    const see = (el: HTMLElement) => { delete el.dataset.wait; el.dataset.seen = "" }
    // 底边内缩 8%：元素露出一点再开始，读者能看到过程
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); see(e.target as HTMLElement) } }), { rootMargin: "0px 0px -8% 0px" })
    els.forEach(el => { delete el.dataset.seen; el.dataset.wait = ""; io.observe(el) })
    const all = () => els.forEach(see)
    addEventListener("beforeprint", all)
    return () => { io.disconnect(); all(); removeEventListener("beforeprint", all) }
  }, [on])
  return ref
}

function Figure({ label, title, point, children, note, flush }: { label?: string; title?: React.ReactNode; point?: string; children: React.ReactNode; note?: string; flush?: boolean }) {
  const px = TILES ? "px-5 sm:px-8" : "px-5"
  return (
    <figure className={"relative overflow-clip bg-card " + (TILES ? "h-full rounded-[1.75rem]" : "rounded-xl border")}>
      {(label || title || point) && <figcaption className={"flex flex-wrap items-baseline gap-x-3 " + px + (TILES ? " pt-6 pb-4 " + (point ? "text-[0.9em] text-muted-foreground" : "font-semibold") : " py-3 text-[0.9em] font-semibold")}>{label && <span className="font-semibold text-primary">{label}</span>}<span>{title}</span>{point && <p data-point className={"w-full pt-1 " + (TILES ? "text-[1.3em] leading-normal! font-semibold text-foreground text-balance!" : "text-[1.11em] font-normal")}>{TILES ? <Phrase text={point} /> : <InlineText text={point} />}</p>}</figcaption>}
      <div className={flush ? "" : px + (TILES ? " pb-7" : " pb-5") + (label || title || point ? "" : " pt-5")}>{children}</div>
      {note && <p data-note className={px + " py-3 text-[0.9em] text-muted-foreground" + (flush ? "" : " border-t")}><InlineText text={note} /></p>}
    </figure>
  )
}

export const Refs = ({ refs }: { refs: Page["references"] }) => (
  <ol className="flex flex-col gap-2 text-[0.9em] text-muted-foreground">
    {refs.map((r, i) => <li key={i} id={"ref-" + (i + 1)} className="grid grid-cols-[2.25em_1fr]"><span className="tabular-nums">{i + 1}.</span><span className="[overflow-wrap:anywhere]"><SourceRef r={r} /></span></li>)}
  </ol>
)

// 要点写在图框标题下面的块；其余块（并排代码、步骤）没有单独的图框，要点放在块上方
export const FRAMED = new Set(["flow", "graph", "stack", "mermaid", "chart", "image", "wireframe", "table", "kv", "code", "diff", "math", "embed"])

// 数字圆牌：编号步骤用
const disc = "grid size-[2em] shrink-0 place-items-center rounded-full bg-primary text-[0.85em] font-semibold text-primary-foreground tabular-nums"

// 嵌入的 Markdown 没写图名时 CLI 填的缺省名：「表 2 表格」没有信息，只留编号
const GENERIC = /^(表格|图片|示意图)$/

// 一个块怎么画：阅读风与拼图风共用
export function blockOf(page: Page) {
  const fig = (n: number) => t("图 ", "Fig. ") + n, cap = (b: { caption: string }) => !GENERIC.test(b.caption) && <InlineText text={b.caption} />

  const block = (it: Item): React.ReactNode => {
    const { b, n, lead } = it
    switch (b.type) {
      case "heading": return null
      case "paragraph": if (lead) {
        const [first, rest] = firstSentence(b.text)
        return <p className={TILES ? "" : "text-[1.12em]"}><Evidence v={b.evidence} /><span data-lead data-mark={TILES ? undefined : ""} className={TILES ? "mb-3 block text-[1.4em] leading-normal font-semibold text-balance" : "font-semibold"}>{TILES ? <Phrase text={first} /> : <InlineText text={first} />}</span><InlineText text={rest} /></p>
      }
      return <p><Evidence v={b.evidence} /><InlineText text={b.text} /></p>
      case "html": return <HtmlFragment html={b.html} />
      case "flow": return <Figure point={pointOf(b)} label={fig(n)} title={cap(b)}><FlowSvg block={b} /></Figure>
      case "graph": return <Figure point={pointOf(b)} label={fig(n)} title={cap(b)}><Graph block={b} style="reader" /></Figure>
      case "stack": return <Figure point={pointOf(b)} label={fig(n)} title={cap(b)}><StackFig layers={b.layers} note={b.note} /></Figure>
      case "mermaid": return <Figure point={pointOf(b)} label={fig(n)} title={cap(b)} note={b.note}><MermaidView block={b} /></Figure>
      case "chart": return <Figure point={pointOf(b)} label={fig(n)} title={<>{cap(b)}{b.unit && t(`（${b.unit}）`, ` (${b.unit})`)}</>} note={b.note}><ChartTabs block={b} /></Figure>
      case "image": return <Figure point={pointOf(b)} label={fig(n)} title={cap(b)}><WmImg page={page} src={b.src} alt={b.alt ?? b.caption} className="mx-auto max-h-[36rem] max-w-full rounded-md" /></Figure>
      case "wireframe": return (
        <Figure point={pointOf(b)} label={fig(n)} title={cap(b)}>
          <div className="grid grid-cols-1 items-center gap-8 md:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
            <Wireframe regions={b.regions} />
            <ol className="flex flex-col gap-2">{b.regions.map((r, j) => <li key={j} className="grid grid-cols-[2em_1fr]"><span className="text-primary">{circled(j)}</span><span><b>{r.label}</b>　<InlineText text={r.detail} /></span></li>)}</ol>
          </div>
        </Figure>)
      case "kv":
      case "table": return <Figure point={pointOf(b)} flush label={t("表 ", "Table ") + n} title={cap(b)} note={b.note}><DataTable columns={b.columns} rows={b.rows} mono={cellMono(b)} evidence={b.evidence} bare /></Figure>
      case "code": return <Figure point={pointOf(b)} flush label={b.filename === b.caption ? undefined : b.filename} title={cap(b)}><Code code={b.code} lang={b.lang} mark={b.mark} /></Figure>
      case "math": return <Figure point={pointOf(b)} label={b.caption && t("式 ", "Eq. ") + n} title={b.caption && <InlineText text={b.caption} />} note={b.note}><MathView b={b} /></Figure>
      case "embed": return TILES ? <div className="rounded-[1.75rem] bg-card px-5 py-6 sm:px-8"><Embed it={it} render={block} /></div> : <Embed it={it} render={block} />
      case "codes": return <CodePanes panes={b.panes} wrap={(title, _l, body) => <Figure flush title={title}>{body}</Figure>} />
      case "diff": return <Figure point={pointOf(b)} flush label={t("改动", "Changes")} title={cap(b)} note={b.note}><DiffView block={b} /></Figure>
      case "callout": return (
        <div data-callout={b.tone} className={"flex gap-4 px-5 py-4 " + (TILES ? "h-full rounded-[1.75rem] sm:px-8 sm:py-6" : "rounded-xl")} style={{ background: `oklch(from var(--tone-${b.tone}) var(--tint) h)` }}>
          <span aria-hidden className="mt-[0.15em] grid size-[1.6em] shrink-0 place-items-center rounded-full font-bold text-background" style={{ background: `var(--tone-${b.tone})` }}>{b.tone === "ok" ? "✓" : b.tone === "warn" ? "!" : "i"}</span>
          <div className="min-w-0"><p className="font-semibold"><InlineText text={b.title} /></p><p><InlineText text={b.body} /></p></div>
        </div>)
      case "list": {
        const Tag = b.ordered ? "ol" : "ul"
        return (
          <Tag className="flex flex-col gap-2.5">
            {b.items.map((x, j) => (
              <li key={j} className="grid grid-cols-[1.75em_1fr]">
                <span className="font-semibold text-primary tabular-nums">{b.ordered ? j + 1 + "." : "•"}</span>
                <span className="[overflow-wrap:anywhere]">{x.title && <b>{x.title}{t("：", ": ")}</b>}<InlineText text={x.text} /></span>
              </li>
            ))}
          </Tag>)
      }
      case "steps": return (
        <ol data-steps className="flex flex-col">
          {b.items.map((s, j) => (
            <li key={`${j}-${s.title}`} className="relative flex gap-4 pb-6 last:pb-0">
              <span data-dot className={disc}>{j + 1}</span>
              <div className="min-w-0 [overflow-wrap:anywhere]"><p className="font-semibold">{s.title}</p><p className="text-muted-foreground"><InlineText text={s.detail ?? s.text} /></p></div>
            </li>
          ))}
        </ol>)
      case "timeline": return (
        <div className="flex flex-col gap-4">
          {b.title && <p className="font-semibold"><InlineText text={b.title} /></p>}
          <ol data-timeline className="flex flex-col">
            {b.events.map((e, j) => (
              <li key={j} className="relative flex gap-4 pb-6 last:pb-0">
                <span data-dot data-timeline-dot className="mt-[0.5em] size-[0.8em] shrink-0 rounded-full" style={{ background: e.tone ? `var(--tone-${e.tone})` : "var(--primary)" }} />
                <div className="min-w-0"><p className="font-semibold tabular-nums"><InlineText text={e.time} /></p><p><InlineText text={e.text} /></p></div>
              </li>
            ))}
          </ol>
        </div>)
    }
  }
  return block
}

export function ReaderPage({ page }: { page: Page }) {
  const secs = sections(page.blocks), ks = kpis(page), ref = useSeen(), block = blockOf(page)
  const end = page.conclusion ? endAt(secs) : -1

  const conclusion = <section id={END_ID} className={"flex flex-col gap-3 rounded-2xl bg-(--hero) px-6 py-7 sm:px-10 " + anchor}>
    <h2 className="font-heading text-[1.6em] font-semibold">{t("结论", "Conclusion")}</h2>
    <p className="text-[1.12em]"><InlineText text={page.conclusion} /></p>
  </section>

  return (
    <article ref={ref} data-reader className="flex flex-col gap-14 px-5 pt-6 pb-20 sm:px-10 lg:pt-10 xl:px-14">
      <header data-enter className="flex flex-col gap-5 rounded-2xl bg-(--hero) px-6 py-8 sm:px-10 sm:py-10">
        <h1 className="font-heading text-[clamp(1.9rem,1.3rem+2vw,3rem)] leading-[1.2] font-bold text-balance"><Phrase text={page.title} /></h1>
        {(page.subtitle || !sameDay(page)) && <p className="text-muted-foreground">{[page.subtitle, !sameDay(page) && page.meta.date].filter(Boolean).join(" · ")}</p>}
        <p data-headpoint className="text-[22px] leading-relaxed font-semibold text-balance! sm:text-[28px]"><span data-mark><Phrase text={page.summary.point} /></span></p>
        {page.summary.rootCause && <p data-rootcause className="text-[1.12em] font-semibold"><span className="text-destructive">{t("根因", "Root cause")}　</span><InlineText text={page.summary.rootCause} /></p>}
        {page.summary.points.length > 0 && <ol data-headpoints className="grid gap-x-10 gap-y-4 md:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]">
          {page.summary.points.map((p, i) => <li key={`${i}-${p}`} className="grid grid-cols-[1.5em_1fr] border-t border-foreground/20 pt-3"><span className="font-semibold text-primary tabular-nums">{i + 1}</span><span><InlineText text={p} /></span></li>)}
        </ol>}
        <p data-summary><InlineText text={page.summary.text} /></p>
        <MetaLine page={page} author className="text-[0.85em] text-muted-foreground" />
      </header>

      {ks.length > 0 && <section aria-label={t("关键指标", "Key figures")} className="grid grid-cols-2 gap-x-8 gap-y-6 lg:grid-cols-4">
        {ks.map(k => (
          <div key={k.label} data-spark className="flex flex-col gap-1">
            <span className="text-[0.85em] text-muted-foreground">{k.label}</span>
            <span className="flex flex-wrap items-end justify-between gap-x-2">
              <span className={"leading-tight font-semibold tabular-nums " + (textW(k.value, 1) + textW(k.unit ?? "", 0.45) > 6 ? "text-[1.5em]" : "text-[2.4em]")}>{k.value}<span className="ml-1 text-[0.45em] font-normal text-muted-foreground">{k.unit}</span></span>
              {k.spark && k.sparkLabel && <span className="mb-1 flex flex-col items-start text-[0.75em] text-muted-foreground"><Spark values={k.spark} className="h-8 w-20" />{k.sparkLabel}</span>}
            </span>
            <span className="text-[0.85em] text-muted-foreground"><InlineText text={k.note} /></span>
          </div>
        ))}
      </section>}

      <SectionGrid className="gap-14">
        {secs.map((s, si) => <Fragment key={si}>
          {si === end && conclusion}
          <section id={secId(si)} className={"flex flex-col gap-7 " + anchor}>
            <Fold s={s} className="mt-6 flex flex-col gap-7" head={s.title && (
              <Heading n={s.n} className={"flex items-baseline gap-3 font-heading leading-snug " + (s.part ? "text-[1.9em] font-bold" : depthOf(s.n) ? "text-[1.25em] font-semibold" : "text-[1.6em] font-semibold")}>
                {s.n ? <span className="text-primary tabular-nums">{s.n}</span> : null}<span><HeadText text={s.title} /></span>{!depthOf(s.n) && <span aria-hidden data-rule />}
              </Heading>)}>
              {s.items.map(it => <div key={it.i} data-block={it.b.type}>{pointOf(it.b) && !FRAMED.has(it.b.type) && <p data-point className="mb-3"><InlineText text={pointOf(it.b)} /></p>}{block(it)}</div>)}
              {s.appendix && page.references.length > 0 && <Refs refs={page.references} />}
            </Fold>
          </section>
        </Fragment>)}
        {end === secs.length && conclusion}
      </SectionGrid>

      {page.references.length > 0 && !secs.some(s => s.appendix) && <section className="flex flex-col gap-3 border-t pt-8">
        <h2 className="font-heading text-[1.12em] font-semibold">{t("参考文献", "References")}</h2>
        <Refs refs={page.references} />
      </section>}
    </article>
  )
}
