import installer from "@echarts-x/custom-contour"
import { register } from "./reg"

// 等高线图：点（x, y）的核密度等值线，叠加原始点；官方包内用 d3 contourDensity，d3 子集随本包内联
register("contour", c => {
  const pts = c.b.data.map(d => [Number(d.stage), Number(d[c.b.series[0]!.key])])
  return {
    ...c.base, grid: c.grid, xAxis: c.valAxis({ name: undefined, scale: true }), yAxis: c.valAxis({ scale: true }),
    series: [
      { type: "custom", renderItem: "contour", encode: { x: 0, y: 1, tooltip: 2 }, itemPayload: { thresholds: 7, bandwidth: 22, itemStyle: { color: [c.cs[1], c.cs[0], c.cs[4]], opacity: [0.25, 0.85] }, lineStyle: { color: c.fg, width: 0.6, opacity: 0.5 } }, data: pts.map(p => [p[0], p[1], 1]) },
      { type: "scatter", symbolSize: 4, itemStyle: { color: c.fg, opacity: 0.55 }, data: pts, silent: true },
    ],
  }
}, installer)
