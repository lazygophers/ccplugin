import installer from "@echarts-x/custom-word-cloud"
import { register } from "./reg"

// 词云：数据 = 词 + 权重；字号按权重映射，颜色按词序轮用主题色，不旋转（中文横排易读）
register("wordcloud", c => ({
  textStyle: { color: c.fg }, tooltip: {},
  series: [{
    type: "custom", renderItem: "wordCloud", coordinateSystem: "none",
    itemPayload: { sizeRange: [14, 54], rotationRange: [0, 0], gridSize: 6, shrinkToFit: true },
    data: c.b.data.map((d, i) => ({ name: String(d.stage), value: [String(d.stage), Number(d[c.b.series[0]!.key])], itemStyle: { color: c.cs[i % c.cs.length] } })),
  }],
}), installer)
