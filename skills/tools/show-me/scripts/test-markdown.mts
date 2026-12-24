import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { parseMarkdown, MarkdownError, type Content, type Block } from "./markdown.mjs"

const HERE = dirname(fileURLToPath(import.meta.url))
const DRAFT = resolve(HERE, "../references/markdown.md")
const SHOW_ME = resolve(HERE, "show-me.mjs")
const { validateContent } = (await import(pathToFileURL(SHOW_ME).href)) as { validateContent: (c: unknown, file: string) => string[] }

const FM = "---\ntitle: T\ntype: explain\npoint: p\nsummary: s\n---\n"
const FM_LINES = FM.split("\n").length - 1
const doc = (body: string): string => FM + body
const parse = (body: string): Content => parseMarkdown(doc(body), "t.md").content
const blocksOf = (body: string): Block[] => parse(body).blocks
const F = "\x60\x60\x60"

test("fixture：.md 解析结果与同名 .json 逐块一致，且通过 validateContent", () => {
  const j = JSON.parse(readFileSync(resolve(HERE, "fixtures/借阅逾期提醒.json"), "utf8")) as Content
  const { content: c, warnings } = parseMarkdown(readFileSync(resolve(HERE, "fixtures/借阅逾期提醒.md"), "utf8"), "fixture.md")
  assert.equal(c.blocks.length, j.blocks.length)
  assert.deepEqual(c.blocks.map(b => b.type), ["heading", "paragraph", "table", "paragraph", "heading", "paragraph", "mermaid", "flow", "code", "callout", "list"])
  c.blocks.forEach((b, i) => assert.deepEqual(b, j.blocks[i], "blocks[" + i + "]"))
  assert.deepEqual(c, j)
  assert.equal(c.references.length, 2)
  assert.deepEqual(warnings, [])
  assert.deepEqual(validateContent(c, "fixture.md"), [])
})

// ---- 语法草案：每个示例各一条 ----
function examples(): { n: number; text: string }[] {
  const ls = readFileSync(DRAFT, "utf8").split("\n"), out: { n: number; text: string }[] = []
  for (let i = 0; i < ls.length; i++) {
    const m = /^(\x60{3,})markdown\s*$/.exec(ls[i]!)
    if (!m) continue
    const closer = new RegExp("^\x60{" + m[1]!.length + ",}\\s*$")
    let j = i + 1
    while (j < ls.length && !closer.test(ls[j]!)) j++
    out.push({ n: i + 1, text: ls.slice(i + 1, j).join("\n") + "\n" })
    i = j
  }
  return out
}
const EXS = examples()
test("语法草案示例数量足够（避免提取失败后空跑）", () => assert.ok(EXS.length >= 16, "实际 " + EXS.length))
const seen = new Set<string>()
for (const ex of EXS) {
  test("草案示例（references/markdown.md 第 " + ex.n + " 行起）解析并通过 validateContent", () => {
    const text = ex.text.startsWith("---") ? ex.text + "\n## 节\n正文。\n" : doc("## 节\n" + ex.text)
    const { content } = parseMarkdown(text, "draft-" + ex.n + ".md")
    validateContent(content, "draft-" + ex.n + ".md")
    for (const b of content.blocks) seen.add(b.type + (b.kind ? ":" + b.kind : ""))
    assert.ok(content.blocks.length >= 1)
  })
}
test("草案示例合起来覆盖全部块类型", () => {
  for (const t of ["heading", "paragraph", "list", "table", "code", "image", "callout", "flow", "graph", "mermaid", "chart:bar", "timeline", "steps", "kv", "diff", "stack", "wireframe", "codes", "math", "embed"]) assert.ok(seen.has(t), "缺 " + t + "，实际 " + [...seen].join(","))
})

// ---- 语义断言 ----
test("frontmatter：point / summary / points / rootCause、meta、topic 缺省取文件名", () => {
  const { content: c } = parseMarkdown("---\ntitle: 标题\ntype: review\npoint: 结论 # 注释\nsummary: \"带: 冒号\"\npoints:\n  - 一\n  - 二\nrootCause: 根因\nauthor: 甲\ndate: 2026-12-07\ncommit: abc123\naudience: backend\n---\n## 节\n正文\n", "dir/我的-页面.md")
  assert.deepEqual(c.summary, { point: "结论", text: "带: 冒号", points: ["一", "二"], rootCause: "根因" })
  assert.equal(c.topic, "我的-页面")
  assert.deepEqual(c.meta, { author: "甲", date: "2026-12-07", commit: "abc123" })
  assert.equal(c.audience, "backend")
})
test("frontmatter kpis：名称 | 数值 | 单位 | 说明，后两段可省；缺数值报错", () => {
  const { content: c } = parseMarkdown(FM.replace("summary: s", "summary: s\nkpis:\n  - 等待 | 21 | 分钟 | 降到 60 ℃\n  - 命中 | 99%") + "## 节\n正文\n", "k.md")
  assert.deepEqual(c.kpis, [{ label: "等待", value: "21", unit: "分钟", note: "降到 60 ℃" }, { label: "命中", value: "99%", note: "" }])
  assert.throws(() => parseMarkdown(FM.replace("summary: s", "summary: s\nkpis:\n  - 等待") + "## 节\n正文\n", "k.md"), /kpis 每条写/)
  const tones = parseMarkdown(FM.replace("summary: s", "summary: s\nkpis:\n  - 成功 | 99 | % | 上周 | ok\n  - 失败 | 14% | | | bad") + "## 节\n正文\n", "k.md").content.kpis
  assert.deepEqual(tones, [{ label: "成功", value: "99", unit: "%", note: "上周", tone: "ok" }, { label: "失败", value: "14%", note: "", tone: "bad" }])
  assert.throws(() => parseMarkdown(FM.replace("summary: s", "summary: s\nkpis:\n  - 成功 | 99 | % | 上周 | good") + "## 节\n正文\n", "k.md"), /只能写 ok 或 bad/)
})
test("公式：$$ 单行与跨行、math 围栏带符号说明；没有结尾报错", () => {
  const bs = blocksOf("文字\n$$\nE = mc^2\n$$\n\n$$ a+b $$\n\n" + F + "math caption=\"式\"\nx = 1\n---\nx | 未知数\n" + F + "\n")
  assert.deepEqual(bs, [{ type: "paragraph", text: "文字" }, { type: "math", tex: "E = mc^2" }, { type: "math", tex: "a+b" }, { type: "math", caption: "式", tex: "x = 1", vars: [{ tex: "x", text: "未知数" }] }])
  assert.throws(() => blocksOf("$$\nx\n"), /公式没有结尾的 \$\$/)
})
test("embed：src 或正文二选一；嵌入模式不要求页头与 caption，首个 # 标题留在正文", () => {
  assert.deepEqual(blocksOf(F + "embed src=a.md caption=\"原文\"\n" + F + "\n"), [{ type: "embed", caption: "原文", src: "a.md" }])
  assert.deepEqual(blocksOf(F + "`embed\n" + F + "js\n1\n" + F + "\n" + F + "`\n"), [{ type: "embed", markdown: F + "js\n1\n" + F }])
  assert.throws(() => blocksOf(F + "embed\n" + F + "\n"), /两者只给其一/)
  const c = parseMarkdown("# 标题\n\n| a | b |\n|--|--|\n| 1 |\n\n" + F + "js\n1\n" + F + "\n", "x.md", true).content
  assert.deepEqual(c.blocks.map(b => [b.type, b.caption]), [["heading", undefined], ["table", "表格"], ["code", "js"]])
})
test("标题：## 为 heading，# 首个作页面标题，### 与分部标题触发显式 num", () => {
  const c = parse("## 甲\n文\n### 甲一\n文\n## 乙\n文\n# 分部\n## 丙 {appendix}\n文\n")
  const hs = c.blocks.filter(b => b.type === "heading")
  assert.deepEqual(hs.map(h => [h.text, h.num, h.level, h.appendix]), [["甲", "1", undefined, undefined], ["甲一", "1.1", undefined, undefined], ["乙", "2", undefined, undefined], ["分部", undefined, 1, undefined], ["丙", "3", undefined, true]])
})
test("# 标题作页面标题（frontmatter 无 title 时）", () => {
  const c = parseMarkdown("---\ntype: explain\npoint: p\nsummary: s\n---\n# 页面标题\n## 节\n文\n", "x.md").content
  assert.equal(c.title, "页面标题")
  assert.equal(c.blocks[0]!.type, "heading")
})
test("callout：tone 映射、默认标题、多行正文", () => {
  const bs = blocksOf("> [!note] 说明一\n> 第一行\n> 第二行\n\n> [!warn] 小心\n> x\n\n> [!danger]\n> y\n\n> [!ok] 好\n> z\n")
  assert.deepEqual(bs.map(b => [b.tone, b.title]), [["info", "说明一"], ["warn", "小心"], ["warn", "风险"], ["ok", "好"]])
  assert.equal(bs[0]!.body, "第一行第二行")
})
test("列表与表格：有序 / 无序、状态徽标原样、\\| 转义", () => {
  const bs = blocksOf("- a\n- b\n\n1. c\n2. d\n\n<!-- caption=\"表\" point=\"点\" note=\"注\" mono=\"0\" -->\n| 列 | 状态 |\n|:--|--|\n| x\\|y | ✓ 通过 |\n")
  assert.deepEqual(bs[0], { type: "list", items: [{ text: "a" }, { text: "b" }] })
  assert.equal(bs[1]!.ordered, true)
  assert.deepEqual(bs[2], { type: "table", caption: "表", point: "点", note: "注", mono: [0], columns: ["列", "状态"], rows: [["x|y", "✓ 通过"]] })
})
test("image / 脚注：正文标记换成跳到出处的链接、标题与图名里去掉、出处进 references、两种写法", () => {
  const c = parse("![架构图](a/b.png)\n\n正文句子[^1]，另一句[^2]。\n\n[^1]: 来源甲 | https://x.test/a\n[^2]: [来源乙](https://x.test/b)\n")
  assert.deepEqual(c.blocks[0], { type: "image", caption: "架构图", src: "a/b.png" })
  assert.equal(c.blocks[1]!.text, "正文句子[^1](#ref-1)，另一句[^2](#ref-2)。")
  const d = parse("## 标题[^乙]\n\n- 列表[^乙]\n\n<!-- caption=\"表[^乙]\" -->\n| 甲 | 乙 |\n|---|---|\n| 1[^甲] | 2 |\n\n[^甲]: 甲 | a.md\n[^乙]: 乙 | b.md\n")
  assert.deepEqual([d.blocks[0]!.text, d.blocks[1]!.items, d.blocks[2]!.caption, d.blocks[2]!.rows], ["标题", [{ text: "列表[^2](#ref-2)" }], "表", [["1[^1](#ref-1)", "2"]]])
  assert.deepEqual(c.references, [{ text: "来源甲", source: "https://x.test/a" }, { text: "来源乙", source: "https://x.test/b" }])
})
test("代码围栏：语言、filename、caption；code src / lines", () => {
  const bs = blocksOf(F + "go caption=\"入口\" filename=a.go\nfunc main() {}\n" + F + "\n\n" + F + "code src=svc/relay.go lines=32-65\n" + F + "\n")
  assert.deepEqual(bs[0], { type: "code", caption: "入口", lang: "go", filename: "a.go", code: "func main() {}" })
  assert.deepEqual(bs[1], { type: "code", caption: "svc/relay.go:32-65", lang: "go", src: "svc/relay.go", lines: "32-65" })
})
test("flow：节点合并、shape / fail / 连线标签 / detail 行", () => {
  const b = blocksOf(F + "flow caption=\"流程\" point=\"点\"\n(开始) -> 计数\n计数 -> {达标?}\n{达标?} -> 写入: 是\n{达标?} -> (等下一轮): 否\n写入 -> [失败] 告警\n告警 | 记一条汇总\n" + F + "\n")[0]!
  const nodes = b.nodes as { id: string; label: string; detail: string; fail?: boolean; shape?: string }[]
  assert.deepEqual(nodes.map(n => n.label), ["开始", "计数", "达标?", "写入", "等下一轮", "告警"])
  assert.deepEqual(nodes.map(n => n.shape), ["terminal", undefined, "decision", undefined, "terminal", undefined])
  assert.equal(nodes[5]!.fail, true)
  assert.equal(nodes[5]!.detail, "记一条汇总")
  const edges = b.edges as { from: string; to: string; label?: string }[]
  assert.equal(edges.length, 5)
  assert.deepEqual(edges[2], { from: "n3", to: "n4", label: "是" })
  assert.equal(b.point, "点")
})
test("graph：direction、链式边；成环由 validateContent 报", () => {
  const b = blocksOf(F + "graph caption=\"g\" direction=TB\nA -> B -> C: 读\n" + F + "\n")[0]!
  assert.equal(b.direction, "TB")
  assert.deepEqual(b.edges, [{ from: "n1", to: "n2" }, { from: "n2", to: "n3", label: "读" }])
  const cyc = parse(F + "graph caption=\"g\"\nA -> B\nB -> A\n" + F + "\n")
  assert.throws(() => validateContent(cyc, "t.md"), /环/)
})
test("sequence / state 转 mermaid 代码", () => {
  const [s, st] = blocksOf(F + "sequence caption=\"s\"\n客户端 -> 网关: 请求 A\n上游 --> 网关: 返回\n" + F + "\n\n" + F + "state caption=\"st\"\n[*] -> Closed\nClosed -> Open: 达到阈值\n" + F + "\n")
  assert.equal(s!.type, "mermaid")
  assert.equal(s!.code, 'sequenceDiagram\n    participant P1 as 客户端\n    participant P2 as 网关\n    participant P3 as 上游\n    P1->>P2: 请求 A\n    P3-->>P2: 返回')
  assert.equal(st!.code, 'stateDiagram-v2\n    state "Closed" as S1\n    state "Open" as S2\n    [*] --> S1\n    S1 --> S2: 达到阈值')
})
test("chart：CSV 多系列、pie 两列转置、sankey 节点与连线、variant 透传", () => {
  const [bar, pie, sk] = blocksOf(F + "chart kind=bar variant=stacked caption=\"b\" unit=\"万元\"\n季度, 华东, 华北\nQ1, 120, 80\nQ2, 150, 95\n" + F + "\n\n" + F + "chart kind=pie caption=\"p\"\n项, 值\nA, 3\nB, 7\n" + F + "\n\n" + F + "chart kind=sankey caption=\"s\" unit=\"个\"\nA -> B: 30\nA -> C: 10\nB -> C\n" + F + "\n")
  assert.deepEqual(bar, { type: "chart", kind: "bar", caption: "b", unit: "万元", variant: "stacked", axis: "季度", series: [{ key: "s0", label: "华东" }, { key: "s1", label: "华北" }], data: [{ stage: "Q1", s0: 120, s1: 80 }, { stage: "Q2", s0: 150, s1: 95 }] })
  assert.deepEqual(pie!.series, [{ key: "s0", label: "A" }, { key: "s1", label: "B" }])
  assert.deepEqual(pie!.data, [{ stage: "值", s0: 3, s1: 7 }])
  assert.deepEqual(sk!.nodes, [{ name: "A" }, { name: "B" }, { name: "C" }])
  assert.deepEqual(sk!.links, [{ source: "A", target: "B", value: 30 }, { source: "A", target: "C", value: 10 }, { source: "B", target: "C" }])
})
test("chart 扩展图表：venn 集合行、bundle 组/名连线、range / segmented 变种、词云表，均通过 validateContent", () => {
  const bs = blocksOf([
    F + "chart kind=venn caption=\"v\" unit=\"人\"\nA: 30\nB: 20\nA & B: 8\n" + F,
    F + "chart kind=bundle caption=\"b\"\n前端/React -> 后端/Go\n后端/Go -> 数据/Kafka\n" + F,
    F + "chart kind=bar variant=range caption=\"r\" unit=\"℃\"\n月, 低, 高\n一月, 3, 11\n二月, 5, 13\n" + F,
    F + "chart kind=donut variant=segmented caption=\"s\"\n项, 完成, 总数\n开发, 5, 10\n" + F,
    F + "chart kind=wordcloud caption=\"w\"\n词, 权重\n增长, 96\n留存, 80\n" + F,
  ].join("\n\n") + "\n")
  assert.deepEqual(bs[0]!.data, [{ stage: "A", v: 30 }, { stage: "B", v: 20 }, { stage: "A & B", v: 8 }])
  assert.deepEqual(bs[1]!.nodes, [{ name: "前端/React" }, { name: "后端/Go" }, { name: "数据/Kafka" }])
  assert.deepEqual(bs[1]!.links, [{ source: "前端/React", target: "后端/Go" }, { source: "后端/Go", target: "数据/Kafka" }])
  assert.deepEqual(bs[2]!.series, [{ key: "s0", label: "低" }, { key: "s1", label: "高" }])
  assert.deepEqual(bs[3]!.data, [{ stage: "开发", s0: 5, s1: 10 }])
  assert.deepEqual(bs[4]!.data, [{ stage: "增长", s0: 96 }, { stage: "留存", s0: 80 }])
})
test("chart 变种：variant / ma 透传，缩进树 → tree，瀑布合计行免数值，子弹图 6 列，均通过 validateContent", () => {
  const bs = blocksOf([
    F + "chart kind=treemap caption=\"t\" unit=\"行\"\n后端:\n  接口: 30\n  存储: 12\n前端: 20\n" + F,
    F + "chart kind=donut variant=nested caption=\"d\"\n人力:\n  研发: 40\n云:\n  计算: 20\n  存储: 8\n" + F,
    F + "chart kind=waterfall caption=\"w\"\n项, 增减\n期初, 100\n流失, -25\n总计,\n" + F,
    F + "chart kind=bullet caption=\"b\"\n项, 实际, 目标, 差, 良, 优\n收入, 270, 250, 150, 225, 300\n" + F,
    F + "chart kind=candlestick variant=volume,ma ma=3,5 caption=\"k\"\n日期, 开, 收, 低, 高, 量\nD1, 1, 2, 0, 3, 10\n" + F,
    F + "chart kind=scatter variant=bubble,group caption=\"s\"\nx, y, 大小, 组\n1, 3, 10, 甲\n2, 1, 40, 乙\n" + F,
  ].join("\n\n") + "\n")
  assert.deepEqual(bs[0]!.tree, [{ name: "后端", children: [{ name: "接口", value: 30 }, { name: "存储", value: 12 }] }, { name: "前端", value: 20 }])
  assert.equal(bs[0]!.data, undefined)
  assert.equal(bs[1]!.variant, "nested")
  assert.deepEqual(bs[1]!.tree, [{ name: "人力", children: [{ name: "研发", value: 40 }] }, { name: "云", children: [{ name: "计算", value: 20 }, { name: "存储", value: 8 }] }])
  assert.deepEqual(bs[2]!.data, [{ stage: "期初", s0: 100 }, { stage: "流失", s0: -25 }, { stage: "总计", s0: "" }])
  assert.equal((bs[3]!.series as unknown[]).length, 5)
  assert.deepEqual([bs[4]!.variant, bs[4]!.ma, (bs[4]!.series as unknown[]).length], ["volume,ma", "3,5", 5])
  assert.deepEqual(bs[5]!.data, [{ stage: "1", s0: 3, s1: 10, s2: "甲" }, { stage: "2", s0: 1, s1: 40, s2: "乙" }])
  assert.deepEqual(validateContent(parse(F + "chart kind=bullet caption=\"b\"\n项, 实际, 目标, 差, 良, 优\n收入, 270, 250, 150, 225, 300\n" + F + "\n"), "t.md").filter(w => !/point/.test(w)), [])
})
test("chart 变种错误：缩进跳级、叶子缺数值带行号；非法 variant 由校验按 kind 列出可选值；瀑布非合计行写非数字报错", () => {
  const b1 = "## 节\n" + F + "chart kind=treemap caption=\"c\"\n后端:\n    接口: 30\n" + F + "\n"
  assert.match(errOf(b1), new RegExp("e\\.md:" + lineIn(b1, "接口: 30") + ": 缩进树第 3 层前缺上一层"))
  const b2 = "## 节\n" + F + "chart kind=sunburst caption=\"c\"\n后端:\n  接口: 30\n  存储\n" + F + "\n"
  assert.match(errOf(b2), new RegExp("e\\.md:" + lineIn(b2, "存储") + ": 缩进树叶子节点缺数值"))
  assert.throws(() => validateContent(parse(F + "chart kind=line variant=horizontal caption=\"c\"\n项, 值\nA, 1\nB, 2\n" + F + "\n"), "t.md"), /kind=line 的 variant 期望 straight \| smooth \| step \| stacked/)
  const b3 = "## 节\n" + F + "chart kind=waterfall caption=\"c\"\n项, 增减\n期初, 100\n新增, 多\n" + F + "\n"
  assert.match(errOf(b3), new RegExp("e\\.md:" + lineIn(b3, "新增, 多") + ": chart 第 2 列应为数字"))
})
test("kv / steps / timeline / stack / wireframe / codes / diff / mermaid", () => {
  const bs = blocksOf([
    F + "kv caption=\"k\"\na | 1 | 说明\n" + F, F + "kv caption=\"k2\" columns=\"项,值\"\na | 1\n" + F,
    F + "steps\n甲 | 先做 a | b\n" + F, F + "timeline title=\"T\"\n2026-12-01 | 提交\n2026-12-03 | 失败 | bad\n" + F,
    F + "stack caption=\"s\"\n接口层 | router\n" + F, F + "wireframe caption=\"w\"\n顶栏 | 标题\n" + F,
    F + "codes caption=\"c\"\n--- go | 后端\nfunc A() {}\n\nfunc B() {}\n--- jsx\n<A />\n" + F,
    F + "diff caption=\"d\" file=a.go\n-  old\n+  new\n   same\n" + F,
    F + "diff caption=\"p\"\n@@ -1 +1 @@\n-a\n+b\n" + F, F + "mermaid caption=\"m\"\ngantt\n  title x\n" + F,
  ].join("\n\n") + "\n")
  assert.deepEqual(bs[0], { type: "kv", caption: "k", columns: ["键", "值", "说明"], rows: [["a", "1", "说明"]] })
  assert.deepEqual(bs[1]!.columns, ["项", "值"])
  assert.deepEqual(bs[2]!.items, [{ title: "甲", detail: "先做 a | b" }])
  assert.deepEqual(bs[3], { type: "timeline", title: "T", events: [{ time: "2026-12-01", text: "提交" }, { time: "2026-12-03", text: "失败", tone: "bad" }] })
  assert.deepEqual(bs[4]!.layers, [{ label: "接口层", detail: "router" }])
  assert.deepEqual(bs[5]!.regions, [{ label: "顶栏", detail: "标题" }])
  assert.deepEqual(bs[6]!.panes, [{ title: "后端", lang: "go", code: "func A() {}\n\nfunc B() {}" }, { title: "jsx", lang: "jsx", code: "<A />" }])
  assert.deepEqual([bs[7]!.before, bs[7]!.after, bs[7]!.file], ["  old\n  same", "  new\n  same", "a.go"])
  assert.equal(bs[8]!.patch, "@@ -1 +1 @@\n-a\n+b")
  assert.equal(bs[9]!.code, "gantt\n  title x")
})
test("HTML：安全片段成 html 块，危险标签与属性被去掉并警告；<details> 内有空行时仍是同一块", () => {
  const ok = parseMarkdown(doc("## 节\n<details><summary>x</summary>y</details>\n"), "t.md")
  assert.deepEqual(ok.content.blocks[1], { type: "html", html: "<details><summary>x</summary>y</details>" })
  assert.deepEqual(ok.warnings, [])
  const bad = parseMarkdown(doc("## 节\n<script>alert(1)</script>\n\n<p onclick=\"x()\">a <a href=\"javascript:y()\">b</a><img src=\"https://e.com/a.png\"></p>\n"), "t.md")
  assert.deepEqual(bad.content.blocks.map(b => b.type), ["heading", "html"])
  assert.equal(bad.content.blocks[1]!.html, "<p>a <a>b</a></p>")
  assert.equal(bad.warnings.length, 2)
  const split = parseMarkdown(doc("## 节\n<details>\n<summary>s</summary>\n\n<p>段一</p>\n\n<p>段二</p>\n</details>\n\n后文。\n"), "t.md")
  assert.deepEqual(split.content.blocks.map(b => b.type), ["heading", "html", "paragraph"])
})
test("证据状态：段首 {代码事实} 成 evidence 字段并从正文去掉；表格行首格同；其它花括号开头的段落不动", () => {
  const bs = blocksOf("## 节\n{代码事实} 有证据。\n\n{官方契约}无空格也行。\n\n{条件?} 不是证据。\n\n<!-- caption=\"t\" point=\"p\" -->\n| a | b |\n|---|---|\n| {未证实} x | 1 |\n| y | 2 |\n")
  assert.deepEqual(bs[1], { type: "paragraph", text: "有证据。", evidence: "代码事实" })
  assert.deepEqual(bs[2], { type: "paragraph", text: "无空格也行。", evidence: "官方契约" })
  assert.deepEqual(bs[3], { type: "paragraph", text: "{条件?} 不是证据。" })
  assert.deepEqual(bs[4]!.rows, [["x", "1"], ["y", "2"]]); assert.deepEqual(bs[4]!.evidence, ["未证实", ""])
})

// ---- 错误：行号 + 正确写法 ----
function errOf(body: string): string {
  try { parseMarkdown(doc(body), "e.md") } catch (e) { assert.ok(e instanceof MarkdownError); return e.message }
  assert.fail("应当报错")
}
const lineIn = (body: string, needle: string): number => doc(body).split("\n").findIndex(l => l.includes(needle)) + 1
test("错误：未知块名带行号和示例", () => {
  const body = "## 节\n正文\n\n" + F + "gantt caption=\"x\"\na\n" + F + "\n"
  const m = errOf(body)
  assert.ok(m.startsWith("e.md:" + lineIn(body, "gantt") + ": 未知块名"), m)
  assert.match(m, /正确写法/)
  assert.ok(lineIn(body, "gantt") === FM_LINES + 4)
})
test("错误：表格缺 caption 带行号和示例", () => {
  const body = "## 节\n正文\n\n| a | b |\n|---|---|\n| 1 | 2 |\n"
  const m = errOf(body)
  assert.ok(m.startsWith("e.md:" + lineIn(body, "| a | b |") + ": 表格缺 caption"), m)
  assert.match(m, /<!-- caption=/)
})
test("错误：flow 行写法不对 / 围栏未闭合 / frontmatter 未知键 / 缺 caption 的 chart", () => {
  const b1 = "## 节\n" + F + "flow caption=\"c\"\n(开始) -> 甲\n这行没有箭头\n" + F + "\n"
  assert.ok(errOf(b1).includes("e.md:" + lineIn(b1, "这行没有箭头") + ": flow 行写法不对"))
  const b2 = "## 节\n正文\n" + F + "go caption=\"c\"\nfunc f() {}\n"
  assert.ok(errOf(b2).startsWith("e.md:" + lineIn(b2, F + "go") + ": 围栏代码块没有结尾"))
  assert.throws(() => parseMarkdown("---\ntitle: T\ntype: explain\npoint: p\nsummary: s\ncolor: red\n---\n## 节\n文\n", "e.md"), /e\.md:6: frontmatter 未知键 color/)
  const b3 = "## 节\n" + F + "chart kind=bar\n项, 值\nA, 1\n" + F + "\n"
  assert.match(errOf(b3), new RegExp("e\\.md:" + lineIn(b3, "chart kind") + ": chart 块缺 caption"))
})
test("错误：一次报全，缺 point / summary / type 汇总", () => {
  try { parseMarkdown("---\ntitle: T\n---\n## 节\n文\n", "e.md"); assert.fail() } catch (e) {
    assert.ok(e instanceof MarkdownError)
    assert.equal(e.errors.length, 3)
  }
})
