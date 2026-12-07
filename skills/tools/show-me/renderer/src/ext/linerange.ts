import installer from "@echarts-x/custom-line-range"
import { register } from "./reg"

// 区间线（line variant=range）：两列 = 下界、上界；每类目一段竖向区间线，相邻类目的上下界各连成线
register("line:range", c => {
  const [lo, hi] = c.raw()
  return {
    ...c.base, grid: c.grid, xAxis: c.catAxis(c.cats()), yAxis: c.valAxis({ scale: true }),
    series: [{ type: "custom", renderItem: "lineRange", name: c.b.series[0]!.label + " ~ " + c.b.series[1]!.label, encode: { x: 0, y: [1, 2], tooltip: [1, 2] }, itemStyle: { color: c.cs[0] }, itemPayload: { lineStyle: { width: 2 }, areaStyle: { opacity: 0.25 } }, data: lo!.map((v, i) => [i, v, hi![i]]) }],
  }
}, installer)
