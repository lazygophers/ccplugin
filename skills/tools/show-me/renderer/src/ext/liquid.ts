import installer from "@echarts-x/custom-liquid-fill"
import { register } from "./reg"

// 水波图：每项一个水球（值 0-100 视作百分比），多项沿横向等分排布
register("liquid", c => {
  const items = c.items(), n = items.length, r = Math.min(42, Math.floor(96 / n))
  return {
    textStyle: { color: c.fg }, tooltip: {},
    series: items.map((it, i) => ({
      type: "custom", renderItem: "liquidFill", coordinateSystem: "none", name: it.name,
      data: [Math.max(0, Math.min(1, it.value / 100))],
      itemPayload: { center: [((i + 0.5) / n) * 100 + "%", "46%"], radius: r + "%", backgroundStyle: { color: c.line }, outline: { show: true, borderDistance: 4, itemStyle: { borderWidth: 4 } } },
      itemStyle: { color: c.cs[i % c.cs.length] },
      label: { show: true, color: c.fg, fontSize: 16, formatter: () => it.name + "\n" + it.value + "%" },
    })),
  }
}, installer)
