#!/usr/bin/env node
// show-me CLI：只依赖 node；页面里有公式时用 renderer/node_modules 里的 katex。render 把内容 JSON 注入预编译渲染器写出单文件 HTML；decode 读取隐水印载荷；config 展示、读取、写入、删除配置
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path"
import { homedir, tmpdir } from "node:os"
import { spawn, spawnSync } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { gzipSync, inflateSync } from "node:zlib"
import { fileURLToPath } from "node:url"
import { parseMarkdown, MarkdownError } from "./markdown.mjs"
import { sanitizeHtml } from "./sanitize-html.mjs"

// 任意 JSON 值：内容、配置均按不可信输入处理，逐处窄化后再用
type J = unknown
export type Author = { name: string; url?: string; avatar?: string }
export interface Config {
  style: string
  theme: string
  byType: Record<string, string>
  outDir: string
  open: boolean
  author: Author | Author[]
  logo: string | null
  watermark: {
    visible: { enabled: boolean; text: string; opacity: number }
    hidden: { zeroWidth: boolean; meta: boolean; pattern: boolean; images: boolean }
  }
}
// 配置 schema 节点：与 validate / merge / parseValue 的 switch 分支一一对应
export type Schema =
  | { t: "object"; keys: Record<string, Schema> }
  | { t: "enum"; of: string[] }
  | { t: "map"; keyOf: string[]; value: Schema }
  | { t: "authors"; item: Schema }
  | { t: "url" }
  | { t: "number"; min: number; max: number }
  | { t: "boolean" }
  | { t: "string" }
export interface Block { type: string; [k: string]: J }
export interface Content {
  topic: string
  type: string
  style?: string
  audience?: string
  title: string
  subtitle?: string
  meta?: { author?: string | string[]; date?: string; [k: string]: J }
  summary: { point: string; text: string; points?: string[]; rootCause?: string }
  blocks: Block[]
  changes?: string[]
  references: { text: string; source: string }[]
  [k: string]: J
}
export interface LoadOpts { cwd?: string; env?: NodeJS.ProcessEnv }

const SKILL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..")
// 每种风格单独打包一份渲染器模板，页面只带选中的那一种
export const template = (style: string): string => join(SKILL_DIR, "assets", "renderer-" + style + ".html")
export const STYLES = ["tiles", "paper", "reader", "sketch", "terminal"]
// 明暗：auto 跟随读者系统 prefers-color-scheme；页面 CSS 总带深浅两套配色
export const THEMES = ["dark", "light", "auto"]
export const TYPES = ["research", "plan", "compare", "review", "explain", "report", "spec", "code"]
// content.json 顶层 audience 字段：内容按目标读者组织表述，渲染器不感知（spec「show-me 受众体系」）
export const AUDIENCES = ["architect", "backend", "bigdata", "frontend", "fullstack", "general", "investor", "kid-5", "manager", "ops", "product", "qa", "researcher", "student"]
export const MAX_BYTES = 1.5 * 1024 * 1024
const MARKER = '<script type="application/json" id="page-data"></script>'
const REPO_URL = "https://github.com/lazygophers/ccplugin/blob/master/skills/tools/show-me/README.md"

export class UserError extends Error {}

// ---------- 第三方库内联 ----------
// diff / 图表 / mermaid / 手绘转换不打进模板：render 时扫 blocks 用到才内联为 <script>。
// echarts 走 renderer 构建的按需包（dist/lib-echarts.js，echarts/core 官方按需 API，vite.lib.config.ts；
// 体积账本见 .scratch/show-me-对标外部报告/polish4-progress.md）；mermaid 官方无 per-diagram 子集入口，
// 全量 min 保留；diff / svg2roughjs 从 renderer/node_modules 读官方 dist
// （安装：sh scripts/show-me.sh pm 确认包管理器后 --cwd <skill>/renderer install；自测用 SHOW_ME_LIB_DIR 指向夹具）
export const LIB_FILES: Record<string, string> = {
  diff: "node_modules/diff/dist/diff.min.js",
  echarts: "dist/lib-echarts.js",
  svg2roughjs: "node_modules/svg2roughjs/dist/svg2roughjs.umd.min.js",
  mermaid: "node_modules/mermaid/dist/mermaid.min.js",
  // 图表扩展包（renderer/src/ext/*.ts 各打一包）：页面用到对应 kind / variant 才内联，见 CHART_EXT
  "ext-wordcloud": "dist/lib-wordcloud.js",
  "ext-liquid": "dist/lib-liquid.js",
  "ext-violin": "dist/lib-violin.js",
  "ext-contour": "dist/lib-contour.js",
  "ext-stage": "dist/lib-stage.js",
  "ext-barrange": "dist/lib-barrange.js",
  "ext-linerange": "dist/lib-linerange.js",
  "ext-segdonut": "dist/lib-segdonut.js",
  "ext-venn": "dist/lib-venn.js",
  "ext-bundle": "dist/lib-bundle.js",
  // flow 块布局库（dagre 按需包），页面有 flow 块才内联
  dagre: "dist/lib-dagre.js",
}
// chart 块 kind：paper / sketch 的 bar 走模板内风格自绘图；其余与 tiles / reader / terminal 全 kind 走 ECharts
export const CHART_KINDS = ["bar", "line", "area", "pie", "donut", "radar", "sankey", "scatter", "heatmap", "funnel", "gauge", "treemap", "sunburst", "boxplot", "candlestick", "themeRiver", "graph", "waterfall", "bullet", "wordcloud", "liquid", "violin", "contour", "stage", "venn", "bundle"]
// 需要扩展包的 kind / kind:variant → 扩展包名（LIB_FILES 的 ext-<名>）；键表与 renderer/src/chart-option.ts::EXT_KEYS 一致
export const CHART_EXT: Record<string, string> = { wordcloud: "wordcloud", liquid: "liquid", violin: "violin", contour: "contour", stage: "stage", venn: "venn", bundle: "bundle", "bar:range": "barrange", "line:range": "linerange", "donut:segmented": "segdonut" }
// 各 kind 的 variant（逗号分隔可叠加）；不在表内的 kind 没有变种。选项构建见 renderer/src/chart-option.ts
export const CHART_VARIANTS: Record<string, string[]> = {
  bar: ["grouped", "stacked", "percent", "horizontal", "butterfly", "polar", "range"],
  line: ["straight", "smooth", "step", "stacked", "range"],
  area: ["stacked", "percent", "smooth"],
  pie: ["half", "rose-radius", "rose-area"],
  donut: ["nested", "segmented"],
  scatter: ["bubble", "group"],
  heatmap: ["calendar"],
  radar: ["circle", "filled"],
  funnel: ["compare", "pyramid"],
  gauge: ["progress"],
  boxplot: ["horizontal"],
  candlestick: ["volume", "ma"],
  sankey: ["vertical"],
  graph: ["circular"],
  bullet: ["horizontal", "vertical"],
}
// 同组变种互斥
const VARIANT_EXCLUSIVE = [["rose-radius", "rose-area"], ["butterfly", "polar"], ["grouped", "stacked"], ["grouped", "percent"], ["nested", "segmented"],
  ...["grouped", "stacked", "percent", "horizontal", "butterfly", "polar", "straight", "smooth", "step"].map(v => ["range", v])]
// 数据在 tree（{name, value?, children?}[]）而非 series / data 的 kind
const TREE_KINDS = ["treemap", "sunburst", "donut"]
// 渲染时就要用的库，照常执行；其余压缩后随页面带着，第一屏画完才解开（renderer/src/libs.ts）
const SYNC_LIBS = ["diff", "dagre"]
export const libDir = (env: NodeJS.ProcessEnv): string => (env.SHOW_ME_LIB_DIR ? resolve(env.SHOW_ME_LIB_DIR) : join(SKILL_DIR, "renderer"))
// 本页用到的库：diff 块带 jsdiff；chart 块带 echarts（paper / sketch 的 bar 自绘除外），sketch 非 bar 再带 svg2roughjs 转手绘；mermaid 块带 mermaid（flow 带 dagre 布局包，graph 自绘 SVG 不带库）
export function libsFor(blocks: Block[], style: string): string[] {
  const libs = new Set<string>()
  // 嵌入的 Markdown（embed 块）里的块也要算
  for (const b of blocks.flatMap(b => [b, ...((b.blocks as Block[] | undefined) ?? [])])) {
    if (b.type === "diff") libs.add("diff")
    if (b.type === "chart" && (["tiles", "reader", "terminal"].includes(style) || (b.kind != null && b.kind !== "bar") || b.variant)) {
      libs.add("echarts")
      const kk = String(b.kind ?? "bar")
      for (const k of [kk, ...String(b.variant ?? "").split(",").map((v: string) => kk + ":" + v.trim())]) if (CHART_EXT[k]) libs.add("ext-" + CHART_EXT[k])
      if (style === "sketch") libs.add("svg2roughjs")
    }
    if (b.type === "mermaid") libs.add("mermaid")
    if (b.type === "flow") libs.add("dagre")
  }
  return [...libs]
}
// dist 文件缺失的库；调用方对每个缺失项打 stderr 提示，块由渲染器降级显示
export function missingLibs(blocks: Block[], style: string, env: NodeJS.ProcessEnv): string[] {
  const dir = libDir(env)
  return libsFor(blocks, style).filter(name => !existsSync(join(dir, LIB_FILES[name])))
}

// ---------- 配置 ----------
const bool: Schema = { t: "boolean" }, str: Schema = { t: "string" }
export const SCHEMA: Schema = { t: "object", keys: {
  style: { t: "enum", of: STYLES },
  theme: { t: "enum", of: THEMES },
  byType: { t: "map", keyOf: TYPES, value: { t: "enum", of: STYLES } },
  outDir: str,
  open: bool,
  // 单个对象 {name, url?, avatar?} 或非空数组 [{name, url?, avatar?}]（多位作者）
  author: { t: "authors", item: { t: "object", keys: { name: str, url: { t: "url" }, avatar: str } } },
  logo: str,
  watermark: { t: "object", keys: {
    visible: { t: "object", keys: { enabled: bool, text: str, opacity: { t: "number", min: 0, max: 1 } } },
    hidden: { t: "object", keys: { zeroWidth: bool, meta: bool, pattern: bool, images: bool } },
  } },
} }

export const DEFAULTS: Config = {
  style: "tiles", theme: "dark", byType: {}, outDir: ".scratch/{topic}/reports", open: false,
  author: [{ name: "lazygophers/ccplugin", url: REPO_URL }] as Author[], logo: null,
  watermark: {
    visible: { enabled: false, text: "{author} · {date}", opacity: 0.06 },
    hidden: { zeroWidth: true, meta: true, pattern: true, images: true },
  },
}

const kind = (v: J): string => v === null ? "null" : Array.isArray(v) ? "array" : typeof v
const isObj = (v: J): v is Record<string, J> => kind(v) === "object"
const want = (s: Schema): string => s.t === "authors" ? "object 或非空数组 [{name, url?, avatar?}]" : s.t === "enum" ? s.of.join(" | ") : s.t === "map" ? "object" : s.t === "url" ? "http(s) URL 字符串" : s.t === "number" ? "number " + s.min + "–" + s.max : s.t

// null 在任意层表示「用下一层的值」，因此任何键都接受 null
export function validate(v: J, schema: Schema, path: string, file: string, errors: string[]): string[] {
  if (v === null) return errors
  const at = file + ": " + (path || "<根>")
  const bad = () => errors.push(at + ": 期望 " + want(schema) + "，实际 " + kind(v) + (typeof v === "string" ? " " + JSON.stringify(v) : ""))
  switch (schema.t) {
    case "object":
      if (!isObj(v)) { bad(); break }
      for (const k of Object.keys(v)) {
        const p = path ? path + "." + k : k
        if (!(k in schema.keys)) errors.push(file + ": " + p + ": 未知键（可用：" + Object.keys(schema.keys).join(", ") + "）")
        else validate(v[k], schema.keys[k], p, file, errors)
      }
      break
    case "map":
      if (!isObj(v)) { bad(); break }
      for (const k of Object.keys(v)) {
        const p = path + "." + k
        if (!schema.keyOf.includes(k)) errors.push(file + ": " + p + ": 未知键（可用：" + schema.keyOf.join(", ") + "）")
        else validate(v[k], schema.value, p, file, errors)
      }
      break
    case "authors":
      if (!Array.isArray(v)) { validate(v, schema.item, path, file, errors); break }
      if (!v.length) { bad(); break }
      v.forEach((a: J, i: number) => {
        const p = path + "[" + i + "]"
        if (isObj(a) && a.name == null) errors.push(file + ": " + p + ".name: 数组形态下每位作者必填 name（string）")
        if (a === null) errors.push(file + ": " + p + ": 期望 object {name, url?, avatar?}，实际 null")
        else validate(a, schema.item, p, file, errors)
      })
      break
    case "enum": if (!schema.of.includes(v as string)) bad(); break
    case "url": if (typeof v !== "string" || !/^https?:\/\/\S+$/.test(v)) bad(); break
    case "number": if (typeof v !== "number" || !Number.isFinite(v) || v < schema.min || v > schema.max) bad(); break
    default: if (typeof v !== schema.t) bad()
  }
  return errors
}

// 对象逐键合并；数组与字符串等叶子整体替换；null / 缺省取下一层；sources 记录每个叶子键的来源层
export function merge(schema: Schema, layers: { name: string; v: J }[], path = "", sources: Record<string, string> = {}): J {
  // author：数组整体替换；自上而下连续的对象层逐键合并，遇到数组层为止（对象与数组混合按整体替换）
  if (schema.t === "authors") {
    let i = layers.length - 1
    while (i >= 0 && (layers[i].v === undefined || layers[i].v === null)) i--
    const w = i >= 0 ? layers[i].v : undefined
    if (Array.isArray(w)) { sources[path] = layers[i].name; return w }
    let j = Math.max(i, 0)
    while (j > 0 && !Array.isArray(layers[j - 1].v)) j--
    return merge(schema.item, layers.slice(j), path, sources)
  }
  if (schema.t === "object" || schema.t === "map") {
    const keys = schema.t === "object" ? Object.keys(schema.keys)
      : [...new Set(layers.flatMap(l => isObj(l.v) ? Object.keys(l.v) : []))]
    const out: Record<string, J> = {}
    for (const k of keys) {
      const sub = schema.t === "object" ? schema.keys[k] : schema.value
      const v = merge(sub, layers.map(l => ({ name: l.name, v: isObj(l.v) ? l.v[k] : undefined })), path ? path + "." + k : k, sources)
      if (v !== undefined) out[k] = v
    }
    return out
  }
  for (let i = layers.length - 1; i >= 0; i--) {
    const v = layers[i].v
    if (v !== undefined && v !== null) { sources[path] = layers[i].name; return v }
  }
  if (layers.some(l => l.v === null)) { sources[path] = "default"; return null }
  return undefined
}

const inside = (root: string, p: string): boolean => { const r = relative(root, p); return r === "" || (!r.startsWith("..") && !isAbsolute(r)) }
const real = (p: string): string => { try { return realpathSync(p) } catch { return resolve(p) } }

export function projectRoot(cwd: string): string {
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8" })
  return real(r.status === 0 && r.stdout.trim() ? r.stdout.trim() : cwd)
}

// catch 变量在 strict 下是 unknown：错误消息统一从这里取
const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e))

function readJson(file: string): J {
  try { return JSON.parse(readFileSync(file, "utf8")) as J }
  catch (e) { throw new UserError(file + ": JSON 解析失败：" + errText(e)) }
}

// .md 输入：解析成内容结构；解析警告走 stderr，错误带 Markdown 行号
function readMarkdown(file: string): Content {
  try {
    const { content, warnings } = parseMarkdown(readFileSync(file, "utf8"), file)
    for (const w of warnings) process.stderr.write("show-me: 警告: " + w + "\n")
    return content
  } catch (e) {
    if (e instanceof MarkdownError) throw new UserError(e.errors.join("\n"))
    throw e
  }
}

// 已移除的配置键：老配置里仍写着时忽略并提示，不按未知键报错
function readConfigFile(file: string): J {
  const v = readJson(file)
  if (isObj(v) && "switcher" in v) {
    delete v.switcher
    process.stderr.write(file + ": switcher 已移除（每页只打包一种风格，不再有风格切换），已忽略\n")
  }
  return v
}

export function configFiles({ cwd = process.cwd(), env = process.env }: LoadOpts = {}) {
  const root = projectRoot(cwd)
  const sysDir = env.SHOW_ME_HOME ? resolve(env.SHOW_ME_HOME) : join(homedir(), ".claude", ".show-me")
  return { root, sysDir, files: { system: join(sysDir, "config.json"), project: join(root, ".claude", ".show-me", "config.json") } }
}

export function loadConfig({ cwd = process.cwd(), env = process.env }: LoadOpts = {}) {
  const { root, sysDir, files } = configFiles({ cwd, env })
  const layers: { name: string; v: J }[] = [{ name: "default", v: DEFAULTS }]
  const errors: string[] = []
  for (const name of ["system", "project"] as const) {
    if (!existsSync(files[name])) continue
    const v = readConfigFile(files[name])
    validate(v, SCHEMA, "", files[name], errors)
    layers.push({ name, v })
  }
  if (errors.length) throw new UserError(errors.join("\n"))
  const sources: Record<string, string> = {}
  const config = merge(SCHEMA, layers, "", sources) as Config
  // 项目级配置按不可信输入处理：logo 必须在项目根内且存在；outDir 不得指向项目根之外
  if (config.logo !== null) {
    const base = sources.logo === "project" ? root : sysDir
    const p = resolve(base, config.logo)
    const f = files[sources.logo as "system" | "project"]
    if (!existsSync(p)) throw new UserError(f + ": logo: 文件不存在：" + p)
    if (sources.logo === "project" && !inside(root, real(p))) throw new UserError(f + ": logo: 路径必须在项目根 " + root + " 内，实际 " + real(p))
    if (![".png", ".svg"].includes(extname(p).toLowerCase())) throw new UserError(f + ": logo: 只支持 .png / .svg，实际 " + p)
    config.logo = p
  }
  if (sources.outDir === "project") checkOutDir(root, config.outDir, "_", files.project)
  if (!Array.isArray(config.author) && typeof config.author?.name !== "string")
    throw new UserError((files[sources["author.url"] as "system" | "project"] ?? "author") + ": author: 下层是作者数组，对象写法不与数组逐键合并，须写 name（或改写成数组）")
  return { root, sysDir, files, config, sources }
}

// shortcut: 按词法路径判断（不解析尚未创建目录上的符号链接），outDir 需防符号链接逃逸时再升级
function checkOutDir(root: string, tpl: string, topic: string, file: string): string {
  const dir = resolve(root, tpl.replaceAll("{topic}", topic))
  if (!inside(root, dir)) throw new UserError(file + ": outDir: 不得指向项目根 " + root + " 之外，实际 " + dir)
  return dir
}

// ---------- 内容 JSON ----------
const TOP = ["topic", "type", "style", "audience", "title", "subtitle", "meta", "summary", "kpis", "blocks", "conclusion", "changes", "references"]
export const BLOCKS: Record<string, string[]> = {
  heading: ["text"], paragraph: ["text"], html: ["html"], list: ["items"], flow: ["caption", "nodes"], graph: ["caption", "nodes", "edges"],
  callout: ["tone", "title", "body"],
  table: ["caption", "columns", "rows"], kv: ["caption", "columns", "rows"], chart: ["caption", "unit", "series", "data"],
  code: ["caption", "lang", "filename", "code"], codes: ["caption", "panes"], steps: ["items"],
  mermaid: ["caption", "code"],
  timeline: ["events"],
  diff: ["caption"],
  stack: ["caption", "layers"], wireframe: ["caption", "regions"], image: ["caption", "src"],
  math: ["tex"], embed: [],
}
// 子项必须有 detail 的块：模型常把 list 的 {title, text} 写法带进来，渲染器读 detail，缺了正文会静默消失
const DETAIL_ITEMS: Record<string, string> = { steps: "items", stack: "layers", wireframe: "regions", flow: "nodes" }
// 表与图缺 point（读者该得出的结论）只警告不失败，旧内容 JSON 仍能渲染
const POINT_BLOCKS = ["table", "kv", "chart", "flow", "graph", "diff", "mermaid"]
// 多图少字检查认的「图或表」块
const FIG_BLOCKS = [...POINT_BLOCKS, "timeline", "steps", "stack", "wireframe", "image", "code", "codes", "embed"]
// 套话检查：与 SKILL.md「文字友好」一条同一份词表；只扫正文文字，不扫代码与图源
export const LINT_PHRASES = ["首先", "其次", "总之", "综上所述", "综上", "值得注意的是", "需要指出的是", "不难看出", "众所周知"]
const LINT_SKIP = ["code", "codes", "diff", "mermaid", "math", "embed"]
// 多行 ASCII 箭头流程图：行内 -->/==> 连接，或「|（竖线）下一行 v / ▼」的竖向箭头
const ASCII_FLOW = /(?:-->|==>|^\s*[|│]\s*\n\s*[vV▼↓]\s*$)/m
export const LINT_LEVELS = ["off", "warn", "strict"]
export const TOPIC_RE = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,79}$/u

// 常见别名键：缺必填字段时按此表原地改名（目标键缺失才改），并给警告
const BLOCK_ALIASES: Record<string, string[]> = { columns: ["headers", "header", "cols"], caption: ["label", "title"] }
const ALIAS_CAPTION_BLOCKS = ["table", "kv", "chart", "flow", "graph", "mermaid", "code"]
// 近似键判断只排除这些已知键，其余与缺失必填键编辑距离 ≤2 的键视为拼错
const KNOWN_KEYS = new Set([...Object.values(BLOCKS).flat(), "type", "point", "note", "mono", "kind", "variant", "ma", "tree", "view", "file", "direction", "num", "appendix", "src", "lines", "links", "depth", "tone", "title", "unit", "evidence", "html", "mark", "markdown", "vars"])
const BLOCK_EXAMPLES: Record<string, string> = {
  table: '{"type":"table","caption":"图题","columns":["列 A","列 B"],"rows":[["a","b"]]}',
  kv: '{"type":"kv","caption":"设置项","columns":["键","值"],"rows":[["k","v"]]}',
  chart: '{"type":"chart","caption":"图题","unit":"个","series":[{"key":"v","label":"值"}],"data":[{"name":"A","v":1}]}',
  flow: '{"type":"flow","caption":"流程","nodes":[{"id":"a","label":"甲","detail":"说明"}]}',
  graph: '{"type":"graph","caption":"依赖","nodes":[{"id":"a","label":"甲"}],"edges":[]}',
  steps: '{"type":"steps","items":[{"title":"标题","detail":"说明"}]}',
  stack: '{"type":"stack","caption":"分层","layers":[{"title":"接口层","detail":"router"}]}',
  wireframe: '{"type":"wireframe","caption":"设置页","regions":[{"title":"顶栏","detail":"标题"}]}',
  code: '{"type":"code","caption":"说明","lang":"go","filename":"a.go","code":"func main() {}"}',
  mermaid: '{"type":"mermaid","caption":"排期","code":"gantt\n title 排期"}',
  math: '{"type":"math","caption":"降温公式","tex":"T = T_0 e^{-kt}","vars":[{"tex":"T_0","text":"起始温度"}]}',
}
function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0]![j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
  return d[a.length]![b.length]!
}

// 返回警告列表（不阻断渲染）；错误抛 UserError。别名键（BLOCK_ALIASES、子项 text→detail）会原地改名，改名警告随返回值给出
export function validateContent(c: Content, file: string): string[] {
  const e: string[] = []
  const renamed: string[] = []
  const at = (k: string): string => file + ": " + k
  if (!isObj(c)) throw new UserError(at("<根>") + ": 期望 object")
  for (const k of Object.keys(c)) if (!TOP.includes(k)) e.push(at(k) + ": 未知键（可用：" + TOP.join(", ") + "）")
  if (typeof c.topic !== "string" || !TOPIC_RE.test(c.topic) || c.topic.includes("..")) e.push(at("topic") + ": 期望安全文件名（字母、数字、. _ -，不以符号开头，≤80 字符），实际 " + JSON.stringify(c.topic))
  if (!TYPES.includes(c.type)) e.push(at("type") + ": 期望 " + TYPES.join(" | ") + "，实际 " + JSON.stringify(c.type))
  if (c.style !== undefined && c.style !== null && !STYLES.includes(c.style)) e.push(at("style") + ": 期望 " + STYLES.join(" | ") + "，实际 " + JSON.stringify(c.style))
  if (c.audience !== undefined && (c.audience === null || !AUDIENCES.includes(c.audience))) e.push(at("audience") + ": 期望 " + AUDIENCES.join(" | ") + "，实际 " + JSON.stringify(c.audience))
  if (typeof c.title !== "string" || !c.title) e.push(at("title") + ": 期望非空 string")
  if (c.subtitle !== undefined && typeof c.subtitle !== "string") e.push(at("subtitle") + ": 期望 string")
  if (c.meta !== undefined && !isObj(c.meta)) e.push(at("meta") + ": 期望 object")
  else if (c.meta?.author != null && typeof c.meta.author !== "string" && !(Array.isArray(c.meta.author) && c.meta.author.length && c.meta.author.every(x => typeof x === "string"))) e.push(at("meta.author") + ": 期望 string 或非空 string 数组")
  if (!isObj(c.summary) || typeof c.summary.point !== "string" || typeof c.summary.text !== "string") e.push(at("summary") + ": 期望 {point: string, text: string, points?: string[]}")
  else {
    if (c.summary.points !== undefined && (!Array.isArray(c.summary.points) || c.summary.points.length > 3)) e.push(at("summary.points") + ": 期望最多 3 条的 string 数组")
    if (c.summary.rootCause !== undefined && typeof c.summary.rootCause !== "string") e.push(at("summary.rootCause") + ": 期望 string")
  }
  if (Array.isArray(c.kpis)) c.kpis.forEach((k: J, i: number) => { if (isObj(k) && k.tone !== undefined && !["ok", "bad"].includes(k.tone as string)) e.push(at("kpis[" + i + "].tone") + ": 期望 ok | bad（中性就不写），实际 " + JSON.stringify(k.tone)) })
  if (c.changes !== undefined && (!Array.isArray(c.changes) || c.changes.some(x => typeof x !== "string"))) e.push(at("changes") + ": 期望 string 数组")
  if (!Array.isArray(c.references) || c.references.some(r => !isObj(r) || typeof r.text !== "string" || typeof r.source !== "string")) e.push(at("references") + ": 期望 {text, source} 数组")
  if (!Array.isArray(c.blocks) || !c.blocks.length) e.push(at("blocks") + ": 期望非空数组")
  else c.blocks.forEach((b: Block, i: number) => {
    const p = "blocks[" + i + "]"
    if (!isObj(b) || !(b.type in BLOCKS)) return e.push(at(p + ".type") + ": 期望 " + Object.keys(BLOCKS).join(" | ") + "，实际 " + JSON.stringify(b?.type))
    const missing = (k: string): boolean => b[k] === undefined || b[k] === null
    for (const k of BLOCKS[b.type]!) {
      if (!missing(k)) continue
      const alias = (BLOCK_ALIASES[k] ?? []).filter(a => k !== "caption" || ALIAS_CAPTION_BLOCKS.includes(b.type)).find(a => b[a] !== undefined && b[a] !== null)
      if (alias) { b[k] = b[alias]!; delete b[alias]; renamed.push(at(p) + ": 已把 " + alias + " 改名为 " + k) }
    }
    const subKey = DETAIL_ITEMS[b.type]
    if (subKey && Array.isArray(b[subKey])) b[subKey].forEach((x: J) => {
      if (isObj(x) && x.detail === undefined && typeof x.text === "string") { x.detail = x.text; delete x.text; renamed.push(at(p + "." + subKey + "[]") + ": 已把 text 改名为 detail") }
    })
    // 桑基 / 关系图的数据在 nodes + links，series / data 不要求
    const relChart = b.type === "chart" && (b.kind === "sankey" || b.kind === "graph" || b.kind === "bundle" || (TREE_KINDS.includes(b.kind as string) && b.tree != null))
    // code 块写 src 时由 CLI 读文件填 code，filename 缺省取 src
    const srcCode = b.type === "code" && b.src != null
    for (const k of BLOCKS[b.type]) {
      if (relChart && (k === "series" || k === "data")) continue
      if (srcCode && (k === "code" || k === "filename")) continue
      if (b[k] === undefined || b[k] === null) {
        const near = Object.keys(b).find(x => !KNOWN_KEYS.has(x) && editDistance(x, k) <= 2)
        const ex = BLOCK_EXAMPLES[b.type]
        e.push(at(p + "." + k) + ": " + b.type + " 块缺少必填字段" + (near ? "；你写了 " + near + "，应为 " + k : "") + (ex ? "\n  最小示例：" + ex : ""))
      }
    }
    if (srcCode) {
      if (typeof b.src !== "string" || !b.src || /^[a-z][a-z0-9+.-]*:/i.test(b.src)) e.push(at(p + ".src") + ": 期望本地文件路径（相对内容文件所在目录，或相对仓库根目录），实际 " + JSON.stringify(b.src))
      if (b.code != null) e.push(at(p) + ": code 与 src 只给其一")
      if (b.lines !== undefined && (typeof b.lines !== "string" || !/^\d+(-\d+)?$/.test(b.lines))) e.push(at(p + ".lines") + ": 期望 \"起-止\" 或 \"行号\"（从 1 开始），实际 " + JSON.stringify(b.lines))
    } else if (b.type === "code" && b.lines !== undefined) e.push(at(p + ".lines") + ": lines 只配合 src 使用")
    if (b.type === "code" && b.mark !== undefined && (typeof b.mark !== "string" || !MARK_RE.test(b.mark))) e.push(at(p + ".mark") + ": 期望行号或行号范围，逗号分隔（如 \"3,5-7\"），实际 " + JSON.stringify(b.mark))
    if (b.type === "math") {
      if (typeof b.tex !== "string" || !b.tex.trim()) e.push(at(p + ".tex") + ": 期望非空 LaTeX 公式，实际 " + JSON.stringify(b.tex))
      if (b.vars !== undefined && (!Array.isArray(b.vars) || b.vars.some((v: J) => !isObj(v) || typeof v.tex !== "string" || typeof v.text !== "string"))) e.push(at(p + ".vars") + ": 期望 {tex: string, text: string}[]")
    }
    if (b.type === "embed" && (typeof b.src === "string" && !!b.src) === (typeof b.markdown === "string" && !!b.markdown.trim())) e.push(at(p) + ": embed 块需要 src（.md 文件路径）或 markdown（Markdown 文本），只给其一")
    if (b.type === "graph") validateGraph(b, at(p), e)
    if (b.type === "diff") validateDiff(b, at(p), e)
    if (b.type === "mermaid" && typeof b.code === "string" && b.code.trim() === "") e.push(at(p + ".code") + ": mermaid 图源不能为空")
    if (b.type === "timeline") {
      if (b.title !== undefined && typeof b.title !== "string") e.push(at(p + ".title") + ": 期望 string")
      if (!Array.isArray(b.events) || !b.events.length) e.push(at(p + ".events") + ": 期望非空 {time, text, tone?} 数组")
      else b.events.forEach((x: J, j: number) => {
        if (!isObj(x) || typeof x.time !== "string" || typeof x.text !== "string" || (x.tone !== undefined && !["ok", "warn", "bad"].includes(x.tone as string)))
          e.push(at(p + ".events[" + j + "]") + ": 期望 {time: string, text: string, tone?: ok | warn | bad}，实际 " + JSON.stringify(x))
      })
    }
    if (b.type === "chart" && b.kind != null && !CHART_KINDS.includes(b.kind as string)) e.push(at(p + ".kind") + ": 期望 " + CHART_KINDS.join(" | ") + "，实际 " + JSON.stringify(b.kind))
    // 桑基 / 关系图的数据在 nodes + links，不混进 series / data
    if (b.type === "chart" && (b.kind === "sankey" || b.kind === "graph" || b.kind === "bundle")) {
      if (!Array.isArray(b.nodes) || !b.nodes.length || !Array.isArray(b.links) || !b.links.length) e.push(at(p) + ": kind 为 " + b.kind + " 时需要 nodes（{name}[]）与 links（{source, target, value?}[]）")
      else b.links.forEach((l: J, j: number) => {
        if (!isObj(l) || typeof l.source !== "string" || typeof l.target !== "string") e.push(at(p + ".links[" + j + "]") + ": 期望 {source, target, value?}，实际 " + JSON.stringify(l))
      })
      // bundle：节点名「组/名」按 / 分层，叶子名重复或缺分组无法排环
      if (b.kind === "bundle" && Array.isArray(b.nodes)) b.nodes.forEach((n: J, j: number) => {
        if (!isObj(n) || typeof n.name !== "string" || !/^[^/]+(\/[^/]+)+$/.test(n.name)) e.push(at(p + ".nodes[" + j + "].name") + ": bundle 节点名期望「组/名」（用 / 分层，如 前端/React），实际 " + JSON.stringify(isObj(n) ? n.name : n))
      })
    }
    if (b.type === "chart") validateChart(b, at(p), e)
    if (b.type === "html" && typeof b.html !== "string") e.push(at(p + ".html") + ": 期望 string")
    if (b.evidence !== undefined) {
      if (b.type === "paragraph") { if (!EVIDENCE.includes(b.evidence as string)) e.push(at(p + ".evidence") + ": 期望 " + EVIDENCE.join(" | ") + "，实际 " + JSON.stringify(b.evidence)) }
      else if (b.type === "table" || b.type === "kv") {
        if (!Array.isArray(b.evidence) || b.evidence.length !== (b.rows as unknown[]).length || b.evidence.some((x: J) => x !== "" && !EVIDENCE.includes(x as string))) e.push(at(p + ".evidence") + ": 期望与 rows 等长的数组，每项为空字符串或 " + EVIDENCE.join(" | ") + "，实际 " + JSON.stringify(b.evidence))
      } else e.push(at(p + ".evidence") + ": 只有 paragraph、table、kv 块可带 evidence")
    }
    if (b.type === "heading" && b.appendix !== undefined && typeof b.appendix !== "boolean") e.push(at(p + ".appendix") + ": 期望 boolean，实际 " + JSON.stringify(b.appendix))
    if (b.type === "callout") {
      if (!["warn", "info", "ok"].includes(b.tone as string)) e.push(at(p + ".tone") + ": 期望 warn | info | ok，实际 " + JSON.stringify(b.tone))
      for (const k of ["title", "body"]) if (typeof b[k] !== "string") e.push(at(p + "." + k) + ": 期望 string")
    }
    const sub = DETAIL_ITEMS[b.type]
    if (sub && Array.isArray(b[sub])) b[sub].forEach((x: J, j: number) => {
      if (!isObj(x) || typeof x.detail !== "string") e.push(at(p + "." + sub + "[" + j + "].detail") + ": " + b.type + " 子项缺 detail")
    })
  })
  if (e.length) throw new UserError(e.join("\n"))
  return [...renamed, ...pointWarnings(c, at)]
}

// ---------- 数学公式 ----------
// LaTeX → 浏览器原生 MathML：生成页面时转好，页面不带公式库与字体
type Katex = { renderToString: (tex: string, o: object) => string }
let katex: Katex | undefined
function mathml(tex: string, display: boolean, at: string): string {
  const dir = join(SKILL_DIR, "renderer")
  try { katex ??= createRequire(join(dir, "package.json"))("katex") as Katex }
  catch { throw new UserError(at + ": 页面里有公式，但缺 katex；在 " + dir + " 里运行 pnpm / yarn / npm install 后重试") }
  try { return /<math[\s\S]*<\/math>/.exec(katex.renderToString(tex, { output: "mathml", displayMode: display, throwOnError: true, strict: false }))![0].replace(/<annotation[\s\S]*?<\/annotation>/g, "") }
  catch (e) { throw new UserError(at + ": 公式写法不对：" + JSON.stringify(tex) + "：" + errText(e) + (display ? "" : "（这段不是公式时，把 $ 放进反引号里）")) }
}
// 公式里每处出现的符号包一层 data-v="序号"：页面上与说明列表同色，指到哪个亮哪个。先换长的，T_0 不会被 T 拆开
function mathBlock(b: Block, at: string): Block {
  const vars = (b.vars as { tex: string; text: string }[] | undefined ?? []).map((v, i) => {
    const html = mathml(v.tex, false, at + ".vars[" + i + "]")
    return { ...v, html, inner: /<semantics><mrow>([\s\S]*)<\/mrow><\/semantics>/.exec(html)![1]!, n: i % 5 + 1 }
  })
  let html = mathml(b.tex as string, true, at)
  const order = [...vars.keys()].sort((x, y) => vars[y]!.inner.length - vars[x]!.inner.length)
  for (const i of order) html = html.replaceAll(vars[i]!.inner, () => "\0" + i + "\0")
  html = html.replace(/\0(\d+)\0/g, (_m, i: string) => '<mrow data-v="' + vars[Number(i)]!.n + '">' + vars[Number(i)]!.inner + "</mrow>")
  return { ...b, html, ...(vars.length ? { vars: vars.map(({ tex, text, html, n }) => ({ tex, text, html, n })) } : {}) }
}
// 行内公式 $…$：开头的 $ 后面、结尾的 $ 前面不能是空白，结尾的 $ 后面不能是字母或数字（「$5 和 $6」不算公式）；与 renderer/src/layout.tsx::mdSegments 一致
const INLINE_MATH = /\$(?![\s$])((?:\\.|[^$\\\n`])+?)(?<![\s\\])\$(?![\w$])/g
const MATH_SKIP = new Set(["type", "id", "src", "source", "link", "code", "patch", "before", "after", "html", "tex", "markdown", "filename", "file", "lang", "meta", "showme", "topic"])
function inlineMath(page: J, at: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (v: J): void => {
    if (typeof v === "string") for (const m of v.replace(/⁠[​‌]{8,}⁠/g, "").replace(/`[^`\n]*`/g, " ").matchAll(INLINE_MATH)) out[m[1]!] ??= mathml(m[1]!, false, at)
    if (Array.isArray(v)) v.forEach(walk)
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) if (!MATH_SKIP.has(k)) walk(x)
  }
  walk(page)
  return out
}

// code 块要突出的行：「3,5-7」
const MARK_RE = /^\d+(-\d+)?(,\d+(-\d+)?)*$/
// first：代码首行在源文件里的行号（贴的代码为 1）；返回相对行号数组
function markLines(mark: string, first: number, count: number, at: string): number[] {
  return mark.split(",").flatMap(r => {
    const [a, z = a] = r.split("-").map(Number)
    if (a! < first || z! < a! || z! > first + count - 1) throw new UserError(at + ".mark: 超出范围，这段代码是第 " + first + "-" + (first + count - 1) + " 行，实际 " + JSON.stringify(r))
    return Array.from({ length: z! - a! + 1 }, (_, k) => a! + k - first + 1)
  })
}

// 文字检查：套话（禁用词表）+ 多图少字（brief 时每个正文节至少一块图或表）；返回提示列表，由调用方按 --lint 档位处理
export function lintWarnings(c: Content, at: (k: string) => string, { brief = true }: { brief?: boolean } = {}): string[] {
  const w: string[] = []
  const scan = (v: unknown, p: string): void => {
    if (typeof v === "string") { for (const ph of LINT_PHRASES) if (v.includes(ph)) { w.push(at(p) + ": 套话「" + ph + "」，删掉或换成具体事实"); break } }
    else if (Array.isArray(v)) v.forEach((x, i) => scan(x, p + "[" + i + "]"))
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) if (k !== "type" && k !== "id" && k !== "src" && k !== "source") scan(x, p + "." + k)
  }
  scan(c.summary, "summary")
  if (c.conclusion !== undefined) scan(c.conclusion, "conclusion")
  c.blocks.forEach((b: Block, i: number) => { if (!LINT_SKIP.includes(b.type)) scan(b, "blocks[" + i + "]") })
  c.blocks.forEach((b: Block, i: number) => {
    if (b.type === "code" && (b.lang === undefined || b.lang === "text" || b.lang === "") && typeof b.code === "string" && ASCII_FLOW.test(b.code)) w.push(at("blocks[" + i + "]") + ": code 块内是 ASCII 流程图，流程图请用 flow 块")
  })
  // 多图少字：全页至少一张图或表；type=code（代码为主的页面）不检查
  if (brief && c.type !== "code" && c.blocks.some(b => b.type !== "heading") && !c.blocks.some(b => FIG_BLOCKS.includes(b.type))) w.push(at("blocks") + ": 多图少字：全页没有图或表，补一张图 / 表，或渲染时加 --no-brief")
  return w
}

// 表与图缺 point（读者该得出的结论）只警告不失败，旧内容 JSON 仍能渲染
function pointWarnings(c: Content, at: (k: string) => string): string[] {
  const w: string[] = []
  // 按 heading 切节；首个 heading 之前的块自成一节
  const secs: { items: [Block, number][] }[] = []
  c.blocks.forEach((b: Block, i: number) => {
    if (b.type === "heading") secs.push({ items: [] })
    else { if (!secs.length) secs.push({ items: [] }); secs.at(-1)!.items.push([b, i]) }
  })
  for (const s of secs) {
    const pts = s.items.filter(([b]) => typeof b.point === "string" && b.point)
    // 本节有表 / 图却一个 point 都没有时，只在第一块表 / 图上警告
    const fig = s.items.find(([b]) => POINT_BLOCKS.includes(b.type))
    if (fig && !pts.length) w.push(at("blocks[" + fig[1] + "].point") + ": " + fig[0].type + " 块缺 point（本节没有 point；写读者看完该得出的结论），已照常渲染")
  }
  for (const [i, k] of (Array.isArray(c.kpis) ? c.kpis : []).entries()) if (k?.spark && !k.sparkLabel) w.push(at("kpis[" + i + "].sparkLabel") + ": 有 spark 却缺 sparkLabel（说明迷你柱画的是什么，如「最近 7 天」），不画迷你柱，已照常渲染")
  return w
}

// chart：variant 按 kind 校验；waterfall / bullet / candlestick / scatter / calendar / funnel compare / 树形数据的形状校验，错误定位到行
const isNum = (v: J): boolean => (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)))
const WATERFALL_TOTAL = /^(total|总计|合计)$/i
function validateChart(b: Block, p: string, e: string[]): void {
  const k = (b.kind as string | undefined) ?? "bar"
  const vs: string[] = []
  if (b.variant !== undefined) {
    if (typeof b.variant !== "string" || !b.variant.trim()) e.push(p + ".variant: 期望逗号分隔的非空字符串，实际 " + JSON.stringify(b.variant))
    else {
      const allowed = CHART_VARIANTS[k] ?? []
      for (const v of b.variant.split(",").map((s: string) => s.trim())) {
        if (!allowed.includes(v)) e.push(p + ".variant: " + (allowed.length ? "kind=" + k + " 的 variant 期望 " + allowed.join(" | ") + "，实际 " + JSON.stringify(v) : "kind=" + k + " 没有 variant，实际 " + JSON.stringify(v)))
        else vs.push(v)
      }
      for (const grp of VARIANT_EXCLUSIVE) { const hit = grp.filter(g => vs.includes(g)); if (hit.length > 1) e.push(p + ".variant: " + hit.join("、") + " 不能同时用") }
    }
  }
  const has = (v: string): boolean => vs.includes(v)
  if (b.axis !== undefined && typeof b.axis !== "string") e.push(p + ".axis: 期望 string（类目列的列名），实际 " + JSON.stringify(b.axis))
  if (b.ma !== undefined && (k !== "candlestick" || !has("ma"))) e.push(p + ".ma: 只能配合 kind=candlestick 且 variant 含 ma 使用")
  if (b.ma !== undefined && !/^[1-9]\d*(,[1-9]\d*)*$/.test(String(b.ma))) e.push(p + ".ma: 期望逗号分隔的正整数周期（如 5,20），实际 " + JSON.stringify(b.ma))
  if (b.tree !== undefined) {
    if (!TREE_KINDS.includes(k)) e.push(p + ".tree: 只有 kind 为 " + TREE_KINDS.join(" | ") + " 时使用，实际 kind=" + k)
    else if (!Array.isArray(b.tree) || !b.tree.length) e.push(p + ".tree: 期望非空 {name, value?, children?}[]")
    else {
      const walk = (ns: J[], path: string): void => ns.forEach((n, i) => {
        const q = path + "[" + i + "]"
        if (!isObj(n) || typeof n.name !== "string" || !n.name) return void e.push(q + ": 期望 {name, value?, children?}，实际 " + JSON.stringify(n))
        if (Array.isArray(n.children) && n.children.length) walk(n.children, q + ".children")
        else if (!isNum(n.value as J)) e.push(q + ".value: 叶子节点需要数值（或给 children），实际 " + JSON.stringify(n.value))
      })
      walk(b.tree as J[], p + ".tree")
    }
  }
  if (k === "donut" && has("nested") && b.tree === undefined) e.push(p + ".tree: donut nested 需要 tree（缩进树：名称: 值，子项多缩进两格）")
  const series = Array.isArray(b.series) ? (b.series as { key: string; label: string }[]) : null
  const data = Array.isArray(b.data) ? (b.data as Record<string, J>[]) : null
  if (!series || !data) return
  const rowAt = (j: number): string => p + ".data[" + j + "]"
  const needSeries = (n: number, why: string): boolean => { if (series.length >= n) return true; e.push(p + ".series: " + why + "，实际 " + series.length + " 列（不含类目列）"); return false }
  const numeric = (idx: number[]): void => data.forEach((d, j) => { for (const i of idx) if (!isNum(d[series[i]!.key] as J)) e.push(rowAt(j) + "." + series[i]!.key + "（" + series[i]!.label + "）: 期望数字，实际 " + JSON.stringify(d[series[i]!.key])) })
  if (k === "waterfall") {
    if (!needSeries(1, "waterfall 需要 1 列增减值（项, 增减）")) return
    let run = 0
    data.forEach((d, j) => {
      if (WATERFALL_TOTAL.test(String(d.stage).trim())) return
      const v = d[series[0]!.key] as J
      if (!isNum(v)) return void e.push(rowAt(j) + "." + series[0]!.key + ": 期望数字（增减值；合计行写 total 或 总计），实际 " + JSON.stringify(v))
      run += Number(v)
      if (run < 0) e.push(rowAt(j) + ": 累计值变为 " + run + "，瀑布图要求累计值始终 ≥ 0")
    })
  }
  if (k === "bullet") {
    if (series.length !== 5) return void e.push(p + ".series: bullet 需要 5 列（实际, 目标, 差, 良, 优；加类目列共 6 列），实际 " + series.length + " 列")
    numeric([0, 1, 2, 3, 4])
    data.forEach((d, j) => { const [c, g, h] = [2, 3, 4].map(i => Number(d[series[i]!.key])); if (c! > g! || g! > h!) e.push(rowAt(j) + ": 差、良、优 期望递增（差 ≤ 良 ≤ 优），实际 " + [c, g, h].join(", ")) })
  }
  if (k === "candlestick" && (has("ma") || has("volume"))) {
    if (!needSeries(has("volume") ? 5 : 4, "candlestick " + (has("volume") ? "volume 需要 5 列（开, 收, 低, 高, 量）" : "ma 需要 4 列（开, 收, 低, 高）"))) return
    numeric(has("volume") ? [0, 1, 2, 3, 4] : [0, 1, 2, 3])
  }
  if (k === "bar" && has("butterfly") && series.length !== 2) e.push(p + ".series: butterfly 需要恰好 2 列系列（左右各一），实际 " + series.length + " 列")
  if (k === "scatter" && (has("bubble") || has("group"))) {
    const need = has("bubble") && has("group") ? 3 : 2
    if (!needSeries(need, "scatter " + [has("bubble") ? "bubble（x, y, 大小）" : "", has("group") ? "group（组名为最后一列）" : ""].filter(Boolean).join(" + ") + " 需要 " + (need + 1) + " 列（含 x 列）")) return
    data.forEach((d, j) => { if (!isNum(d.stage as J)) e.push(rowAt(j) + ".stage: x 期望数字，实际 " + JSON.stringify(d.stage)) })
    numeric(has("bubble") ? [0, 1] : [0])
  }
  if (k === "heatmap" && has("calendar")) {
    if (!needSeries(1, "heatmap calendar 需要 2 列（日期, 值）")) return
    data.forEach((d, j) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.stage))) e.push(rowAt(j) + ".stage: 日期期望 YYYY-MM-DD，实际 " + JSON.stringify(d.stage)) })
    numeric([0])
  }
  if (k === "wordcloud") {
    if (!needSeries(1, "wordcloud 需要 2 列（词, 权重）")) return
    numeric([0])
    data.forEach((d, j) => { if (Number(d[series[0]!.key]) <= 0) e.push(rowAt(j) + "." + series[0]!.key + ": 权重期望 > 0，实际 " + JSON.stringify(d[series[0]!.key])) })
  }
  if (k === "liquid") {
    if (!needSeries(1, "liquid 需要 2 列（项, 百分比 0-100）")) return
    numeric(series.map((_, i) => i))
    for (const s of series) { const v = Number(data[0]?.[s.key]); if (v < 0 || v > 100) e.push(p + ".data[0]." + s.key + "（" + s.label + "）: 水波图值期望 0-100（百分比），实际 " + v) }
  }
  if (k === "violin") {
    if (!needSeries(1, "violin 需要至少 2 列（每列一组样本，表头为组名）")) return
    if (data.length < 5) e.push(p + ".data: violin 每组至少 5 个样本（5 行），实际 " + data.length + " 行")
    numeric(series.map((_, i) => i))
  }
  if (k === "contour") {
    if (!needSeries(1, "contour 需要 2 列（x, y）")) return
    if (data.length < 8) e.push(p + ".data: contour 至少 8 个点，实际 " + data.length + " 行")
    data.forEach((d, j) => { if (!isNum(d.stage as J)) e.push(rowAt(j) + ".stage: x 期望数字，实际 " + JSON.stringify(d.stage)) })
    numeric([0])
  }
  if (k === "stage") {
    if (!needSeries(2, "stage 需要 3 列（阶段, 开始, 结束）")) return
    numeric([0, 1])
    data.forEach((d, j) => { if (Number(d[series[0]!.key]) > Number(d[series[1]!.key])) e.push(rowAt(j) + ": 开始应 ≤ 结束，实际 " + d[series[0]!.key] + " > " + d[series[1]!.key]) })
  }
  if ((k === "bar" || k === "line") && has("range")) {
    if (series.length !== 2) return void e.push(p + ".series: " + k + " range 需要恰好 2 列（下界, 上界；加类目列共 3 列），实际 " + series.length + " 列")
    numeric([0, 1])
    data.forEach((d, j) => { if (Number(d[series[0]!.key]) > Number(d[series[1]!.key])) e.push(rowAt(j) + ": 下界应 ≤ 上界，实际 " + d[series[0]!.key] + " > " + d[series[1]!.key]) })
  }
  if (k === "donut" && has("segmented")) {
    if (series.length !== 2) return void e.push(p + ".series: donut segmented 需要恰好 2 列（已完成段数, 总段数；加项名列共 3 列），实际 " + series.length + " 列")
    numeric([0, 1])
    if (data.length > 4) e.push(p + ".data: donut segmented 最多 4 圈（4 行），实际 " + data.length + " 行")
    data.forEach((d, j) => { const [x, t] = [Number(d[series[0]!.key]), Number(d[series[1]!.key])]; if (!Number.isInteger(t) || t < 1 || t > 60 || !Number.isInteger(x) || x < 0 || x > t) e.push(rowAt(j) + ": 已完成 / 总段数期望整数且 0 ≤ 已完成 ≤ 总段数 ≤ 60，实际 " + x + " / " + t) })
  }
  if (k === "venn") {
    if (!needSeries(1, "venn 需要「集合: 值」行（如 A: 30、A & B: 12）")) return
    const rows = data.map((d, j) => ({ j, sets: String(d.stage).split("&").map(s => s.trim()).filter(Boolean), v: Number(d[series[0]!.key]) }))
    numeric([0])
    const single = new Map<string, number>()
    for (const r of rows) {
      if (!r.sets.length || new Set(r.sets).size !== r.sets.length) e.push(rowAt(r.j) + ".stage: 集合名不能为空或重复，实际 " + JSON.stringify(data[r.j]!.stage))
      else if (r.sets.length === 1) single.set(r.sets[0]!, r.v)
    }
    if (single.size < 2 || single.size > 4) e.push(p + ".data: venn 支持 2-4 个集合（单集行如 A: 30），实际 " + single.size + " 个")
    for (const r of rows) {
      if (r.sets.length < 2) continue
      for (const s of r.sets) if (!single.has(s)) e.push(rowAt(r.j) + ".stage: 交集引用了没有单集行的集合 " + JSON.stringify(s) + "（先写「" + s + ": 值」）")
      const cap = Math.min(...r.sets.map(s => single.get(s) ?? Infinity))
      if (r.v > cap) e.push(rowAt(r.j) + ": 交集 " + r.sets.join(" & ") + " 的值 " + r.v + " 大于其中某个单集的值 " + cap + "，交集不能比单集大")
    }
  }
  if (k === "funnel" && has("compare")) {
    if (series.length !== 2 || data.length < 2) return void e.push(p + ": funnel compare 需要 3 列（步骤, 值, 对比值）且至少 2 行，实际 " + series.length + " 列系列、" + data.length + " 行")
    numeric([0, 1])
  }
}

// graph：节点 id 唯一，边两端引用已有节点，不成环（分层排布要求有向无环）
function validateGraph(b: Block, p: string, e: string[]): void {
  if (b.direction !== undefined && !["LR", "TB"].includes(b.direction as string)) e.push(p + ".direction: 期望 LR | TB，实际 " + JSON.stringify(b.direction))
  if (!Array.isArray(b.nodes) || !Array.isArray(b.edges)) { e.push(p + ": nodes 与 edges 期望数组"); return }
  const ids = new Set<string>()
  b.nodes.forEach((n: J, i: number) => {
    if (!isObj(n) || typeof n.id !== "string" || typeof n.label !== "string") e.push(p + ".nodes[" + i + "]: 期望 {id: string, label: string, detail?: string}")
    else if (ids.has(n.id)) e.push(p + ".nodes[" + i + "].id: 重复 id " + JSON.stringify(n.id))
    else ids.add(n.id)
  })
  const next = new Map<string, string[]>([...ids].map(id => [id, []]))
  b.edges.forEach((x: J, i: number) => {
    if (!isObj(x) || !ids.has(x.from as string) || !ids.has(x.to as string)) return e.push(p + ".edges[" + i + "]: from / to 须引用 nodes 中的 id，实际 " + JSON.stringify(x))
    next.get(x.from as string)!.push(x.to as string)
  })
  const state = new Map<string, number>()
  const cyclic = (v: string): boolean => { if (state.get(v) === 1) return true; if (state.get(v) === 2) return false; state.set(v, 1); const r = next.get(v)!.some(cyclic); state.set(v, 2); return r }
  if ([...ids].some(cyclic)) e.push(p + ".edges: 存在环，graph 须为有向无环图")
}

// diff：patch（unified diff 文本）与 before/after 二选一；view 缺省 unified
function validateDiff(b: Block, p: string, e: string[]): void {
  if (b.view !== undefined && !["unified", "split"].includes(b.view as string)) e.push(p + ".view: 期望 unified | split，实际 " + JSON.stringify(b.view))
  const hasPatch = typeof b.patch === "string" && b.patch.trim() !== ""
  const hasPair = typeof b.before === "string" && typeof b.after === "string"
  if (hasPatch && (b.before != null || b.after != null)) e.push(p + ": patch 与 before / after 只给其一")
  if (!hasPatch && !hasPair) e.push(p + ": 需要 patch（unified diff 文本）或 before + after 两段文本")
  if (!hasPatch && (typeof b.before === "string") !== (typeof b.after === "string")) e.push(p + ": before 与 after 须成对给出")
}

// ---------- 隐水印 ----------
const ZW0 = "​", ZW1 = "‌", ZWB = "⁠"
const toBits = (bytes: Uint8Array): number[] => [...bytes].flatMap(x => [7, 6, 5, 4, 3, 2, 1, 0].map(k => (x >> k) & 1))
export const zwEncode = (s: string): string => ZWB + toBits(Buffer.from(s, "utf8")).map(b => b ? ZW1 : ZW0).join("") + ZWB
export function zwDecode(text: string): J | null {
  for (const m of text.matchAll(/⁠([​‌]{8,})⁠/g)) {
    const bits = m[1], out = Buffer.alloc(bits.length >> 3)
    for (let i = 0; i < out.length * 8; i++) out[i >> 3] |= (bits[i] === ZW1 ? 1 : 0) << (7 - (i & 7))
    try { return JSON.parse(out.toString("utf8")) as J } catch { /* 下一处 */ }
  }
  return null
}
// 零宽串插在首字之后：复制段落任意包含首字的片段都携带载荷
const withZw = (t: J, zw: string): J => typeof t === "string" && t ? [...t][0] + zw + [...t].slice(1).join("") : t

const b64 = (s: string): string => Buffer.from(s, "utf8").toString("base64")
const esc = (s: J): string => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const unesc = (s: string): string => s.replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&")
const svgMeta = (svg: string, payload: string): string => svg.replace(/<svg\b[^>]*>/i, m => m + "<metadata>show-me:" + b64(payload) + "</metadata>")

// 位图最低位：4 字节大端长度 + UTF-8 载荷，逐像素写 R、G、B 最低位，跳过 alpha < 255 的像素（与 renderer/src/watermark.ts 一致）
export function embedLsb(px: Buffer, payload: string): boolean {
  const data = Buffer.from(payload, "utf8"), all = Buffer.alloc(4 + data.length)
  all.writeUInt32BE(data.length, 0); data.copy(all, 4)
  const bits = all.length * 8
  let b = 0
  for (let p = 0; p < px.length && b < bits; p += 4) {
    if (px[p + 3] !== 255) continue
    for (let c = 0; c < 3 && b < bits; c++, b++) px[p + c] = (px[p + c] & 254) | ((all[b >> 3] >> (7 - (b & 7))) & 1)
  }
  return b === bits
}
export function extractLsb(px: Buffer): J | null {
  const it = (function* () { for (let p = 0; p < px.length; p += 4) if (px[p + 3] === 255) for (let c = 0; c < 3; c++) yield px[p + c] & 1 })()
  const byte = (): number => { let v = 0; for (let k = 0; k < 8; k++) { const n = it.next(); if (n.done) return -1; v = (v << 1) | n.value } return v }
  const head = [byte(), byte(), byte(), byte()]
  if (head.includes(-1)) return null
  const len = ((head[0]! << 24) | (head[1]! << 16) | (head[2]! << 8) | head[3]!) >>> 0
  if (!len || len > 65536) return null
  const out = Buffer.alloc(len)
  for (let i = 0; i < len; i++) { const v = byte(); if (v < 0) return null; out[i] = v }
  try { return JSON.parse(out.toString("utf8")) as J } catch { return null }
}

// 最小 PNG 解码：仅 8 位 RGB / RGBA、非隔行；输出 RGBA
export function decodePng(buf: Buffer): { width: number; height: number; data: Buffer } {
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) throw new UserError("不是 PNG 文件")
  let pos = 8, w = 0, h = 0, depth = 0, ct = 0, il = 0
  const idat: Buffer[] = []
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString("latin1", pos + 4, pos + 8), d = buf.subarray(pos + 8, pos + 8 + len)
    if (type === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]!; ct = d[9]!; il = d[12]! }
    else if (type === "IDAT") idat.push(d)
    else if (type === "IEND") break
    pos += 12 + len
  }
  if (depth !== 8 || (ct !== 2 && ct !== 6) || il !== 0) throw new UserError("仅支持 8 位 RGB/RGBA 非隔行 PNG（实际 位深 " + depth + "，颜色类型 " + ct + "，隔行 " + il + "）")
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = inflateSync(Buffer.concat(idat)), out = Buffer.alloc(w * h * 4)
  let prev = Buffer.alloc(stride)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]!, line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)))
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp]! : 0, b = prev[i]!, c = i >= bpp ? prev[i - bpp]! : 0
      if (f === 1) line[i] += a
      else if (f === 2) line[i] += b
      else if (f === 3) line[i] += (a + b) >> 1
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); line[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
    }
    for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) out[(y * w + x) * 4 + k] = k < bpp ? line[x * bpp + k]! : 255
    prev = line
  }
  return { width: w, height: h, data: out }
}

export function decode(buf: Buffer): { via: string; payload: J } | null {
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47) {
    const p = extractLsb(decodePng(buf).data)
    return (p && { via: "png-lsb", payload: p }) as { via: string; payload: J } | null
  }
  const s = buf.toString("utf8")
  const m: Record<string, string> = {}
  for (const [, k, v] of s.matchAll(/<meta name="show-me:(\w+)" content="([^"]*)"/g)) m[k] = unesc(v)
  if (m.id) return { via: "meta", payload: { id: m.id, author: m.author, version: Number(m.version), time: m.time } }
  for (const [via, re] of [["comment", /<!-- show-me:([A-Za-z0-9+/=]+) -->/], ["svg-metadata", /<metadata>show-me:([A-Za-z0-9+/=]+)<\/metadata>/]] as const) {
    const x = re.exec(s)
    if (x) try { return { via, payload: JSON.parse(Buffer.from(x[1], "base64").toString("utf8")) as J } } catch { /* 继续 */ }
  }
  const z = zwDecode(s)
  return (z && { via: "zero-width", payload: z }) as { via: string; payload: J } | null
}

// ---------- 作者头像 ----------
// 内置图标：名字 → 公开 SVG 地址（来源与许可见 references/config.md「内置图标」）
const SI = "https://cdn.simpleicons.org/", IFY = "https://api.iconify.design/"
export const ICONS: Record<string, string> = {
  github: SI + "github", gitlab: SI + "gitlab", gitee: SI + "gitee", qq: SI + "qq", wechat: SI + "wechat",
  x: SI + "x", weibo: SI + "sinaweibo", bilibili: SI + "bilibili", discord: SI + "discord", telegram: SI + "telegram",
  facebook: SI + "facebook", whatsapp: SI + "whatsapp", youtube: SI + "youtube", zhihu: SI + "zhihu", juejin: SI + "juejin", npm: SI + "npm",
  // Simple Icons 已下架或未收录的品牌改用 Iconify
  slack: IFY + "logos/slack-icon.svg", linkedin: IFY + "logos/linkedin-icon.svg",
  feishu: IFY + "icon-park/lark.svg", lark: IFY + "icon-park/lark.svg",
  email: IFY + "mdi/email.svg", website: IFY + "mdi/web.svg",
}
export const ICON_ALIASES: Record<string, string> = {
  tg: "telegram", twitter: "x", "飞书": "feishu", "微信": "wechat", weixin: "wechat", "微博": "weibo", "b站": "bilibili",
  "知乎": "zhihu", "掘金": "juejin", "码云": "gitee", larksuite: "lark", fb: "facebook", wa: "whatsapp",
  mail: "email", "邮箱": "email", web: "website", site: "website", homepage: "website", "主页": "website",
}
// 作者有 url、未写 avatar 时按域名配内置图标；更具体的域名排在前面
export const ICON_DOMAINS: [string, string][] = [
  ["weixin.qq.com", "wechat"], ["wx.qq.com", "wechat"], ["qq.com", "qq"],
  ["github.com", "github"], ["github.io", "github"], ["gitlab.com", "gitlab"], ["gitee.com", "gitee"],
  ["x.com", "x"], ["twitter.com", "x"], ["weibo.com", "weibo"], ["weibo.cn", "weibo"], ["bilibili.com", "bilibili"], ["b23.tv", "bilibili"],
  ["discord.com", "discord"], ["discord.gg", "discord"], ["slack.com", "slack"], ["t.me", "telegram"], ["telegram.org", "telegram"], ["telegram.me", "telegram"],
  ["facebook.com", "facebook"], ["fb.com", "facebook"], ["feishu.cn", "feishu"], ["larksuite.com", "lark"], ["whatsapp.com", "whatsapp"], ["wa.me", "whatsapp"],
  ["linkedin.com", "linkedin"], ["youtube.com", "youtube"], ["youtu.be", "youtube"], ["zhihu.com", "zhihu"], ["juejin.cn", "juejin"], ["npmjs.com", "npm"],
]
const ICON_TIMEOUT = 10_000, ICON_MAX = 200 * 1024
const AVATAR_EXT = [".png", ".jpg", ".jpeg", ".svg", ".webp"]
const AVATAR_MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp" }
const SVG_RE = /^﻿?\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg\b/i
export const iconDir = (env: NodeJS.ProcessEnv): string => env.SHOW_ME_ICON_DIR ? resolve(env.SHOW_ME_ICON_DIR) : join(tmpdir(), "show-me", "icon")
export const builtinIcon = (s: J): string | undefined => { const k = String(s).trim().toLowerCase(); const n = ICON_ALIASES[k] ?? k; return Object.hasOwn(ICONS, n) ? n : undefined }
export function iconForUrl(u: string): string | undefined {
  let h
  try { h = new URL(u).hostname.toLowerCase() } catch { return undefined }
  return ICON_DOMAINS.find(([d]) => h === d || h.endsWith("." + d))?.[1]
}

// 按魔数判断图片类型，返回扩展名；不是支持的图片返回 undefined
function sniff(buf: Buffer): string | undefined {
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47) return ".png"
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return ".jpg"
  if (buf.length >= 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") return ".webp"
  if (SVG_RE.test(buf.toString("utf8", 0, 4096))) return ".svg"
  return undefined
}

// 最小清洗：去 <script>、on* 事件属性、指向外部（http、//、javascript:）的 href / xlink:href
// shortcut: 正则清洗不处理 CSS 里的 url()/@import；页面里头像只作 <img> 显示（不执行脚本、不加载外部资源），需要内联进 DOM 时再换真正的解析器
export const cleanSvg = (s: string): string => s
  .replace(/<script\b[\s\S]*?<\/script\s*>/gi, "").replace(/<script\b[^>]*\/>/gi, "")
  .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
  .replace(/\s(?:xlink:)?href\s*=\s*("\s*(?:https?:|javascript:|\/\/)[^"]*"|'\s*(?:https?:|javascript:|\/\/)[^']*')/gi, "")

function dataUri(buf: Buffer, ext: string): string {
  if (ext === ".svg") return "data:image/svg+xml;base64," + b64(cleanSvg(buf.toString("utf8")))
  return "data:" + AVATAR_MIME[ext] + ";base64," + buf.toString("base64")
}

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(ICON_TIMEOUT), redirect: "follow" })
  if (!res.ok) throw new Error("下载失败 HTTP " + res.status)
  if (Number(res.headers.get("content-length")) > ICON_MAX) throw new Error("超过 200 KB 上限")
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += c.length
    if (size > ICON_MAX) throw new Error("超过 200 KB 上限")
    chunks.push(c)
  }
  return Buffer.concat(chunks)
}

// 缓存：文件已存在直接用、不更新；不存在才下载，临时文件 + rename 原子落盘
async function cachedIcon(url: string, dir: string, stem: string): Promise<string> {
  for (const ext of AVATAR_EXT) {
    const f = join(dir, stem + ext)
    if (existsSync(f)) {
      const buf = readFileSync(f), t = sniff(buf)
      if (!t) throw new Error("缓存文件不是支持的图片：" + f)
      return dataUri(buf, t)
    }
  }
  let buf
  try { buf = await download(url) } catch (e) {
    const err = e as Error & { cause?: { code?: string } }
    throw new Error(err.name === "TimeoutError" ? "下载超时（10 秒）" : err.message.startsWith("下载失败") || err.message.startsWith("超过") ? err.message : "下载失败：" + (err.cause?.code ?? err.message))
  }
  const t = sniff(buf)
  if (!t) throw new Error("下载内容不是 PNG / JPEG / WebP / SVG 图片")
  mkdirSync(dir, { recursive: true })
  const f = join(dir, stem + t), tmp = f + "." + process.pid + "." + randomUUID().slice(0, 8) + ".tmp"
  writeFileSync(tmp, buf)
  renameSync(tmp, f)
  return dataUri(buf, t)
}

// 单位作者的头像 data URI；拿不到抛 Error（调用方转警告），项目级路径越界抛 UserError
async function avatarOf(a: Author, { dir, base, project, root, file }: { dir: string; base: string; project: boolean; root: string; file: string | undefined }): Promise<string | undefined> {
  const v = a.avatar
  if (v == null) {
    const n = a.url && iconForUrl(a.url)
    return n ? cachedIcon(ICONS[n], dir, n) : undefined
  }
  const n = builtinIcon(v)
  if (n) return cachedIcon(ICONS[n], dir, n)
  if (/^https?:\/\//i.test(v)) return cachedIcon(v, dir, createHash("sha256").update(v).digest("hex").slice(0, 16))
  if (SVG_RE.test(v)) return dataUri(Buffer.from(v, "utf8"), ".svg")
  const p = resolve(base, v)
  if (project && existsSync(p) && !inside(root, real(p))) throw new UserError(file + ": author.avatar: 路径必须在项目根 " + root + " 内，实际 " + real(p))
  if (!AVATAR_EXT.includes(extname(p).toLowerCase())) throw new Error("不支持的格式（可用：" + AVATAR_EXT.join(" ") + "）：" + p)
  if (!existsSync(p)) throw new Error("文件不存在：" + p)
  const buf = readFileSync(p), t = sniff(buf)
  if (!t) throw new Error("文件内容不是 PNG / JPEG / WebP / SVG 图片：" + p)
  return dataUri(buf, t)
}

// 失败只警告、该作者不显示头像，页面照常生成
export async function resolveAvatars(authors: Author[], { env, root, sysDir, files, sources }: { env: NodeJS.ProcessEnv; root: string; sysDir: string; files: Record<"system" | "project", string>; sources: Record<string, string> }): Promise<(string | undefined)[]> {
  const layer = sources.author ?? sources["author.avatar"]
  const ctx = { dir: iconDir(env), base: layer === "project" ? root : sysDir, project: layer === "project", root, file: layer ? files[layer as "system" | "project"] : undefined }
  return Promise.all(authors.map(async (a, i) => {
    try { return await avatarOf(a, ctx) }
    catch (e) {
      if (e instanceof UserError) throw e
      const what = a.avatar == null ? "按链接域名配的内置图标" : a.avatar.length > 60 ? a.avatar.slice(0, 60) + "…" : a.avatar
      process.stderr.write("show-me: 警告: author[" + i + "] " + a.name + ": 头像 " + JSON.stringify(what) + " " + errText(e) + "，该作者不显示头像\n")
      return undefined
    }
  }))
}

// ---------- render ----------
const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml" }
function inlineImage(p: string, payload: string, field: string): string {
  const mime = MIME[extname(p).toLowerCase()]
  if (!mime) throw new UserError(field + ": 不支持的图片格式 " + p + "（可用：" + Object.keys(MIME).join(" ") + "）")
  if (!existsSync(p)) throw new UserError(field + ": 文件不存在：" + p)
  if (mime === "image/svg+xml") {
    const svg = readFileSync(p, "utf8")
    return "data:image/svg+xml;base64," + b64(payload ? svgMeta(svg, payload) : svg)
  }
  return "data:" + mime + ";base64," + readFileSync(p).toString("base64")
}

export function skillVersion(): string {
  const m = /^---\n[\s\S]*?^version:\s*["']?([^\s"']+)/m.exec(readFileSync(join(SKILL_DIR, "SKILL.md"), "utf8"))
  return m ? m[1] : "0.0.0"
}

const pad = (n: number): string => String(n).padStart(2, "0")
const ymd = (d: Date): string => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate())

// topic 已由 TOPIC_RE 限定为字母、数字与 . _ -，正则里只需转义点号
export function versions(dir: string, topic: string): number[] {
  const re = new RegExp("^" + topic.replace(/\./g, "\\.") + "-v(\\d+)\\.html$", "u")
  return existsSync(dir) ? readdirSync(dir).map(f => re.exec(f)).filter((m): m is RegExpExecArray => m !== null).map(m => Number(m[1])) : []
}

function replacedVersion(p: string): number {
  const m = /<script type="application\/json" id="page-data">([\s\S]*?)<\/script>/.exec(readFileSync(p, "utf8"))
  try { const v = m ? Number(JSON.parse(m[1]!).meta?.version) : NaN; if (Number.isInteger(v) && v >= 1) return v } catch { /* 非 show-me 页面：按文件名 */ }
  const f = /-v(\d+)\.html$/.exec(p)
  return f ? Number(f[1]) : 1
}

// ---------- 引用校验与按节替换 ----------
export const EVIDENCE = ["代码事实", "官方契约", "未证实"]
// 正文里形如 `path:12` / `path:12-20` 的行内代码；扩展名限定常见源码与文档，避开 host:port 这类误报
const REF_EXTS = "go|ts|tsx|js|jsx|mjs|cjs|mts|cts|py|rs|java|kt|swift|rb|php|c|h|cc|cpp|hpp|cs|sh|bash|zsh|md|mdx|json|yaml|yml|toml|sql|html|css|scss|vue|svelte|lua|proto|xml|gradle|tf|ini|conf|txt"
const REF_RE = new RegExp("`([^`\\s:]+\\.(?:" + REF_EXTS + ")):(\\d+)(?:-(\\d+))?`", "g")
const REF_SKIP = new Set(["code", "patch", "before", "after", "panes", "src", "source"])

function gitOut(root: string, args: string[]): { ok: boolean; out: string } {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  return { ok: r.status === 0, out: r.stdout ?? "" }
}
// 顶层 meta.commit 带上工作区脏标记：git status --porcelain 非空即 +dirty
export function commitLabel(commit: string, root: string): string {
  return commit + (gitOut(root, ["status", "--porcelain"]).out.trim() ? "+dirty" : "")
}

// 校验正文、表格、references 里的 path:行号 引用；有 commit 读 git show <commit>:<path>，否则读工作区；返回警告列表
export function codeRefWarnings(c: Content, cf: string, root: string, mdText?: string): string[] {
  const w: string[] = []
  const commit = typeof c.meta?.commit === "string" && c.meta.commit ? c.meta.commit : undefined
  let useCommit = commit
  if (commit && !gitOut(root, ["rev-parse", "--verify", "--quiet", commit + "^{commit}"]).ok) {
    w.push(cf + ": meta.commit " + JSON.stringify(commit) + " 在仓库 " + root + " 里不存在，path:行号 引用按工作区文件核对")
    useCommit = undefined
  }
  const cache = new Map<string, number | null>()
  const lineCount = (p: string): number | null => {
    if (cache.has(p)) return cache.get(p)!
    let text: string | null = null
    if (useCommit) { const r = gitOut(root, ["show", useCommit + ":" + p]); text = r.ok ? r.out : null }
    else for (const base of [root, dirname(cf)]) { const f = resolve(base, p); if (existsSync(f)) { try { text = readFileSync(f, "utf8") } catch { text = null } break } }
    const n = text === null ? null : text.replace(/\n$/, "").split("\n").length
    cache.set(p, n)
    return n
  }
  const mdLines = mdText?.split(/\r?\n/)
  const seen = new Map<string, number>()
  const lineOf = (lit: string): number | undefined => {
    if (!mdLines) return undefined
    const k = (seen.get(lit) ?? 0) + 1
    seen.set(lit, k)
    let hit = 0
    for (let i = 0; i < mdLines.length; i++) { let from = 0; while ((from = mdLines[i]!.indexOf(lit, from)) >= 0) { if (++hit === k) return i + 1; from += lit.length } }
    return undefined
  }
  const scan = (v: unknown, p: string): void => {
    if (typeof v === "string") {
      for (const m of v.matchAll(REF_RE)) {
        const path = m[1]!, a = Number(m[2]), z = m[3] === undefined ? a : Number(m[3])
        const ln = lineOf(m[0]), where = ln !== undefined ? cf + ":" + ln : cf + ": " + p
        const n = lineCount(path), what = "引用 " + m[0] + "："
        if (n === null) w.push(where + ": " + what + "文件不存在" + (useCommit ? "（commit " + useCommit + " 里没有 " + path + "）" : ""))
        else if (a < 1 || z < a || z > n) w.push(where + ": " + what + "行号越界（文件共 " + n + " 行）")
      }
    } else if (Array.isArray(v)) v.forEach((x, i) => scan(x, p + "[" + i + "]"))
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) if (k !== "type" && !REF_SKIP.has(k)) scan(x, p + "." + k)
  }
  scan(c.summary, "summary")
  c.blocks.forEach((b, i) => scan(b, "blocks[" + i + "]"))
  scan(c.references, "references")
  if (c.conclusion !== undefined) scan(c.conclusion, "conclusion")
  return w
}

const headText = (b: Block): string => String(b.text ?? "").replace(/^#{1,6}\s+/, "").trim()
// 节 = 一个 heading 块加其后的块，直到下一个 heading；找不到返回 null
function sectionRange(blocks: Block[], title: string): [number, number] | null {
  const s = blocks.findIndex(b => b.type === "heading" && headText(b) === title.trim())
  if (s < 0) return null
  let e = s + 1
  while (e < blocks.length && blocks[e]!.type !== "heading") e++
  return [s, e]
}
const CITE_SKIP = new Set(["code", "patch", "before", "after", "panes", "tex", "markdown"])
// --patch：旧页内嵌的源数据里只换指定一节，其余块、顶层字段保持旧页原样
function patchContent(old: Content, nu: Content, title: string, oldFile: string, newFile: string): Content {
  const a = sectionRange(old.blocks, title), b = sectionRange(nu.blocks, title)
  const heads = (c: Content): string => c.blocks.filter(x => x.type === "heading").map(headText).join(" | ")
  if (!a) throw new UserError("--patch: " + oldFile + " 里找不到节 " + JSON.stringify(title) + "（现有节：" + heads(old) + "）")
  if (!b) throw new UserError("--patch: " + newFile + " 里找不到节 " + JSON.stringify(title) + "（现有节：" + heads(nu) + "）")
  const fresh = nu.blocks.slice(b[0], b[1]).map((x, i) => {
    if (i) return x
    const { num: _n, ...rest } = x
    return old.blocks[a[0]]!.num !== undefined ? { ...rest, num: old.blocks[a[0]]!.num } : rest
  })
  const refs = [...old.references]
  for (const r of nu.references) if (!refs.some(x => x.text === r.text && x.source === r.source)) refs.push(r)
  // 换进来的一节按新文件的出处编号，改成合并后的编号
  const cite = (v: unknown): unknown => typeof v === "string" ? v.replace(/\[\^(\d+)\]\(#ref-\1\)/g, (m, n: string) => { const r = nu.references[Number(n) - 1], i = r ? refs.findIndex(x => x.text === r.text && x.source === r.source) + 1 : 0; return i ? "[^" + i + "](#ref-" + i + ")" : m })
    : Array.isArray(v) ? v.map(cite)
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, CITE_SKIP.has(k) ? x : cite(x)])) : v
  return { ...old, blocks: [...old.blocks.slice(0, a[0]), ...fresh.map(x => cite(x) as Block), ...old.blocks.slice(a[1])], references: refs }
}
function sourceOf(htmlFile: string): Content {
  const m = /<script type="application\/json" id="source-data">([\s\S]*?)<\/script>/.exec(readFileSync(htmlFile, "utf8"))
  if (!m) throw new UserError("--patch: " + htmlFile + " 不含 show-me 源数据（需要由本版 show-me 渲染的页面）")
  try { return JSON.parse(m[1]!) as Content } catch (e) { throw new UserError("--patch: " + htmlFile + " 的源数据解析失败：" + errText(e)) }
}

export async function render(contentFile: string, { out, replace, patch, style: cliStyle, audience: cliAudience, brief = true, lint = "warn", noOpen = false, cwd = process.cwd(), env = process.env, now = new Date() }: { out?: string; replace?: string; patch?: string; style?: string; audience?: string; brief?: boolean; lint?: string; noOpen?: boolean; cwd?: string; env?: NodeJS.ProcessEnv; now?: Date } = {}): Promise<{ path: string; style: string; version: number }> {
  if (cliStyle !== undefined && !STYLES.includes(cliStyle)) throw new UserError("--style: 期望 " + STYLES.join(" | ") + "，实际 " + JSON.stringify(cliStyle))
  if (cliAudience !== undefined && !AUDIENCES.includes(cliAudience)) throw new UserError("--audience: 期望 " + AUDIENCES.join(" | ") + "，实际 " + JSON.stringify(cliAudience))
  if (!LINT_LEVELS.includes(lint)) throw new UserError("--lint: 期望 " + LINT_LEVELS.join(" | ") + "，实际 " + JSON.stringify(lint))
  if (out !== undefined && replace !== undefined) throw new UserError("--out 与 --replace 只给其一")
  const rp = replace === undefined ? undefined : resolve(cwd, replace)
  if (rp !== undefined && !existsSync(rp)) throw new UserError("--replace: 文件不存在：" + rp)
  if (patch !== undefined && rp === undefined) throw new UserError("--patch 必须与 --replace <html> 一起用（只替换旧页里的一节）")
  const cf = resolve(cwd, contentFile)
  const fresh = cf.endsWith(".md") ? readMarkdown(cf) : readJson(cf) as Content
  const content = patch !== undefined ? patchContent(sourceOf(rp!), fresh, patch, rp!, cf) : fresh
  for (const w of validateContent(content, cf)) process.stderr.write("show-me: 警告: " + w + "\n")
  // html 块：JSON 直写的片段也在 CLI 侧按白名单清理（Markdown 输入解析时已清理，这里是同一函数，结果不变）
  content.blocks.forEach((b, i) => {
    if (b.type !== "html") return
    const s = sanitizeHtml(b.html as string)
    if (s.removed.length) process.stderr.write("show-me: 警告: " + cf + ": blocks[" + i + "]: HTML 片段已去掉：" + s.removed.join("、") + "\n")
    b.html = s.html
  })
  const { root: cfgRoot } = loadConfig({ cwd, env })
  for (const w of codeRefWarnings(content, cf, cfgRoot, cf.endsWith(".md") ? readFileSync(cf, "utf8") : undefined)) process.stderr.write("show-me: 警告: " + w + "\n")
  const lw = lint === "off" ? [] : lintWarnings(content, k => cf + ": " + k, { brief })
  if (lint === "strict" && lw.length) throw new UserError(lw.join("\n") + "\n--lint strict：有以上问题不出页")
  for (const w of lw) process.stderr.write("show-me: 警告: " + w + "\n")
  const { root, sysDir, files, config, sources } = loadConfig({ cwd, env })
  const topic = content.topic
  const style = cliStyle ?? content.style ?? config.byType[content.type] ?? config.style
  const dir = rp ? dirname(rp) : out ? dirname(resolve(cwd, out)) : sources.outDir === "project" ? checkOutDir(root, config.outDir, topic, files.project) : resolve(root, config.outDir.replaceAll("{topic}", topic))
  // --replace：原地覆盖，版本号沿用被覆盖页面（取页内 meta.version，取不到按文件名 -vN），不升版本
  const keptV = rp ? replacedVersion(rp) : undefined
  const prevN = keptV !== undefined ? keptV - 1 : Math.max(0, ...versions(dir, topic))
  const version = prevN + 1
  const file = rp ?? (out ? resolve(cwd, out) : join(dir, topic + "-v" + version + ".html"))
  const prev = prevN && existsSync(join(dir, topic + "-v" + prevN + ".html")) ? topic + "-v" + prevN + ".html" : undefined

  const hid = config.watermark.hidden, vis = config.watermark.visible
  const date = ymd(now), generated = date + " " + pad(now.getHours()) + ":" + pad(now.getMinutes())
  // 多位作者统一成数组，名字用「、」连接；隐水印载荷 author 仍是字符串，旧页面 decode 不受影响
  const cfgAuthor = config.author
  const authors: Author[] = Array.isArray(cfgAuthor) ? cfgAuthor : [cfgAuthor]
  const names = authors.map(a => a.name).join("、")
  // 内容 meta.author 覆盖时页头不显示配置作者，也就不取头像
  const avatars: (string | undefined)[] = content.meta?.author != null ? [] : await resolveAvatars(authors, { env, root, sysDir, files, sources })
  const payloadObj = { id: randomUUID(), author: names, version, time: now.toISOString() }
  const payload = JSON.stringify(payloadObj)
  const zw = hid.zeroWidth ? zwEncode(payload) : ""
  const baseDir = dirname(cf)
  // 先按内容文件所在目录找，找不到再按项目（git 仓库）根目录找；只读项目内的文件
  const locate = (src: string, base: string, at: string): string => {
    let p = resolve(base, src)
    if (!existsSync(p)) { const alt = resolve(root, src); if (existsSync(alt)) p = alt; else throw new UserError(at + ": 文件不存在：" + p + "（也不在项目根 " + alt + "）") }
    if (!inside(root, real(p))) throw new UserError(at + ": 路径必须在项目根 " + root + " 内，实际 " + real(p))
    return p
  }
  const references = [...content.references]
  // at：报错位置；base：相对路径的起点（嵌入的 Markdown 里按那份文件所在目录算）
  const ready = (b: Block, at: string, base: string): Block => {
    if (b.type === "paragraph" && zw) return { ...b, text: withZw(b.text, zw) }
    if (b.type === "math") return mathBlock(b, at)
    if (b.type === "embed") {
      const file = b.src ? locate(b.src as string, base, at + ".src") : undefined, from = file ?? at
      let inner
      try { inner = parseMarkdown(file ? readFileSync(file, "utf8") : b.markdown as string, from, true) }
      catch (e) { if (e instanceof MarkdownError) throw new UserError(e.errors.join("\n")); throw e }
      for (const w of inner.warnings) process.stderr.write("show-me: 警告: " + w + "\n")
      if (!inner.content.blocks.length) throw new UserError(from + ": 嵌入的 Markdown 没有内容")
      validateContent({ topic: "embed", type: "explain", title: "embed", summary: { point: "", text: "" }, blocks: inner.content.blocks, references: [] }, from)
      for (const r of inner.content.references) if (!references.some(x => x.text === r.text && x.source === r.source)) references.push(r)
      const { src: _s, markdown: _m, ...rest } = b
      return { ...rest, ...(file ? { filename: basename(file) } : {}), blocks: inner.content.blocks.map((x, i) =>
        // 远程图片离线打不开，换成文字链接
        x.type === "image" && /^https?:/i.test(x.src as string) ? { type: "paragraph", text: "[" + x.caption + "](" + x.src + ")" } : ready(x, from + ": blocks[" + i + "]", file ? dirname(file) : base)) }
    }
    if (b.type === "code" && typeof b.src === "string") {
      const all = readFileSync(locate(b.src, base, at + ".src"), "utf8").replace(/\n$/, "").split("\n")
      const [a, z] = typeof b.lines === "string" ? b.lines.split("-").map(Number) : [1, all.length]
      const end = z ?? a!
      if (a! < 1 || end < a! || end > all.length) throw new UserError(at + ".lines: 超出范围，文件共 " + all.length + " 行，实际 " + JSON.stringify(b.lines))
      const { src: _s, lines: _l, ...rest } = b
      return { ...rest, filename: (b.filename as string | undefined) ?? b.src + (b.lines ? ":" + b.lines : ""), code: all.slice(a! - 1, end).join("\n"), ...(b.mark ? { mark: markLines(b.mark as string, a!, end - a! + 1, at) } : {}) }
    }
    if (b.type === "code" && b.mark) return { ...b, mark: markLines(b.mark as string, 1, (b.code as string).split("\n").length, at) }
    if (b.type === "image") {
      const src = b.src as string
      if (/^data:/i.test(src)) return b
      if (/^[a-z][a-z0-9+.-]*:/i.test(src)) throw new UserError(at + ".src: 页面须离线，只接受本地文件路径或 data: URI，实际 " + src)
      return { ...b, src: inlineImage(resolve(base, src), hid.images ? payload : "", at + ".src") }
    }
    return b
  }
  const blocks = content.blocks.map((b, i) => ready(b, cf + ": blocks[" + i + "]", baseDir))
  const page = {
    ...content,
    audience: cliAudience ?? content.audience ?? "general",
    subtitle: content.subtitle ?? "",
    summary: { ...content.summary, points: content.summary.points ?? [], text: zw ? withZw(content.summary.text, zw) : content.summary.text },
    blocks,
    references,
    math: {} as Record<string, string>,
    meta: {
      ...content.meta,
      author: content.meta?.author != null ? [content.meta.author].flat().join("、") : names,
      ...(typeof content.meta?.commit === "string" && content.meta.commit ? { commit: commitLabel(content.meta.commit, root) } : {}),
      date: content.meta?.date ?? date,
      generated, version, kind: content.type,
      byline: content.meta?.author != null ? undefined : authors.map(({ name, url }, i) => ({ name, url, ...(avatars[i] ? { avatar: avatars[i] } : {}) })),
      logo: config.logo ? inlineImage(config.logo, hid.images ? payload : "", "logo") : undefined,
    },
    watermark: vis.enabled ? vis.text.replaceAll("{author}", names).replaceAll("{date}", date) : null,
    showme: {
      version: skillVersion(), style, prev, watermarkOpacity: vis.opacity,
      payload: hid.pattern || hid.images ? payload : undefined, pattern: hid.pattern, images: hid.images,
    },
  }
  if (!page.changes?.length || version < 2) delete page.changes
  page.math = inlineMath(page, cf)

  const tplFile = template(style)
  const tpl = readFileSync(tplFile, "utf8")
  if (tpl.split(MARKER).length !== 2) throw new Error("渲染器模板缺少唯一注入标记：" + tplFile)
  // 用到的第三方库内联为 <script>（在 page-data 前，React 挂载时能找到）；缺失只提示、该块降级，页面照常生成
  const libDirHere = libDir(env), missing = missingLibs(page.blocks, style, env)
  const libBytes: Record<string, number> = {}
  for (const name of missing) process.stderr.write("show-me: 提示: " + name + " 未安装（缺 " + join(libDirHere, LIB_FILES[name]) + "），相关块降级显示、页面照常生成；安装：pnpm / yarn / npm --cwd " + SKILL_DIR + "/renderer install\n")
  const libTags = libsFor(page.blocks, style).filter(name => !missing.includes(name)).map(name => {
    const code = readFileSync(join(libDirHere, LIB_FILES[name]), "utf8")
    if (!SYNC_LIBS.includes(name)) {
      const packed = gzipSync(code).toString("base64")
      libBytes[name] = packed.length
      return '<script type="text/plain" data-lib="' + name + '">' + packed + "</script>"
    }
    if (code.includes("</script")) throw new Error(name + " 的 dist 含 </script>，无法安全内联：" + LIB_FILES[name])
    libBytes[name] = Buffer.byteLength(code)
    return "<script>" + code + "</script>"
  }).join("")
  const json = JSON.stringify(page).replace(/</g, "\\u003c")
  // 完整内容 JSON 原样内嵌为隐藏节点，供工具栏「复制源数据」复制（show-me 输入是内容 JSON，不是 Markdown 源稿）
  const sourceJson = JSON.stringify(content).replace(/</g, "\\u003c")
  const head = "<title>" + esc(content.title) + "</title>" + (hid.meta
    ? Object.entries(payloadObj).map(([k, v]) => '<meta name="show-me:' + k + '" content="' + esc(v) + '">').join("") + "<!-- show-me:" + b64(payload) + " -->"
    : "")
  // 明暗写进 <html data-theme>：首帧即按配置配色，不等脚本
  const html = tpl.replace(/<html\b[^>]*>/i, t => t.replace(/ data-theme="[^"]*"/, "").replace(/>$/, ' data-theme="' + config.theme + '">'))
    .replace(/<title>[^<]*<\/title>/, () => head).replace(MARKER, () => libTags + '<script type="application/json" id="page-data">' + json + "</script>"
    + '<script type="application/json" id="source-data">' + sourceJson + "</script>")
  const bytes = Buffer.byteLength(html)
  // 上限只约束内容本身：内联的第三方库体积不计入（Object.values(libBytes) 已含全部内联库）
  const libTotal = Object.values(libBytes).reduce((a, b) => a + b, 0)
  if (bytes - libTotal > MAX_BYTES) throw new UserError("产物 " + (bytes - libTotal) + " 字节（不含内联库），超过上限 " + MAX_BYTES + "（1.5MB）；压缩或移除内容中的图片后重试")
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, html)
  if (!noOpen && config.open) openFile(file)
  return { path: file, style, version }
}

function openFile(file: string): void {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? null : "xdg-open"
  if (!cmd) return
  const p = spawn(cmd, [file], { detached: true, stdio: "ignore" })
  p.on("error", () => {})
  p.unref()
}

// ---------- config 子命令 ----------
// 点路径 → 该键的 schema；未知键报错并列出可用键
export function schemaAt(key: string): { schema: Schema; parts: string[] } {
  let sc: Schema = SCHEMA
  const parts = String(key ?? "").split(".")
  if (!key || parts.some(p => !p)) throw new UserError("config: 缺少键名或键名为空段：" + JSON.stringify(key))
  parts.forEach((p, i) => {
    const at = parts.slice(0, i + 1).join(".")
    if (sc.t === "authors") sc = sc.item
    if (sc.t === "object") {
      if (!(p in sc.keys)) throw new UserError(at + ": 未知键（可用：" + Object.keys(sc.keys).join(", ") + "）")
      sc = sc.keys[p]
    } else if (sc.t === "map") {
      if (!sc.keyOf.includes(p)) throw new UserError(at + ": 未知键（可用：" + sc.keyOf.join(", ") + "）")
      sc = sc.value
    } else throw new UserError(at + ": 未知键（" + parts.slice(0, i).join(".") + " 不是对象）")
  })
  return { schema: sc, parts }
}

// 按键的类型解析命令行值：null 表示沿用下一层；布尔、数字、对象按字面解析，其余按字符串
export function parseValue(raw: string, schema: Schema, key: string): J {
  if (raw === "null") return null
  const fail = (): never => { throw new UserError(key + ": 期望 " + want(schema) + "，实际 " + JSON.stringify(raw)) }
  if (schema.t === "boolean") return raw === "true" ? true : raw === "false" ? false : fail()
  if (schema.t === "number") { const n = Number(raw); return raw.trim() !== "" && Number.isFinite(n) ? n : fail() }
  if (schema.t === "object" || schema.t === "map" || schema.t === "authors") { try { return JSON.parse(raw) as J } catch { return fail() } }
  return raw
}

// author 为数组（多位作者）时点路径 author.name / author.url 无确定目标：报错，要求整体读写 author
function noAuthorPath(parts: string[], v: J, where: string): void {
  if (parts[0] === "author" && parts.length > 1 && Array.isArray(v)) throw new UserError(where + parts.join(".") + ": author 当前是数组（多位作者），不支持点路径；用 config get / set / unset author 整体读写，例如 config set author '[{\"name\":\"甲\"},{\"name\":\"乙\"}]'")
}
const getIn = (o: J, parts: string[]): J => parts.reduce((v: J, p: string) => (isObj(v) ? v[p] : undefined), o)
function setIn(o: Record<string, J>, parts: string[], v: J): void {
  let cur = o
  for (const p of parts.slice(0, -1)) { const next = isObj(cur[p]) ? cur[p] : {}; cur[p] = next; cur = next }
  cur[parts.at(-1)!] = v
}
// 删除叶子后自下而上清掉变空的对象
function unsetIn(o: Record<string, J>, parts: string[]): boolean {
  const chain: Record<string, J>[] = [o]
  for (const p of parts.slice(0, -1)) { const n = chain.at(-1)![p]; if (!isObj(n)) return false; chain.push(n) }
  const last = chain.at(-1)!
  if (!(parts.at(-1)! in last)) return false
  delete last[parts.at(-1)!]
  for (let i = chain.length - 1; i > 0; i--) if (!Object.keys(chain[i]).length) delete chain[i - 1]![parts[i - 1]!]
  return true
}

function atomicWrite(file: string, obj: J): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = file + "." + process.pid + ".tmp"
  writeFileSync(tmp, JSON.stringify(obj, null, 2) + "\n")
  renameSync(tmp, file)
}

export function configSet(key: string, raw: string, { project = false, cwd = process.cwd(), env = process.env }: { project?: boolean } & LoadOpts = {}) {
  const { schema, parts } = schemaAt(key)
  if (raw === undefined) throw new UserError("config set: 缺少值")
  const value = parseValue(raw, schema, key)
  const { root, sysDir, files } = configFiles({ cwd, env })
  const file = project ? files.project : files.system
  const obj = existsSync(file) ? readConfigFile(file) : {}
  if (!isObj(obj)) throw new UserError(file + ": <根>: 期望 object")
  noAuthorPath(parts, obj.author, file + ": ")
  setIn(obj, parts, value)
  const errors = validate(obj, SCHEMA, "", file, [])
  if (errors.length) throw new UserError(errors.join("\n"))
  // 写入前按 loadConfig 的同一规则检查路径
  if (key === "logo" && value !== null) {
    const p = resolve(project ? root : sysDir, value as string)
    if (!existsSync(p)) throw new UserError(file + ": logo: 文件不存在：" + p)
    if (project && !inside(root, real(p))) throw new UserError(file + ": logo: 路径必须在项目根 " + root + " 内，实际 " + real(p))
    if (![".png", ".svg"].includes(extname(p).toLowerCase())) throw new UserError(file + ": logo: 只支持 .png / .svg，实际 " + p)
  }
  if (key === "outDir" && value !== null && project) checkOutDir(root, value as string, "_", file)
  atomicWrite(file, obj)
  return { action: "set", layer: project ? "project" : "system", file, key, value }
}

export function configUnset(key: string, { project = false, cwd = process.cwd(), env = process.env }: { project?: boolean } & LoadOpts = {}) {
  const { parts } = schemaAt(key)
  const { files } = configFiles({ cwd, env })
  const file = project ? files.project : files.system
  if (!existsSync(file)) return { action: "unset", layer: project ? "project" : "system", file, key, removed: false }
  const obj = readJson(file)
  if (isObj(obj)) noAuthorPath(parts, obj.author, file + ": ")
  const removed = isObj(obj) && unsetIn(obj, parts)
  if (removed) atomicWrite(file, obj)
  return { action: "unset", layer: project ? "project" : "system", file, key, removed }
}

export function configShow(opts: LoadOpts = {}) {
  const { root, files, config, sources } = loadConfig(opts)
  return { root, files: { system: { path: files.system, exists: existsSync(files.system) }, project: { path: files.project, exists: existsSync(files.project) } }, config, sources }
}

export function configGet(key: string, opts: LoadOpts = {}) {
  const { parts } = schemaAt(key)
  const { config, sources } = loadConfig(opts)
  noAuthorPath(parts, config.author, "")
  const sub = Object.fromEntries(Object.entries(sources).filter(([k]) => k === key || k.startsWith(key + ".")))
  return { key, value: getIn(config, parts) ?? null, source: key in sources ? sources[key] : sub }
}

// config list 的人读格式：每行 = 键 = 生效值 [来源] 可选值；可选值从 SCHEMA 生成，不另维护枚举
const SOURCE_CN: Record<string, string> = { project: "项目", system: "全局", default: "默认" }
const STR_NOTE: Record<string, string> = {
  outDir: "路径模板，可含 {topic}",
  logo: "null 或 .png / .svg 路径",
  "watermark.visible.text": "文本模板，可含 {author} {date}",
}
const choices = (path: string, sc: Schema): string => {
  if (sc.t === "enum") return sc.of.join(" | ")
  if (sc.t === "boolean") return "true | false"
  if (sc.t === "number") return `数值 ${sc.min}–${sc.max}`
  if (sc.t === "url") return "http(s) URL"
  return STR_NOTE[path] ?? "字符串"
}
function collectLeaves(sc: Schema, path: string, out: { path: string; sc: Schema }[]): void {
  if (sc.t === "object") for (const [k, sub] of Object.entries(sc.keys)) collectLeaves(sub, path ? path + "." + k : k, out)
  else if (sc.t === "map") for (const k of sc.keyOf) collectLeaves(sc.value, path + "." + k, out)
  else out.push({ path, sc })
}
export function configList(opts: LoadOpts = {}) {
  const { files, config, sources } = loadConfig(opts)
  const cn = (n: string): string => SOURCE_CN[n] ?? n
  const ex = (p: string): string => p + (existsSync(p) ? "（存在）" : "（不存在）")
  const lines = [
    "来源优先级：项目 < 全局 < 默认（上层覆盖下层；写 null 回退下一层）",
    `项目配置：${ex(files.project)}　全局配置：${ex(files.system)}`,
    "",
  ]
  const leaves: { path: string; sc: Schema }[] = []
  collectLeaves(SCHEMA, "", leaves)
  for (const { path, sc } of leaves) {
    if (sc.t === "authors") {
      lines.push(`author = ${JSON.stringify(config.author)}  [${cn(sources.author ?? sources["author.name"] ?? "default")}]  可选: 单对象或非空数组 [{name, url?, avatar?}]，name 必填；数组与对象不逐键合并`)
      continue
    }
    const v = getIn(config as J, path.split("."))
    const src = sources[path] ?? "default"
    const shown = v === undefined ? "未设置" : typeof v === "string" ? v : JSON.stringify(v)
    lines.push(`${path} = ${shown}  [${v === undefined ? "默认" : cn(src)}]  可选: ${choices(path, sc)}`)
  }
  return lines.join("\n")
}

// ---------- 入口 ----------
const USAGE = "用法：\n  show-me render <content.json> [--out <file> | --replace <file> [--patch '节标题']] [--no-open] [--style tiles|paper|reader|sketch|terminal] [--audience <受众>] [--no-brief] [--lint off|warn|strict]\n  show-me decode <file | ->\n  show-me config [show | list | get <key> | set <key> <value> | unset <key>] [--project]"

export function main(argv: string[]): string | Promise<string> {
  const [cmd, ...rest] = argv
  if (cmd === "render") {
    const opts: { noOpen?: boolean; out?: string; replace?: string; patch?: string; style?: string; audience?: string; brief?: boolean; lint?: string } = {}
    const pos: string[] = []
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i]!
      if (a === "--no-open") opts.noOpen = true
      else if (a === "--brief") opts.brief = true
      else if (a === "--no-brief") opts.brief = false
      else if (["--out", "--replace", "--patch", "--style", "--audience", "--lint"].includes(a)) {
        if (rest[i + 1] === undefined) throw new UserError(a + " 缺少参数")
        opts[a.slice(2) as "out" | "replace" | "patch" | "style" | "audience" | "lint"] = rest[++i]
      }
      else if (a.startsWith("--")) throw new UserError("未知参数 " + a + "\n" + USAGE)
      else pos.push(a)
    }
    if (pos.length !== 1) throw new UserError(USAGE)
    return render(pos[0]!, opts).then(r => JSON.stringify(r))
  }
  if (cmd === "decode") {
    if (rest.length !== 1) throw new UserError(USAGE)
    const r = decode(rest[0] === "-" ? readFileSync(0) : readFileSync(rest[0]!))
    if (!r) throw new UserError("未找到 show-me 水印载荷")
    return JSON.stringify(r)
  }
  if (cmd === "config") {
    const project = rest.includes("--project")
    const args = rest.filter(a => a !== "--project")
    const bad = args.find(a => a.startsWith("--"))
    if (bad) throw new UserError("未知参数 " + bad + "\n" + USAGE)
    const [sub = "show", key, value] = args
    const need = (n: number): void => { if (args.length !== n) throw new UserError(USAGE) }
    if (sub === "show") { need(args.length ? 1 : 0); if (project) throw new UserError("config show 不接受 --project（总是展示两层合并结果）"); return JSON.stringify(configShow(), null, 2) }
    if (sub === "list") { need(args.length ? 1 : 0); if (project) throw new UserError("config list 不接受 --project（总是展示两层合并结果）"); return configList() }
    if (sub === "get") { need(2); return JSON.stringify(configGet(key!)) }
    if (sub === "set") { need(3); return JSON.stringify(configSet(key!, value!, { project })) }
    if (sub === "unset") { need(2); return JSON.stringify(configUnset(key!, { project })) }
    throw new UserError("未知 config 子命令 " + sub + "\n" + USAGE)
  }
  throw new UserError(USAGE)
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  Promise.resolve().then(() => main(process.argv.slice(2))).then(out => process.stdout.write(out + "\n"), e => {
    process.stderr.write("show-me: " + (e instanceof UserError ? e.message : e instanceof Error ? e.stack : String(e)) + "\n")
    process.exitCode = e instanceof UserError ? 2 : 1
  })
}
