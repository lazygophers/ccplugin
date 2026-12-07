import { computeTextCentres, normalizeSolution, scaleSolution, venn, type ISetOverlap } from "@upsetjs/venn.js"
import { register } from "./reg"

// 韦恩图：@upsetjs/venn.js 只算圆心与半径（面积与集合大小成比例），圆与标签用 ECharts custom 系列的 circle / text 画。
// 数据行 stage = "A" 或 "A & B"（交集），值 = 集合大小（单集为该集合总大小，含与其他集合重叠的部分）
export const vennAreas = (rows: { name: string; value: number }[]): ISetOverlap[] => rows.map(r => ({ sets: r.name.split("&").map(s => s.trim()), size: r.value }))

register("venn", c => {
  const rows = c.b.data.map(d => ({ name: String(d.stage), value: Number(d[c.b.series[0]!.key]) }))
  const areas = vennAreas(rows)
  const names = areas.filter(a => a.sets.length === 1).map(a => a.sets[0]!)
  return {
    textStyle: { color: c.fg },
    series: [{
      type: "custom", coordinateSystem: "none", silent: true, data: [0],
      renderItem: (_p: unknown, api: { getWidth: () => number; getHeight: () => number }) => {
        const w = api.getWidth(), h = api.getHeight()
        const sol = scaleSolution(normalizeSolution(venn(areas)), w, h, 14)
        const centres = computeTextCentres(sol, areas) as Record<string, { x: number; y: number; disjoint?: boolean }>
        const circles = names.map((n, i) => ({
          type: "circle", shape: { cx: sol[n]!.x, cy: sol[n]!.y, r: sol[n]!.radius },
          style: { fill: c.cs[i % c.cs.length], opacity: 0.35, stroke: c.cs[i % c.cs.length], lineWidth: 1.5 },
        }))
        const labels = areas.flatMap(a => {
          const p = centres[a.sets.join(",")]
          if (!p || p.disjoint) return []
          const text = a.sets.length === 1 ? a.sets[0] + "\n" + a.size : String(a.size)
          return [{ type: "text", style: { text, x: p.x, y: p.y, fill: c.fg, fontSize: 13, fontWeight: a.sets.length === 1 ? 700 : 400, textAlign: "center", textVerticalAlign: "middle" } }]
        })
        return { type: "group", children: [...circles, ...labels] }
      },
    }],
  }
})
