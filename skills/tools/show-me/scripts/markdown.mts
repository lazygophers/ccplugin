// Markdown 输入解析器（票 04 解析器模块，隔离开发；接入 render 命令留到下一批）
// parseMarkdown(text, file) 把约定的 Markdown 转成 validateContent 接受的内容结构；错误带行号与正确写法示例。
import type { Block, Content } from "./show-me.mjs"
import { htmlDepth, sanitizeHtml } from "./sanitize-html.mjs"
export type { Block, Content }

export class MarkdownError extends Error {
  errors: string[]
  constructor(errors: string[]) { super(errors.join("\n")); this.name = "MarkdownError"; this.errors = errors }
}

const BLOCK_NAMES = ["flow", "graph", "sequence", "state", "kv", "steps", "timeline", "diff", "stack", "wireframe", "codes", "code", "mermaid", "chart", "math", "embed"]
// 围栏首词是这些语言时按普通代码块处理；不在表内、又带 caption / point 属性或像图名的首词按「未知块名」报错
const LANGS = new Set(["go", "js", "ts", "tsx", "jsx", "javascript", "typescript", "python", "py", "bash", "sh", "shell", "zsh", "json", "yaml", "yml", "toml", "sql", "html", "css", "scss", "java", "kotlin", "rust", "rs", "c", "cpp", "csharp", "cs", "swift", "ruby", "php", "lua", "text", "txt", "markdown", "md", "xml", "ini", "dockerfile", "makefile", "proto", "graphql", "vue", "svelte", "powershell", "ps1", "mjs", "cjs", "mts", "cts", "http", "env", "log", "plain", "console"])
const NAME_HINTS = new Set(["table", "list", "image", "callout", "heading", "gantt", "class", "er", "pie", "bar", "line", "area", "sankey", "venn", "funnel", "radar", "heatmap", "treemap", "wordcloud", "gauge", "scatter", "boxplot", "violin", "waterfall", "bullet", "gitgraph", "journey", "mindmap", "architecture", "kanban"])
const TOP_KEYS = ["title", "topic", "type", "audience", "style", "subtitle", "point", "summary", "points", "kpis", "rootCause", "author", "date", "status", "commit", "conclusion", "changes"]
const TONES: Record<string, string> = { note: "info", info: "info", tip: "info", warn: "warn", warning: "warn", danger: "warn", ok: "ok" }
const TONE_TITLES: Record<string, string> = { info: "说明", warn: "注意", ok: "已确认" }
// 现有渲染器对 pie 等「项, 值」两列数据的读法：每项一个 series，data 只有一行
const ITEM_KINDS = ["pie", "donut", "funnel", "treemap", "gauge", "liquid"]
const NUMERIC_KINDS = ["bar", "line", "area", "pie", "donut", "radar", "scatter", "heatmap", "funnel", "gauge", "treemap", "sunburst", "boxplot", "candlestick", "themeRiver", "waterfall", "bullet", "wordcloud", "liquid", "violin", "contour", "stage"]
// 缩进树（名称: 值，子项多缩进两格）→ tree；donut 仅 variant 含 nested 时读缩进树
const TREE_KINDS = ["treemap", "sunburst", "donut"]
type TreeNode = { name: string; value?: number; children?: TreeNode[] }
const EXT_LANG: Record<string, string> = { py: "python", sh: "bash", yml: "yaml", md: "markdown", rs: "rust", kt: "kotlin", rb: "ruby" }

const EX: Record<string, string> = {
  kpis: "---\ntitle: 页面标题\nkpis:\n  - 敞口杯 | 21 | 分钟 | 降到 60 ℃ | ok\n  - 命中率 | 99.2%\n---",
  frontmatter: "---\ntitle: 页面标题\ntype: explain\npoint: 一句话结论\nsummary: 摘要段落\n---",
  table: '<!-- caption="图表题" point="读者该得出的结论" -->\n| 列 A | 列 B |\n|---|---|\n| 值 1 | 值 2 |',
  image: "![图的说明](相对路径.png)",
  footnote: "[^1]: 出处说明 | https://example.com/page",
  flow: '```flow caption="流程" point="结论"\n(开始) -> 步骤一\n步骤一 -> {条件?}\n{条件?} -> 步骤二: 是\n{条件?} -> (结束): 否\n```',
  graph: '```graph caption="依赖" direction=LR\nA -> B: 标签\nA -> C\n```',
  sequence: '```sequence caption="一次请求"\n客户端 -> 网关: 请求\n网关 --> 客户端: 返回\n```',
  state: '```state caption="状态"\nClosed -> Open: 触发\nOpen -> Closed: 恢复\n```',
  kv: '```kv caption="设置项"\n键 | 值 | 说明\n```',
  steps: "```steps\n标题 | 说明\n```",
  timeline: "```timeline\n2026-12-01 | 事件说明\n2026-12-03 | 事件说明 | ok\n```",
  diff: '```diff caption="改动" file=a.go\n-  旧行\n+  新行\n```',
  stack: '```stack caption="分层"\n接口层 | router\n服务层 | service\n```',
  wireframe: '```wireframe caption="设置页"\n顶栏 | 标题、保存按钮\n```',
  codes: '```codes caption="两种写法"\n--- go | 后端\nfunc Scan() {}\n--- jsx | 前端\n<Form />\n```',
  code: '```go caption="说明" filename=a.go\nfunc main() {}\n```\n或引用文件：\n```code src=相对路径.go lines=10-20\n```',
  mermaid: '```mermaid caption="排期"\ngantt\n  title 排期\n```',
  chart: '```chart kind=bar caption="各渠道在途数" unit="个" point="渠道 A 超阈值"\n渠道, 在途数\nA, 320\nB, 120\n```',
  sankey: '```chart kind=sankey caption="流向" unit="个"\nA -> B: 30\n```',
  tree: '```chart kind=treemap caption="占比" unit="个"\n后端: \n  接口: 30\n  存储: 12\n前端: 20\n```',
  callout: "> [!note] 标题\n> 正文",
  math: '```math caption="降温公式"\nT(t) = T_0 e^{-kt}\n---\nT_0 | 起始温度\nk | 降温快慢\n```',
  embed: '```embed src=相对路径.md caption="原笔记"\n```',
}

class Ctx {
  errors: string[] = []
  warnings: string[] = []
  // loose：嵌入的 Markdown 是别处写好的普通文件，标题类缺省不算错
  constructor(public file: string, public loose = false) {}
  err(line: number, msg: string, ex?: string): void {
    this.errors.push(this.file + ":" + line + ": " + msg + (ex ? "\n  正确写法：\n" + ex.split("\n").map(l => "    " + l).join("\n") : ""))
  }
  warn(line: number, msg: string): void { this.warnings.push(this.file + ":" + line + ": " + msg) }
}

const isCjk = (c: string | undefined): boolean => !!c && /[⺀-鿿＀-￯　-〿]/.test(c)
const joinLines = (ls: string[]): string => ls.map(l => l.trim()).reduce((a, b) => !a ? b : a + (isCjk(a.at(-1)) || isCjk(b[0]) ? "" : " ") + b, "")

// 按空白切词；引号只在词首或 = 之后开启，引号内空格保留
function tokenize(s: string): string[] | null {
  const out: string[] = []
  let cur = "", q = "", has = false
  for (const ch of s) {
    if (q) { if (ch === q) q = ""; else cur += ch; continue }
    if ((ch === '"' || ch === "'") && (cur === "" || cur.endsWith("="))) { q = ch; has = true; continue }
    if (/\s/.test(ch)) { if (cur || has) { out.push(cur); cur = ""; has = false } continue }
    cur += ch
  }
  if (q) return null
  if (cur || has) out.push(cur)
  return out
}
type Attrs = Record<string, string>
function attrsOf(tokens: string[]): { attrs: Attrs; rest: string[] } {
  const attrs: Attrs = {}, rest: string[] = []
  for (const t of tokens) { const m = /^([A-Za-z_][\w-]*)=(.*)$/s.exec(t); if (m) attrs[m[1]!] = m[2]!; else rest.push(t) }
  return { attrs, rest }
}
const splitN = (s: string, n: number): string[] => {
  const out: string[] = []
  let rest = s
  while (out.length < n - 1) { const i = rest.indexOf("|"); if (i < 0) break; out.push(rest.slice(0, i).trim()); rest = rest.slice(i + 1) }
  out.push(rest.trim())
  return out
}
function splitCsv(s: string): string[] {
  const out: string[] = []
  let cur = "", q = false
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += ch }
    else if (ch === '"' && cur.trim() === "") { q = true; cur = "" }
    else if (ch === "," || ch === "\t") { out.push(cur.trim()); cur = "" }
    else cur += ch
  }
  out.push(cur.trim())
  return out
}
const trimBlank = (a: string[]): string[] => { let s = 0, e = a.length; while (s < e && !a[s]!.trim()) s++; while (e > s && !a[e - 1]!.trim()) e--; return a.slice(s, e) }

// ---------- frontmatter（最小 YAML：标量、- 列表、# 注释、引号） ----------
function stripComment(s: string): string {
  let q = ""
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!
    if (q) { if (ch === q) q = ""; continue }
    if (ch === '"' || ch === "'") { q = ch; continue }
    if (ch === "#" && (i === 0 || /\s/.test(s[i - 1]!))) return s.slice(0, i)
  }
  return s
}
const unquote = (v: string): string => { const t = v.trim(); return t.length >= 2 && /^(".*"|'.*')$/s.test(t) ? t.slice(1, -1) : t }

function parseFrontmatter(c: Ctx, lines: string[], from: number, to: number): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {}
  let key: string | null = null
  for (let i = from; i < to; i++) {
    const ln = i + 1, raw = stripComment(lines[i]!).replace(/\s+$/, "")
    if (!raw.trim()) continue
    const li = /^\s*-\s+(.*)$/.exec(raw)
    if (li) {
      if (key === null) { c.err(ln, "frontmatter 列表项前没有键", EX.frontmatter); continue }
      const cur = out[key]
      if (typeof cur === "string" && cur !== "") { c.err(ln, "键 " + key + " 已有标量值，不能再接列表", EX.frontmatter); continue }
      out[key] = [...(Array.isArray(cur) ? cur : []), unquote(li[1]!)]
      continue
    }
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(raw)
    if (!m) { c.err(ln, "frontmatter 行写法不对：" + JSON.stringify(raw.trim()) + "（只支持「键: 值」与「- 列表项」，不支持嵌套）", EX.frontmatter); continue }
    key = m[1]!
    if (!TOP_KEYS.includes(key)) { c.err(ln, "frontmatter 未知键 " + key + "（可用：" + TOP_KEYS.join(", ") + "）", EX.frontmatter); continue }
    if (key in out) c.err(ln, "frontmatter 键 " + key + " 重复")
    out[key] = unquote(m[2]!)
  }
  return out
}

// ---------- 围栏块 ----------
type Pending = { attrs: Attrs; line: number }
const COMMON = ["caption", "point", "note"]
function checkAttrs(c: Ctx, line: number, name: string, attrs: Attrs, allowed: string[]): void {
  for (const k of Object.keys(attrs)) if (![...COMMON, ...allowed].includes(k)) c.warn(line, name + " 块不认识属性 " + k + "，已忽略（可用：" + [...COMMON, ...allowed].join(", ") + "）")
}
function needCaption(c: Ctx, line: number, name: string, attrs: Attrs, ex = EX[name]): string {
  if (!attrs.caption && c.loose) return "示意图"
  if (!attrs.caption) { c.err(line, name + " 块缺 caption（图 / 表标题，必填）", ex); return "" }
  return attrs.caption
}
function head(attrs: Attrs, caption?: string): Record<string, unknown> {
  const b: Record<string, unknown> = {}
  if (caption !== undefined) b.caption = caption
  if (attrs.point) b.point = attrs.point
  if (attrs.note) b.note = attrs.note
  return b
}

// flow / graph：每行「A -> B -> C: 标签」；flow 支持 (起止) {判断?} [失败] 前缀；「名称 | 说明」行给节点补 detail
type GNode = { id: string; label: string; detail: string; fail?: boolean; shape?: string }
function graphBody(c: Ctx, name: "flow" | "graph", body: string[], start: number): { nodes: GNode[]; edges: { from: string; to: string; label?: string }[] } {
  const nodes: GNode[] = [], edges: { from: string; to: string; label?: string }[] = []
  const byLabel = new Map<string, GNode>()
  const node = (tok: string, ln: number): GNode | null => {
    let t = tok.trim(), fail = false, shape: string | undefined
    if (name === "flow") {
      const f = /^\[失败\]\s*(.*)$/.exec(t)
      if (f) { fail = true; t = f[1]!.trim() }
      if (/^\(.*\)$/s.test(t)) { shape = "terminal"; t = t.slice(1, -1).trim() }
      else if (/^\{.*\}$/s.test(t)) { shape = "decision"; t = t.slice(1, -1).trim() }
    }
    if (!t) { c.err(ln, name + " 节点名为空", EX[name]); return null }
    let n = byLabel.get(t)
    if (!n) { n = { id: "n" + (nodes.length + 1), label: t, detail: "" }; byLabel.set(t, n); nodes.push(n) }
    if (fail) n.fail = true
    if (shape && !n.shape) n.shape = shape
    return n
  }
  body.forEach((raw, j) => {
    const ln = start + 1 + j, s = raw.trim()
    if (!s) return
    const arrow = s.lastIndexOf("->")
    if (arrow < 0) {
      if (s.includes("|")) { const [a, d] = splitN(s, 2); const n = node(a!, ln); if (n) n.detail = d!; return }
      c.err(ln, name + " 行写法不对：" + JSON.stringify(s) + "（每行写「A -> B」，可选「: 连线标签」；补节点说明写「名称 | 说明」）", EX[name])
      return
    }
    const tail = s.slice(arrow + 2)
    let depth = 0, sep = -1
    for (let i = 0; i < tail.length; i++) {
      const ch = tail[i]!
      if ("({".includes(ch)) depth++
      else if (")}".includes(ch)) depth--
      else if (depth === 0 && ((ch === ":" && /\s/.test(tail[i + 1] ?? " ")) || ch === "：")) { sep = i; break }
    }
    const lastTok = sep >= 0 ? tail.slice(0, sep) : tail
    const label = sep >= 0 ? tail.slice(sep + 1).trim() : undefined
    const toks = [...s.slice(0, arrow).split("->"), lastTok]
    if (toks.some(t => !t.trim())) { c.err(ln, name + " 行缺少节点名：" + JSON.stringify(s), EX[name]); return }
    const ns = toks.map(t => node(t, ln))
    if (ns.some(n => !n)) return
    for (let i = 0; i < ns.length - 1; i++) {
      const e: { from: string; to: string; label?: string } = { from: ns[i]!.id, to: ns[i + 1]!.id }
      if (label && i === ns.length - 2) e.label = label
      edges.push(e)
    }
  })
  if (!nodes.length) c.err(start, name + " 块没有内容", EX[name])
  return { nodes, edges }
}

const mm = (s: string): string => s.replace(/"/g, "'")
function sequenceCode(c: Ctx, body: string[], start: number): string {
  const ids = new Map<string, string>(), decl: string[] = [], msgs: string[] = []
  const id = (n: string): string => { let v = ids.get(n); if (!v) { v = "P" + (ids.size + 1); ids.set(n, v); decl.push('    participant ' + v + ' as ' + n.replace(/[#;]/g, c => c === "#" ? "#35;" : "#59;")) } return v }
  body.forEach((raw, j) => {
    const s = raw.trim(); if (!s) return
    const m = /^(.+?)\s*(-->|->)\s*(.+?)\s*[:：]\s*(.*)$/.exec(s)
    if (!m) { c.err(start + 1 + j, "sequence 行写法不对：" + JSON.stringify(s) + "（写「角色 -> 角色: 消息」，返回用 -->）", EX.sequence); return }
    msgs.push("    " + id(m[1]!) + (m[2] === "->" ? "->>" : "-->>") + id(m[3]!) + ": " + m[4])
  })
  if (!msgs.length) c.err(start, "sequence 块没有内容", EX.sequence)
  return ["sequenceDiagram", ...decl, ...msgs].join("\n")
}
function stateCode(c: Ctx, body: string[], start: number): string {
  const ids = new Map<string, string>(), decl: string[] = [], msgs: string[] = []
  const id = (n: string): string => { if (n === "[*]") return n; let v = ids.get(n); if (!v) { v = "S" + (ids.size + 1); ids.set(n, v); decl.push('    state "' + mm(n) + '" as ' + v) } return v }
  body.forEach((raw, j) => {
    const s = raw.trim(); if (!s) return
    const m = /^(.+?)\s*(?:-->|->)\s*(.+?)(?:\s*[:：]\s*(.*))?$/.exec(s)
    if (!m) { c.err(start + 1 + j, "state 行写法不对：" + JSON.stringify(s) + "（写「状态 -> 状态: 条件」）", EX.state); return }
    msgs.push("    " + id(m[1]!.trim()) + " --> " + id(m[2]!.trim()) + (m[3] ? ": " + m[3] : ""))
  })
  if (!msgs.length) c.err(start, "state 块没有内容", EX.state)
  return ["stateDiagram-v2", ...decl, ...msgs].join("\n")
}

function pairRows(c: Ctx, name: string, body: string[], start: number, a: string, b: string): Record<string, string>[] {
  const out: Record<string, string>[] = []
  body.forEach((raw, j) => {
    const s = raw.trim(); if (!s) return
    const [x, y] = splitN(s, 2)
    if (!s.includes("|") || !x || !y) { c.err(start + 1 + j, name + " 行写法不对：" + JSON.stringify(s) + "（每行「" + a + " | " + b + "」，两段都要有）", EX[name]); return }
    out.push({ [a]: x, [b]: y })
  })
  if (!out.length) c.err(start, name + " 块没有内容", EX[name])
  return out
}

function chartBlock(c: Ctx, attrs: Attrs, body: string[], start: number): Block {
  const kind = attrs.kind ?? "bar"
  const caption = needCaption(c, start, "chart", attrs, EX.chart)
  const known = ["kind", "variant", "unit", "total"]
  const b: Block = { type: "chart", kind, caption, unit: attrs.unit ?? "" }
  if (attrs.variant) b.variant = attrs.variant
  if (attrs.total) b.total = attrs.total
  if (attrs.point) b.point = attrs.point
  if (attrs.note) b.note = attrs.note
  for (const [k, v] of Object.entries(attrs)) if (!known.includes(k) && !COMMON.includes(k)) b[k] = v
  const rows = body.map((t, j) => ({ t, ln: start + 1 + j })).filter(r => r.t.trim())
  if (!rows.length) { c.err(start, "chart 块没有数据", EX.chart); return b }
  if (kind === "sankey" || kind === "graph" || kind === "bundle") {
    const names: string[] = [], links: { source: string; target: string; value?: number }[] = []
    for (const { t, ln } of rows) {
      const m = /^(.+?)\s*->\s*(.+?)(?:\s*[:：]\s*(-?\d+(?:\.\d+)?))?\s*$/.exec(t.trim())
      if (!m) { c.err(ln, kind + " 数据行写法不对：" + JSON.stringify(t.trim()) + "（每行「来源 -> 去向: 值」）", EX.sankey); continue }
      for (const n of [m[1]!, m[2]!]) if (!names.includes(n)) names.push(n)
      links.push({ source: m[1]!, target: m[2]!, ...(m[3] !== undefined ? { value: Number(m[3]) } : {}) })
    }
    b.nodes = names.map(name => ({ name })); b.links = links
    return b
  }
  if (TREE_KINDS.includes(kind) && (kind !== "donut" || /\bnested\b/.test(attrs.variant ?? "")) && rows.every(r => !r.t.includes(","))) {
    const roots: TreeNode[] = [], stack: { depth: number; node: TreeNode }[] = [], lns = new Map<TreeNode, number>()
    for (const { t, ln } of rows) {
      const m = /^([ \t]*)(.+?)\s*(?:[:：]\s*(-?\d+(?:\.\d+)?)?)?\s*$/.exec(t)!
      const depth = Math.floor(m[1]!.replaceAll("\t", "  ").length / 2)
      if (depth > (stack.length ? stack.at(-1)!.depth + 1 : 0)) { c.err(ln, "缩进树第 " + (depth + 1) + " 层前缺上一层（每层缩进 2 格，不能跳级）：" + JSON.stringify(t.trim()), EX.tree); continue }
      while (stack.length && stack.at(-1)!.depth >= depth) stack.pop()
      const node: TreeNode = { name: m[2]!, ...(m[3] !== undefined ? { value: Number(m[3]) } : {}) }
      lns.set(node, ln)
      const parent = stack.at(-1)?.node
      if (parent) (parent.children ??= []).push(node); else roots.push(node)
      stack.push({ depth, node })
    }
    const leaves = (ns: TreeNode[]): void => ns.forEach(n => { if (n.children?.length) leaves(n.children); else if (n.value === undefined) c.err(lns.get(n)!, "缩进树叶子节点缺数值：" + JSON.stringify(n.name) + "（写「名称: 值」，或给它加子项）", EX.tree) })
    leaves(roots)
    b.tree = roots
    return b
  }
  // 无逗号且每行「名称: 数值」：集合 / 缩进树类数据（形状由图表票定义，这里原样保留名称、数值与缩进深度）
  if (rows.every(r => !r.t.includes(",") && /^\s*.+?\s*[:：]\s*-?\d+(\.\d+)?\s*$/.test(r.t))) {
    b.series = [{ key: "v", label: attrs.unit || "值" }]
    b.data = rows.map(r => { const m = /^(\s*)(.+?)\s*[:：]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(r.t)!; return { stage: m[2]!, v: Number(m[3]), ...(m[1]!.length ? { depth: Math.floor(m[1]!.length / 2) } : {}) } })
    return b
  }
  const header = splitCsv(rows[0]!.t)
  if (header.length < 2) { c.err(rows[0]!.ln, "chart 表头至少两列（首列类目，其余列为系列）", EX.chart); return b }
  const strict = NUMERIC_KINDS.includes(kind) && !/group/.test(attrs.variant ?? "")
  const parsed: (string | number)[][] = []
  for (const { t, ln } of rows.slice(1)) {
    const cells = splitCsv(t)
    if (cells.length !== header.length) { c.err(ln, "chart 数据行有 " + cells.length + " 列，表头有 " + header.length + " 列：" + JSON.stringify(t.trim()), EX.chart); continue }
    const totalRow = kind === "waterfall" && /^(total|总计|合计)$/i.test(cells[0]!)
    parsed.push(cells.map((x, k) => { if (k === 0) return x; const n = Number(x); if (x !== "" && Number.isFinite(n)) return n; if (strict && !totalRow) c.err(ln, "chart 第 " + (k + 1) + " 列应为数字，实际 " + JSON.stringify(x), EX.chart); return x }))
  }
  b.axis ??= header[0]!
  if (!parsed.length) c.err(start, "chart 块只有表头，没有数据行", EX.chart)
  if (ITEM_KINDS.includes(kind) && header.length === 2) {
    b.series = parsed.map((r, i) => ({ key: "s" + i, label: String(r[0]) }))
    b.data = [Object.fromEntries([["stage", header[1]], ...parsed.map((r, i) => ["s" + i, r[1]])])]
  } else {
    b.series = header.slice(1).map((h, i) => ({ key: "s" + i, label: h }))
    b.data = parsed.map(r => Object.fromEntries([["stage", r[0]], ...r.slice(1).map((v, i) => ["s" + i, v])]))
  }
  return b
}

function codeBlock(c: Ctx, lang: string, attrs: Attrs, body: string[], start: number): Block {
  checkAttrs(c, start, "code", attrs, ["filename", "file", "lang", "mark"])
  const filename = attrs.filename ?? attrs.file
  const caption = attrs.caption ?? filename ?? (c.loose ? (lang === "text" ? "代码" : lang) : undefined)
  if (!caption) c.err(start, "代码块缺 caption（或 filename）：render 要求每个 code 块有标题", EX.code)
  return { ...head(attrs, caption ?? ""), type: "code", lang, filename: filename ?? lang, code: trimBlank(body).join("\n"), ...(attrs.mark ? { mark: attrs.mark } : {}) }
}

function fence(c: Ctx, info: string, body: string[], start: number): Block | null {
  const tokens = tokenize(info)
  if (!tokens) { c.err(start, "围栏信息串引号不成对：" + JSON.stringify(info), EX.chart); return null }
  if (!tokens.length) { c.warn(start, "围栏没写块名或语言，按文本代码处理"); return codeBlock(c, "text", {}, body, start) }
  const name = tokens[0]!
  const { attrs } = attrsOf(tokens.slice(1))
  if (!BLOCK_NAMES.includes(name)) {
    if (!c.loose && !LANGS.has(name.toLowerCase()) && (attrs.caption !== undefined || attrs.point !== undefined || NAME_HINTS.has(name.toLowerCase()))) {
      c.err(start, "未知块名 " + JSON.stringify(name) + "（可用：" + BLOCK_NAMES.join(", ") + "；普通代码块首词写语言名，如 go、bash）", EX.chart)
      return null
    }
    return codeBlock(c, name, attrs, body, start)
  }
  const cap = (extra: string[] = []): string => { checkAttrs(c, start, name, attrs, extra); return needCaption(c, start, name, attrs) }
  switch (name) {
    case "flow": case "graph": {
      const caption = cap(name === "graph" ? ["direction"] : [])
      const g = graphBody(c, name, body, start)
      const b: Block = { ...head(attrs, caption), type: name, nodes: g.nodes, edges: g.edges }
      if (name === "graph" && attrs.direction) b.direction = attrs.direction
      return b
    }
    case "sequence": case "state": {
      const caption = cap()
      return { ...head(attrs, caption), type: "mermaid", code: name === "sequence" ? sequenceCode(c, body, start) : stateCode(c, body, start) }
    }
    case "mermaid": {
      const caption = cap()
      const code = trimBlank(body).join("\n")
      if (!code) c.err(start, "mermaid 块没有图源", EX.mermaid)
      return { ...head(attrs, caption), type: "mermaid", code }
    }
    case "chart": return chartBlock(c, attrs, body, start)
    // 公式；单独一行 --- 之后每行「符号 | 说明」
    case "math": {
      checkAttrs(c, start, name, attrs, [])
      const cut = body.findIndex(l => l.trim() === "---"), tex = (cut < 0 ? body : body.slice(0, cut)).join("\n").trim()
      if (!tex) c.err(start, "math 块没有公式", EX.math)
      const vars = cut < 0 ? [] : pairRows(c, "math", body.slice(cut + 1), start + cut + 1, "tex", "text")
      return { ...head(attrs, attrs.caption), type: "math", tex, ...(vars.length ? { vars } : {}) }
    }
    case "embed": {
      checkAttrs(c, start, name, attrs, ["src"])
      const markdown = body.join("\n").trim()
      if (c.loose) { c.err(start, "嵌入的 Markdown 里不能再嵌入"); return null }
      if (!!attrs.src === !!markdown) { c.err(start, "embed 块写 src（引用 .md 文件），或把 Markdown 正文写在围栏里（外层围栏用四个反引号），两者只给其一", EX.embed); return null }
      return { ...head(attrs, attrs.caption), type: "embed", ...(attrs.src ? { src: attrs.src } : { markdown }) }
    }
    case "kv": {
      const caption = cap(["columns"])
      const rows = body.map((t, j) => ({ t: t.trim(), ln: start + 1 + j })).filter(r => r.t)
      let columns: string[]
      let cells: string[][]
      if (attrs.columns) { columns = attrs.columns.split(/[,，]/).map(x => x.trim()); cells = rows.map(r => splitN(r.t, columns.length)) }
      else {
        cells = rows.map(r => r.t.split("|").map(x => x.trim()))
        const n = Math.max(0, ...cells.map(r => r.length))
        columns = n === 2 ? ["键", "值"] : n === 3 ? ["键", "值", "说明"] : []
        if (!columns.length && rows.length) c.err(start, "kv 每行 2 或 3 段；其他列数请用 columns=\"列1,列2,…\" 声明表头", EX.kv)
      }
      cells.forEach((r, i) => { if (columns.length && r.length !== columns.length) c.err(rows[i]!.ln, "kv 行有 " + r.length + " 段，表头有 " + columns.length + " 列：" + JSON.stringify(rows[i]!.t), EX.kv) })
      if (!rows.length) c.err(start, "kv 块没有内容", EX.kv)
      return { ...head(attrs, caption), type: "kv", columns, rows: cells }
    }
    case "steps": { checkAttrs(c, start, name, attrs, []); return { ...head(attrs), type: "steps", items: pairRows(c, "steps", body, start, "title", "detail") } }
    case "stack": { const caption = cap(); return { ...head(attrs, caption), type: "stack", layers: pairRows(c, "stack", body, start, "label", "detail") } }
    case "wireframe": { const caption = cap(); return { ...head(attrs, caption), type: "wireframe", regions: pairRows(c, "wireframe", body, start, "label", "detail") } }
    case "timeline": {
      checkAttrs(c, start, name, attrs, ["title"])
      const events: Record<string, string>[] = []
      body.forEach((raw, j) => {
        const s = raw.trim(); if (!s) return
        const parts = splitN(s, 3)
        const tone = parts.length === 3 ? parts[2] : undefined
        if (parts.length < 2 || !parts[0] || !parts[1] || (tone !== undefined && !["ok", "warn", "bad"].includes(tone))) { c.err(start + 1 + j, "timeline 行写法不对：" + JSON.stringify(s) + "（「时间 | 事件」，可选第三段 ok / warn / bad）", EX.timeline); return }
        events.push({ time: parts[0], text: parts[1], ...(tone ? { tone } : {}) })
      })
      if (!events.length) c.err(start, "timeline 块没有内容", EX.timeline)
      const b: Block = { ...head(attrs), type: "timeline", events }
      if (attrs.title) b.title = attrs.title
      return b
    }
    case "diff": {
      const caption = cap(["file", "view"])
      const ls = trimBlank(body)
      if (!ls.length) { c.err(start, "diff 块没有内容", EX.diff); return null }
      const b: Block = { ...head(attrs, caption), type: "diff" }
      if (ls.some(l => l.startsWith("@@"))) b.patch = ls.join("\n")
      else {
        b.before = ls.filter(l => !l.startsWith("+")).map(l => l.startsWith("-") || l.startsWith(" ") ? l.slice(1) : l).join("\n")
        b.after = ls.filter(l => !l.startsWith("-")).map(l => l.startsWith("+") || l.startsWith(" ") ? l.slice(1) : l).join("\n")
      }
      if (attrs.file) b.file = attrs.file
      if (attrs.view) b.view = attrs.view
      return b
    }
    case "codes": {
      const caption = cap()
      const panes: { title: string; lang: string; code: string[] }[] = []
      body.forEach((raw, j) => {
        const m = /^---\s+(\S+)\s*(?:\|\s*(.*))?$/.exec(raw.trim())
        if (m) panes.push({ lang: m[1]!, title: (m[2] ?? "").trim() || m[1]!, code: [] })
        else if (panes.length) panes.at(-1)!.code.push(raw)
        else if (raw.trim()) c.err(start + 1 + j, "codes 块的代码必须出现在「--- 语言 | 标题」行之后", EX.codes)
      })
      if (!panes.length) c.err(start, "codes 块没有「--- 语言 | 标题」分栏", EX.codes)
      return { ...head(attrs, caption), type: "codes", panes: panes.map(p => ({ title: p.title, lang: p.lang, code: trimBlank(p.code).join("\n") })) }
    }
    case "code": {
      checkAttrs(c, start, name, attrs, ["src", "lines", "lang", "filename", "mark"])
      if (!attrs.src) { c.err(start, "code 块必须写 src（引用文件）；贴代码请直接写 ```go 这类语言围栏", EX.code); return null }
      if (trimBlank(body).length) c.err(start + 1, "code src 块正文必须为空（代码由 CLI 按 src / lines 读出）", EX.code)
      if (attrs.lines && !/^\d+(-\d+)?$/.test(attrs.lines)) c.err(start, "lines 应为「起-止」或单个行号，实际 " + JSON.stringify(attrs.lines), EX.code)
      const ext = /\.([A-Za-z0-9]+)$/.exec(attrs.src)?.[1]?.toLowerCase() ?? "text"
      const b: Block = { ...head(attrs, attrs.caption ?? attrs.src + (attrs.lines ? ":" + attrs.lines : "")), type: "code", lang: attrs.lang ?? EXT_LANG[ext] ?? ext, src: attrs.src }
      if (attrs.lines) b.lines = attrs.lines
      if (attrs.filename) b.filename = attrs.filename
      if (attrs.mark) b.mark = attrs.mark
      return b
    }
  }
  return null
}

// ---------- 主流程 ----------
const FENCE = /^(\s*)(\x60{3,}|~{3,})\s*(.*)$/
const HEADING = /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/
const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/
const TABLE_SEP = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/
const IMAGE = /^!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)\s*$/
const FOOTNOTE = /^\[\^([^\]]+)\]:\s*(.*)$/
const COMMENT = /^\s*<!--(.*?)-->\s*$/
// 证据状态：段落首（或表格行首格）写 {代码事实} / {官方契约} / {未证实}，渲染成徽标，不进正文
const EVID = /^\{(代码事实|官方契约|未证实)\}\s*/
const paragraphOf = (text: string): Block => { const m = EVID.exec(text); return m ? { type: "paragraph", text: text.slice(m[0].length), evidence: m[1]! } : { type: "paragraph", text } }
const MATH = /^\s*\$\$/
const isHr = (l: string): boolean => /^\s*([-*_])(\s*\1){2,}\s*$/.test(l)
const tableCells = (s: string): string[] => {
  const t = s.trim().replace(/^\|/, "").replace(/\|$/, "")
  const out: string[] = []
  let cur = ""
  for (let k = 0; k < t.length; k++) {
    if (t[k] === "\\" && t[k + 1] === "|") { cur += "|"; k++ }
    else if (t[k] === "|") { out.push(cur.trim()); cur = "" }
    else cur += t[k]
  }
  out.push(cur.trim())
  return out
}

// embed：解析嵌入的 Markdown，不要求页头字段；页头整段跳过，第一个 # 标题也留在正文里
export function parseMarkdown(text: string, file: string, embed = false): { content: Content; warnings: string[] } {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/)
  const c = new Ctx(file, embed)
  let i = 0
  let fm: Record<string, string | string[]> = {}
  if (lines[0]?.trim() === "---") {
    const end = lines.findIndex((l, k) => k > 0 && l.trim() === "---")
    if (end < 0) { c.err(1, "frontmatter 没有结尾的 ---", EX.frontmatter); i = lines.length }
    else { if (!embed) fm = parseFrontmatter(c, lines, 1, end); i = end + 1 }
  }
  const blocks: Block[] = []
  const refs: { text: string; source: string }[] = [], refIds: string[] = [] // refIds：与 refs 同序的脚注名
  let title = typeof fm.title === "string" ? fm.title : ""
  let pending: Pending | null = null
  const dropPending = (): void => { if (pending) c.warn(pending.line, "属性注释后面不是表格 / 图片，已忽略"); pending = null }
  const takePending = (): Attrs => { const a = pending?.attrs ?? {}; pending = null; return a }
  const startsBlock = (l: string, next?: string): boolean =>
    FENCE.test(l) || HEADING.test(l) || /^\s*>/.test(l) || COMMENT.test(l) || FOOTNOTE.test(l) || LIST.test(l) || IMAGE.test(l.trim()) || MATH.test(l) || isHr(l)
    || (l.trim().startsWith("|") && next !== undefined && TABLE_SEP.test(next))

  while (i < lines.length) {
    const l = lines[i]!, ln = i + 1
    if (!l.trim()) { i++; continue }
    const cm = COMMENT.exec(l)
    if (cm) {
      const toks = tokenize(cm[1]!.trim())
      const parsed = toks ? attrsOf(toks) : null
      if (parsed && !parsed.rest.length && Object.keys(parsed.attrs).length) { dropPending(); pending = { attrs: parsed.attrs, line: ln } }
      i++; continue
    }
    if (/^\s*<!--/.test(l)) { while (i < lines.length && !lines[i]!.includes("-->")) i++; i++; continue }
    if (isHr(l)) { i++; continue }
    const f = FENCE.exec(l)
    if (f) {
      const mark = f[2]!
      let j = i + 1
      const closer = new RegExp("^\\s*" + (mark[0] === "~" ? "~" : "\x60") + "{" + mark.length + ",}\\s*$")
      while (j < lines.length && !closer.test(lines[j]!)) j++
      if (j >= lines.length) { c.err(ln, "围栏代码块没有结尾的 " + mark + "（从第 " + ln + " 行起一直到文件末尾）", EX.chart); break }
      dropPending()
      const b = fence(c, f[3]!.trim(), lines.slice(i + 1, j), ln)
      if (b) blocks.push(b)
      i = j + 1; continue
    }
    // $$ … $$ 独立公式：可写在一行，也可跨行
    if (MATH.test(l)) {
      dropPending()
      let j = i, tex = l.trim().slice(2)
      while (!/\$\$\s*$/.test(tex) && ++j < lines.length) tex += "\n" + lines[j]!
      if (j >= lines.length) { c.err(ln, "公式没有结尾的 $$（从第 " + ln + " 行起一直到文件末尾）", "$$\nE = mc^2\n$$"); break }
      tex = tex.replace(/\$\$\s*$/, "").trim()
      if (tex) blocks.push({ type: "math", tex }); else c.err(ln, "公式为空", EX.math)
      i = j + 1; continue
    }
    const h = HEADING.exec(l)
    if (h) {
      dropPending()
      let t = h[2]!.trim(), appendix = false
      const ap = /\s*\{appendix\}\s*$/.exec(t)
      if (ap) { appendix = true; t = t.slice(0, ap.index) }
      const lv = h[1]!.length
      if (!t) c.err(ln, "标题为空", "## 节标题")
      if (lv === 1 && !title && !blocks.length && !embed) title = t
      else if (lv === 1) blocks.push({ type: "heading", text: t, level: 1 })
      else {
        if (lv > 3) c.warn(ln, "四级及以下标题按三级处理")
        blocks.push({ type: "heading", text: t, ...(lv >= 3 ? { sub: true } : {}), ...(appendix ? { appendix: true } : {}) })
      }
      i++; continue
    }
    if (/^\s*>/.test(l)) {
      dropPending()
      const q: string[] = []
      while (i < lines.length && /^\s*>/.test(lines[i]!)) { q.push(lines[i]!.replace(/^\s*>\s?/, "")); i++ }
      const m = /^\[!(\w+)\]\s*(.*)$/.exec(q[0]!.trim())
      if (m) {
        const kind = m[1]!.toLowerCase(), tone = TONES[kind]
        if (!tone) { c.err(ln, "callout 类型 [!" + m[1] + "] 不认识（可用：note, warn, danger, ok）", EX.callout); continue }
        blocks.push({ type: "callout", tone, title: m[2]!.trim() || (kind === "danger" ? "风险" : TONE_TITLES[tone]!), body: joinLines(q.slice(1)) })
      } else {
        c.warn(ln, "普通引用块按段落处理；要提示框写「> [!note] 标题」")
        blocks.push(paragraphOf(joinLines(q)))
      }
      continue
    }
    const fn = FOOTNOTE.exec(l)
    if (fn) {
      const v = fn[2]!.trim()
      const lm = /^\[(.+)\]\((\S+)\)$/.exec(v)
      const k = v.lastIndexOf(" | ")
      if (lm || k > 0) refIds.push(fn[1]!)
      if (lm) refs.push({ text: lm[1]!, source: lm[2]! })
      else if (k > 0) refs.push({ text: v.slice(0, k).trim(), source: v.slice(k + 3).trim() })
      else c.err(ln, "脚注 [^" + fn[1] + "] 写法不对：" + JSON.stringify(v) + "（出处文字与来源用 ' | ' 分隔）", EX.footnote)
      i++; continue
    }
    if (l.trim().startsWith("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]!)) {
      const columns = tableCells(l)
      const rows: string[][] = []
      let j = i + 2
      while (j < lines.length && lines[j]!.trim().startsWith("|")) {
        const r = tableCells(lines[j]!)
        if (embed) while (r.length !== columns.length) { if (r.length < columns.length) r.push(""); else r.pop() }
        if (r.length !== columns.length) c.err(j + 1, "表格行有 " + r.length + " 列，表头有 " + columns.length + " 列", EX.table)
        rows.push(r); j++
      }
      const a = takePending()
      if (!a.caption && !embed) c.err(ln, "表格缺 caption：在表格上一行写属性注释", EX.table)
      const ev = rows.map(r => { const m = r[0] === undefined ? null : EVID.exec(r[0]); if (m) r[0] = r[0]!.slice(m[0].length); return m ? m[1]! : "" })
      const b: Block = { ...head(a, a.caption ?? (embed ? "表格" : "")), type: "table", columns, rows }
      if (ev.some(Boolean)) b.evidence = ev
      if (a.mono) b.mono = a.mono.split(/[,，]/).map(Number).filter(Number.isInteger)
      blocks.push(b)
      i = j; continue
    }
    const im = IMAGE.exec(l.trim())
    if (im) {
      const a = takePending()
      const caption = im[1]!.trim() || a.caption || (embed ? "图片" : "")
      if (!caption) c.err(ln, "图片缺说明文字（作 caption）", EX.image)
      blocks.push({ ...head(a, caption ?? ""), type: "image", src: im[2]! })
      i++; continue
    }
    const li = LIST.exec(l)
    if (li) {
      dropPending()
      const items: { text: string }[] = []
      const ordered = /^\d/.test(li[2]!)
      let j = i
      while (j < lines.length) {
        const m = LIST.exec(lines[j]!)
        if (m && (m[1]!.length > 0 || /^\d/.test(m[2]!) === ordered)) { items.push({ text: m[3]!.trim() }); j++; continue }
        if (!lines[j]!.trim()) { let k = j; while (k < lines.length && !lines[k]!.trim()) k++; if (k < lines.length && LIST.test(lines[k]!) && (/^\s/.test(lines[k]!) || /^\d/.test(LIST.exec(lines[k]!)![2]!) === ordered)) { j = k; continue } break }
        if (/^\s{2,}\S/.test(lines[j]!) && items.length) { const last = items.at(-1)!; last.text = joinLines([last.text, lines[j]!]); j++; continue }
        break
      }
      blocks.push({ type: "list", ...(ordered ? { ordered: true } : {}), items })
      i = j; continue
    }
    if (/^\s*<[A-Za-z\/]/.test(l)) {
      dropPending()
      // 片段到空行结束；标签没配平（如 <details> 内有空行）时继续往下读
      const raw: string[] = []
      let j = i
      while (j < lines.length && !(j > i && HEADING.test(lines[j]!)) && (lines[j]!.trim() || htmlDepth(raw.join("\n")) > 0)) raw.push(lines[j++]!)
      const { html, removed } = sanitizeHtml(raw.join("\n"))
      if (removed.length) c.warn(ln, "HTML 片段已去掉：" + removed.join("、") + "（允许的排版标签见 references/markdown.md 第 4 节）")
      if (html.trim()) blocks.push({ type: "html", html })
      i = j; continue
    }
    dropPending()
    const para: string[] = []
    let j = i
    while (j < lines.length && lines[j]!.trim() && (j === i || !startsBlock(lines[j]!, lines[j + 1]))) para.push(lines[j++]!)
    blocks.push(paragraphOf(joinLines(para)))
    i = j
  }
  dropPending()

  // 标题编号：出现分部标题或三级标题时，渲染器自动节号会错位，改为显式 num
  if (blocks.some(b => b.type === "heading" && (b.level === 1 || b.sub))) {
    let a = 0, s = 0
    for (const b of blocks) if (b.type === "heading" && b.level !== 1) { if (b.sub) b.num = a + "." + ++s; else { b.num = String(++a); s = 0 } }
  }
  for (const b of blocks) delete b.sub

  // 脚注标记 [^n]：段落、列表、表格、提示块、步骤与时间线里换成 [^序号](#ref-序号)，页面上是点得动的上标；其余位置（标题、图里的字）去掉。嵌入的文档没有自己的出处列表，一律去掉
  const used = new Set<string>(), defined = new Set<string>()
  for (const l of lines) { const m = FOOTNOTE.exec(l); if (m) defined.add(m[1]!) }
  const SKIP = ["code", "patch", "before", "after", "panes", "tex", "markdown"]
  const CITE: Record<string, string[]> = { paragraph: ["text"], list: ["items"], table: ["rows"], kv: ["rows"], callout: ["body"], steps: ["items"], timeline: ["events"] }
  const strip = (v: unknown, keep: boolean): unknown => typeof v === "string" ? v.replace(/\s?\[\^([^\]]+)\]/g, (_m, id: string) => { used.add(id); const n = refIds.indexOf(id) + 1; return keep && n ? "[^" + n + "](#ref-" + n + ")" : "" })
    : Array.isArray(v) ? v.map(x => strip(x, keep))
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SKIP.includes(k) ? x : strip(x, keep && k !== "title" && k !== "time")])) : v
  const clean = blocks.map(b => Object.fromEntries(Object.entries(b).map(([k, x]) => [k, SKIP.includes(k) ? x : strip(x, !embed && !!CITE[b.type]?.includes(k))])) as Block)
  for (const id of used) if (!defined.has(id)) c.warn(1, "正文引用了 [^" + id + "]，但没有 [^" + id + "]: 出处 | 来源 的定义")

  // 顶层字段
  const str = (k: string): string | undefined => { const v = fm[k]; return typeof v === "string" ? v : undefined }
  for (const k of ["title", "topic", "type", "audience", "style", "subtitle", "point", "summary", "rootCause", "date", "status", "commit", "conclusion"]) if (Array.isArray(fm[k])) c.err(1, "frontmatter 键 " + k + " 应写成单个值，不是列表", EX.frontmatter)
  if (!embed) {
  if (!title) c.err(1, "缺标题：frontmatter 写 title，或正文第一行写「# 标题」", EX.frontmatter)
  if (!str("type")) c.err(1, "frontmatter 缺 type（research | plan | compare | review | explain | report | spec | code）", EX.frontmatter)
  if (!str("point")) c.err(1, "frontmatter 缺 point（一句话结论）", EX.frontmatter)
  if (!str("summary")) c.err(1, "frontmatter 缺 summary（摘要段落）", EX.frontmatter)
  }
  if (!blocks.length) c.err(1, "正文没有任何内容块（至少写一个「## 标题」和一段文字）", "## 节标题\n节结论句。")
  const topic = str("topic") ?? file.replace(/^.*[\\/]/, "").replace(/\.[^.]*$/, "")
  const points = fm.points
  const content: Content = {
    topic, type: str("type") ?? "", title,
    summary: { point: str("point") ?? "", text: str("summary") ?? "", ...(points !== undefined ? { points: Array.isArray(points) ? points : [points] } : {}), ...(str("rootCause") ? { rootCause: str("rootCause")! } : {}) },
    blocks: clean, references: refs,
  }
  for (const k of ["audience", "style", "subtitle", "conclusion"] as const) { const v = str(k); if (v) content[k] = v }
  if (Array.isArray(fm.changes)) content.changes = fm.changes
  // 关键数字：每条「名称 | 数值 | 单位 | 说明 | 好坏」，后三段可省；好坏写 ok / bad，中性不写
  if (fm.kpis !== undefined) content.kpis = [fm.kpis].flat().map(s => {
    const [label, value, unit, note] = splitN(s, 4)
    if (!label || !value) c.err(1, "frontmatter kpis 每条写「名称 | 数值 | 单位 | 说明 | ok 或 bad」（后三段可省），实际 " + JSON.stringify(s), EX.kpis)
    const tone = /^(.*?)\s*\|\s*([a-z]+)$/i.exec(note ?? "")
    if (tone && !/^(ok|bad)$/.test(tone[2]!)) c.err(1, "frontmatter kpis 第五段只能写 ok 或 bad（中性就不写），实际 " + JSON.stringify(tone[2]), EX.kpis)
    return { label, value, ...(unit ? { unit } : {}), note: tone ? tone[1]! : note ?? "", ...(tone ? { tone: tone[2] } : {}) }
  })
  const meta: Record<string, unknown> = {}
  if (fm.author !== undefined) meta.author = fm.author
  for (const k of ["date", "status", "commit"]) { const v = str(k); if (v) meta[k] = v }
  if (Object.keys(meta).length) content.meta = meta
  if (c.errors.length) throw new MarkdownError(c.errors)
  return { content, warnings: c.warnings }
}
