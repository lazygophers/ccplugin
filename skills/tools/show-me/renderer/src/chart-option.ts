// chart 块 → ECharts option。只进 lib-echarts 按需包（不进页面模板）：普通页面不为图表选项构建代码付体积。
// 配色读当前主题实际色值；variant 为逗号分隔的变种名（合法值见 scripts/show-me.mts::CHART_VARIANTS）。
import type { ChartBlock, TreeNode } from "./types"
import { t } from "./lang"
import { cssColor } from "./css-color"
import type { Builder, Ctx } from "./ext/reg"
import { zoomLevel } from "./zoom"

type O = Record<string, unknown>

// 五数概括（boxplot）：min、Q1、中位、Q3、max，分位数线性插值
function box(vals: number[]): number[] {
  const s = [...vals].sort((a, b) => a - b)
  const q = (p: number) => { const i = (s.length - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo) }
  return [+s[0].toFixed(4), +q(0.25).toFixed(4), +q(0.5).toFixed(4), +q(0.75).toFixed(4), +s[s.length - 1].toFixed(4)]
}
const treeSum = (n: TreeNode): number => n.children?.length ? n.children.reduce((a, c) => a + treeSum(c), 0) : n.value ?? 0
// 有子项的节点不写 value（由子项累加），叶子取自身 value
const treeData = (ns: TreeNode[]): O[] => ns.map(n => n.children?.length ? { name: n.name, children: treeData(n.children) } : { name: n.name, value: n.value ?? 0 })
const round2 = (v: number) => Math.round(v * 100) / 100

// 官方扩展系列 / venn / bundle 的选项由按需扩展包（src/ext/*.ts）构建：kind 或 kind:variant 命中下表时转交 window.showmeExt[key]；
// 键表与 scripts/show-me.mts::CHART_EXT 一致
const EXT_KEYS = ["wordcloud", "liquid", "violin", "contour", "stage", "venn", "bundle", "bar:range", "line:range", "donut:segmented"]

// 图里的字跟随工具栏字号：没写 fontSize 的文字样式按 ECharts 缺省的 12px 乘倍数
const TEXT = new Set(["textStyle", "axisLabel", "nameTextStyle", "label", "upperLabel", "axisName", "dayLabel", "monthLabel"])
function sized(o: unknown, z: number, key = ""): unknown {
  if (Array.isArray(o)) return o.map(x => (x && typeof x === "object" ? sized(x, z) : x))
  if (!o || typeof o !== "object" || Object.getPrototypeOf(o) !== Object.prototype) return o
  const out = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, sized(v, z, k)]))
  return TEXT.has(key) ? { ...out, fontSize: ((out.fontSize as number) ?? 12) * z } : out
}
// 阅读风与拼图风：图里的字按正文字号的 0.76 倍算（13–16px），随屏幕与工具栏字号一起变；其余风格是 12px 乘工具栏倍数
const textScale = () => { const el = document.querySelector("[data-reader]"); return el ? parseFloat(getComputedStyle(el).fontSize) * 0.76 / 12 : zoomLevel() }
// width：图表容器宽度，用来估算图例会折成几行
// height：容器高度，图例放到图下方时用来分配空间
export const buildOption = (b: ChartBlock, width = 0, height = 288) => { const z = textScale(), o = option(b, width, height, z); return sized(o, z) as object }

function option(b: ChartBlock, width: number, height: number, z: number): object {
  const vs = new Set((b.variant ?? "").split(",").map(s => s.trim()).filter(Boolean))
  const has = (v: string) => vs.has(v)
  const cs = [1, 2, 3, 4, 5].map(k => cssColor("--chart-" + k, "#888"))
  const fg = cssColor("--foreground", "#333"), muted = cssColor("--muted-foreground", "#888"), line = cssColor("--border", "#ccc")
  const bad = cssColor("--destructive", "#c33"), bg = cssColor("--background", "#fff")
  const cats = () => b.data.map(d => String(d.stage))
  const raw = () => b.series.map(s => b.data.map(d => Number(d[s.key])))
  // percent：每个类目内各系列归一到合计 100
  const vals = () => {
    const r = raw()
    if (!has("percent")) return r
    return r.map(row => row.map((v, i) => { const t = r.reduce((a, x) => a + x[i], 0); return t ? round2(v / t * 100) : 0 }))
  }
  const catAxis = (data: string[], o: O = {}): O => ({ type: "category", data, axisLabel: { color: muted }, axisLine: { lineStyle: { color: line } }, ...o })
  const valAxis = (o: O = {}): O => ({ type: "value", name: has("percent") ? "%" : b.unit || undefined, nameTextStyle: { color: muted }, axisLabel: { color: muted }, splitLine: { lineStyle: { color: line } }, ...o })
  const base = { color: cs, textStyle: { color: fg }, tooltip: {} }
  const grid = { left: 8, right: 16, top: 24, bottom: 8, containLabel: true }
  // 图例固定在顶部（ECharts 6 默认落在底部会压住坐标轴文字），有图例时网格上沿让出图例的行数，再给单位文字留一行
  const legend = (on = b.series.length > 1) => on ? { top: 0, textStyle: { color: muted } } : undefined
  const nameW = (s: string) => [...s].reduce((a, c) => a + (c > "\u2e80" ? 12 : 7), 0) * z
  const labelW = (s: string) => nameW(s) + 40
  const legendRows = width ? Math.max(1, Math.ceil((b.series ?? []).reduce((a, s) => a + labelW(s.label), 0) / width)) : 1
  const gridFor = (lg: boolean) => ({ ...grid, top: (lg ? 32 + 20 * legendRows : 24) * z })
  // 类目轴写上列名，读者知道「800」是什么；竖向柱与折线写在轴下方正中，横向条形写在轴顶端
  const named = (horizontal: boolean): O => (!b.axis || b.kind === "boxplot" ? {} : horizontal ? { name: b.axis, nameLocation: "start", nameTextStyle: { color: muted, align: "right" } } : { name: b.axis, nameLocation: "middle", nameGap: 30 * z, nameTextStyle: { color: muted } })
  // 笛卡尔坐标系；horizontal 时类目轴在纵向（首项在最上）
  const cart = (cat: string[], vo: O = {}, horizontal = false, lg = b.series.length > 1): O => ({
    ...base, grid: horizontal ? { ...gridFor(lg), ...(b.axis ? { top: (lg ? 32 + 20 * legendRows : 28) * z } : {}), right: Math.max(40, Math.ceil([...(has("percent") ? "%" : b.unit || "")].length * 12) + 20) } : { ...gridFor(lg), ...(b.axis ? { bottom: 28 * z } : {}) }, legend: legend(lg),
    ...(horizontal ? { yAxis: catAxis(cat, { inverse: true, ...named(true), ...(width && Math.max(...cat.map(nameW)) > width * 0.38 ? { axisLabel: { color: muted, width: width * 0.38, overflow: "break" } } : {}) }), xAxis: valAxis({ ...vo, axisLabel: { color: muted, hideOverlap: true, ...(vo.axisLabel as O | undefined) } }) } : { xAxis: catAxis(cat, named(false)), yAxis: valAxis(vo) }),
  })
  const firstRow = () => b.data[0] ?? {}
  const bySeries = () => b.series.map(s => ({ name: s.label, value: Number(firstRow()[s.key]) || 0 }))
  const stacked = has("stacked") || has("percent")
  const pctMax: O = has("percent") ? { max: 100 } : {}
  const thick = document.documentElement.dataset.style === "tiles"
  const lineSeries = (area: boolean) => vals().map((v, j) => ({
    name: b.series[j].label, type: "line", data: v, symbolSize: thick ? 8 : 6, lineStyle: thick ? { width: 3.5 } : undefined,
    smooth: has("smooth") || undefined, step: has("step") ? "middle" : undefined, stack: stacked ? "t" : undefined,
    areaStyle: area ? { opacity: 0.25 } : undefined,
  }))
  const extKey = [b.kind + ":" + [...vs].join(","), ...[...vs].map(v => b.kind + ":" + v), b.kind ?? "bar"].find(k => EXT_KEYS.includes(k))
  if (extKey) {
    const build = (window as unknown as { showmeExt?: Record<string, Builder> }).showmeExt?.[extKey]
    if (!build) return { title: { text: t("缺少图表扩展包：", "Missing chart extension: ") + extKey, textStyle: { color: fg, fontSize: 14 } } }
    const ctx: Ctx = { b, has, cs, fg, muted, line, bg, bad, cats, raw, items: bySeries, catAxis, valAxis, base, grid, legend }
    return build(ctx)
  }
  switch (b.kind) {
    case "line":
    case "area":
      return { ...cart(cats(), pctMax), tooltip: { trigger: "axis", confine: true, backgroundColor: cssColor("--popover", "#fff"), borderColor: line, textStyle: { color: fg } }, series: lineSeries(b.kind === "area") }
    case "pie":
    case "donut": {
      const donut = b.kind === "donut"
      if (donut && b.tree?.length) {
        // 多层环：内环 = 第一层节点，外环 = 各节点的叶子（沿用父节点颜色，逐项变淡）
        const inner = b.tree.map((n, i) => ({ name: n.name, value: treeSum(n), itemStyle: { color: cs[i % cs.length] } }))
        const outer = b.tree.flatMap((n, i) => { const lv = (m: TreeNode): TreeNode[] => m.children?.length ? m.children.flatMap(lv) : [m]; return lv(n).map((l, k, a) => ({ name: l.name, value: l.value ?? 0, itemStyle: { color: cs[i % cs.length], opacity: 1 - 0.5 * (a.length > 1 ? k / (a.length - 1) : 0) } })) })
        return { color: cs, textStyle: { color: fg }, tooltip: {}, series: [
          { type: "pie", radius: [0, "34%"], label: { color: bg, position: "inner" }, data: inner },
          { type: "pie", radius: ["44%", "68%"], label: { color: muted }, data: outer },
        ] }
      }
      const item = b.data.length === 1 && b.series.length > 1
      const data = item ? bySeries() : b.data.map(d => ({ name: String(d.stage), value: Number(d[b.series[0].key]) || 0 }))
      const half = has("half"), gap = thick ? { itemStyle: { borderColor: cssColor("--card", "#fff"), borderWidth: 3 } } : {} // 各块之间留缝，不只靠颜色区分
      const rose = has("rose-radius") ? "radius" : has("rose-area") ? "area" : undefined
      // 每块标出名称、占比与数值；环两侧放不下时（手机、名称很长），改成图下方的图例，连数值一起写
      const sum = data.reduce((a, d) => a + d.value, 0), share = (v: number) => (sum ? Math.round(v / sum * 100) + "%（" : "（") + v + (b.unit ? " " + b.unit : "") + "）"
      const tag = (p: { name: string; value: number }) => p.name + "\n" + share(p.value)
      if (width && width / 2 - 0.34 * Math.min(width, height) - 30 < Math.max(...data.map(d => Math.max(nameW(d.name), nameW(share(d.value)))))) {
        const text = (n: string) => n + "  " + (data.find(d => d.name === n)?.value ?? "") + (b.unit ? " " + b.unit : "")
        let rows = 1, x = 0
        for (const d of data) { const w = Math.min(width, labelW(text(d.name)) + 10); if (x && x + w > width) { rows++; x = 0 } x += w }
        const lh = Math.min(rows * 24 * z + 8, height * 0.5), h = height - lh, r = (half ? Math.min(width / 2, h * 0.8) : Math.min(width, h) / 2) * 0.9
        return { color: cs, textStyle: { color: fg }, tooltip: {},
          legend: { bottom: 0, left: "center", type: rows * 24 * z + 8 > lh ? "scroll" : "plain", itemWidth: 14, formatter: text, textStyle: { color: muted, width: width - 60, overflow: "truncate" } },
          series: [{ type: "pie", radius: [donut ? r * 0.56 : 0, r], center: ["50%", half ? h * 0.9 : h / 2], label: { show: false }, data, ...gap, ...(half ? { startAngle: 180, endAngle: 360 } : {}), ...(rose ? { roseType: rose } : {}) }] }
      }
      return { color: cs, textStyle: { color: fg }, tooltip: {}, series: [{
        type: "pie", radius: donut ? ["38%", half ? "78%" : "68%"] : half ? "78%" : "68%", label: { color: muted, formatter: tag, lineHeight: 17 * z }, data, ...gap,
        ...(half ? { center: ["50%", "70%"], startAngle: 180, endAngle: 360 } : {}), ...(rose ? { roseType: rose } : {}),
      }] }
    }
    case "radar":
      return { color: cs, textStyle: { color: fg }, tooltip: {}, legend: legend(b.data.length > 1),
        radar: { shape: has("circle") ? "circle" : "polygon", indicator: b.series.map(s => ({ name: s.label })), axisName: { color: muted }, splitLine: { lineStyle: { color: line } } },
        series: [{ type: "radar", areaStyle: has("filled") ? { opacity: 0.25 } : undefined, data: b.data.map(d => ({ name: String(d.stage), value: b.series.map(s => Number(d[s.key])) })) }] }
    case "scatter": {
      const bubble = has("bubble"), group = has("group")
      const xy: O = { xAxis: valAxis({ name: undefined, scale: true }), yAxis: valAxis({ scale: true }) }
      if (!bubble && !group) {
        // 一列：x = 类目列、y = 该列；两列及以上：沿用旧读法，前两列分别为 x、y
        const pts = b.series.length > 1 ? b.data.map(d => [Number(d[b.series[0].key]), Number(d[b.series[1].key])]) : b.data.map(d => [Number(d.stage), Number(d[b.series[0].key])])
        return { ...base, grid, ...xy, series: [{ type: "scatter", symbolSize: 10, data: pts }] }
      }
      const rows = b.data.map(d => ({ x: Number(d.stage), y: Number(d[b.series[0].key]), s: bubble ? Number(d[b.series[1].key]) : 0, g: group ? String(d[b.series[bubble ? 2 : 1].key]) : "" }))
      const sizes = rows.map(r => r.s), lo = Math.min(...sizes), hi = Math.max(...sizes)
      const symbolSize = bubble ? (v: number[]) => 8 + (hi > lo ? (v[2] - lo) / (hi - lo) : 0.5) * 34 : 10
      const names = group ? [...new Set(rows.map(r => r.g))] : [""]
      return { ...base, grid: gridFor(group), legend: legend(group), ...xy,
        series: names.map(g => ({ name: g || undefined, type: "scatter", symbolSize, data: rows.filter(r => r.g === g).map(r => [r.x, r.y, r.s]) })) }
    }
    case "heatmap": {
      const mm = (xs: number[]) => ({ min: Math.min(...xs), max: Math.max(...xs) })
      const vm = (xs: number[]): O => ({ ...mm(xs), calculable: true, orient: "horizontal", left: "center", textStyle: { color: muted }, inRange: { color: [cssColor("--muted", "#eee"), cs[0], cs[4]] } })
      if (has("calendar")) {
        const dates = cats().sort()
        return { color: cs, textStyle: { color: fg }, tooltip: {},
          visualMap: { ...vm(b.data.map(d => Number(d[b.series[0].key]))), top: 0 },
          calendar: { top: 84, left: 40, right: 16, cellSize: ["auto", 16], range: [dates[0], dates[dates.length - 1]], itemStyle: { borderColor: bg, borderWidth: 1 }, splitLine: { lineStyle: { color: line } }, dayLabel: { color: muted, firstDay: 1 }, monthLabel: { color: muted }, yearLabel: { show: false } },
          series: [{ type: "heatmap", coordinateSystem: "calendar", data: b.data.map(d => [String(d.stage), Number(d[b.series[0].key])]) }] }
      }
      return { color: cs, textStyle: { color: fg }, tooltip: {}, grid,
        xAxis: catAxis(cats()), yAxis: { type: "category", data: b.series.map(s => s.label), axisLabel: { color: muted } },
        visualMap: vm(b.data.flatMap(d => b.series.map(s => Number(d[s.key])))),
        series: [{ type: "heatmap", data: b.data.flatMap((d, i) => b.series.map((s, j) => [i, j, Number(d[s.key])])) }] }
    }
    case "funnel": {
      if (has("compare")) return { color: cs, textStyle: { color: fg }, tooltip: {},
        title: b.series.slice(0, 2).map((s, j) => ({ text: s.label, left: j ? "74%" : "26%", top: 0, textAlign: "center", textStyle: { color: muted, fontSize: 13 } })),
        series: b.series.slice(0, 2).map((s, j) => ({ type: "funnel", name: s.label, top: 28, left: j ? "52%" : "4%", width: "44%", funnelAlign: j ? "left" : "right", itemStyle: { color: cs[j] }, label: { color: fg, position: j ? "right" : "left" }, data: b.data.map(d => ({ name: String(d.stage), value: Number(d[s.key]) })) })) }
      return { color: cs, textStyle: { color: fg }, tooltip: {}, series: [{ type: "funnel", sort: has("pyramid") ? "ascending" : "descending", label: { color: fg }, data: bySeries() }] }
    }
    case "gauge": {
      const prog = has("progress")
      return { textStyle: { color: fg }, series: [{ type: "gauge", itemStyle: { color: cs[0] },
        axisLine: { lineStyle: { width: prog ? 16 : 10, color: [[1, line]] } }, axisLabel: { color: muted, show: !prog }, detail: { color: fg },
        ...(prog ? { progress: { show: true, width: 16 }, pointer: { show: false }, axisTick: { show: false }, splitLine: { show: false } } : {}),
        data: [{ value: Number(firstRow()[b.series[0].key]) || 0, name: b.series[0].label }] }] }
    }
    case "treemap":
    case "sunburst":
      return { color: cs, textStyle: { color: fg }, tooltip: {}, series: [{ type: b.kind, label: { color: fg }, data: b.tree?.length ? treeData(b.tree) : bySeries(),
        ...(b.kind === "treemap" ? { roam: false, upperLabel: { show: true, height: 20, color: fg }, breadcrumb: { show: false } } : { radius: [0, "92%"] }) }] }
    case "boxplot":
      return { ...cart(b.series.map(s => s.label), {}, has("horizontal"), false), legend: undefined, series: [{ type: "boxplot", data: vals().map(box), itemStyle: { color: cs[0], borderColor: fg } }] }
    case "candlestick": {
      // series 键按 [开, 收, 低, 高(, 量)] 顺序取用（不足时重复第 0 个）
      const key = (i: number) => b.series[i]?.key ?? b.series[0].key
      const rows = b.data.map(d => [0, 1, 2, 3].map(i => Number(d[key(i)])))
      const closes = rows.map(r => r[1])
      const mas = has("ma") ? (b.ma ?? "5,20").split(",").map(s => Number(s.trim())).filter(n => n > 0) : []
      const maSeries = mas.map(n => ({ name: "MA" + n, type: "line", symbol: "none", smooth: true, lineStyle: { width: 1.5 },
        data: closes.map((_, i) => i + 1 < n ? null : +(closes.slice(i + 1 - n, i + 1).reduce((a, c) => a + c, 0) / n).toFixed(4)) }))
      const candle = { name: "K", type: "candlestick", itemStyle: { color: cs[0], color0: cs[1], borderColor: fg, borderColor0: fg }, data: rows }
      const lg = mas.length ? legend(true) : undefined
      if (!has("volume")) return { ...cart(cats(), { scale: true }, false, mas.length > 0), legend: lg, series: [candle, ...maSeries] }
      return { ...base, legend: lg,
        grid: [{ ...gridFor(mas.length > 0), height: "46%" }, { ...grid, top: "70%", height: "18%" }],
        xAxis: [catAxis(cats(), { gridIndex: 0, axisLabel: { show: false } }), catAxis(cats(), { gridIndex: 1 })],
        yAxis: [valAxis({ gridIndex: 0, scale: true }), valAxis({ gridIndex: 1, name: undefined, splitNumber: 2 })],
        series: [candle, ...maSeries, { name: t("量", "Volume"), type: "bar", data: b.data.map((d, i) => ({ value: Number(d[key(4)]), itemStyle: { color: rows[i][1] >= rows[i][0] ? cs[0] : cs[1] } })) }]
          .map(s => ({ ...s, xAxisIndex: s.type === "bar" ? 1 : 0, yAxisIndex: s.type === "bar" ? 1 : 0 })) }
    }
    case "themeRiver":
      return { color: cs, textStyle: { color: fg }, tooltip: {}, singleAxis: { top: 24, bottom: 24, axisLabel: { color: muted }, axisLine: { lineStyle: { color: line } } }, series: [{ type: "themeRiver", label: { show: false }, emphasis: { focus: "series" }, data: b.data.flatMap(d => b.series.map(s => [String(d.stage), Number(d[s.key]), s.label])) }] }
    case "sankey":
      return { color: cs, textStyle: { color: fg }, series: [{ type: "sankey", layout: "none", orient: has("vertical") ? "vertical" : "horizontal", emphasis: { focus: "adjacency" }, nodeGap: 12, lineStyle: { color: "gradient", opacity: 0.4 }, data: (b.nodes ?? []).map(n => ({ name: n.name })), links: (b.links ?? []).map(l => ({ source: l.source, target: l.target, value: l.value ?? 1 })) }] }
    case "graph": {
      const circ = has("circular")
      return { color: cs, textStyle: { color: fg }, series: [{ type: "graph", layout: circ ? "circular" : "force", roam: false, ...(circ ? { circular: { rotateLabel: true } } : { force: { repulsion: 260, edgeLength: 90 } }), label: { show: true, color: fg }, lineStyle: { color: line, curveness: circ ? 0.3 : 0.15 }, data: (b.nodes ?? []).map(n => ({ name: n.name })), links: (b.links ?? []).map(l => ({ source: l.source, target: l.target, value: l.value })) }] }
    }
    case "waterfall": {
      // 透明底座 + 增 / 减 / 合计三种可见柱堆叠；合计行的值取当前累计，不读单元格
      const isTotal = (s: string) => /^(total|总计|合计)$/i.test(s.trim())
      let run = 0
      const base0: number[] = [], up: (number | null)[] = [], down: (number | null)[] = [], tot: (number | null)[] = []
      for (const d of b.data) {
        const v = Number(d[b.series[0].key])
        if (isTotal(String(d.stage))) { base0.push(0); up.push(null); down.push(null); tot.push(run); continue }
        const next = run + v
        base0.push(Math.min(run, next)); up.push(v >= 0 ? v : null); down.push(v < 0 ? -v : null); tot.push(null)
        run = next
      }
      const bar = (name: string, data: (number | null)[], color: string) => ({ name, type: "bar", stack: "w", data, itemStyle: { color }, label: { show: true, position: "inside", color: bg } })
      return { ...cart(cats(), {}, false, true), legend: { top: 0, textStyle: { color: muted }, data: [t("增加", "Increase"), t("减少", "Decrease"), t("合计", "Total")] }, series: [
        { name: "底座", type: "bar", stack: "w", data: base0, itemStyle: { color: "transparent" }, silent: true, tooltip: { show: false } },
        bar(t("增加", "Increase"), up, cs[1]), bar(t("减少", "Decrease"), down, bad), bar(t("合计", "Total"), tot, cs[0]),
      ] }
    }
    case "bullet": {
      // 列：实际、目标、差、良、优（series s0..s4）；三段背景柱 + 窄实际柱 + 目标刻线
      const v = raw(), horizontal = !has("vertical")
      const band = (k: number, i: number) => b.series[k] ? v[k][i] - (k > 2 ? v[k - 1][i] : 0) : 0
      const bands = [2, 3, 4].map((k, n) => ({ name: b.series[k].label, type: "bar", stack: "bg", barWidth: "62%", itemStyle: { color: line, opacity: 0.35 + 0.3 * n }, data: b.data.map((_, i) => band(k, i)) }))
      // 实际柱挂在第二根（隐藏的）类目轴上，与背景柱各自居中重叠
      const actual = { name: b.series[0].label, type: "bar", barWidth: "22%", z: 3, [horizontal ? "yAxisIndex" : "xAxisIndex"]: 1, itemStyle: { color: cs[0] }, data: v[0] }
      const target = { name: b.series[1].label, type: "scatter", z: 4, symbol: "rect", symbolSize: horizontal ? [3, 30] : [30, 3], itemStyle: { color: fg }, data: b.data.map((d, i) => horizontal ? [v[1][i], String(d.stage)] : [String(d.stage), v[1][i]]) }
      const o = cart(cats(), {}, horizontal, true)
      const hidden = catAxis(cats(), { show: false, ...(horizontal ? { inverse: true } : {}) })
      return { ...o, ...(horizontal ? { yAxis: [o.yAxis, hidden] } : { xAxis: [o.xAxis, hidden] }), series: [...bands, actual, target] }
    }
    default: {
      // bar
      if (has("polar")) return { ...base, polar: { radius: ["16%", "78%"] },
        angleAxis: { type: "value", axisLabel: { color: muted }, splitLine: { lineStyle: { color: line } }, axisLine: { lineStyle: { color: line } } },
        radiusAxis: { type: "category", data: cats(), axisLabel: { color: muted }, axisLine: { lineStyle: { color: line } } },
        series: [{ name: b.series[0].label, type: "bar", coordinateSystem: "polar", roundCap: true, data: vals()[0] }] }
      if (has("butterfly")) {
        const [l, r] = vals()
        return { ...cart(cats(), { axisLabel: { color: muted, formatter: (x: number) => String(Math.abs(x)) } }, true),
          yAxis: catAxis(cats(), { inverse: true, axisTick: { show: false }, axisLine: { onZero: false, lineStyle: { color: line } } }),
          tooltip: { valueFormatter: (x: unknown) => Math.abs(Number(x)) },
          series: [{ name: b.series[0].label, type: "bar", stack: "t", data: l.map(x => -x) }, { name: b.series[1].label, type: "bar", stack: "t", data: r }] }
      }
      // 柱子不多时把数值写在柱端，不用逐根去比刻度
      const n = b.data.length * b.series.length, side = has("horizontal"), show = !stacked && (side ? n * 22 < height : !!width && Math.max(...vals().flat().map(v => nameW(String(v)))) + 6 < (width - 60) / n * 0.8)
      return { ...cart(cats(), pctMax, side), series: vals().map((v, j) => ({ name: b.series[j].label, type: "bar", data: v, stack: stacked ? "t" : undefined, ...(show ? { label: { show, position: side ? "right" : "top", color: fg } } : {}) })) }
    }
  }
}
