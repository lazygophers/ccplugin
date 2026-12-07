import installer from "@echarts-x/custom-violin"
import { register } from "./reg"

// 小提琴图：每列样本一把琴（x = 列序），形状由官方包按核密度估计（官方包的密度网格固定为 y ∈ [0, 10]、带宽 1），
// 所以全部样本先线性映射到 [1, 9]，y 轴刻度再按原值回显；叠加原始点
register("violin", c => {
  const cols = c.raw(), all = cols.flat(), lo = Math.min(...all), hi = Math.max(...all), span = hi > lo ? hi - lo : 1
  const to = (v: number) => 1 + ((v - lo) / span) * 8
  const tick = (y: number) => +(lo + ((y - 1) / 8) * span).toPrecision(3)
  return {
    ...c.base, tooltip: {}, grid: c.grid, xAxis: c.catAxis(c.b.series.map(s => s.label)),
    yAxis: c.valAxis({ min: 0, max: 10, interval: 2, axisLabel: { color: c.muted, formatter: (y: number) => String(tick(y)) } }),
    series: [
      {
        type: "custom", renderItem: "violin", encode: { x: 0, y: 1 }, silent: true,
        itemPayload: { areaOpacity: 0.4, bandWidthScale: 1.6 },
        data: cols.flatMap((col, i) => col.map(v => ({ value: [i, to(v)], itemStyle: { color: c.cs[i % c.cs.length] } }))),
      },
      { type: "scatter", symbolSize: 4, itemStyle: { color: c.fg, opacity: 0.5 }, tooltip: { valueFormatter: (_: unknown) => "" }, data: cols.flatMap((col, i) => col.map(v => [i, to(v)])) },
    ],
  }
}, installer)
