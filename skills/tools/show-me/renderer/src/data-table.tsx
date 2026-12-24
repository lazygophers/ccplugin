import { useId, useState } from "react"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { EChartsView } from "@/echarts"
import { textW } from "@/figures"
import { CellText, Evidence, InlineText, LongTable } from "@/layout"
import { t } from "@/lang"
import { SOFT, type ChartBlock } from "@/types"

/* 程序员风与阅读风共用：数据表、图表与数据两个页签 */

export function DataTable({ columns, rows, caption, mono, evidence, bare }: { bare?: boolean; columns: string[]; rows: (string | number)[][]; caption?: string; mono?: Set<number>; evidence?: string[] }) {
  // 短文字列（不超过 7 个汉字宽）不折行，其余列至少 9 个字宽：平板宽度下不会被挤成一行一两个字
  const cell = columns.map((c, j) => [c, ...rows.map(r => String(r[j] ?? ""))].every(s => textW(s, 1) <= 7) && !(j === 0 && evidence?.some(Boolean)) ? "whitespace-nowrap" : "min-w-[9em] whitespace-normal")
  // 整列都是数字就靠右，位数对得齐；手机上一行竖排成一组，不靠右
  columns.forEach((_, j) => { if (j && rows.length > 1 && rows.every(r => /^[-+]?[\d,]+(\.\d+)?%?$/.test(String(r[j] ?? "").trim()))) cell[j] += " sm:text-right" })
  const stick = SOFT && columns.length > 4 && rows.every(r => textW(String(r[0] ?? ""), 1) <= 14)
  return (
    <LongTable rows={rows.length} cols={columns.length}>
    <Table data-cards={bare ? "bare" : true} data-stick={stick || undefined}>
      {caption && <TableCaption><InlineText text={caption} /></TableCaption>}
      <TableHeader>
        <TableRow>{columns.map((c, j) => <TableHead key={j} className={cell[j]}><CellText text={c} /></TableHead>)}</TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r, i) => (
          <TableRow key={i}>{r.map((v, j) => <TableCell key={j} data-label={columns[j]} className={cell[j] + " align-top"}>{j === 0 && <Evidence v={evidence?.[i]} />}{mono?.has(j) ? <code className="text-primary"><CellText text={String(v)} /></code> : <CellText text={String(v)} />}</TableCell>)}</TableRow>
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

export function ChartTabs({ block }: { block: ChartBlock }) {
  const [tab, setTab] = useState(0), id = useId()
  const names = [t("图表", "Chart"), t("数据", "Data")]
  return (
    <div className="flex flex-col gap-2">
      {/* 左右方向键切换页签，Tab 键只停在当前页签 */}
      <div role="tablist" className="flex w-fit rounded-md bg-muted p-[3px] text-sm print:hidden" onKeyDown={e => {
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
