import installer from "@echarts-x/custom-segmented-doughnut"
import { register } from "./reg"

// 分段环（donut variant=segmented）：每行一圈 = 项名 + 已完成段数 + 总段数；多行同心排布，单行时中心写 完成/总数
register("donut:segmented", c => {
  const [done, total] = c.raw(), n = c.b.data.length, band = Math.min(24, Math.floor(70 / n))
  return {
    textStyle: { color: c.fg }, tooltip: {}, legend: c.legend(n > 1),
    series: c.cats().map((name, i) => ({
      type: "custom", renderItem: "segmentedDoughnut", coordinateSystem: "none", name,
      data: [done![i]], itemStyle: { color: c.cs[i % c.cs.length] },
      itemPayload: { segmentCount: total![i], center: ["50%", "50%"], radius: [90 - (i + 1) * band + 4 + "%", 90 - i * band + "%"], padAngle: 3, backgroundStyle: { color: c.line, opacity: 0.35 }, label: { show: n === 1, color: c.fg, fontSize: 22 } },
    })),
  }
}, installer)
