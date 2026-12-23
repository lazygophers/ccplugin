import { Fragment, useEffect, useRef } from "react"
import { MetaLine, sameDay } from "@/chrome"
import { Spark, textW } from "@/figures"
import { CellText, END_ID, Fold, Heading, InlineText, Phrase, TileNav, anchor, depthOf, endAt, kpis, pointOf, secId, sections, type Item, type Section } from "@/layout"
import { contentLang, t } from "@/lang"
import { motionOn } from "@/motion"
import { FRAMED, Refs, blockOf, useSeen } from "@/reader"
import type { Kpi, Page } from "@/types"

/* 拼图风：每样内容一块大圆角色块，像拼图一样铺满整个宽度。开头左边是标题与结论，右边是关键数字；
   目录横在页头下方。宽屏下说明与图并排、两块小图并排，窄屏都改成从上到下。 */

const tile = "rounded-[1.75rem] bg-card px-5 py-6 sm:px-8 sm:py-7"

// 数字从 0 数到位，只在打开页面时一次。从第一帧起才改文字：脚本没机会跑时，页面上一直是最终值
function useCount(value: string) {
  const ref = useRef<HTMLSpanElement>(null), on = motionOn()
  useEffect(() => {
    const m = /^(\D{0,2})(\d[\d,]*)(\.\d+)?(\D{0,3})$/.exec(value), el = ref.current!
    if (!on || !m) return
    const end = Number(m[2]!.replace(/,/g, "") + (m[3] ?? "")), digits = (m[3] ?? ".").length - 1, start = performance.now()
    const show = (v: number) => m[1] + v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: m[2]!.includes(",") }) + m[4]
    const done = () => { cancelAnimationFrame(id); el.textContent = value }
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / 1100)
      if (p === 1) return done()
      el.textContent = show(end * (1 - (1 - p) ** 3))
      id = requestAnimationFrame(step)
    }
    let id = requestAnimationFrame(step)
    addEventListener("beforeprint", done)
    return () => { removeEventListener("beforeprint", done); done() }
  }, [value, on])
  return ref
}

// 数字按自己的长度定字号，再长也在一行里放得下
function KpiTile({ k, i, wide }: { k: Kpi; i: number; wide: boolean }) {
  const ref = useCount(k.value), em = textW(k.value, 1) + textW(k.unit ?? "", 0.3) + 0.3
  return (
    <div data-kpi={i} data-spark className={"flex min-w-0 flex-col justify-between gap-3 rounded-[1.75rem] px-5 py-5 sm:px-7 sm:py-6 " + (wide ? "sm:col-span-2" : "")}>
      <span>{k.label}</span>
      <span className="@container"><span className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <span className="font-extrabold tracking-tight whitespace-nowrap tabular-nums" style={{ fontSize: `clamp(1.6rem, ${(94 / em).toFixed(1)}cqi, 6.5rem)`, lineHeight: 1 }}><span ref={ref}>{k.value}</span>{k.unit && <span className="ml-[0.3em] text-[0.3em] tracking-normal">{k.unit}</span>}</span>
        {k.spark && k.sparkLabel && <span className="flex flex-col items-start text-[0.75em]"><Spark values={k.spark} className="h-8 w-20" />{k.sparkLabel}</span>}
      </span></span>
      {k.note && <span className="text-[0.85em]"><InlineText text={k.note} /></span>}
    </div>
  )
}

/* ---------- 一节里怎么拼 ---------- */

type Cell = { items: Item[]; text?: boolean }
const TEXT = new Set(["paragraph", "list", "html"])
// 隐水印字符不算字数
const chars = (v: unknown): number => typeof v === "string" ? textW(v.replace(/[\u200b-\u200d\u2060]/g, ""), 1) : Array.isArray(v) ? v.reduce((a: number, x) => a + chars(x), 0) : v && typeof v === "object" ? chars(Object.values(v)) : 0
const longest = (s: string) => Math.max(...s.split("\n").map(l => l.length))
// 占多宽（字数）：放不进并排格子的块返回 Infinity，单独占一整行
function need({ b }: Item): number {
  switch (b.type) {
    case "code": return b.code.split("\n").length > 30 ? Infinity : longest(b.code) * 0.49 + 2
    case "table": case "kv": return b.rows.length > 12 ? Infinity : b.columns.reduce((a, c, j) => a + Math.min(14, Math.max(...[c, ...b.rows.map(r => String(r[j] ?? ""))].map(s => textW(s, 1)))) + 2.4, 0)
    case "math": return 24
    case "chart": return b.kind === "sankey" || b.kind === "themeRiver" || b.kind === "bundle" || (b.data?.length ?? 0) > 16 ? Infinity : ["pie", "donut", "gauge", "liquid", "radar", "funnel", "venn"].includes(b.kind ?? "") ? 24 : 34
    case "steps": case "timeline": return 30
    case "callout": return 20
    case "image": case "stack": return 34
    default: return Infinity
  }
}
// 相邻的文字并成一块；随后两两看能不能并排：短说明配图（图占 2/3），两块窄的各占一半
export function rows(items: Item[]): { cells: Cell[]; cls: string[] }[] {
  const cells: Cell[] = []
  for (const it of items) {
    const last = cells.at(-1)
    if (TEXT.has(it.b.type)) { if (last?.text) last.items.push(it); else cells.push({ items: [it], text: true }) } else cells.push({ items: [it] })
  }
  const short = (c?: Cell) => !!c?.text && chars(c.items.map(x => { const b = x.b; return b.type === "list" ? b.items : b.type === "paragraph" ? b.text : b.type === "html" ? b.html : "" })) <= 170
  const size = (c?: Cell) => c && !c.text ? need(c.items[0]!) : Infinity
  const out: ReturnType<typeof rows> = []
  for (let i = 0; i < cells.length; i++) {
    const a = cells[i]!, b = cells[i + 1]
    // 说明在源里写在图前面；并排时图放左边大格，读屏与窄屏仍先读说明
    if (short(a) && size(b) <= 42) { out.push({ cells: [a, b!], cls: ["lg:col-span-4 lg:order-2", "lg:col-span-8"] }); i++ }
    else if (size(a) <= 30 && size(b) <= 30) { out.push({ cells: [a, b!], cls: ["lg:col-span-6", "lg:col-span-6"] }); i++ }
    else if (size(a) <= 42 && short(b) && !cells[i + 2]) { out.push({ cells: [a, b!], cls: ["lg:col-span-8", "lg:col-span-4"] }); i++ }
    else out.push({ cells: [a], cls: ["lg:col-span-12"] })
  }
  return out
}

function Grid({ s, block }: { s: Section; block: (x: Item) => React.ReactNode }) {
  return rows(s.items).map((r, i) => (
    <div key={i} data-row={r.cells.length} className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {r.cells.map((c, j) => (
        <div key={j} className={"min-w-0 " + r.cls[j] + (c.text ? " flex flex-col gap-5 " + tile : "")}>
          {c.items.map(it => <div key={it.i} data-block={it.b.type} className={c.text ? "" : "h-full" + (FRAMED.has(it.b.type) || it.b.type === "callout" || it.b.type === "codes" ? "" : " " + tile)}>
            {pointOf(it.b) && !FRAMED.has(it.b.type) && <p data-point className="mb-3 font-semibold"><InlineText text={pointOf(it.b)} /></p>}{block(it)}
          </div>)}
        </div>))}
    </div>))
}

export function TilesPage({ page, tools }: { page: Page; tools: React.ReactNode }) {
  const secs = sections(page.blocks), ks = kpis(page), ref = useSeen(), block = blockOf(page)
  const end = page.conclusion ? endAt(secs) : -1, points = page.summary.points

  const conclusion = <section id={END_ID} data-hero className={"flex flex-col gap-3 rounded-[1.75rem] px-6 py-8 sm:px-10 sm:py-10 " + anchor}>
    <h2 className="font-heading text-[1.05em] font-semibold">{t("结论", "Conclusion")}</h2>
    <p className="text-[1.4em] leading-relaxed! font-semibold"><InlineText text={page.conclusion} /></p>
  </section>

  return (
    <main id="main" tabIndex={-1} lang={contentLang(page.title + page.summary.point)} className="outline-none">
      <article ref={ref} data-reader data-tiles className="flex flex-col gap-4 px-3 pt-3 pb-16 sm:px-5 sm:pt-5">
        <header data-enter className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div data-hero className={"flex flex-col justify-between gap-10 rounded-[1.75rem] px-6 py-7 sm:px-9 sm:py-9 " + (ks.length ? "lg:col-span-7 lg:min-h-[26rem]" : "lg:col-span-12")}>
            <div className="flex flex-col gap-4">
              <h1 className="font-heading text-[clamp(2.2rem,1.2rem+3.4vw,4.6rem)] leading-[1.12] font-extrabold tracking-tight text-balance"><Phrase text={page.title} /></h1>
              {(page.subtitle || !sameDay(page)) && <p>{[page.subtitle, !sameDay(page) && page.meta.date].filter(Boolean).join(" · ")}</p>}
            </div>
            <div className="flex flex-col gap-4">
              <p data-headpoint className="text-[22px] font-semibold text-balance! sm:text-[28px]"><Phrase text={page.summary.point} /></p>
              <MetaLine page={page} author className="text-[0.82em]" />
            </div>
          </div>
          {ks.length > 0 && <section aria-label={t("关键指标", "Key figures")} className={"grid grid-cols-1 gap-4 lg:col-span-5 " + (ks.length > 2 ? "sm:grid-cols-2" : "sm:max-lg:grid-cols-2")}>
            {ks.map((k, i) => <KpiTile key={k.label} k={k} i={i % 4} wide={i === 0 && ks.length > 2 && ks.length % 2 === 1} />)}
          </section>}
        </header>

        <TileNav page={page} tools={tools} />

        <div className="flex flex-col gap-4">
          {page.summary.rootCause && <p data-rootcause className="rounded-[1.75rem] px-5 py-5 text-[1.12em] font-semibold sm:px-8" style={{ background: "oklch(from var(--tone-bad) var(--tint) h)" }}><span className="text-destructive">{t("根因", "Root cause")}　</span><InlineText text={page.summary.rootCause} /></p>}
          {points.length > 0 && <ol data-headpoints className="grid gap-4 md:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]">
            {points.map((p, i) => <li key={`${i}-${p}`} className={"flex flex-col gap-2 " + tile}><span className="text-[1.9em] leading-none font-extrabold text-primary tabular-nums">{i + 1}</span><span><InlineText text={p} /></span></li>)}
          </ol>}
          <p data-summary className={tile}><InlineText text={page.summary.text} /></p>
        </div>

        {secs.map((s, si) => <Fragment key={si}>
          {si === end && conclusion}
          <section id={secId(si)} className={"flex flex-col gap-4 " + (s.title ? depthOf(s.n) ? "pt-5 " : "pt-12 " : "") + anchor}>
            <Fold s={s} className="mt-4 flex flex-col gap-4" head={s.title && (
              <Heading n={s.n} className={"flex items-baseline gap-3 px-1 font-heading leading-snug tracking-tight text-balance " + (s.part ? "text-[2.4em] font-extrabold" : depthOf(s.n) ? "text-[1.35em] font-bold" : "text-[clamp(1.7rem,1.2rem+1.5vw,2.6rem)] font-extrabold")}>
                {s.n ? <span className="text-primary tabular-nums">{s.n}</span> : null}<span><CellText text={s.title} /></span>
              </Heading>)}>
              <Grid s={s} block={block} />
              {s.appendix && page.references.length > 0 && <div className={tile}><Refs refs={page.references} /></div>}
            </Fold>
          </section>
        </Fragment>)}
        {end === secs.length && conclusion}

        {page.references.length > 0 && !secs.some(s => s.appendix) && <section className={"mt-8 flex flex-col gap-3 " + tile}>
          <h2 className="font-heading text-[1.12em] font-semibold">{t("参考文献", "References")}</h2>
          <Refs refs={page.references} />
        </section>}
      </article>
    </main>
  )
}
