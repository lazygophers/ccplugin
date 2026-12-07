import installer from "@echarts-x/custom-bar-range"
import { register } from "./reg"

// 区间柱（bar variant=range）：两列 = 下界、上界；每类目一根悬浮柱
register("bar:range", c => {
  const [lo, hi] = c.raw()
  return {
    ...c.base, grid: c.grid, xAxis: c.catAxis(c.cats()), yAxis: c.valAxis({ scale: true }),
    series: [{ type: "custom", renderItem: "barRange", name: c.b.series[0]!.label + " ~ " + c.b.series[1]!.label, encode: { x: 0, y: [1, 2], tooltip: [1, 2] }, itemStyle: { color: c.cs[0] }, itemPayload: { borderRadius: 4 }, data: lo!.map((v, i) => [i, v, hi![i]]) }],
  }
}, installer)
