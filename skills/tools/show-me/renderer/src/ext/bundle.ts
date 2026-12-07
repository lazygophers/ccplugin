import { cluster, hierarchy, type HierarchyNode } from "d3-hierarchy"
import { curveBundle, line } from "d3-shape"
import { register } from "./reg"

// 层次边捆绑图：节点名「组/名」按 / 分层，d3-hierarchy cluster 排成环，每条边沿层次路径用 curveBundle 画成捆绑曲线
type T = { name: string; children?: T[]; full?: string }
const toTree = (names: string[]): T => {
  const root: T = { name: "", children: [] }
  for (const full of names) {
    let cur = root
    full.split("/").forEach((seg, i, a) => {
      const last = i === a.length - 1
      let nx = cur.children!.find(x => x.name === seg && (last ? !x.children : !!x.children))
      if (!nx) { nx = last ? { name: seg, full } : { name: seg, children: [] }; cur.children!.push(nx) }
      cur = nx
    })
  }
  return root
}

register("bundle", c => {
  const names = (c.b.nodes ?? []).map(n => n.name), links = c.b.links ?? []
  const root = hierarchy(toTree(names))
  const groups = [...new Set(names.map(n => n.split("/")[0]!))]
  return {
    textStyle: { color: c.fg },
    series: [{
      type: "custom", coordinateSystem: "none", silent: true, data: [0],
      renderItem: (_p: unknown, api: { getWidth: () => number; getHeight: () => number }) => {
        const w = api.getWidth(), h = api.getHeight(), cx = w / 2, cy = h / 2, R = Math.max(40, Math.min(w, h) / 2 - 58)
        cluster<T>().size([2 * Math.PI, R])(root)
        const pos = (n: HierarchyNode<T>): [number, number] => [cx + n.y! * Math.sin(n.x!), cy - n.y! * Math.cos(n.x!)]
        const leaf = new Map(root.leaves().map(l => [l.data.full!, l]))
        const path = line().curve(curveBundle.beta(0.85))
        const color = (name: string) => c.cs[groups.indexOf(name.split("/")[0]!) % c.cs.length]
        const edges = links.flatMap(l => {
          const a = leaf.get(l.source), b = leaf.get(l.target)
          if (!a || !b) return []
          return [{ type: "path", shape: { pathData: path(a.path(b).map(pos))! }, style: { fill: "none", stroke: color(l.source), lineWidth: 1.4, opacity: 0.55 } }]
        })
        const nodes = [...leaf.values()].flatMap(l => {
          const [x, y] = pos(l), flip = l.x! > Math.PI
          return [
            { type: "circle", shape: { cx: x, cy: y, r: 3.5 }, style: { fill: color(l.data.full!) } },
            { type: "text", x, y, rotation: flip ? Math.PI / 2 - l.x! + Math.PI : Math.PI / 2 - l.x!, style: { text: l.data.name, x: flip ? -8 : 8, y: 0, fill: c.fg, fontSize: 11, textAlign: flip ? "right" : "left", textVerticalAlign: "middle" } },
          ]
        })
        return { type: "group", children: [...edges, ...nodes] }
      },
    }],
  }
})
