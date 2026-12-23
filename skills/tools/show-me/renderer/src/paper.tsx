import { Code, CodePanes, DiffView, Graph, StackFig, Wireframe, cellMono, circled } from "@/figures"
import { EChartsView } from "@/echarts"
import { FlowSvg } from "@/flow"
import { MermaidView } from "@/mermaid"
import { Authors, MetaLine, sameDay, WmImg } from "@/chrome"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { depthOf, END_ID, Fold, kpis, measure, secId, sections, SectionGrid, CellText, Evidence, HtmlFragment, InlineText, SourceRef, type Item } from "@/layout"
import type { ChartBlock, Page } from "@/types"

// 编号参考文献列表；附录节内与页脚回退共用（节内不放 h2，避免节标题字重探针计入）
function PaperRefs({ refs }: { refs: Page["references"] }) {
  return (
    <ol className="flex flex-col gap-1">
      {refs.map((r, i) => (
        <li key={i} className="grid grid-cols-[2em_1fr]"><span>{i + 1}.</span><span><SourceRef r={r} /></span></li>
      ))}
    </ol>
  )
}

// 自带边框或上下细线的块：前后不再加分隔线，避免两条线挨着
const RULED = new Set(["flow", "graph", "stack", "wireframe", "codes", "kv", "table", "chart", "image", "code", "diff", "mermaid", "callout"])

/* 科研风：海报横幅 + Distill 署名块 → 看板 KPI → Nature 摘要 → Tufte 正文与旁注 → Distill 宽图 → 编号参考文献 */

function Spark({ values, className }: { values: number[]; className?: string }) {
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

// Tufte 式极简图：每个阶段一行，各系列为点，点间连线表示区间，数值直接标注，无网格、无图例框
function RangeChart({ block }: { block: ChartBlock }) {
  const max = Math.max(...block.data.flatMap(d => block.series.map(s => Number(d[s.key]))))
  const L = 110, R = 60, W = 640, row = 34, top = 30
  const x = (v: number) => L + (v / max) * (W - L - R)
  const H = top + block.data.length * row + 10
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[52rem]" role="img" aria-label={block.caption}>
      {block.series.map((s, k) => (
        <text key={s.key} x={L + k * 90} y={14} fontSize={12} className={k ? "fill-primary" : "fill-foreground"}>● {s.label}</text>
      ))}
      {block.data.map((d, i) => {
        const y = top + i * row + row / 2
        const vs = block.series.map(s => Number(d[s.key]))
        return (
          <g key={i}>
            <text x={L - 12} y={y + 4} textAnchor="end" fontSize={13} className="fill-foreground">{String(d.stage)}</text>
            <line x1={x(Math.min(...vs))} x2={x(Math.max(...vs))} y1={y} y2={y} className="stroke-foreground/40" strokeWidth={2} />
            {vs.map((v, k) => (
              <g key={k}>
                <circle cx={x(v)} cy={y} r={4.5} className={k ? "fill-primary" : "fill-foreground"} />
                {k === vs.length - 1 && <text x={x(v) + 9} y={y + 4} fontSize={12} className="fill-primary">{v}</text>}
                {k === 0 && vs.length > 1 && <text x={x(v) - 8} y={y - 8} textAnchor="middle" fontSize={11} className="fill-muted-foreground">{v}</text>}
              </g>
            ))}
          </g>
        )
      })}
      <text x={W - R} y={H - 2} textAnchor="end" fontSize={11} className="fill-muted-foreground">单位：{block.unit}</text>
    </svg>
  )
}

function Caption({ label, title, mark, children }: { label: string; title: React.ReactNode; mark?: number; children?: React.ReactNode }) {
  return (
    <figcaption className="text-[15px] leading-6">
      <b>{label}</b> | <b>{title}</b>{mark ? <sup className="text-primary">{mark}</sup> : null}{children ? <>　{children}</> : null}
    </figcaption>
  )
}

// 一行 = 主栏 + 边栏旁注（Tufte）；宽屏下旁注在右侧栏，窄屏下旁注落到主栏下方
function Row({ main, note, mark, full }: { main: React.ReactNode; note?: React.ReactNode; mark?: number; full?: boolean }) {
  return (
    // 不限宽：无旁注的行主栏占满整行，仅带旁注时保留 12em 边栏
    <div className={full || !note ? "flex flex-col gap-3" : "grid grid-cols-1 gap-x-8 gap-y-2 md:grid-cols-[minmax(0,1fr)_12em]"}>
      <div className="min-w-0">{main}</div>
      {note && (
        <aside className="border-l border-foreground/20 pl-3 text-[13px] leading-5 text-muted-foreground">
          {mark ? <sup className="mr-1 text-primary">{mark}</sup> : null}{note}
        </aside>
      )}
    </div>
  )
}

export function PaperPage({ page }: { page: Page }) {
  const secs = sections(page.blocks)
  const ks = kpis(page)
  let mark = 0

  const block = ({ b, n, lead }: Item) => {
    switch (b.type) {
      case "heading": return null
      case "paragraph": return <Row main={<p data-lead={lead || undefined} className={`${lead ? "border-l-2 border-primary pl-3 font-semibold" : "indent-8"} ${measure}`}><Evidence v={b.evidence} /><InlineText text={b.text} /></p>} />
      case "html": return <Row main={<div className={measure}><HtmlFragment html={b.html} /></div>} />
      case "flow": {
        const m = ++mark
        return (
          <Row full main={
            <figure className="flex flex-col gap-3">
              <div className="border-y border-foreground/20 py-4"><FlowSvg block={b} /></div>
              <Caption label={`图 ${n}`} title={<InlineText text={b.caption} />} mark={m}>
                <span className="text-muted-foreground"><sup className="text-primary">{m}</sup> {b.point && <><InlineText text={b.point} />。</>}</span>
              </Caption>
            </figure>} />)
      }
      case "graph": {
        const m = ++mark
        return (
          <Row full main={
            <figure className="flex flex-col gap-3">
              <div className="flex justify-center border-y border-foreground/20 py-4"><Graph block={b} style="paper" /></div>
              <Caption label={`图 ${n}`} title={<InlineText text={b.caption} />} mark={b.point ? m : undefined}>
                {b.point && <span className="text-muted-foreground"><sup className="text-primary">{m}</sup> <InlineText text={b.point} />。</span>}
              </Caption>
            </figure>} />)
      }
      case "list": {
        const Tag = b.ordered ? "ol" : "ul"
        return <Row main={
          <Tag className={`flex flex-col gap-1 ${measure}`}>
            {b.items.map((x, j) => (
              <li key={j} className="grid grid-cols-[2.5em_1fr]">
                <span className="text-primary">{b.ordered ? `(${j + 1})` : "•"}</span>
                <span className="[overflow-wrap:anywhere]">{x.title && <b>{x.title}：</b>}<InlineText text={x.text} /></span>
              </li>
            ))}
          </Tag>} />
      }
      case "stack": {
        const m = ++mark
        return (
          <Row mark={b.point ? m : undefined} note={b.point && <InlineText text={b.point} />} main={
            <figure className="flex flex-col gap-2">
              <div className="border-y border-foreground/20 py-3"><StackFig layers={b.layers} note={b.note} /></div>
              <Caption label={`图 ${n}`} title={<InlineText text={b.caption} />} />
            </figure>} />)
      }
      case "wireframe": return (
        <Row full main={
          <figure className="flex flex-col gap-3">
            <div className="grid grid-cols-1 items-center gap-8 border-y border-foreground/20 py-4 md:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
              <Wireframe regions={b.regions} />
              <ol className={`flex flex-col gap-1 ${measure}`}>
                {b.regions.map((r, j) => <li key={j} className="grid grid-cols-[2em_1fr]"><span className="text-primary">{circled(j)}</span><span><b>{r.label}：</b><InlineText text={r.detail} /></span></li>)}
              </ol>
            </div>
            <Caption label={`图 ${n}`} title={<InlineText text={b.caption} />} />
          </figure>} />)
      case "codes": return (
        <Row full main={
          <figure className="flex flex-col gap-2">
            <Caption label={`清单 ${n}`} title={<InlineText text={b.caption} />} />
            <CodePanes panes={b.panes} wrap={(t, _l, body) => (
              <div className="flex h-full flex-col border-y border-foreground/30">
                <p className="border-b border-foreground/15 px-4 py-1 text-sm font-semibold">{t}</p>
                <div className="flex-1 bg-(--code-bg) [&_pre]:whitespace-pre-wrap [&_pre]:break-all">{body}</div>
              </div>)} />
          </figure>} />)
      case "kv":
      case "table": {
        const m = ++mark
        const mono = cellMono(b)
        return (
          <Row mark={b.point ? m : undefined} note={b.point && <InlineText text={b.point} />} main={
            <figure className="flex flex-col gap-2">
              <Caption label={`表 ${n}`} title={<InlineText text={b.caption} />} mark={b.point ? m : undefined} />
              <Table data-cards>
                <TableHeader><TableRow>{b.columns.map((c, j) => <TableHead key={j}><CellText text={c} /></TableHead>)}</TableRow></TableHeader>
                <TableBody>{b.rows.map((r, j) => <TableRow key={j}>{r.map((v, k) => <TableCell key={k} data-label={b.columns[k]} className={`whitespace-normal align-top ${k ? "" : "font-semibold"}`}>{k === 0 && <Evidence v={b.evidence?.[j]} />}{mono.has(k) ? <code className="font-mono text-[0.85em]"><CellText text={v} /></code> : <CellText text={v} />}</TableCell>)}</TableRow>)}</TableBody>
              </Table>
              {b.note && <p data-note className={`text-[15px] leading-6 ${measure}`}><InlineText text={b.note} /></p>}
            </figure>} />)
      }
      case "chart": {
        const m = ++mark
        // kind 缺省 / bar 走 Tufte 自绘区间图；其余 kind 走 ECharts（未装库时组件内降级数据表）
        if ((b.kind != null && b.kind !== "bar") || b.variant) return (
          <Row mark={b.point ? m : undefined} note={b.point && <InlineText text={b.point} />} main={
            <figure className="flex flex-col gap-2">
              <div className="border-y border-foreground/20 py-4"><EChartsView block={b} /></div>
              <Caption label={`图 ${n}`} title={<InlineText text={b.caption} />} mark={b.point ? m : undefined}><span className="text-muted-foreground"><InlineText text={b.note} /></span></Caption>
            </figure>} />)
        const last = b.series[b.series.length - 1]
        const vals = b.data.map(d => Number(d[last.key]))
        return (
          <>
            <Row mark={m} note={<><span><InlineText text={[b.point, b.note].filter(Boolean).join("。")} /></span><Spark values={vals} className="mt-2 h-6 w-24" /><span className="block">{last.label} 分布（深红 = 最大值）</span></>} main={
              <figure className="flex flex-col gap-2">
                <RangeChart block={b} />
                <Caption label={`图 ${n}`} title={<InlineText text={b.caption} />} mark={m}><span className="text-muted-foreground">各阶段 {b.series.map(s => s.label).join(" 与 ")}，单位 {b.unit}。</span></Caption>
              </figure>} />
            {b.total && <Row main={
              <div className="flex items-baseline justify-between gap-4 py-1 text-[17px]">
                <span className="mx-auto italic">T<sub>{b.total}</sub> = Σ<sub>i</sub> {last.label}<sub>i</sub> = {vals.join(" + ")} = {vals.reduce((a, v) => a + v, 0)} {b.unit}</span>
                <span>(1)</span>
              </div>} />}
          </>)
      }
      case "image": {
        const m = ++mark
        return (
          <Row mark={b.point ? m : undefined} note={b.point && <InlineText text={b.point} />} main={
            <figure className="flex flex-col gap-2">
              <div className="flex justify-center border-y border-foreground/20 py-3"><WmImg page={page} src={b.src} alt={b.alt ?? b.caption} className="max-h-[36rem] max-w-full" /></div>
              <Caption label={`图 ${n}`} title={<InlineText text={b.caption} />} mark={b.point ? m : undefined} />
            </figure>} />)
      }
      case "code": {
        const m = ++mark
        return (
          <Row mark={m} note={<><InlineText text={b.point} />。文件 <code className="font-mono">{b.filename}</code>，语言 {b.lang}。</>} main={
            <figure className="flex flex-col gap-2">
              <Caption label={`清单 ${n}`} title={<InlineText text={b.caption} />} mark={m} />
              <div className="border-y border-foreground/30"><Code code={b.code} lang={b.lang} /></div>
            </figure>} />)
      }
      case "diff": {
        const m = ++mark
        return (
          <Row mark={b.point ? m : undefined} note={b.point && <InlineText text={b.point} />} main={
            <figure className="flex flex-col gap-2">
              <Caption label={`清单 ${n}`} title={<InlineText text={b.caption} />} mark={b.point ? m : undefined} />
              <div className="border-y border-foreground/30"><DiffView block={b} /></div>
              {b.note && <p className={`text-[15px] leading-6 ${measure}`}><InlineText text={b.note} /></p>}
            </figure>} />)
      }
      case "mermaid": {
        const m = ++mark
        return (
          <Row mark={b.point ? m : undefined} note={b.point && <InlineText text={b.point} />} main={
            <figure className="flex flex-col gap-2">
              <Caption label={`图 ${n}`} title={<InlineText text={b.caption} />} mark={b.point ? m : undefined} />
              <div className="border-y border-foreground/20 py-4"><MermaidView block={b} /></div>
              {b.note && <p className={`text-[15px] leading-6 ${measure}`}><InlineText text={b.note} /></p>}
            </figure>} />)
      }
      case "callout": {
        return (
          <Row main={
            <div data-callout={b.tone} className={`border px-5 py-3 ${measure}`} style={{ borderColor: `var(--tone-${b.tone})`, background: `color-mix(in srgb, var(--tone-${b.tone}) 8%, transparent)` }}>
              <p className="font-semibold"><InlineText text={b.title} /></p>
              <p className="leading-6"><InlineText text={b.body} /></p>
            </div>} />)
      }
      case "timeline":
        return (
          <Row main={
            <figure className="flex flex-col gap-2">
              {b.title && <p className="font-semibold"><InlineText text={b.title} /></p>}
              <ol data-timeline className={`flex flex-col gap-4 border-l border-foreground/40 py-1 ${measure}`}>
                {b.events.map((e, j) => (
                  <li key={j} className="relative pl-6">
                    <span data-timeline-dot className={`absolute left-0 top-[15px] size-2.5 -translate-x-1/2 rounded-full ${e.tone ? "" : "bg-primary"}`} style={e.tone ? { background: `var(--tone-${e.tone})` } : undefined} />
                    <p className="font-semibold"><InlineText text={e.time} /></p>
                    <p className="leading-7"><InlineText text={e.text} /></p>
                  </li>
                ))}
              </ol>
            </figure>} />
        )
      case "steps": {
        const m = ++mark
        return (
          <Row mark={m} note={b.point && <InlineText text={b.point} />} main={
            <ol data-steps className="flex flex-col gap-2">
              {b.items.map((s, j) => (
                <li key={`${j}-${s.title}`} className="grid grid-cols-[2.5em_1fr]">
                  <span className="text-primary">({j + 1})</span>
                  <span className="[overflow-wrap:anywhere]"><b>{s.title}。</b><InlineText text={s.detail ?? s.text} /></span>
                </li>
              ))}
            </ol>} />)
      }
    }
  }

  return (
    <article className="flex flex-col gap-8 px-12 pb-16 pt-12 text-[17px] leading-8">
      {/* 海报式标题横幅：标题 → 署名块 → 一句话结论 → 要点；摘要在其后 */}
      <header className="border-b-2 border-t-[6px] border-b-foreground border-t-primary">
        <div className="flex flex-col gap-3 py-8">
          <p className="text-sm tracking-[0.3em] text-primary">TECHNICAL NOTE · 技术简报</p>
          <h1 className="font-heading text-4xl font-bold leading-tight min-[1440px]:text-5xl">{page.title}</h1>
          <dl className="grid grid-cols-2 gap-x-8 gap-y-3 border-t border-foreground/20 py-4 text-sm md:grid-cols-3">
            <div><dt className="text-xs tracking-widest text-muted-foreground">作者</dt><dd><Authors page={page} /></dd></div>
            <div><dt className="text-xs tracking-widest text-muted-foreground">发布日期</dt><dd>{sameDay(page) ? page.meta.generated : page.meta.date}</dd></div>
            <div><dt className="text-xs tracking-widest text-muted-foreground">章节</dt><dd>{secs.filter(s => s.title && !s.part).length + (page.conclusion ? 1 : 0)} 节 · 参考文献 {page.references.length} 条</dd></div>
          </dl>
          <MetaLine page={page} generated={!sameDay(page)} className="text-sm text-muted-foreground" />
          {page.subtitle && <p className="text-lg italic text-muted-foreground">{page.subtitle}</p>}
          <p data-headpoint className="mt-2 text-[28px] font-semibold leading-snug"><InlineText text={page.summary.point} /></p>
          {page.summary.rootCause && <p data-rootcause className="text-[22px] font-semibold leading-snug"><span className="text-primary">根因　</span><InlineText text={page.summary.rootCause} /></p>}
          {page.summary.points.length > 0 && <ol data-headpoints className="flex flex-col gap-1">
            {page.summary.points.map((p, i) => <li key={`${i}-${p}`}><span className="text-primary">{i + 1}.</span> <InlineText text={p} /></li>)}
          </ol>}
        </div>
      </header>

      {/* 期刊式摘要框 */}
      <section className="border-y border-foreground/60 bg-muted/60 px-6 py-5">
        <p data-summary className={measure}><b>摘要　</b><InlineText text={page.summary.text} /></p>
      </section>

      {/* 看板指标卡 */}
      {ks.length > 0 && <section aria-label="关键指标" className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {ks.map(k => (
          <div key={k.label} className="flex flex-col gap-1 border border-foreground/25 px-4 py-3">
            <span className="text-xs tracking-widest text-muted-foreground">{k.label}</span>
            <span className="flex items-end justify-between gap-2">
              <span className="text-4xl font-semibold tabular-nums">{k.value}<span className="ml-1 text-base font-normal text-muted-foreground">{k.unit}</span></span>
              {k.spark && <Spark values={k.spark} className="mb-1 h-8 w-20" />}
            </span>
            <span className="text-xs text-muted-foreground"><InlineText text={k.note} /></span>
          </div>
        ))}
      </section>}


      <SectionGrid className="gap-x-12 gap-y-10">
        {secs.map((s, si) => (
          <section key={si} id={secId(si)} className="flex scroll-mt-6 flex-col gap-7">
            <Fold s={s} className="mt-4 flex flex-col gap-7" head={s.title && (
              <h2 className={`flex items-baseline gap-3 pb-1 font-heading ${s.part ? "mt-6 border-b-2 border-foreground text-3xl font-bold" : depthOf(s.n) ? "border-b border-foreground/30 text-xl font-semibold" : "border-b border-foreground/80 text-2xl font-semibold"}`}>
                <span className="text-primary">{s.n}</span><CellText text={s.title} />
              </h2>)}>
              {/* 分隔线只放在两个都不带线的块之间；节首块上方已有标题下划线 */}
              {s.items.map((it, k) => <div key={it.i} data-block={it.b.type} className={k === 0 || RULED.has(it.b.type) || RULED.has(s.items[k - 1]!.b.type) ? "" : "border-t border-foreground/30 pt-4"}>{block(it)}</div>)}
              {s.appendix && page.references.length > 0 && <PaperRefs refs={page.references} />}
            </Fold>
          </section>
        ))}
        {page.conclusion && <section id={END_ID} className="flex scroll-mt-6 flex-col gap-7">
          <h2 className="flex items-baseline gap-3 border-b border-foreground/80 pb-1 font-heading text-2xl font-semibold"><span className="text-primary">{secs.length + 1}</span>结论</h2>
          <p className={`indent-8 ${measure}`}><InlineText text={page.conclusion} /></p>
        </section>}
      </SectionGrid>

      {!secs.some(s => s.appendix) && <footer className="border-t-2 border-foreground pt-4 text-sm leading-6">
        <section className="flex flex-col gap-1">
          <h2 className="font-heading text-base font-bold">参考文献</h2>
          <PaperRefs refs={page.references} />
        </section>      </footer>}
    </article>
  )
}
