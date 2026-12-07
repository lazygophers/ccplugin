import installer from "@echarts-x/custom-stage"
import { register } from "./reg"

// 阶段图（睡眠分期式）：每行 = 阶段名 + 起 + 止；同名阶段多段共用一行，首个阶段名在最上
register("stage", c => {
  const names = [...new Set(c.cats())]
  const k0 = c.b.series[0]!.key, k1 = c.b.series[1]!.key
  return {
    ...c.base, grid: { ...c.grid, left: 8 }, xAxis: c.valAxis({ name: c.b.unit || undefined, scale: true }),
    yAxis: c.catAxis([...names].reverse(), { axisLabel: { show: false }, axisTick: { show: false }, splitLine: { show: false } }),
    series: [{
      type: "custom", renderItem: "stage", encode: { x: [0, 1], y: 2 }, itemPayload: { axisLabel: { color: c.muted }, envelope: { color: c.line, opacity: 0.3 } },
      data: c.b.data.map(d => ({ value: [Number(d[k0]), Number(d[k1]), String(d.stage)], itemStyle: { color: c.cs[names.indexOf(String(d.stage)) % c.cs.length] } })),
    }],
  }
}, installer)
