import { useDeferredValue, useId, useMemo, useState } from "react"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { EChartsView, chartTable } from "@/echarts"
import { textW } from "@/figures"
import { CellText, Evidence, InlineText, LongTable } from "@/layout"
import { lang, t } from "@/lang"
import { SOFT, type ChartBlock } from "@/types"

/* 程序员风与阅读风共用：数据表、图表与数据两个页签 */

export function DataTable({ columns, rows, caption, mono, evidence, bare }: { bare?: boolean; columns: string[]; rows: (string | number)[][]; caption?: string; mono?: Set<number>; evidence?: string[] }) {
  // 长表可以按文字筛选；隐水印字符不参与比较。打印时仍是筛选后的样子。先回显输入的字，表格随后再更新；没变时不重画整张表
  const [q, setQ] = useState(""), late = useDeferredValue(q.trim().toLowerCase()), l = lang()
  const [count, table] = useMemo(() => {
    // 短文字列（不超过 7 个汉字宽）不折行，其余列至少 9 个字宽：平板宽度下不会被挤成一行一两个字；五列以上的表在平板上放宽到 6 个字，少一些横向滚动
    const cell = columns.map((c, j) => [c, ...rows.map(r => String(r[j] ?? ""))].every(s => textW(s, 1) <= 7) && !(j === 0 && evidence?.some(Boolean)) ? "whitespace-nowrap" : (SOFT && columns.length > 4 ? "min-w-[9em] max-lg:min-w-[6em]" : "min-w-[9em]") + " whitespace-normal")
    // 整列都是数字就靠右，位数对得齐；手机上一行竖排成一组，不靠右
    columns.forEach((_, j) => { if (j && rows.length > 1 && rows.every(r => /^[-+]?[\d,]+(\.\d+)?%?$/.test(String(r[j] ?? "").trim()))) cell[j] += " sm:text-right" })
    const stick = SOFT && columns.length > 4 && rows.every(r => textW(String(r[0] ?? ""), 1) <= 14)
    const clean = (s: unknown) => String(s ?? "").replace(/[\u200b-\u200d\u2060]/g, "").toLowerCase()
    const at = rows.map((_, i) => i).filter(i => !late || rows[i]!.some(v => clean(v).includes(late)))
    return [at.length, (
      <LongTable rows={at.length} cols={columns.length}>
      <Table data-cards={bare ? "bare" : true} data-stick={stick || undefined}>
        {caption && <TableCaption><InlineText text={caption} /></TableCaption>}
        <TableHeader>
          <TableRow>{columns.map((c, j) => <TableHead key={j} className={cell[j]}><CellText text={c} /></TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {at.map(i => (
            <TableRow key={i}>{rows[i]!.map((v, j) => <TableCell key={j} data-label={columns[j]} className={cell[j] + " align-top"}>{j === 0 && <Evidence v={evidence?.[i]} />}{mono?.has(j) ? <code className="text-primary"><CellText text={String(v)} /></code> : <CellText text={String(v)} />}</TableCell>)}</TableRow>
          ))}
        </TableBody>
      </Table>
      </LongTable>
    )] as const
  }, [columns, rows, caption, mono, evidence, bare, late, l])
  return <>
    {SOFT && rows.length > 12 && <div data-filter className="flex flex-wrap items-center gap-3 px-5 pb-4 text-[0.9em] sm:px-8 print:hidden">
      <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t("只看包含这些字的行", "Show rows containing…")} aria-label={t("筛选表格", "Filter table")} className="min-h-11 w-72 max-w-full rounded-full bg-muted px-5 placeholder:text-muted-foreground" />
      <span role="status" className="text-muted-foreground tabular-nums">{late && (count ? t(`${count} 行，共 ${rows.length} 行`, `${count} of ${rows.length} rows`) : t("没有包含这些字的行", "No matching rows"))}</span>
    </div>}
    {table}
  </>
}

export function ChartTabs({ block }: { block: ChartBlock }) {
  const [tab, setTab] = useState(0), id = useId(), table = chartTable(block)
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
      <div role="tabpanel" id={id + "p"} aria-labelledby={id + tab}>{tab ? <DataTable columns={table.cols} rows={table.rows} /> : <EChartsView block={block} />}</div>
    </div>
  )
}
