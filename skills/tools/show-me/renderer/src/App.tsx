import { useId, useReducer, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Code, CodePanes, DiffView, Graph, StackFig, Wireframe, cellMono, circled } from "@/figures"
import { EChartsView } from "@/echarts"
import { FlowSvg } from "@/flow"
import { MermaidView } from "@/mermaid"
import { MetaLine, PageFooter, PatternMark, sameDay, Toolbar, Watermark, WmImg } from "@/chrome"
import { PaperPage } from "@/paper"
import { SketchPage } from "@/sketchy"
import { END_ID, Fold, Heading, LongTable, anchor, depthOf, pointOf, secId, sections, SectionGrid, CellText, Evidence, HtmlFragment, InlineText, SourceRef, TocLayout, type Item } from "@/layout"
import { t } from "@/lang"
import { STYLE, type ChartBlock, type Page } from "@/types"

// v≥2 且内容提供 changes 时，在正文前插入「与上一版的变更」节
function withChanges(page: Page): Page {
  if (!page.changes?.length) return page
  return { ...page, blocks: [{ type: "heading", text: t("与上一版的变更", "Changes since the last version"), num: "Δ" }, { type: "list", items: page.changes.map(text => ({ text })) }, ...page.blocks] }
}

function DataTable({ columns, rows, caption, mono, evidence, bare }: { bare?: boolean; columns: string[]; rows: (string | number)[][]; caption?: string; mono?: Set<number>; evidence?: string[] }) {
  return (
    <LongTable rows={rows.length}>
    <Table data-cards={bare ? "bare" : true}>
      {caption && <TableCaption><InlineText text={caption} /></TableCaption>}
      <TableHeader>
        <TableRow>{columns.map((c, j) => <TableHead key={j}><CellText text={c} /></TableHead>)}</TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r, i) => (
          <TableRow key={i}>{r.map((v, j) => <TableCell key={j} data-label={columns[j]} className="whitespace-normal align-top">{j === 0 && <Evidence v={evidence?.[i]} />}{mono?.has(j) ? <code className="text-primary"><CellText text={String(v)} /></code> : <CellText text={String(v)} />}</TableCell>)}</TableRow>
        ))}
      </TableBody>
    </Table>
    </LongTable>
  )
}

function chartRows(b: ChartBlock) {
  // 桑基 / 关系图的数据在 links，其余在 data × series
  if (!b.series?.length || !b.data?.length) return (b.links ?? []).map(l => [l.source, "→ " + l.target, l.value == null ? "" : String(l.value) + " " + b.unit])
  return b.data.map(d => [String(d.stage), ...b.series.map(s => `${d[s.key]} ${b.unit}`)])
}

function chartColumns(b: ChartBlock) {
  if (!b.series?.length || !b.data?.length) return [t("起点", "From"), t("终点", "To"), t("量", "Amount")]
  return [t("阶段", "Stage"), ...b.series.map(s => s.label)]
}

function ChartTabs({ block }: { block: ChartBlock }) {
  const [tab, setTab] = useState(0), id = useId()
  const names = [t("图表", "Chart"), t("数据", "Data")]
  return (
    <div className="flex flex-col gap-2 text-sm">
      {/* 左右方向键切换页签，Tab 键只停在当前页签 */}
      <div role="tablist" className="flex w-fit rounded-md bg-muted p-[3px]" onKeyDown={e => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
        setTab(1 - tab)
        ;(e.currentTarget.children[1 - tab] as HTMLElement).focus()
      }}>
        {names.map((x, i) => <button key={i} type="button" role="tab" id={id + i} aria-selected={tab === i} aria-controls={id + "p"} tabIndex={tab === i ? 0 : -1} onClick={() => setTab(i)} className={"rounded px-2 py-0.5 " + (tab === i ? "bg-background font-semibold shadow-sm" : "")}>{x}</button>)}
      </div>
      {/* 全 kind 走 ECharts（未装库时组件内降级数据表） */}
      <div role="tabpanel" id={id + "p"} aria-labelledby={id + tab}>{tab ? <DataTable columns={chartColumns(block)} rows={chartRows(block)} /> : <EChartsView block={block} />}</div>
    </div>
  )
}

/* ---------- 程序员风：技术文档 + 终端 / 编辑器配色 ---------- */
// 自带卡片 / 窗口形本的块：外层不再包第二层边框盒
const FRAMED = new Set(["table", "flow", "graph", "kv", "stack", "wireframe", "codes", "chart", "image", "code", "diff", "mermaid", "callout"])
function Window({ title, badge, children }: { title: React.ReactNode; badge?: string; children: React.ReactNode }) {
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="flex items-center gap-2 border-b py-2">
        <CardTitle className="text-xs text-muted-foreground">{title}</CardTitle>
        {badge && <Badge variant="outline" className="ml-auto">{badge}</Badge>}
      </CardHeader>
      <CardContent className="p-0">{children}</CardContent>
    </Card>
  )
}

function DevPage({ page }: { page: Page }) {
  const secs = sections(page.blocks)
  const fig = (n: number) => t("图 ", "Fig. ") + n + " — "
  const block = ({ b, n, lead }: Item) => {
    switch (b.type) {
      case "heading": return null
      case "paragraph": return <p data-lead={lead || undefined} className={lead ? "border-l-2 border-primary pl-3 font-semibold" : "text-muted-foreground"}><Evidence v={b.evidence} /><InlineText text={b.text} /></p>
      case "html": return <HtmlFragment html={b.html} />
      case "flow": return (
        <Window title={<>{fig(n)}<InlineText text={b.caption} /></>} badge={t("流程", "Flow")}>
          <div className="p-4"><FlowSvg block={b} /></div>
        </Window>)
      case "callout": {
        const icon = b.tone === "ok" ? "✓" : b.tone === "warn" ? "!" : "i"
        return (
          <div data-callout={b.tone} className="rounded-md border p-4" style={{ borderColor: `var(--tone-${b.tone})`, background: `color-mix(in srgb, var(--tone-${b.tone}) 8%, transparent)` }}>
            <p className="font-semibold" style={{ color: `var(--tone-${b.tone})` }}>{icon} <InlineText text={b.title} /></p>
            <p className="text-muted-foreground"><InlineText text={b.body} /></p>
          </div>)
      }
      case "graph": return (
        <Window title={<>{fig(n)}<InlineText text={b.caption} /></>} badge={t("关系", "Graph")}>
          <div className="flex justify-center p-4"><Graph block={b} style="terminal" /></div>
        </Window>)
      case "list": return (
        <ul className="flex flex-col gap-1">
          {b.items.map((x, j) => <li key={j} className="flex gap-3"><span className="text-primary">{b.ordered ? String(j + 1).padStart(2, "0") : "•"}</span><span>{x.title && <span className="font-bold">{x.title}: </span>}<span className="text-muted-foreground"><InlineText text={x.text} /></span></span></li>)}
        </ul>)
      case "kv":
      case "table": return (
        <Window title={<>{t("表 ", "Table ") + n + " — "}<InlineText text={b.caption} /></>} badge={b.type === "kv" ? t("配置", "Config") : t("对比", "Comparison")}>
          <DataTable columns={b.columns} rows={b.rows} mono={b.type === "kv" || b.mono ? cellMono(b) : undefined} evidence={b.evidence} bare />
          {b.note && <p data-note className="border-t px-4 py-2 text-xs text-muted-foreground">// <InlineText text={b.note} /></p>}
        </Window>)
      case "stack": return (
        <Window title={<>{fig(n)}<InlineText text={b.caption} /></>} badge={t("层级", "Layers")}>
          <div className="p-4"><StackFig layers={b.layers} note={b.note} /></div>
        </Window>)
      case "wireframe": return (
        <Window title={<>{fig(n)}<InlineText text={b.caption} /></>} badge={t("布局", "Layout")}>
          <div className="grid grid-cols-1 items-center gap-6 p-4 md:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
            <Wireframe regions={b.regions} />
            <ol className="flex flex-col gap-1">{b.regions.map((r, j) => <li key={j}><span className="text-primary">{circled(j)} </span><span className="font-bold">{r.label}</span> <span className="text-muted-foreground"><InlineText text={r.detail} /></span></li>)}</ol>
          </div>
        </Window>)
      case "codes": return (
        <CodePanes panes={b.panes} wrap={(t, l, body) => <Window title={t} badge={l}><div className="[&_pre]:whitespace-pre-wrap [&_pre]:break-all">{body}</div></Window>} />)
      case "chart": return (
        <Window title={<>{fig(n)}<InlineText text={b.caption} />{` (${b.unit})`}</>} badge={t("图表", "Chart")}>
          <div className="flex flex-col gap-2 p-4">
            <ChartTabs block={b} />
            {b.note && <p className="text-xs text-muted-foreground">// <InlineText text={b.note} /></p>}
          </div>
        </Window>)
      case "image": return (
        <Window title={<>{fig(n)}<InlineText text={b.caption} /></>} badge={t("图片", "Image")}>
          <div className="flex justify-center p-4"><WmImg page={page} src={b.src} alt={b.alt ?? b.caption} className="max-h-[36rem] max-w-full" /></div>
        </Window>)
      case "code": return (
        <Window title={b.filename} badge={b.lang}>
          <Code code={b.code} lang={b.lang} />
        </Window>)
      case "diff": return (
        <Window title={<>{fig(n)}<InlineText text={b.caption} /></>} badge={b.view === "split" ? t("前后对照", "Side by side") : t("改动", "Changes")}>
          <DiffView block={b} />
          {b.note && <p data-note className="border-t px-4 py-2 text-xs text-muted-foreground">// <InlineText text={b.note} /></p>}
        </Window>)
      case "mermaid": return (
        <Window title={<>{fig(n)}<InlineText text={b.caption} /></>}>
          <div className="px-4 py-3"><MermaidView block={b} /></div>
          {b.note && <p data-note className="border-t px-4 py-2 text-xs text-muted-foreground">// <InlineText text={b.note} /></p>}
        </Window>)
      case "timeline": return (
        <div data-timeline className="flex flex-col">
          {b.title && <p className="font-semibold text-primary"><InlineText text={b.title} /></p>}
          <ol className="mt-2 flex flex-col gap-3 border-l border-foreground/40 py-1">
            {b.events.map((e, j) => (
              <li key={j} className="relative pl-5">
                <span data-timeline-dot className={`absolute -left-[5px] top-[7px] size-2.5 rounded-full ${e.tone ? "" : "bg-primary"}`} style={e.tone ? { background: `var(--tone-${e.tone})` } : undefined} />
                <span className="font-bold text-primary"><InlineText text={e.time} /></span>
                <span className="text-muted-foreground">　<InlineText text={e.text} /></span>
              </li>
            ))}
          </ol>
        </div>)
      case "steps": return (
        <ol data-steps className="flex flex-col gap-1">
          {b.items.map((s, j) => (
            <li key={`${j}-${s.title}`} className="flex gap-3">
              <span className="text-primary">{String(j + 1).padStart(2, "0")}</span>
              <span className="font-bold">{s.title}</span>
              <span className="text-muted-foreground"><InlineText text={s.detail ?? s.text} /></span>
            </li>
          ))}
        </ol>)
    }
  }
  return (
    <article className="flex flex-col gap-7 p-12 text-sm leading-7">
      {/* 页头：标题 → TL;DR（一句话结论 → 要点 → 摘要）→ 副标题与元信息 */}
      <header className="flex flex-col gap-1">
        <p className="text-muted-foreground">~/docs/{page.topic ?? "show-me"} <span className="text-primary">v{page.meta.version ?? 1}</span> $ cat {page.topic ?? "index"}.md</p>
        <h1 className="font-heading text-4xl font-bold leading-tight">{page.title}</h1>
        <MetaLine page={page} author className="text-xs text-muted-foreground" />
      </header>
      <Window title={t("结论", "Summary")}>
        <div className="flex flex-col gap-3 p-4">
          <p data-headpoint className="text-[22px] font-semibold sm:text-[28px] leading-snug"><span className="text-primary">&gt; </span><InlineText text={page.summary.point} /></p>
          {page.summary.rootCause && <p data-rootcause className="font-semibold text-(--destructive)"><span>! {t("根因", "Root cause")} </span><InlineText text={page.summary.rootCause} /></p>}
          {page.summary.points.length > 0 && <ul data-headpoints className="flex flex-col">
            {page.summary.points.map((p, i) => <li key={`${i}-${p}`}><span className="text-primary">✓ </span><InlineText text={p} /></li>)}
          </ul>}
          <p data-summary className="text-muted-foreground"><InlineText text={page.summary.text} /></p>
        </div>
      </Window>
      {(page.subtitle || !sameDay(page)) && <p className="text-muted-foreground">{[page.subtitle, !sameDay(page) && page.meta.date].filter(Boolean).join(" · ")}</p>}
      <SectionGrid>
        {secs.map((s, si) => (
          <section key={si} id={secId(si)} className={"flex flex-col gap-7 " + anchor}>
            <Fold s={s} className="mt-4 flex flex-col gap-7" head={s.title && <Heading n={s.n} className={s.part ? "mt-8 border-b border-foreground/30 pb-2 font-heading text-2xl font-bold" : depthOf(s.n) ? "font-heading text-base font-semibold" : "mt-6 font-heading text-xl font-semibold"}>{s.n ? <span className="mr-3 text-primary">{s.n}</span> : null}<CellText text={s.title} /></Heading>}>
              {/* 已自带卡片 / 窗口形本的块不再包第二层边框（Window 与 callout 自带框），其余块保留单层边框作分界 */}
              {/* 层级：节标题 > 本节结论（lead，左竖线、不加框）> 块；point 作块前小号强调行，贴着所属块（自测禁字面井号） */}
              {s.items.map(it => <div key={it.i} data-block={it.b.type} className={FRAMED.has(it.b.type) || it.lead ? "" : "rounded-md border border-foreground/30 p-4"}>{pointOf(it.b) && <p data-point className="mb-2 font-semibold text-primary"><InlineText text={pointOf(it.b)} /></p>}{block(it)}</div>)}
              {s.appendix && page.references.length > 0 && <section className="mt-2 flex flex-col text-xs text-muted-foreground">
                {page.references.map((r, i) => <p key={i}>[{i + 1}] <SourceRef r={r} /></p>)}
              </section>}
            </Fold>
          </section>
        ))}
      </SectionGrid>
      {page.conclusion && <section id={END_ID} className={"flex flex-col gap-7 " + anchor}>
        <h2 className="mt-6 font-heading text-xl font-semibold">{t("结论", "Conclusion")}</h2>
        <p className="rounded-md border border-foreground/30 p-4"><InlineText text={page.conclusion} /></p>
      </section>}
      {page.references.length > 0 && !secs.some(s => s.appendix) && <><Separator />
      <section className="flex flex-col text-xs text-muted-foreground">
        {page.references.map((r, i) => <p key={i}>[{i + 1}] <SourceRef r={r} /></p>)}
      </section></>}
    </article>
  )
}

export default function App({ page: raw }: { page: Page }) {
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const page = withChanges(raw)
  return (
    <div className="min-h-svh bg-background font-sans text-foreground">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-background focus:p-3">{t("跳到正文", "Skip to content")}</a>
      {/* 水印与隐水印图案在 z-0，正文容器 z-10 叠在上面：开启显性水印时不压字 */}
      <PatternMark page={page} />
      <Watermark page={page} />
      <div data-content className="relative z-10">
        <TocLayout page={page}>
          {STYLE === "paper" && <PaperPage page={page} />}
          {STYLE === "sketch" && <SketchPage page={page} />}
          {STYLE === "terminal" && <DevPage page={page} />}
        </TocLayout>
        <PageFooter page={page} />
        <Toolbar onLang={redraw} />
      </div>
    </div>
  )
}
