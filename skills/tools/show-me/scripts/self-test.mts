// show-me 自测：node skills/tools/show-me/scripts/self-test.mjs
// 只写 os.tmpdir() 下的临时目录，结束删除；系统级配置经 SHOW_ME_HOME 重定向；不打开浏览器
import { test, after } from "node:test"
import assert from "node:assert/strict"
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, realpathSync, statSync } from "node:fs"
import { tmpdir, homedir } from "node:os"
import { dirname, join } from "node:path"
import { execFile, spawnSync } from "node:child_process"
import { createServer } from "node:http"
import { deflateSync, gunzipSync, crc32 } from "node:zlib"
import { fileURLToPath } from "node:url"
import { createHash } from "node:crypto"
import * as sm from "./show-me.mjs"
import { sanitizeHtml } from "./sanitize-html.mjs"
import { type Author } from "./show-me.mjs"

// 自测工具链的共享形态：sandbox 句柄与「任意 JSON 值」补丁
type Sandbox = { base: string; root: string; home: string; icons: string; libs: string; env: NodeJS.ProcessEnv }
type JPatch = Record<string, unknown>

const CLI = join(dirname(fileURLToPath(import.meta.url)), "show-me.mjs")
const TMP = realpathSync(mkdtempSync(join(tmpdir(), "show-me-test-")))
// 真实 renderer 基线（libDir 语义，LIB_FILES 相对路径的根）：跑完自测核对 node_modules 没被动过（自测全走 SHOW_ME_LIB_DIR 夹具）
const NM_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "renderer")
const DAGRE_DIST = join(NM_DIR, "dist", "lib-dagre.js")
const NM_GUARD = join(NM_DIR, "node_modules")
const NM_MTIME = existsSync(NM_GUARD) ? statSync(NM_GUARD).mtimeMs : null
after(() => rmSync(TMP, { recursive: true, force: true }))

let n = 0
// 每个用例一套独立的项目根与系统级目录
function sandbox({ system, project, libless }: { system?: JPatch; project?: JPatch; libless?: boolean } = {}): Sandbox {
  const base = join(TMP, "case" + ++n), root = join(base, "proj"), home = join(base, "home")
  mkdirSync(join(root, ".claude", ".show-me"), { recursive: true })
  mkdirSync(home, { recursive: true })
  writeFileSync(join(home, "config.json"), JSON.stringify({ open: false, ...system }))
  if (project) writeFileSync(join(root, ".claude", ".show-me", "config.json"), JSON.stringify(project))
  // 头像缓存重定向到用例目录并预置 github 图标（默认作者按域名配它）：自测不联网、不写真实 os.tmpdir()/show-me/icon
  const icons = join(base, "icons")
  mkdirSync(icons, { recursive: true })
  writeFileSync(join(icons, "github.svg"), GH_SVG)
  // 第三方库夹具：SHOW_ME_LIB_DIR 指向夹具（stub 库，目录布局同 LIB_FILES 相对路径），自测不依赖真实 renderer/
  const libs = join(base, "libs")
  mkdirSync(join(libs, "node_modules", "diff", "dist"), { recursive: true })
  if (!libless) {
    writeFileSync(join(libs, "node_modules", "diff", "dist", "diff.min.js"), DIFF_STUB)
    mkdirSync(join(libs, "dist"), { recursive: true })
    writeFileSync(join(libs, "dist", "lib-echarts.js"), ECHARTS_STUB)
    // flow 布局库用真实 dagre 包（stub 无法验布局）；缺 dist 时 flow 降级为边列表，flow 布局用例自行 skip
    if (existsSync(DAGRE_DIST)) copyFileSync(DAGRE_DIST, join(libs, "dist", "lib-dagre.js"))
    mkdirSync(join(libs, "node_modules", "svg2roughjs", "dist"), { recursive: true })
    writeFileSync(join(libs, "node_modules", "svg2roughjs", "dist", "svg2roughjs.umd.min.js"), S2R_STUB)
    mkdirSync(join(libs, "node_modules", "mermaid", "dist"), { recursive: true })
    writeFileSync(join(libs, "node_modules", "mermaid", "dist", "mermaid.min.js"), MERMAID_STUB)
  }
  return { base, root, home, icons, libs, env: { ...process.env, SHOW_ME_HOME: home, SHOW_ME_ICON_DIR: icons, SHOW_ME_LIB_DIR: libs } }
}
const GH_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><title>gh-stub</title><circle cx="12" cy="12" r="10"/></svg>'
// diff 库 stub：UMD 装到 window.Diff；parsePatch 按行解析 hunk，diffLines 不同则整段删+整段加（自测只验内联与接线，不验 jsdiff 语义）
const DIFF_STUB = `this.Diff = { /*DiffStubMarker*/
  parsePatch(s) {
    const files = []; let cur = null
    for (const line of s.replace(/\\n$/, "").split("\\n")) {
      const m = /^@@ -(\\d+)(?:,(\\d+))? \\+(\\d+)(?:,(\\d+))? @@/.exec(line)
      if (m) { cur = { hunks: [{ oldStart: +m[1], oldLines: +(m[2] ?? 1), newStart: +m[3], newLines: +(m[4] ?? 1), lines: [] }] }; files.push(cur) }
      else if (cur) cur.hunks[0].lines.push(line)
    }
    return files
  },
  diffLines(a, b) { return a === b ? [{ value: a }] : [{ value: a, removed: true }, { value: b, added: true }] },
}`
// echarts 库 stub：init 往容器塞一个 <svg> 并返回空实现（自测只验内联与接线，不验 ECharts 语义）
const ECHARTS_STUB = `this.echarts = { /*EchartsStubMarker*/ init(el) { el.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "svg")); return { setOption() {}, dispose() {}, getDom() { return el } } } }`
// svg2roughjs 库 stub：render 往目标容器打 data-rough 标记
const S2R_STUB = `this.svg2roughjs = { /*S2rStubMarker*/ OutputType: { SVG: 0, CANVAS: 1 }, Svg2Roughjs: function (target) { this.svg = null; this.backgroundColor = null; this.roughConfig = {}; this.target = target; this.sketch = () => { this.target.setAttribute("data-rough", "on"); return Promise.resolve() } } }`
// mermaid 库 stub：initialize 把 look 记到 <body data-mmd-look>；run 打 data-mermaid-run 标记并按图源造最小 DOM
//（.edgeLabel 取 |"…"| 边标注、有 classDef smFail 时造 .smFail 节点）——自测只验内联与接线，不验 mermaid 渲染语义
const MERMAID_STUB = `this.mermaid = { /*MermaidStubMarker*/ initialize(o) { document.body.setAttribute("data-mmd-look", (o && o.look) || ""); document.body.setAttribute("data-mmd-line", o.themeVariables.lineColor); document.body.setAttribute("data-mmd-card", o.themeVariables.primaryColor) }, run(o) { for (const el of (o && o.nodes) || []) { el.setAttribute("data-mermaid-run", "on"); const src = el.textContent || ""; const labels = [...src.matchAll(/\\|"([^"]*)"\\|/g)].map(m => m[1]); el.innerHTML = "<svg viewBox=\\"0 0 10 10\\">" + labels.map(t => "<g class=\\"edgeLabel\\"><text>" + t + "</text></g>").join("") + (src.includes("smFail") ? "<g class=\\"smFail\\"><rect/></g>" : "") + "</svg>" } return Promise.resolve() } }`
const run = (sb: Sandbox, args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd: sb.root, env: sb.env, encoding: "utf8" })

const CONTENT = {
  topic: "demo", type: "explain", title: "示例页", subtitle: "自测",
  summary: { point: "一句话结论", text: "摘要段落，用于检验零宽字符写入。", points: ["要点一"] },
  blocks: [
    { type: "heading", text: "第一节" },
    { type: "paragraph", text: "正文段落一。" },
    { type: "flow", caption: "流程", nodes: [{ id: "a", label: "甲", detail: "a" }, { id: "b", label: "乙", detail: "b" }] },
    { type: "table", caption: "表", columns: ["键", "值"], rows: [["k", "v"]] },
    { type: "chart", caption: "图", unit: "ms", series: [{ key: "p50", label: "P50" }], data: [{ stage: "x", p50: 1 }] },
    { type: "code", caption: "代码", lang: "bash", filename: "a.sh", code: "echo hi" },
    { type: "steps", items: [{ title: "一", detail: "做事" }] },
  ],
  references: [{ text: "规格", source: "spec-v2.md" }],
}
function writeContent(sb: { root: string }, patch: object = {}) {
  const f = join(sb.root, "content.json")
  writeFileSync(f, JSON.stringify({ ...CONTENT, ...patch }))
  return f
}
const pageData = (html: string): any => JSON.parse(/<script type="application\/json" id="page-data">([\s\S]*?)<\/script>/.exec(html)![1])

test("各风格产物包含表格单元格框线", () => {
  for (const style of sm.STYLES) {
    const html = readFileSync(sm.template(style), "utf8")
    const rule = new RegExp(`\\[data-style=["']?${style}["']?\\](?:,\\s*\\[data-style=["']?\\w+["']?\\])?\\)?\\s+table\\[data-cards\\]\\s*:is\\(th,\\s*td\\)\\s*\\{[^}]*border:\\s*1px\\s+(solid|dashed)`)
    assert.match(html, rule, `${style} 单元格框线`)
  }
})

test("配置：项目级 > 系统级 > 默认，对象逐键合并，数组/字符串整体替换", () => {
  const sb = sandbox({
    system: { style: "terminal", author: { name: "落心", url: "https://example.com/u" }, watermark: { visible: { text: "系统 · {date}" } } },
    project: { watermark: { visible: { text: "内部资料 · {date}" } }, byType: { explain: "sketch" } },
  })
  const { config, sources } = sm.loadConfig({ cwd: sb.root, env: sb.env })
  assert.equal(config.style, "terminal"); assert.equal(sources.style, "system")
  assert.equal((config.author as Author).name, "落心"); assert.equal(sources["author.name"], "system")
  assert.equal(config.watermark.visible.text, "内部资料 · {date}"); assert.equal(sources["watermark.visible.text"], "project")
  assert.equal(config.watermark.visible.opacity, 0.06); assert.equal(sources["watermark.visible.opacity"], "default")
  assert.equal(config.byType.explain, "sketch"); assert.equal(sources["byType.explain"], "project")
  assert.equal(config.open, false)
})

test("风格决定顺序：--style > 内容 style > byType[type] > style > tiles", () => {
  const sb = sandbox({ system: { style: "terminal" }, project: { byType: { explain: "sketch" } } })
  const f = writeContent(sb)
  const r1 = JSON.parse(run(sb, ["render", f, "--no-open"]).stdout); assert.equal(r1.style, "sketch")
  writeContent(sb, { type: "report" })
  assert.equal(JSON.parse(run(sb, ["render", f, "--no-open"]).stdout).style, "terminal")
  writeContent(sb, { style: "paper" })
  assert.equal(JSON.parse(run(sb, ["render", f, "--no-open"]).stdout).style, "paper")
  assert.equal(JSON.parse(run(sb, ["render", f, "--no-open", "--style", "terminal"]).stdout).style, "terminal")
  const bare = sandbox()
  assert.equal(JSON.parse(run(bare, ["render", writeContent(bare), "--no-open"]).stdout).style, "tiles")
})

test("无任何配置：内置默认风格为拼图风 tiles，render 输出与 config get style 一致", () => {
  const sb = sandbox()
  rmSync(join(sb.home, "config.json")); rmSync(join(sb.root, ".claude"), { recursive: true, force: true })
  assert.equal(sm.DEFAULTS.style, "tiles")
  assert.equal(sm.DEFAULTS.open, false)
  const g = run(sb, ["config", "get", "style"]); assert.equal(g.status, 0, g.stderr)
  assert.deepEqual(JSON.parse(g.stdout), { key: "style", value: "tiles", source: "default" })
  const rr = run(sb, ["render", writeContent(sb), "--no-open", "--out", join(sb.root, "bare.html")]); assert.equal(rr.status, 0, rr.stderr)
  const r = JSON.parse(rr.stdout)
  assert.equal(r.style, "tiles")
  assert.equal(pageData(readFileSync(r.path, "utf8")).showme.style, "tiles")
})

test("null 表示用下一层的值", () => {
  const sb = sandbox({ system: { style: "terminal", author: { name: "系统署名" } }, project: { style: null, author: { name: null } } })
  const { config, sources } = sm.loadConfig({ cwd: sb.root, env: sb.env })
  assert.equal(config.style, "terminal"); assert.equal(sources.style, "system")
  assert.equal((config.author as Author).name, "系统署名")
})

test("未知键、类型不符：报错含文件路径、键名、期望类型，退出码非 0", () => {
  const sb = sandbox({ project: { colour: "red", open: "yes", watermark: { visible: { opacity: 2 } }, byType: { blog: "paper" } } })
  const r = run(sb, ["render", writeContent(sb), "--no-open"])
  assert.equal(r.status, 2)
  const pf = join(sb.root, ".claude", ".show-me", "config.json")
  assert.match(r.stderr, new RegExp(pf.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&") + ": colour: 未知键"))
  assert.match(r.stderr, /: open: 期望 boolean，实际 string/)
  assert.match(r.stderr, /: watermark\.visible\.opacity: 期望 number 0–1/)
  assert.match(r.stderr, /: byType\.blog: 未知键/)
  const s2 = sandbox({ system: { style: "neon" } })
  const r2 = run(s2, ["config"])
  assert.equal(r2.status, 2); assert.match(r2.stderr, /config\.json: style: 期望 tiles \| paper \| reader \| sketch \| terminal，实际 string "neon"/)
})

test("项目级路径越界拒绝：logo 在项目根外、outDir 指向项目根外", () => {
  const sb = sandbox({ project: { logo: "../outside.png" } })
  writeFileSync(join(sb.base, "outside.png"), "x")
  const r = run(sb, ["render", writeContent(sb), "--no-open"])
  assert.equal(r.status, 2); assert.match(r.stderr, /logo: 路径必须在项目根/)
  const s2 = sandbox({ project: { logo: "missing.png" } })
  assert.match(run(s2, ["config"]).stderr, /logo: 文件不存在/)
  const s3 = sandbox({ project: { outDir: "../../out/{topic}" } })
  const r3 = run(s3, ["render", writeContent(s3), "--no-open"])
  assert.equal(r3.status, 2); assert.match(r3.stderr, /outDir: 不得指向项目根/)
})

test("版本递增：同目录已有 v1..vN 写 vN+1，v≥2 带上一版文件名与变更块", () => {
  const sb = sandbox()
  const f = writeContent(sb, { changes: ["改了一处"] })
  const r1 = JSON.parse(run(sb, ["render", f, "--no-open"]).stdout)
  assert.equal(r1.version, 1); assert.equal(r1.path, join(sb.root, ".scratch", "demo", "reports", "demo-v1.html"))
  const p1 = pageData(readFileSync(r1.path, "utf8"))
  assert.equal(p1.showme.prev, undefined); assert.equal(p1.changes, undefined)
  const r2 = JSON.parse(run(sb, ["render", f, "--no-open"]).stdout)
  assert.equal(r2.version, 2); assert.match(r2.path, /demo-v2\.html$/)
  const p2 = pageData(readFileSync(r2.path, "utf8"))
  assert.equal(p2.showme.prev, "demo-v1.html"); assert.deepEqual(p2.changes, ["改了一处"]); assert.equal(p2.meta.version, 2)
})

test("页脚左段锁定：版本取 SKILL.md，仓库地址在模板内写死，配置无对应键", () => {
  const ver = /^version:\s*(\S+)/m.exec(readFileSync(join(dirname(CLI), "..", "SKILL.md"), "utf8"))![1]
  const sb = sandbox()
  const r = JSON.parse(run(sb, ["render", writeContent(sb), "--no-open"]).stdout)
  const html = readFileSync(r.path, "utf8")
  assert.equal(pageData(html).showme.version, ver)
  const tpl = readFileSync(sm.template("paper"), "utf8")
  assert.match(tpl, /name:\s*[`"']show-me[`"'],\s*repo:\s*[`"']github\.com\/lazygophers\/ccplugin[`"']/, "模板写死 skill 名与仓库地址")
  for (const k of ["footer", "skill", "repo"]) {
    const s = sandbox({ project: { [k]: "x" } })
    assert.match(run(s, ["config"]).stderr, new RegExp(k + ": 未知键"))
  }
})

test("零宽字符编码解码往返；产物在关闭 meta 时仍可从零宽字符解出", () => {
  const p = { id: "x-1", author: "落心", version: 3, time: "2026-11-28T00:00:00.000Z" }
  const zw = sm.zwEncode(JSON.stringify(p))
  assert.match(zw, /^[⁠​‌]+$/)
  assert.deepEqual(sm.zwDecode("前文" + zw + "后文"), p)
  const sb = sandbox({ system: { watermark: { hidden: { meta: false } } } })
  const r = JSON.parse(run(sb, ["render", writeContent(sb), "--no-open"]).stdout)
  const html = readFileSync(r.path, "utf8")
  assert.ok(!html.includes('name="show-me:id"'))
  const para = pageData(html).blocks.find((b: { type: string }) => b.type === "paragraph").text
  const d = sm.decode(Buffer.from(para)) as { via: string; payload: { version: number } }
  assert.equal(d.via, "zero-width"); assert.equal(d.payload.version, 1)
  const full = sandbox()
  const r2 = JSON.parse(run(full, ["render", writeContent(full), "--no-open"]).stdout)
  const dec = run(full, ["decode", r2.path])
  assert.equal(dec.status, 0)
  const out = JSON.parse(dec.stdout)
  assert.equal(out.via, "meta"); assert.equal(out.payload.author, "lazygophers/ccplugin"); assert.equal(out.payload.version, 1)
})

// 测试用 PNG 编码器：按行轮换五种滤波，覆盖解码器全部分支
function encodePng(w: number, h: number, rgba: Buffer, withAlpha: boolean) {
  const bpp = withAlpha ? 4 : 3, stride = w * bpp, raw = Buffer.alloc(h * (stride + 1))
  const px = Buffer.alloc(h * stride)
  for (let i = 0; i < w * h; i++) for (let k = 0; k < bpp; k++) px[i * bpp + k] = rgba[i * 4 + k]
  for (let y = 0; y < h; y++) {
    const f = y % 5, o = y * (stride + 1)
    raw[o] = f
    for (let i = 0; i < stride; i++) {
      const x = px[y * stride + i], a = i >= bpp ? px[y * stride + i - bpp] : 0, b = y ? px[(y - 1) * stride + i] : 0, c = y && i >= bpp ? px[(y - 1) * stride + i - bpp] : 0
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c)
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]
      raw[o + 1 + i] = (x - pred) & 255
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type, "latin1"), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0)
    return Buffer.concat([len, td, crc])
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = withAlpha ? 6 : 2
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))])
}

test("PNG 最低位编码解码往返（RGBA 含半透明像素、RGB）", () => {
  const p = { id: "png-1", author: "落心", version: 2, time: "2026-11-28T00:00:00.000Z" }
  for (const withAlpha of [true, false]) {
    const w = 40, h = 30, px = Buffer.alloc(w * h * 4)
    for (let i = 0; i < w * h; i++) { px[i * 4] = (i * 7) & 255; px[i * 4 + 1] = (i * 13) & 255; px[i * 4 + 2] = (i * 29) & 255; px[i * 4 + 3] = withAlpha && i % 9 === 0 ? 128 : 255 }
    assert.ok(sm.embedLsb(px, JSON.stringify(p)))
    const png = encodePng(w, h, px, withAlpha)
    const dec = sm.decodePng(png)
    assert.equal(dec.width, w); assert.equal(dec.height, h)
    assert.deepEqual(sm.decode(png), { via: "png-lsb", payload: p })
    const f = join(TMP, "lsb-" + withAlpha + ".png"); writeFileSync(f, png)
    const sb = sandbox()
    const r = run(sb, ["decode", f])
    assert.equal(r.status, 0); assert.deepEqual(JSON.parse(r.stdout).payload, p)
  }
  assert.equal(sm.embedLsb(Buffer.alloc(4 * 4, 255), "x".repeat(100)), false, "容量不足时返回 false")
})

const GRAPH = { type: "graph", caption: "分叉", nodes: [{ id: "a", label: "A" }, { id: "b", label: "B", detail: "分叉点" }, { id: "c", label: "C" }, { id: "x", label: "X" }],
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "b", to: "x", label: "分支" }] }

test("三种风格都能渲染；外部资源引用为 0；无 @font-face 与 data:font；体积 ≤500 KiB；图片与 logo 内联", () => {
  const sb = sandbox({ project: { logo: "logo.svg" } })
  writeFileSync(join(sb.root, "logo.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>')
  const px = Buffer.alloc(8 * 8 * 4, 200); writeFileSync(join(sb.root, "pic.png"), encodePng(8, 8, px, true))
  const f = writeContent(sb, { blocks: [...CONTENT.blocks, GRAPH, { type: "image", caption: "图片", src: "pic.png" }] })
  for (const style of sm.STYLES) {
    const r = run(sb, ["render", f, "--no-open", "--style", style])
    assert.equal(r.status, 0, r.stderr)
    const out = JSON.parse(r.stdout)
    assert.equal(out.style, style)
    const html = readFileSync(out.path, "utf8")
    const refs = html.match(/(?:\bsrc\s*=\s*["']?|<link\b[^>]*\bhref\s*=\s*["']?|url\(\s*["']?|@import\s+["']?)(?:https?:)?\/\//gi) ?? []
    assert.equal(refs.length, 0, "外部资源引用：" + refs.join(" "))
    assert.ok(!html.includes("@font-face"), "产物不得含 @font-face")
    assert.ok(!/data:font\//i.test(html), "产物不得含 data:font")
    // 内联的第三方库不计入体积上限（同 CLI 的 libBytes 口径）：flow 块页面带 dagre 包
    const inl = existsSync(DAGRE_DIST) && html.includes(readFileSync(DAGRE_DIST, "utf8")) ? statSync(DAGRE_DIST).size : 0
    assert.ok(statSync(out.path).size - inl <= 500 * 1024, "体积（不含内联库）" + (statSync(out.path).size - inl) + " 字节，超过 500 KiB")
    const page = pageData(html)
    assert.equal(page.showme.style, style)
    assert.match(page.meta.logo, /^data:image\/svg\+xml;base64,/)
    assert.ok(Buffer.from(page.meta.logo.split(",")[1], "base64").toString().includes("<metadata>show-me:"), "SVG 写入 metadata")
    assert.match(page.blocks.at(-1).src, /^data:image\/png;base64,/)
    assert.deepEqual(page.blocks.at(-2), GRAPH, "graph 块原样注入页面数据")
  }
  for (const style of sm.STYLES) {
    const tpl = readFileSync(sm.template(style), "utf8")
    assert.ok(!tpl.includes("recharts"), style + "：渲染器不含 recharts")
    // sketch 用自己的手绘 graph，不打包 figures.tsx::Graph
    if (style !== "sketch") assert.ok(tpl.includes("garrow-"), style + "：渲染器含 graph 绘制")
  }
  const bad = writeContent(sb, { blocks: [{ type: "image", caption: "远程", src: "https://example.com/a.png" }] })
  const r = run(sb, ["render", bad, "--no-open"])
  assert.equal(r.status, 2); assert.match(r.stderr, /页面须离线/)
})

// 长链 flow：8 个节点，取自 codemap 样例 fig.2
const LONG = { type: "flow", caption: "长链", nodes: [
  ["main(argv)", "parseArgs，log cli-start"], ["ensureDataRoot", "建 .ask-me/"], ["readInput + createAsk", "校验题集，写 questions.json / ask.json / index.json"],
  ["ensureServer", "复用或 spawn 后台 serve"], ["openBrowser(url)", "stderr 打印 URL 与 ask-me-id"], ["waitForSubmission", "每 250ms readAsk"],
  ["submittedAskResult", "读 questions + answers，写 stdout"], ["completeAsk + stopIdleServer", "删目录、停服务、清数据根"],
].map(([label, detail], i) => ({ id: "s" + i, label, detail })) }
const CHROME: string = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
// 页内探针：每 250ms 把 mermaid 图 svg 内文字的最小显示字号（font-size × svg 实际宽 / viewBox 宽）写进 body 属性
const PROBE = '<script>setInterval(()=>{const o=[];document.querySelectorAll(\'[data-flow] svg\').forEach(s=>{const vb=s.viewBox.baseVal,k=s.getBoundingClientRect().width/vb.width;let m=1e9;s.querySelectorAll("text,span").forEach(t=>{if(t.textContent.trim())m=Math.min(m,parseFloat(getComputedStyle(t).fontSize)*k)});if(m<1e9)o.push({label:[...s.querySelectorAll("text")].map(t=>t.textContent).join(" ").replace(/\s+/g," ").trim().slice(0,60),min:m})});document.body.setAttribute("data-probe",JSON.stringify(o))},250)</script>'

test("长链 flow（自绘 SVG）在 1920 宽下节点文字显示字号 ≥12px（三种风格，真实 renderer/node_modules，headless DOM 断言）", { skip: !existsSync(CHROME) && "缺 Chrome" }, async () => {
  const sb = sandbox()
  const env = sb.env // flow 自绘，不依赖 mermaid 库
  const f = writeContent(sb, { blocks: [LONG] })
  await Promise.all(sm.STYLES.map(async style => {
    const r = run({ ...sb, env }, ["render", f, "--no-open", "--style", style, "--out", join(sb.root, style + ".html")])
    assert.equal(r.status, 0, r.stderr)
    const p = join(sb.root, style + "-probe.html")
    const src = readFileSync(JSON.parse(r.stdout).path, "utf8"), body = src.lastIndexOf("</body>")
    writeFileSync(p, src.slice(0, body) + PROBE + src.slice(body))
    const dom = await new Promise<string>((ok, no) => execFile(CHROME, ["--headless=new", "--accept-lang=zh-CN", "--disable-gpu", "--use-mock-keychain", "--user-data-dir=" + join(sb.base, "chrome-" + style), "--window-size=1920,1080", "--virtual-time-budget=30000", "--dump-dom", "file://" + p],
      { timeout: 90000, maxBuffer: 64 << 20 }, (e, out) => (e ? no(e) : ok(out ?? ""))))
    const m = /data-probe="([^"]*)"/.exec(dom)
    assert.ok(m, style + "：未取到探针结果")
    assert.deepEqual([...new Set([...dom.matchAll(/data-style="([^"]*)"/g)].map(x => x[1]))], [style], style + "：DOM 只出现一种 data-style")
    assert.ok(!dom.includes('aria-label="页面风格"'), style + "：DOM 不含风格切换控件")
    const fig = JSON.parse(m[1].replaceAll("&quot;", '"').replaceAll("&amp;", "&")).find((x: { label: string }) => x.label.startsWith("main(argv)"))
    assert.ok(fig, style + "：未找到长链 flow")
    assert.ok(fig.min >= 12, style + "：最小显示字号 " + fig.min.toFixed(2) + "px < 12px")
  }))
})

test("内容 JSON 校验：topic 安全文件名、未知块类型、缺必填字段", () => {
  const sb = sandbox()
  for (const [patch, re] of [
    [{ topic: "../etc" }, /topic: 期望安全文件名/],
    [{ topic: "a/b" }, /topic: 期望安全文件名/],
    [{ blocks: [{ type: "video" }] }, /blocks\[0\]\.type: 期望/],
    [{ blocks: [{ type: "table", caption: "x" }] }, /blocks\[0\]\.columns: table 块缺少必填字段/],
    [{ extra: 1 }, /extra: 未知键/],
    [{ blocks: [{ ...GRAPH, edges: [{ from: "a", to: "zz" }] }] }, /blocks\[0\]\.edges\[0\]: from \/ to 须引用 nodes 中的 id/],
    [{ blocks: [{ ...GRAPH, edges: [...GRAPH.edges, { from: "x", to: "a" }] }] }, /blocks\[0\]\.edges: 存在环/],
    [{ blocks: [{ ...GRAPH, direction: "RL" }] }, /blocks\[0\]\.direction: 期望 LR \| TB/],
    [{ blocks: [{ ...GRAPH, nodes: [...GRAPH.nodes, { id: "a", label: "A2" }] }] }, /blocks\[0\]\.nodes\[4\]\.id: 重复 id/],
    [{ blocks: [{ type: "graph", caption: "x", nodes: [] }] }, /blocks\[0\]\.edges: graph 块缺少必填字段/],
  ] as [JPatch, RegExp][]) {
    const r = run(sb, ["render", writeContent(sb, patch), "--no-open"])
    assert.equal(r.status, 2); assert.match(r.stderr, re)
  }
})

const sysFile = (sb: Sandbox) => join(sb.home, "config.json")
const projFile = (sb: Sandbox) => join(sb.root, ".claude", ".show-me", "config.json")
const ok = (sb: Sandbox, args: string[]): any => { const r = run(sb, args); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout) }

test("篇幅上限已移除：超限内容不警告、照常渲染，退出码 0", () => {
  const sb = sandbox()
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ["k" + i, "v" + i])
  const sec = (t: string, extra: JPatch[] = []): JPatch[] => [{ type: "heading", text: t }, { type: "paragraph", text: t + "的结论。" }, ...extra]
  const big = writeContent(sb, {
    blocks: [
      ...sec("甲", [{ type: "table", caption: "t", point: "p1", columns: ["a", "b"], rows: rows(8) }, { type: "kv", caption: "k", point: "p2", columns: ["a", "b"], rows: rows(3) }]),
      ...sec("乙", [{ type: "list", items: [{ text: "长".repeat(71) }, { text: "短" }] }, { type: "code", caption: "c", lang: "bash", filename: "a.sh", code: Array(15).fill("echo").join("\n") }]),
      ...sec("丙", [{ type: "table", caption: "t", point: "p", columns: ["a", "b"], rows: rows(8) }]),
      ...sec("丁", [{ type: "table", caption: "t", point: "p", columns: ["a", "b"], rows: rows(8) }]),
      ...sec("戊", [{ type: "table", caption: "t", point: "p", columns: ["a", "b"], rows: rows(8) }]),
    ],
    summary: { point: "结".repeat(31), text: "摘".repeat(151), points: ["要点一"] },
    references: Array.from({ length: 11 }, (_, i) => ({ text: "r" + i, source: "s" + i + ".md" })),
  })
  const r = run(sb, ["render", big, "--no-open", "--out", join(sb.root, "big.html")])
  assert.equal(r.status, 0, r.stderr)
  assert.ok(!r.stderr.includes("上限"), r.stderr)
})

test("audience：非法值 exit 2 列 14 值；缺省等价 general；14 个合法值全部过校验", () => {
  const sb = sandbox()
  const bad = run(sb, ["render", writeContent(sb, { audience: "ceo" }), "--no-open"])
  assert.equal(bad.status, 2)
  assert.match(bad.stderr, /audience.*期望.*architect.*bigdata.*general.*kid-5.*student.*实际 "ceo"/s)
  const none = run(sb, ["render", writeContent(sb), "--no-open"])
  assert.equal(none.status, 0, none.stderr)
  assert.equal(pageData(readFileSync(JSON.parse(none.stdout).path, "utf8")).audience, "general")
  const all14 = ["architect", "backend", "bigdata", "frontend", "fullstack", "general", "investor", "kid-5", "manager", "ops", "product", "qa", "researcher", "student"]
  for (const a of all14) {
    const r = run(sb, ["render", writeContent(sb, { audience: a }), "--no-open", "--out", join(sb.root, "aud.html")])
    assert.equal(r.status, 0, a + ": " + r.stderr)
    assert.ok(!r.stderr.includes("audience"), a + ": " + r.stderr)
  }
})

test("config set → get 往返（系统级），保留文件中其他键，按类型解析值", () => {
  const sb = sandbox()
  assert.equal(ok(sb, ["config", "set", "watermark.visible.opacity", "0.1"]).layer, "system")
  ok(sb, ["config", "set", "watermark.visible.enabled", "false"])
  ok(sb, ["config", "set", "author", '{"name":"落心","url":"https://example.com/u"}'])
  assert.deepEqual(ok(sb, ["config", "get", "watermark.visible.opacity"]), { key: "watermark.visible.opacity", value: 0.1, source: "system" })
  assert.equal(ok(sb, ["config", "get", "watermark.visible.enabled"]).value, false)
  assert.equal(ok(sb, ["config", "get", "author.name"]).value, "落心")
  const f = JSON.parse(readFileSync(sysFile(sb), "utf8"))
  assert.equal(f.open, false, "原有键保留")
  assert.deepEqual(f.watermark, { visible: { opacity: 0.1, enabled: false } })
})

test("config set --project 写到项目级，目录不存在时创建，系统级不变", () => {
  const sb = sandbox()
  rmSync(join(sb.root, ".claude"), { recursive: true, force: true })
  const before = readFileSync(sysFile(sb), "utf8")
  const r = ok(sb, ["config", "set", "byType.explain", "sketch", "--project"])
  assert.equal(r.layer, "project"); assert.equal(r.file, projFile(sb))
  assert.deepEqual(JSON.parse(readFileSync(projFile(sb), "utf8")), { byType: { explain: "sketch" } })
  assert.equal(readFileSync(sysFile(sb), "utf8"), before)
  assert.deepEqual(ok(sb, ["config", "get", "byType.explain"]), { key: "byType.explain", value: "sketch", source: "project" })
})

test("config set 非法值拒绝：退出码非 0、报错含键名与期望类型、文件不变", () => {
  const sb = sandbox()
  writeFileSync(join(sb.base, "outside.png"), "x")
  const before = readFileSync(sysFile(sb), "utf8")
  for (const [args, re] of [
    [["open", "yes"], /open: 期望 boolean，实际 "yes"/],
    [["watermark.visible.opacity", "2"], /watermark\.visible\.opacity: 期望 number 0–1/],
    [["style", "neon"], /style: 期望 tiles \| paper \| reader \| sketch \| terminal/],
    [["byType.blog", "paper"], /byType\.blog: 未知键/],
    [["colour", "red"], /colour: 未知键/],
    [["author.url", "ftp://x"], /author\.url: 期望 http\(s\) URL/],
    [["author", "{bad json"], /author: 期望 object/],
  ] as [string[], RegExp][]) {
    const r = run(sb, ["config", "set", ...args])
    assert.equal(r.status, 2, args.join(" ")); assert.match(r.stderr, re)
  }
  assert.equal(readFileSync(sysFile(sb), "utf8"), before, "系统级文件未改")
  const r = run(sb, ["config", "set", "logo", "../outside.png", "--project"])
  assert.equal(r.status, 2); assert.match(r.stderr, /logo: 路径必须在项目根/)
  assert.ok(!existsSync(projFile(sb)), "项目级文件未创建")
})

test("config unset：删除该层的键并清理空对象，之后回落到下一层", () => {
  const sb = sandbox({ system: { style: "terminal" } })
  ok(sb, ["config", "set", "style", "sketch", "--project"])
  ok(sb, ["config", "set", "watermark.hidden.meta", "false", "--project"])
  assert.equal(ok(sb, ["config", "get", "style"]).source, "project")
  assert.equal(ok(sb, ["config", "unset", "watermark.hidden.meta", "--project"]).removed, true)
  assert.deepEqual(JSON.parse(readFileSync(projFile(sb), "utf8")), { style: "sketch" }, "空对象一并清理")
  assert.equal(ok(sb, ["config", "unset", "style", "--project"]).removed, true)
  assert.deepEqual(ok(sb, ["config", "get", "style"]), { key: "style", value: "terminal", source: "system" })
  assert.equal(ok(sb, ["config", "unset", "style", "--project"]).removed, false)
})

test("config / config show：合并结果、每个键的来源层、两份配置文件路径与是否存在", () => {
  const sb = sandbox({ system: { author: { name: "系统署名" } }, project: { byType: { review: "terminal" } } })
  for (const args of [["config"], ["config", "show"]]) {
    const s = ok(sb, args)
    assert.equal(s.files.system.path, sysFile(sb)); assert.equal(s.files.system.exists, true)
    assert.equal(s.files.project.path, projFile(sb)); assert.equal(s.files.project.exists, true)
    assert.equal(s.config.author.name, "系统署名")
    assert.equal(s.sources["author.name"], "system")
    assert.equal(s.sources["byType.review"], "project")
    assert.equal(s.sources.style, "default")
  }
})

test("config list：每行生效值+来源（项目/全局/默认）+可选值；三层来源、null 回退、byType 未设置键、author 两种形态；不写真实配置文件", () => {
  // list 只读：真实系统/项目配置文件（无 SHOW_ME_HOME 重定向的路径）跑完字节不变
  const realSys = join(homedir(), ".claude", ".show-me", "config.json")
  const realProj = join(dirname(dirname(dirname(CLI))), ".claude", ".show-me", "config.json")
  const snap = (p: string): string | null => { try { return readFileSync(p, "utf8") } catch { return null } }
  const before = [snap(realSys), snap(realProj)]
  const sb = sandbox({
    system: { style: "terminal", author: [{ name: "甲" }] },
    project: { theme: "light", watermark: { visible: { opacity: 0.1 } }, byType: { review: "paper" } },
  })
  const out = run(sb, ["config", "list"])
  assert.equal(out.status, 0, out.stderr)
  const s = out.stdout, line = (k: string) => s.split("\n").find(l => l.startsWith(k + " ="))!
  // 三层来源各至少一项，且注明中文来源词
  assert.match(line("style"), /= terminal  \[全局\]/)
  assert.match(line("theme"), /= light  \[项目\]/)
  assert.match(line("watermark.visible.enabled"), /= false  \[默认\]/)
  // 可选值从 SCHEMA 生成：枚举、布尔、数值范围、说明性字符串
  assert.match(line("style"), /可选: tiles \| paper \| reader \| sketch \| terminal/)
  assert.match(line("open"), /= false  \[全局\].*可选: true \| false/)
  assert.match(line("watermark.visible.opacity"), /= 0.1  \[项目\].*可选: 数值 0–1/)
  assert.match(line("outDir"), /路径模板，可含 \{topic\}/)
  // null 回退：project 写 null 回落全局
  const sb2 = sandbox({ system: { style: "terminal" }, project: { style: null } })
  assert.match(run(sb2, ["config", "list"]).stdout, /^style = terminal  \[全局\]/m)
  // byType 七个键：已设置键生效，未设置键标「未设置」
  assert.match(s, /^byType\.review = paper  \[项目\]/m)
  assert.match(s, /^byType\.research = 未设置  \[默认\]  可选: tiles \| paper \| reader \| sketch \| terminal/m)
  // author 数组与单对象两种形态，数组整体替换来源标在 author 上
  assert.match(s, /^author = \[\{"name":"甲"\}\]  \[全局\]/m)
  const sb3 = sandbox({ system: { author: { name: "乙" } } })
  assert.match(run(sb3, ["config", "list"]).stdout, /^author = \{"name":"乙"\}  \[全局\]/m)
  // 未写任何真实配置文件；list 不接受 --project
  assert.deepEqual([snap(realSys), snap(realProj)], before)
  assert.equal(run(sb, ["config", "list", "--project"]).status, 2)
})

// 各风格专有组件的文案标记：paper::PaperPage「深红 = 最大值」、sketchy.tsx::SketchPage「一句话：」、App.tsx::DevPage「~/docs/」、reader.tsx::ReaderPage 的节标题横线 data-rule、layout.tsx::TileNav 的 data-tilenav
const STYLE_MARK = { tiles: "data-tilenav\":", paper: "深红 = 最大值", reader: "data-rule\":", sketch: "一句话：", terminal: "~/docs/" }
test("单风格打包：每份模板只含本风格组件、无风格切换控件；老配置里的 switcher 忽略并提示", () => {
  for (const style of sm.STYLES) {
    const tpl = readFileSync(sm.template(style), "utf8")
    for (const [s, mark] of Object.entries(STYLE_MARK)) assert.equal(tpl.includes(mark), s === style, style + " 模板" + (s === style ? "缺少" : "含有") + " " + s + " 专有标记 " + mark)
    assert.ok(!tpl.includes("页面风格") && !tpl.includes("#style="), style + "：模板不含风格切换")
  }
  assert.ok(!existsSync(join(dirname(CLI), "..", "assets", "renderer.html")), "旧的三合一模板已删除")
  assert.ok(!("switcher" in sm.DEFAULTS) && !("switcher" in (sm.SCHEMA as { keys: Record<string, unknown> }).keys))
  const sb = sandbox({ system: { switcher: false } })
  const r = run(sb, ["render", writeContent(sb), "--no-open", "--style", "sketch"])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /switcher 已移除/)
  const page = pageData(readFileSync(JSON.parse(r.stdout).path, "utf8"))
  assert.equal(page.showme.style, "sketch"); assert.ok(!("switcher" in page.showme))
  assert.match(run(sb, ["config", "set", "switcher", "true"]).stderr, /switcher: 未知键/)
})

// ---------- 多位作者；作者名全页只出现一次 ----------
const MULTI = [{ name: "作者甲", url: "https://example.com/a" }, { name: "作者乙" }]
const LINK = 'class="underline decoration-current/40 underline-offset-2 hover:decoration-current"'
const dumpDom = (sb: Sandbox, html: string): Promise<string> => new Promise((ok, no) => execFile(CHROME, ["--headless=new", "--accept-lang=zh-CN", "--disable-gpu", "--use-mock-keychain", "--user-data-dir=" + join(sb.base, "chrome-" + ++n), "--virtual-time-budget=3000", "--dump-dom", "file://" + html],
  { timeout: 60000, maxBuffer: 64 << 20 }, (e, out) => (e ? no(e) : ok(out ?? ""))))
// 可见文字：去掉 <head>（隐水印 meta）、<script>（页面数据）与 style 属性（显性水印背景）
const visible = (dom: string) => dom.replace(/<head>[\s\S]*?<\/head>/, "").replace(/<script[\s\S]*?<\/script>/g, "").replace(/ style="[^"]*"/g, "")
const count = (s: string, x: string) => s.split(x).length - 1
const renderStyles = async (sb: Sandbox, f: string, tag: string, check: (style: string, html: string, page: any, dom: string | null) => void) => {
  for (const style of sm.STYLES) {
    const r = run(sb, ["render", f, "--no-open", "--style", style, "--out", join(sb.root, tag + "-" + style + ".html")])
    assert.equal(r.status, 0, r.stderr)
    const path = JSON.parse(r.stdout).path, html = readFileSync(path, "utf8")
    await check(style, html, pageData(html), existsSync(CHROME) ? visible(await dumpDom(sb, path)) : null)
  }
}

test("heading 剥离 Markdown 井号前缀且保留标题层级与正文井号", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const sb = sandbox()
  const blocks = ["## 带前缀标题", "普通标题", "保留 # 井号", "##无空格", "####### 七个井号"].flatMap(text => [
    { type: "heading", text, level: 2 }, { type: "paragraph", text: "正文第一句。正文第二句。" },
  ])
  await renderStyles(sb, writeContent(sb, { blocks }), "heading-prefix", (style, _html, _page, dom) => {
    assert.ok(dom)
    const headings = [...dom.matchAll(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/g)]
    const find = (text: string) => headings.find(m => m[2].replace(/<[^>]+>/g, "").includes(text)) // 标题里有断行标记
    const prefixed = find("带前缀标题"), plain = find("普通标题")
    assert.ok(prefixed && plain, style)
    assert.doesNotMatch(prefixed[2], /##/, style)
    assert.doesNotMatch(plain[2], /##/, style)
    assert.match(prefixed[0], /^<h2\b/, style + " 保留 h2 语义")
    assert.equal(prefixed[1], plain[1], style + " 标题属性")
    assert.ok(find("保留 # 井号") && find("##无空格") && find("####### 七个井号"), style)
  })
})

test("多位作者：页头作者处「作者甲、作者乙」各自链接，全页可见只出现一次；水印与隐水印载荷为「、」连接", async () => {
  const sb = sandbox({ system: { author: MULTI, watermark: { visible: { enabled: true } } } })
  await renderStyles(sb, writeContent(sb), "multi", (style, html, page, dom) => {
    assert.deepEqual(page.meta.byline, MULTI)
    assert.equal(page.meta.author, "作者甲、作者乙")
    assert.equal(page.watermark, "作者甲、作者乙 · " + page.meta.date)
    assert.equal((sm.decode(Buffer.from(html))!.payload as { author: string }).author, "作者甲、作者乙")
    if (!dom) return
    assert.equal(count(dom, "作者甲"), 1, style + "：作者甲可见次数")
    assert.equal(count(dom, "作者乙"), 1, style + "：作者乙可见次数")
    assert.equal(count(dom, '<a href="https://example.com/a" ' + LINK + '>作者甲</a>、<span>作者乙</span>'), 1, style + "：作者各自链接、「、」分隔")
    assert.ok(!dom.includes("引用本文") && !dom.includes(">引用<"), style + "：无引用块")
  })
})

test("单对象 author：页头作者处一次、带 author.url 链接；水印与载荷不变；内容 meta.author 覆盖时显示其文字不带链接", async () => {
  const sb = sandbox({ system: { watermark: { visible: { enabled: true } } } })
  const url = (sm.DEFAULTS.author as Author[])[0].url, name = "lazygophers/ccplugin"
  await renderStyles(sb, writeContent(sb), "one", (style, html, page, dom) => {
    assert.equal(page.meta.author, name)
    assert.equal(page.watermark, name + " · " + page.meta.date)
    assert.equal((sm.decode(Buffer.from(html))!.payload as { author: string }).author, name)
    if (!dom) return
    // 名字也是锁定的页脚仓库地址与 URL 的一部分，按文字节点计数
    assert.equal(count(dom, ">" + name + "<"), 1, style + "：可见次数")
    assert.equal(count(dom, '<a href="' + url + '" ' + LINK + '>' + name + '</a>'), 1, style + "：带链接")
  })
  await renderStyles(sb, writeContent(sb, { meta: { author: ["内容丙", "内容丁"] } }), "meta", (style, html, page, dom) => {
    assert.equal(page.meta.byline, undefined)
    assert.equal(page.meta.author, "内容丙、内容丁")
    assert.equal((sm.decode(Buffer.from(html))!.payload as { author: string }).author, name, "隐水印载荷仍取配置作者")
    if (!dom) return
    assert.equal(count(dom, "内容丙、内容丁"), 1, style + "：可见次数")
    assert.equal(count(dom, ">" + name + "<"), 0, style + "：配置作者不再出现")
  })
})

test("内容 meta.author：字符串原样、字符串数组「、」连接、其他类型报错", () => {
  const sb = sandbox()
  const page = (patch: JPatch) => pageData(readFileSync(JSON.parse(run(sb, ["render", writeContent(sb, patch), "--no-open"]).stdout).path as string, "utf8"))
  assert.equal(page({ meta: { author: "丙" } }).meta.author, "丙")
  assert.equal(page({ meta: { author: ["丙", "丁"] } }).meta.author, "丙、丁")
  for (const author of [[], [1], { name: "x" }]) {
    const r = run(sb, ["render", writeContent(sb, { meta: { author } }), "--no-open"])
    assert.equal(r.status, 2); assert.match(r.stderr, /meta\.author: 期望 string 或非空 string 数组/)
  }
})

test("author 合并：数组整体替换、两层对象逐键合并、对象与数组混合整体替换；数组形态下点路径报错", () => {
  const load = (system: JPatch, project: JPatch) => { const sb = sandbox({ system, project }); return sm.loadConfig({ cwd: sb.root, env: sb.env }) }
  let c = load({ author: MULTI }, { author: [{ name: "丙" }] })
  assert.deepEqual(c.config.author, [{ name: "丙" }]); assert.equal(c.sources.author, "project")
  c = load({ author: { name: "系统" } }, { author: { url: "https://example.com/p" } })
  assert.deepEqual(c.config.author, { name: "系统", url: "https://example.com/p" })
  assert.equal(c.sources["author.name"], "system"); assert.equal(c.sources["author.url"], "project")
  c = load({ author: { name: "系统" } }, { author: MULTI })
  assert.deepEqual(c.config.author, MULTI)
  c = load({ author: MULTI }, { author: { name: "丁" } })
  assert.deepEqual(c.config.author, { name: "丁" }, "对象盖在数组上：整体替换，不继承默认 url")
  c = load({ author: MULTI }, { author: null })
  assert.deepEqual(c.config.author, MULTI, "null 回落到下一层的数组")
  const half = sandbox({ system: { author: MULTI }, project: { author: { url: "https://example.com/p" } } })
  assert.match(run(half, ["config"]).stderr, /author: 下层是作者数组，对象写法不与数组逐键合并，须写 name/)

  const sb = sandbox()
  ok(sb, ["config", "set", "author", JSON.stringify(MULTI)])
  assert.deepEqual(ok(sb, ["config", "get", "author"]), { key: "author", value: MULTI, source: "system" })
  for (const args of [["get", "author.name"], ["set", "author.name", "x"], ["unset", "author.url"]]) {
    const r = run(sb, ["config", ...args])
    assert.equal(r.status, 2, args.join(" ")); assert.match(r.stderr ?? "", /author\.(name|url): author 当前是数组（多位作者），不支持点路径/)
  }
  const before = readFileSync(sysFile(sb), "utf8")
  for (const [raw, re] of [["[]", /author: 期望 object 或非空数组/], ['[{"name":"甲"},{"url":"https://example.com/b"}]', /author\[1\]\.name: 数组形态下每位作者必填 name/], ['[{"name":"甲","url":"ftp://x"}]', /author\[0\]\.url: 期望 http\(s\) URL/]] as [string, RegExp][]) {
    const r = run(sb, ["config", "set", "author", raw])
    assert.equal(r.status, 2, raw); assert.match(r.stderr, re)
  }
  assert.equal(readFileSync(sysFile(sb), "utf8"), before, "非法值不写入")
})

test("assets/config.template.json：键集合与各值等于内置 DEFAULTS", () => {
  const tpl = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "assets", "config.template.json"), "utf8"))
  const leaves = (o: unknown, p = ""): string[] => Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length ? leaves(v, p + k + ".") : [p + k]).sort()
  assert.deepEqual(leaves(tpl), leaves(sm.DEFAULTS))
  assert.deepEqual(tpl, sm.DEFAULTS)
})

test("theme：默认 dark、来源 default；三种风格 × dark/light 根元素 data-theme 正确；auto 页面含 prefers-color-scheme；非法值退出码 2", () => {
  assert.equal(sm.DEFAULTS.theme, "dark")
  assert.deepEqual(sm.THEMES, ["dark", "light", "auto"])
  const bare = sandbox()
  const g = run(bare, ["config", "get", "theme"]); assert.equal(g.status, 0, g.stderr)
  assert.deepEqual(JSON.parse(g.stdout), { key: "theme", value: "dark", source: "default" })
  const htmlTag = (html: string) => /<html\b[^>]*>/i.exec(html)![0]
  for (const theme of ["dark", "light", "auto"]) {
    const sb = sandbox(theme === "dark" ? {} : { project: { theme } })
    const f = writeContent(sb)
    for (const style of sm.STYLES) {
      const r = run(sb, ["render", f, "--no-open", "--style", style, "--out", join(sb.root, style + "-" + theme + ".html")])
      assert.equal(r.status, 0, r.stderr)
      const tag = htmlTag(readFileSync(JSON.parse(r.stdout).path, "utf8"))
      assert.equal([...tag.matchAll(/ data-theme="([^"]*)"/g)].map(m => m[1]).join(), theme, style + "：根元素 " + tag)
    }
  }
  for (const style of sm.STYLES) {
    const tpl = readFileSync(sm.template(style), "utf8")
    assert.match(tpl, /@media \(prefers-color-scheme:\s*dark\)\{[^}]*\[data-theme=auto\]/, style + "：auto 跟随系统的媒体查询")
    assert.match(tpl, new RegExp(":root\\[data-style=" + style + "\\]:where\\(\\[data-theme=dark\\]"), style + "：深色变量块")
  }
  const sb = sandbox()
  const bad = run(sb, ["config", "set", "theme", "blue"])
  assert.equal(bad.status, 2); assert.match(bad.stderr, /theme: 期望 dark \| light \| auto，实际 string "blue"/)
  const pb = sandbox({ project: { theme: "dim" } })
  const r = run(pb, ["render", writeContent(pb), "--no-open"])
  assert.equal(r.status, 2); assert.match(r.stderr, /theme: 期望 dark \| light \| auto，实际 string "dim"/)
  assert.deepEqual(ok(sb, ["config", "set", "theme", "light"]).value, "light")
  assert.deepEqual(ok(sb, ["config", "get", "theme"]), { key: "theme", value: "light", source: "system" })
  assert.equal(ok(sb, ["config", "unset", "theme"]).removed, true)
  assert.equal(ok(sb, ["config", "get", "theme"]).source, "default")
})


test("无配置：页面无显性水印，隐水印四项（meta、零宽、背景图案、图片）仍在", async () => {
  assert.equal(sm.DEFAULTS.watermark.visible.enabled, false)
  assert.deepEqual(sm.DEFAULTS.watermark.hidden, { zeroWidth: true, meta: true, pattern: true, images: true })
  const sb = sandbox()
  rmSync(join(sb.home, "config.json")); rmSync(join(sb.root, ".claude"), { recursive: true, force: true })
  const f = writeContent(sb)
  for (const style of sm.STYLES) {
    const r = run(sb, ["render", f, "--no-open", "--style", style, "--out", join(sb.root, "wm-" + style + ".html")])
    assert.equal(r.status, 0, r.stderr)
    const html = readFileSync(JSON.parse(r.stdout).path, "utf8"), page = pageData(html)
    assert.equal(page.watermark, null, style + "：无显性水印文字")
    assert.equal(sm.decode(Buffer.from(html))!.via, "meta", style + "：meta 隐水印")
    assert.ok(sm.zwDecode(page.summary.text), style + "：零宽隐水印")
    assert.ok(page.showme.payload && page.showme.pattern && page.showme.images, style + "：背景图案与图片水印开关")
    if (!existsSync(CHROME)) continue
    const dom = await dumpDom(sb, JSON.parse(r.stdout).path)
    assert.ok(!/<div[^>]*data-watermark/.test(dom), style + "：DOM 无显性水印层")
    assert.ok(/<div[^>]*data-pattern/.test(dom), style + "：DOM 有隐水印图案层")
  }
})


// ---------- 可读性：步骤正文、结论前缀、作者行对比度、表图 point/note、水印层序、页头字号 ----------
// 页内探针：渲染稳定后把 fn() 的 JSON 结果写进 body 的 data-res
// 内联库（mermaid 等）源码里也含 </body>，探针必须插在最后一处 </body> 前，delay / budget 供重库页面调大
const probe = (sb: Sandbox, html: string, fn: string, size = "1280,900", delay = 1500, budget = 4000, pre = "", early = false): Promise<any> => {
  const p = html.replace(/\.html$/, "-probe.html")
  const src = readFileSync(html, "utf8"), i = src.lastIndexOf("</body>")
  // early：pre 要赶在页面脚本之前执行时插到 <head> 开头；fn 可返回 Promise
  const head = early ? src.slice(0, i).replace("<head>", () => "<head><script>" + pre + "</script>") : src.slice(0, i) + (pre ? "<script>" + pre + "</script>" : "")
  writeFileSync(p, head + "<script>setTimeout(async()=>{let r;try{r=await(" + fn + ")()}catch(e){r={error:String(e)}}document.body.setAttribute('data-res',JSON.stringify(r))}," + delay + ")</script>" + src.slice(i))
  return new Promise((ok, no) => execFile(CHROME, ["--headless=new", "--accept-lang=zh-CN", "--disable-gpu", "--use-mock-keychain", "--user-data-dir=" + join(sb.base, "chrome-" + ++n), "--window-size=" + size, "--virtual-time-budget=" + budget, "--dump-dom", "file://" + p],
    { timeout: 60000, maxBuffer: 64 << 20 }, (e, out) => {
      if (e) return no(e)
      const m = /data-res="([^"]*)"/.exec(out!)
      ok(m ? JSON.parse(m[1].replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&")) : null)
    }))
}
const READ_FN = String(() => {
  const cv = document.createElement("canvas"); cv.width = cv.height = 1
  const x = cv.getContext("2d", { willReadFrequently: true })!
  const px = (c: string, a: number, base: string) => { x.globalAlpha = 1; x.fillStyle = base; x.fillRect(0, 0, 1, 1); x.globalAlpha = a; x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3) }
  const lum = (c: number[]) => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const ratio = (a: number[], b: number[]) => { const [h, l] = [lum(a), lum(b)].sort((p, q) => q - p); return (h + 0.05) / (l + 0.05) }
  const author = [...document.querySelectorAll("a")].find(a => a.textContent === "lazygophers/ccplugin")
  let op = 1, bg: string | null = null
  for (let el: Element | null = author ?? null; el; el = el.parentElement) {
    const s = getComputedStyle(el); op *= Number(s.opacity)
    if (!bg && s.backgroundColor !== "rgba(0, 0, 0, 0)" && s.backgroundColor !== "transparent") bg = s.backgroundColor
  }
  const base = px(bg!, 1, "#fff"), fg = px(getComputedStyle(author!).color, op, bg!)
  const fs = (el: Element | null) => el ? parseFloat(getComputedStyle(el).fontSize) : null
  const byText = (t: string) => [...document.querySelectorAll("p, span, mark")].filter(e => e.textContent!.trim() === t && ![...e.children].some(c => c.textContent!.trim() === t))
  const z = (sel: string) => { const e = document.querySelector(sel); return e && { z: getComputedStyle(e).zIndex, pos: getComputedStyle(e).position } }
  const order = ["[data-watermark]", "[data-pattern]", "[data-content]"].map(s => { const e = document.querySelector(s); return e ? [...e.parentElement!.children].indexOf(e) : -1 })
  const vis = document.body.innerText
  return {
    contrast: ratio(fg, base), h2: fs(document.querySelector("h2")),
    headPoint: byText("页头结论").map(fs), blockPoint: byText("表结论").map(fs),
    termPoint: [...document.querySelectorAll("[data-point]")].map(e => e.textContent),
    notes: [...document.querySelectorAll("[data-note]")].map(e => e.textContent.trim()),
    wm: z("[data-watermark]"), pat: z("[data-pattern]"), content: z("[data-content]"), order,
    fallback: vis.includes("兜底正文"), concl: vis.split("一句话：").length - 1, conclDup: vis.includes("一句话：一句话："),
  }
})

test("可读性：①步骤缺 detail 报错、渲染兜底 text；②结论不重复前缀；⑤作者行对比度 ≥4.5；⑥表图 point/note 三风格可见；⑦水印在正文下层；⑧页头结论小于节标题", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const sb = sandbox({ system: { watermark: { visible: { enabled: true } } } })
  for (const [patch, re] of [
    [{ blocks: [{ type: "steps", items: [{ title: "一", body: "写成了 body" }] }] }, /blocks\[0\]\.items\[0\]\.detail: steps 子项缺 detail/],
    [{ blocks: [{ type: "stack", caption: "s", layers: [{ label: "a" }] }] }, /blocks\[0\]\.layers\[0\]\.detail: stack 子项缺 detail/],
  ] as [JPatch, RegExp][]) { const r = run(sb, ["render", writeContent(sb, patch), "--no-open"]); assert.equal(r.status, 2, JSON.stringify(patch)); assert.match(r.stderr, re) }
  // 缺 point 只警告：CONTENT 的 flow / table / chart 同在一节、都没写 point，每节最多 1 个 point，只在第一块表 / 图上警告
  const w = run(sb, ["render", writeContent(sb), "--no-open", "--out", join(sb.root, "warn.html")])
  assert.equal(w.status, 0, w.stderr)
  assert.deepEqual([...w.stderr.matchAll(/警告: .*blocks\[(\d+)\]\.point: (\w+) 块缺 point/g)].map(m => m[2]), ["flow"])
  const f = writeContent(sb, {
    summary: { point: "页头结论", text: "摘要。", points: ["要点一"] }, conclusion: "一句话：两条线并行",
    blocks: [{ type: "heading", text: "第一节" }, { type: "table", caption: "表", point: "表结论", note: "表后解读", columns: ["键", "值"], rows: [["k", "v"]] },
      { type: "steps", items: [{ title: "一", detail: "占位" }] }],
  })
  const full = run(sb, ["render", f, "--no-open", "--out", join(sb.root, "nowarn.html")])
  assert.equal(full.status, 0, full.stderr); assert.ok(!full.stderr.includes("警告"), full.stderr)
  const rows = []
  for (const style of sm.STYLES) for (const theme of ["dark", "light"]) {
    const s2 = sandbox({ system: { theme, watermark: { visible: { enabled: true } } } })
    const r = run(s2, ["render", f, "--no-open", "--style", style, "--out", join(s2.root, style + "-" + theme + ".html")])
    assert.equal(r.status, 0, r.stderr)
    const path = JSON.parse(r.stdout).path
    // 兜底：直接改页面数据，模拟旧内容里 steps 子项只有 text
    writeFileSync(path, readFileSync(path, "utf8").replace('"detail":"占位"', '"text":"兜底正文"'))
    const x = await probe(s2, path, READ_FN)
    const at = style + "/" + theme + "："
    assert.ok(x, at + "未取到探针结果")
    rows.push(style + "/" + theme + " " + x.contrast.toFixed(2))
    assert.ok(x.contrast >= 4.5, at + "作者行对比度 " + x.contrast.toFixed(2))
    assert.ok(x.fallback, at + "steps 子项 text 兜底未显示")
    assert.ok(!x.conclDup, at + "结论重复「一句话：」")
    if (style === "sketch") assert.equal(x.concl, 1, at + "结论前缀只出现一次")
    assert.deepEqual(x.notes.map((t: string) => t.replace(/^\/\/ /, "")), ["表后解读"], at + "表后 note")
    if (style === "terminal") assert.deepEqual(x.termPoint, ["表结论"], at + "程序员风显示 point")
    assert.ok(x.blockPoint.every((v: number) => v < x.h2), at + "块 point 字号 " + x.blockPoint + " ≥ 节标题 " + x.h2)
    if (style === "sketch") assert.ok(x.headPoint.length && x.blockPoint.length, at + "未找到页头结论或块 point")
    assert.deepEqual([x.wm.z, x.pat.z, x.content.z, x.content.pos], ["0", "0", "10", "relative"], at + "水印层序 " + JSON.stringify(x))
    assert.ok(x.order[0] < x.order[2] && x.order[1] < x.order[2], at + "水印层在正文容器之前")
  }
  console.log("作者行对比度：" + rows.join("，"))
})


// ---------- 视觉层级：页头顺序、结论字号字重、强调只给结论与 point、附录折叠 ----------
const HIER_FN = String(() => {
  const q = (s: string) => document.querySelector(s)
  const fs = (e: Element | null) => e ? parseFloat(getComputedStyle(e).fontSize) : null
  const fw = (e: Element | null) => e ? Number(getComputedStyle(e).fontWeight) : null
  const before = (a: Element | null, b: Element | null) => !!(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING))
  const h1 = q("h1"), hp = q("[data-headpoint]"), pts = q("[data-headpoints]"), sum = q("[data-summary]")
  const app = q("details[data-appendix]") as HTMLDetailsElement | null
  const inner = app ? [...app.querySelectorAll("p")].filter(p => !p.closest("summary")) : []
  return {
    hp: [fs(hp), fw(hp)], order: [before(h1, hp), before(hp, pts), before(pts, sum)],
    h2w: [...document.querySelectorAll("[data-content] [id^='sec-'] h2")].map(fw),
    lead: [...document.querySelectorAll("[data-lead]")].map(fw),
    marks: [...document.querySelectorAll("mark")].map(m => m.textContent), markInHead: !!q("h1 mark, th mark"),
    app: app && { open: app.open, n: inner.length, shown: inner.filter(p => p.checkVisibility()).length },
  }
})

test("视觉层级：页头 标题→结论→要点→摘要；结论 28–32px、600；h2 与节首句 600（拼图风的标题更粗）；手绘风荧光只给 point；附录默认折叠且不计信息单元", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const sb = sandbox()
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ["k" + i, "v" + i])
  const f = writeContent(sb, {
    summary: { point: "页头结论", text: "摘要。", points: ["要点一", "要点二"] }, conclusion: "下一步",
    blocks: [{ type: "heading", text: "一" }, { type: "paragraph", text: "一的结论。" }, { type: "table", caption: "表", point: "表结论", columns: ["键", "值"], rows: [["k", "v"]] },
      { type: "heading", text: "二" }, { type: "paragraph", text: "二的结论。" }, { type: "list", items: [{ title: "标题", text: "正文" }] },
      { type: "heading", text: "附录", appendix: true }, { type: "paragraph", text: "附录结论。" }, { type: "table", caption: "大表", point: "附录表", columns: ["a", "b"], rows: rows(15) }],
  })
  const r0 = run(sb, ["render", f, "--no-open", "--out", join(sb.root, "h.html")])
  assert.equal(r0.status, 0, r0.stderr); assert.ok(!r0.stderr.includes("信息单元"), "附录不计信息单元：" + r0.stderr)
  for (const style of sm.STYLES) for (const theme of ["dark", "light"]) {
    const s2 = sandbox({ system: { theme } })
    const r = run(s2, ["render", f, "--no-open", "--style", style, "--out", join(s2.root, style + "-" + theme + ".html")])
    assert.equal(r.status, 0, r.stderr)
    const x = await probe(s2, JSON.parse(r.stdout).path, HIER_FN)
    const at = style + "/" + theme + "："
    assert.ok(x, at + "未取到探针结果")
    assert.ok(x.hp[0] >= 28 && x.hp[0] <= 32 && x.hp[1] >= 600, at + "页头结论字号 / 字重 " + x.hp)
    assert.deepEqual(x.order, [true, true, true], at + "页头顺序应为 标题→结论→要点→摘要")
    assert.ok(x.h2w.length >= 3 && x.h2w.every((w: number) => (style === "tiles" ? w >= 600 : w === 600)), at + "h2 字重 " + x.h2w)
    assert.ok(x.lead.length === 3 && x.lead.every((w: number) => w >= 600), at + "节首句字重 " + x.lead)
    if (style === "sketch") { assert.deepEqual(x.marks, ["表结论", "附录表"], at + "荧光只给 point"); assert.ok(!x.markInHead, at + "标题 / 表头不用荧光") }
    assert.ok(x.app && !x.app.open && x.app.n >= 1 && x.app.shown === 0, at + "附录默认折叠 " + JSON.stringify(x.app))
  }
  const bad = run(sb, ["render", writeContent(sb, { blocks: [{ type: "heading", text: "x", appendix: "yes" }] }), "--no-open"])
  assert.equal(bad.status, 2); assert.match(bad.stderr, /blocks\[0\]\.appendix: 期望 boolean/)
})


test("paper 表格每个单元格四边有框线，状态徽标可见", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const sb = sandbox()
  const f = writeContent(sb, { blocks: [{ type: "heading", text: "表格" },
    { type: "table", caption: "普通表", point: "网格", columns: ["项目", "值"], rows: [["甲", "一"], ["乙", "二"]] },
    { type: "table", caption: "状态表", point: "状态", columns: ["项目", "状态"], rows: [["甲", "✓ 通过"], ["乙", "✗ 失败"], ["丙", "! 注意"]] }] })
  const out = process.env.SHOW_ME_TABLE_CHECK || join(sb.root, "grid.html")
  if (!process.env.SHOW_ME_TABLE_CHECK) {
    const r = run(sb, ["render", f, "--no-open", "--style", "paper", "--out", out])
    assert.equal(r.status, 0, r.stderr)
  }
  const result = await probe(sb, out, String(() => ({
    cells: [...document.querySelectorAll("table[data-cards] :is(th, td)")].map(el => {
      const css = getComputedStyle(el)
      return [css.borderTopWidth, css.borderRightWidth, css.borderBottomWidth, css.borderLeftWidth].map(parseFloat)
    }),
    badges: [...document.querySelectorAll("table [data-badge]")].map(el => [el.getAttribute("data-badge"), getComputedStyle(el).display]),
  })), "1280,900")
  assert.ok(result.cells.length >= 14 && result.cells.every((s: number[]) => s.every(w => w > 0)), JSON.stringify(result.cells))
  assert.deepEqual(result.badges.map((b: string[]) => b[0]).sort(), ["bad", "ok", "warn"])
  assert.ok(result.badges.every((b: string[]) => b[1] !== "none"))
  console.log("表格计算样式", JSON.stringify(result))
})

// ---------- 排版：代码换行、行宽、单一强调色、手机表格卡片、纵向步骤、正文无点阵 ----------
const TYPO_FN = String(() => {
  const all = (s: string) => [...document.querySelectorAll(s)]
  const lead = document.querySelector("[data-lead]"), td = document.querySelector("table[data-cards] td")
  const lis = all("[data-steps] > li").map(li => li.getBoundingClientRect().top)
  return {
    pre: all("pre").map(p => p.scrollWidth - p.clientWidth),
    tbl: all("table").map(t => t.parentElement!.scrollWidth - t.parentElement!.clientWidth),
    cpl: lead ? lead.getBoundingClientRect().width / parseFloat(getComputedStyle(lead).fontSize) : 0,
    fills: [...new Set(all("path").map(p => p.getAttribute("fill")).filter(f => f && f.startsWith("var(--fill-")))],
    steps: lis.length, stepsDown: lis.every((t, i) => !i || t > lis[i - 1]),
    td: td && { display: getComputedStyle(td).display, label: getComputedStyle(td.nextElementSibling!, "::before").content, first: getComputedStyle(td, "::before").content },
    thead: getComputedStyle(document.querySelector("table[data-cards] thead")!).display,
    hscroll: document.documentElement.scrollWidth - innerWidth, width: innerWidth,
    dots: getComputedStyle(document.body).backgroundImage,
  }
})

test("排版：代码块换行无横向溢出；正文不限宽填满宽栏；手绘风只留一种填充色；<640px 表格转卡片且无横向滚动；步骤纵排；正文底下无点阵", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const sb = sandbox()
  const f = writeContent(sb, {
    blocks: [{ type: "heading", text: "一" }, { type: "paragraph", text: "本节结论：".padEnd(110, "这是一段用来测量行宽的正文") + "。" },
      { type: "code", caption: "长行", lang: "text", filename: "rule.md", code: "很长的一行规则原文".repeat(25) + "\nsecond line" },
      { type: "table", caption: "表", point: "表结论", note: "解读", columns: ["位置", "原文", "改为"], rows: [["甲", "旧的写法比较长".repeat(12), "新的写法"], ["乙", "旧", "新"]] },
      { type: "flow", caption: "流程", nodes: [{ id: "a", label: "甲", detail: "a" }, { id: "b", label: "乙", detail: "b" }, { id: "c", label: "丙", detail: "c" }] },
      { type: "steps", items: [{ title: "一", detail: "第一步" }, { title: "二", detail: "第二步" }, { title: "三", detail: "第三步" }, { title: "四", detail: "第四步" }] }],
  })
  for (const style of sm.STYLES) for (const theme of ["dark", "light"]) {
    const s2 = sandbox({ system: { theme } })
    const r = run(s2, ["render", f, "--no-open", "--style", style, "--out", join(s2.root, style + "-" + theme + ".html")])
    assert.equal(r.status, 0, r.stderr)
    const path = JSON.parse(r.stdout).path
    const wide = await probe(s2, path, TYPO_FN, "1280,900"), narrow = await probe(s2, path, TYPO_FN, "375,812")
    const at = style + "/" + theme + "："
    assert.ok(wide && narrow, at + "未取到探针结果")
    assert.ok(wide.pre.length && wide.pre.every((d: number) => d <= 1), at + "代码块横向溢出 " + wide.pre)
    assert.ok(narrow.pre.every((d: number) => d <= 1), at + "窄屏代码块横向溢出 " + narrow.pre)
    assert.ok(wide.tbl.every((d: number) => d <= 1) && narrow.tbl.every((d: number) => d <= 1), at + "表格横向溢出 " + wide.tbl + " / " + narrow.tbl)
    if (style === "terminal") assert.ok(wide.cpl >= 60, at + "1280 正文应填满宽栏（不固定行宽）" + wide.cpl.toFixed(1) + " 字")
    else assert.ok(wide.cpl >= 40, at + "1280 正文应填满宽栏（不限宽）" + wide.cpl.toFixed(1) + " 字")
    assert.equal(wide.steps, 4, at + "步骤项数"); assert.ok(wide.stepsDown, at + "步骤应纵向排列")
    assert.equal(wide.td.display, "table-cell", at + "宽屏仍是表格")
    assert.ok(narrow.width < 640, at + "窄屏探针宽度 " + narrow.width)
    assert.deepEqual([narrow.td.display, narrow.thead], ["block", "none"], at + "窄屏表格转卡片")
    assert.match(narrow.td.label, /原文/, at + "卡片字段名取表头"); assert.equal(narrow.td.first, "none", at + "首列作小标题，不带字段名")
    assert.ok(narrow.hscroll <= 0, at + "窄屏横向滚动 " + narrow.hscroll)
    if (style === "sketch") {
      assert.deepEqual(wide.fills.filter((x: string) => x !== "var(--fill-1)"), [], at + "手绘风只留 --fill-1：" + wide.fills)
      assert.equal(wide.dots, "none", at + "正文底下无点阵")
    }
  }
})


const TOC_FN = String(() => {
  const vis = (e: Element | null) => !!e && getComputedStyle(e).display !== "none" && e.getClientRects().length > 0
  const strip = document.querySelector('[data-toc="strip"]')
  const side = document.querySelector('[data-toc="side"]'), top = document.querySelector('[data-toc="top"]')
  const hrefs = (el: Element | null) => el ? [...el.querySelectorAll("a[href^='#']")].map(a => a.getAttribute("href")!.slice(1)) : []
  const secs = [...document.querySelectorAll("[data-content] section[id^='sec-'], [data-content] [id='sec-end']")]
  const boxes = secs.map(s => s.getBoundingClientRect())
  return {
    sideVisible: vis(side), topVisible: vis(top), side: hrefs(side), top: hrefs(top), stripVisible: vis(strip), strip: hrefs(strip),
    missing: [...new Set([...hrefs(side), ...hrefs(top)])].filter(id => !document.getElementById(id)),
    labels: side ? [...side.querySelectorAll("a")].map(a => a.textContent) : [],
    sideRight: side ? side.getBoundingClientRect().right : 0, firstLeft: boxes.length ? Math.min(...boxes.map(b => b.left)) : 0,
    stacked: boxes.every((b, i) => !i || b.top >= boxes[i - 1].bottom - 1),
  }
})

test("左侧目录布局：三风格宽屏左栏目录、条目数 = 节数 + 结论、href 与 id 对应、正文单栏；窄屏目录收进顶部 details", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const sb = sandbox()
  const f = writeContent(sb, {
    conclusion: "收尾一句",
    blocks: [{ type: "paragraph", text: "前言段落（无标题，不进目录）。" },
      { type: "heading", text: "第一节" }, { type: "paragraph", text: "一。" },
      { type: "heading", text: "第二节" }, { type: "table", caption: "表", point: "结论", columns: ["a", "b"], rows: [["1", "2"]] },
      { type: "heading", text: "第三节" }, { type: "list", items: [{ text: "三" }] }],
  })
  for (const style of sm.STYLES) {
    const r = run(sb, ["render", f, "--no-open", "--style", style, "--out", join(sb.root, "toc-" + style + ".html")])
    assert.equal(r.status, 0, r.stderr)
    const path = JSON.parse(r.stdout).path
    const wide = await probe(sb, path, TOC_FN, "1280,900"), narrow = await probe(sb, path, TOC_FN, "375,800")
    assert.ok(wide, style + "：未取到宽屏探针")
    // 拼图风没有左栏：目录是一条横栏，宽屏列出各大节，点「目录」看全部；窄屏只剩「目录」
    if (style === "tiles") {
      const ids = ["sec-1", "sec-2", "sec-3", "sec-end"]
      assert.deepEqual([wide.stripVisible, wide.topVisible, narrow.stripVisible, narrow.topVisible], [true, true, false, true], style + "：横向目录 " + JSON.stringify([wide, narrow]))
      assert.deepEqual([wide.strip, wide.top, narrow.top, wide.missing], [ids, ids, ids, []], style + "：目录条目")
      assert.ok(wide.stacked, style + "：各节从上到下")
      continue
    }
    assert.ok(wide.sideVisible && !wide.topVisible, style + "：宽屏应显示左栏目录 " + JSON.stringify(wide))
    assert.deepEqual(wide.side, ["sec-1", "sec-2", "sec-3", "sec-end"], style + "：目录条目 = 3 节 + 结论")
    assert.deepEqual(wide.labels, ["1　第一节", "2　第二节", "3　第三节", "结论"], style + "：目录文字")
    assert.deepEqual(wide.missing, [], style + "：href 指向不存在的 id")
    assert.ok(wide.firstLeft >= wide.sideRight, style + "：正文在目录右侧 " + wide.firstLeft + " < " + wide.sideRight)
    assert.ok(wide.stacked, style + "：正文节单栏纵排")
    assert.ok(narrow, style + "：未取到窄屏探针")
    assert.ok(!narrow.sideVisible && narrow.topVisible, style + "：窄屏左栏隐藏、顶部目录可展开 " + JSON.stringify(narrow))
    assert.deepEqual(narrow.top, wide.side, style + "：窄屏目录条目与宽屏一致")
  }
})


// ---------- 作者头像：内置图标、URL、内联 SVG、文件路径；页面离线 ----------
// 本地 http 桩：按路径返回内容并计数；CLI 须异步调用（spawnSync 会阻塞本进程的桩）
function stub(routes: Record<string, { type: string; body: string | Buffer }>) {
  const hits: Record<string, number> = {}
  const srv = createServer((req, res) => {
    const u = req.url ?? ""
    hits[u] = (hits[u] ?? 0) + 1
    const r = routes[u]
    if (!r) { res.writeHead(404); return res.end("no") }
    res.writeHead(200, { "content-type": r.type }); res.end(r.body)
  })
  return new Promise<{ hits: Record<string, number>; url: (p: string) => string; close: () => void }>(ok => srv.listen(0, "127.0.0.1", () => ok({ hits, url: p => "http://127.0.0.1:" + (srv.address() as { port: number }).port + p, close: () => srv.close() })))
}
const runAsync = (sb: Sandbox, args: string[]): Promise<{ status: string | number | null | undefined; stdout: string; stderr: string }> => new Promise(ok => execFile(process.execPath, [CLI, ...args], { cwd: sb.root, env: sb.env, encoding: "utf8", timeout: 60000 }, (e, stdout, stderr) => ok({ status: e ? e.code : 0, stdout, stderr })))
const dataOf = (uri: string) => Buffer.from(uri.split(",")[1], "base64").toString("utf8")
const bylineOf = (r: { stdout: string }) => pageData(readFileSync(JSON.parse(r.stdout).path as string, "utf8")).meta.byline

test("默认 author 为数组，头像靠域名自动配 github；内置名（含大小写、别名）命中缓存不联网", async () => {
  assert.ok(Array.isArray(sm.DEFAULTS.author)); assert.equal(sm.DEFAULTS.author[0].avatar, undefined)
  const sb = sandbox()
  let r = run(sb, ["render", writeContent(sb), "--no-open"])
  assert.equal(r.status, 0, r.stderr); assert.ok(!/头像/.test(r.stderr), r.stderr)
  assert.ok(dataOf(bylineOf(r)[0].avatar).includes("gh-stub"), "默认作者按 github.com 配到缓存里的 github 图标")
  writeFileSync(join(sb.icons, "telegram.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><title>tg-stub</title></svg>')
  writeFileSync(join(sb.home, "config.json"), JSON.stringify({ open: false, author: [{ name: "甲", avatar: "GitHub" }, { name: "乙", avatar: "tg" }] }))
  r = run(sb, ["render", writeContent(sb), "--no-open"])
  assert.equal(r.status, 0, r.stderr)
  const by = bylineOf(r)
  assert.ok(dataOf(by[0].avatar).includes("gh-stub")); assert.ok(dataOf(by[1].avatar).includes("tg-stub"))
  assert.ok(sm.ICONS.slack && sm.ICONS.feishu && sm.builtinIcon("飞书") === "feishu" && sm.builtinIcon("twitter") === "x" && sm.builtinIcon("微信") === "wechat")
})

test("URL 头像：首次下载落缓存（sha256 前 16 位 + 扩展名），再次渲染不再请求；内容 meta.author 覆盖时不取头像", async () => {
  const png = encodePng(2, 2, Buffer.alloc(16, 255), true)
  const s = await stub({ "/me": { type: "image/png", body: png } })
  try {
    const sb = sandbox({ system: { author: [{ name: "甲", avatar: s.url("/me") }] } })
    const f = writeContent(sb)
    for (let i = 0; i < 2; i++) {
      const r = await runAsync(sb, ["render", f, "--no-open"])
      assert.equal(r.status, 0, r.stderr)
      assert.equal(bylineOf(r)[0].avatar, "data:image/png;base64," + png.toString("base64"))
    }
    assert.equal(s.hits["/me"], 1, "第二次命中缓存")
    const stem = createHash("sha256").update(s.url("/me")).digest("hex").slice(0, 16)
    assert.ok(existsSync(join(sb.icons, stem + ".png")))
    const r = await runAsync(sb, ["render", writeContent(sb, { meta: { author: "内容丙" } }), "--no-open"])
    assert.equal(r.status, 0, r.stderr); assert.equal(bylineOf(r), undefined)
  } finally { s.close() }
})

test("内联 SVG 清洗：去 script、on* 属性、外部 href；文件路径相对系统级目录；项目级路径越界退出码 2", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="x()"><script>alert(1)</script><rect onclick=\'y()\' width="4"/><use href="https://evil.example/a.svg#i"/><image xlink:href="http://evil.example/b.png"/><a href="javascript:z()"><circle r="1"/></a></svg>'
  const sb = sandbox()
  writeFileSync(join(sb.home, "me.png"), encodePng(1, 1, Buffer.from([1, 2, 3, 255]), true))
  writeFileSync(join(sb.home, "config.json"), JSON.stringify({ open: false, author: [{ name: "甲", avatar: svg }, { name: "乙", avatar: "me.png" }] }))
  const r = run(sb, ["render", writeContent(sb), "--no-open"])
  assert.equal(r.status, 0, r.stderr)
  const [a, b] = bylineOf(r), clean = dataOf(a.avatar)
  for (const bad of ["<script", "alert", "onload", "onclick", "evil.example", "javascript:"]) assert.ok(!clean.includes(bad), "清洗后不含 " + bad + "：" + clean)
  assert.ok(clean.includes('<rect') && clean.includes('width="4"'))
  assert.match(b.avatar, /^data:image\/png;base64,/)
  writeFileSync(join(sb.base, "out.png"), encodePng(1, 1, Buffer.from([1, 2, 3, 255]), true))
  writeFileSync(join(sb.root, ".claude", ".show-me", "config.json"), JSON.stringify({ author: [{ name: "丙", avatar: "../out.png" }] }))
  const bad = run(sb, ["render", writeContent(sb), "--no-open"])
  assert.equal(bad.status, 2); assert.match(bad.stderr, /author\.avatar: 路径必须在项目根/)
  writeFileSync(join(sb.root, "p.png"), encodePng(1, 1, Buffer.from([1, 2, 3, 255]), true))
  writeFileSync(join(sb.root, ".claude", ".show-me", "config.json"), JSON.stringify({ author: [{ name: "丙", avatar: "p.png" }] }))
  const ok = run(sb, ["render", writeContent(sb), "--no-open"])
  assert.equal(ok.status, 0, ok.stderr); assert.match(bylineOf(ok)[0].avatar, /^data:image\/png;base64,/, "项目级相对项目根")
})

test("域名自动匹配：有 url 无 avatar 按域名配内置图标，匹配不到不显示也不警告", () => {
  const sb = sandbox({ system: { author: [{ name: "甲", url: "https://gitee.com/someone" }, { name: "乙", url: "https://example.com/b" }, { name: "丙", url: "https://weixin.qq.com/x" }] } })
  writeFileSync(join(sb.icons, "gitee.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><title>gitee-stub</title></svg>')
  writeFileSync(join(sb.icons, "wechat.svg"), '<svg xmlns="http://www.w3.org/2000/svg"><title>wx-stub</title></svg>')
  const r = run(sb, ["render", writeContent(sb), "--no-open"])
  assert.equal(r.status, 0, r.stderr); assert.equal(r.stderr.includes("头像"), false, r.stderr)
  const by = bylineOf(r)
  assert.ok(dataOf(by[0].avatar).includes("gitee-stub")); assert.equal(by[1].avatar, undefined); assert.ok(dataOf(by[2].avatar).includes("wx-stub"), "weixin.qq.com 优先于 qq.com")
})

test("头像失败：404、非图片、超 200 KB、文件不存在 → 警告含作者名与原因，该作者不显示头像，页面照常生成；avatar 非字符串退出码 2", async () => {
  const s = await stub({ "/html": { type: "text/html", body: "<html>no</html>" }, "/big": { type: "image/png", body: Buffer.alloc(201 * 1024) } })
  try {
    const sb = sandbox({ system: { author: [{ name: "甲", avatar: s.url("/404") }, { name: "乙", avatar: s.url("/html") }, { name: "丙", avatar: s.url("/big") }, { name: "丁", avatar: "nope.png" }, { name: "戊", avatar: "github" }] } })
    const r = await runAsync(sb, ["render", writeContent(sb), "--no-open"])
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stderr, /author\[0\] 甲: 头像 .*HTTP 404，该作者不显示头像/)
    assert.match(r.stderr, /author\[1\] 乙: 头像 .*不是 PNG \/ JPEG \/ WebP \/ SVG 图片/)
    assert.match(r.stderr, /author\[2\] 丙: 头像 .*超过 200 KB 上限/)
    assert.match(r.stderr, /author\[3\] 丁: 头像 .*文件不存在/)
    const by = bylineOf(r)
    assert.deepEqual(by.map((b: { avatar?: string }) => !!b.avatar), [false, false, false, false, true])
    assert.equal(readdirSync(sb.icons).filter(f => f.endsWith(".tmp")).length, 0, "失败不留临时文件")
  } finally { s.close() }
  const sb = sandbox()
  for (const avatar of [123, true, ["github"]]) {
    writeFileSync(join(sb.home, "config.json"), JSON.stringify({ open: false, author: [{ name: "甲", avatar }] }))
    const r = run(sb, ["render", writeContent(sb), "--no-open"])
    assert.equal(r.status, 2, JSON.stringify(avatar)); assert.match(r.stderr, /author\[0\]\.avatar: 期望 string/)
  }
})

test("头像页面离线：三风格 DOM 里头像 img 是 data: URI，除作者 <a href> 外无 http(s) 资源引用", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const sb = sandbox({ system: { author: [{ name: "甲", url: "https://github.com/a" }, { name: "乙", avatar: '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/x.png"/></svg>' }] } })
  await renderStyles(sb, writeContent(sb), "avatar", (style, html, page, dom) => {
    const imgs = [...dom!.matchAll(/<img[^>]*data-avatar[^>]*>/g)].map(m => m[0])
    assert.equal(imgs.length, 2, style + "：两位作者各一个头像")
    for (const t of imgs) assert.match(t, /src="data:image\//, style)
    const ext = [...dom!.matchAll(/<(\w+)\b[^>]*\s(?:src|href|xlink:href|srcset|poster)="(?:https?:)?\/\/[^"]*"/g)].filter(m => m[1] !== "a")
    assert.deepEqual(ext.map(m => m[0]), [], style + "：外部资源引用")
    assert.ok(!html.includes("evil.example"), style + "：内联 SVG 外部引用已清洗")
  })
})

// ---------- diff 块 ----------
const PATCH = `--- a/config.json
+++ b/config.json
@@ -1,4 +1,4 @@
 {
-  "style": "paper",
+  "style": "sketch",
   "open": false
 }`

test("diff 块：patch 与 before+after 校验、行级增删三风格渲染、页面无外部资源；diff 库按需内联；模板含 diff 渲染", async () => {
  for (const style of sm.STYLES) assert.ok(readFileSync(sm.template(style), "utf8").includes("data-diff"), style + "：模板含 diff 渲染")
  const sb = sandbox()
  for (const [patch, re] of [
    [{ blocks: [{ type: "diff", caption: "x" }] }, /blocks\[0\]: 需要 patch（unified diff 文本）或 before \+ after 两段文本/],
    [{ blocks: [{ type: "diff", caption: "x", patch: "a", before: "b" }] }, /blocks\[0\]: patch 与 before \/ after 只给其一/],
    [{ blocks: [{ type: "diff", caption: "x", before: "b" }] }, /blocks\[0\]: before 与 after 须成对给出/],
    [{ blocks: [{ type: "diff", caption: "x", patch: "a", view: "side" }] }, /blocks\[0\]\.view: 期望 unified \| split/],
  ] as [JPatch, RegExp][]) { const r = run(sb, ["render", writeContent(sb, patch), "--no-open"]); assert.equal(r.status, 2, JSON.stringify(patch)); assert.match(r.stderr, re) }
  const f = writeContent(sb, { blocks: [
    { type: "diff", caption: "补丁", point: "风格改为手绘", patch: PATCH, note: "只改一处配置" },
    { type: "diff", caption: "前后对照", before: "旧文本\n共同行\n", after: "新文本\n共同行\n", view: "split" },
  ] })
  await renderStyles(sb, f, "diff", (style, html, page, dom) => {
    assert.equal(page.blocks[0].type, "diff"); assert.equal(page.blocks[1].view, "split")
    assert.ok(html.includes("风格改为手绘"), style + "：point 已注入页面数据")
    assert.ok(html.includes("DiffStubMarker"), style + "：diff 库经 SHOW_ME_LIB_DIR 内联为 <script>")
    if (!dom) return
    const rows = [...dom.matchAll(/data-diff="(add|del|ctx|gap|empty)"/g)].map(m => m[1])
    assert.ok(rows.includes("del") && rows.includes("add"), style + "：diff 有增删行 " + rows.join(","))
    const ext = [...dom.matchAll(/<(\w+)\b[^>]*\s(?:src|href)="(?:https?:)?\/\/[^"]*"/g)].filter(m => m[1] !== "a")
    assert.deepEqual(ext, [], style + "：外部资源引用")
  })
  // 非法 patch（hunk 行数与声明不符）：页面照常生成，不因解析失败中断
  const bad = writeContent(sb, { blocks: [{ type: "diff", caption: "坏补丁", patch: "--- a\n+++ b\n@@ -1,3 +1,3 @@\n {\n-x\n+y\n }" }] })
  const rb = run(sb, ["render", bad, "--no-open", "--style", "paper", "--out", join(sb.root, "badpatch.html")])
  assert.equal(rb.status, 0, rb.stderr)
  assert.ok(readFileSync(join(sb.root, "badpatch.html"), "utf8").includes("坏补丁"))

  // 未装 diff 库：stderr 一行提示，diff 块降级为无高亮原文，页面照常生成
  const lb = sandbox({ libless: true })
  const r2 = run(lb, ["render", writeContent(lb, { blocks: [{ type: "diff", caption: "缺库补丁", patch: PATCH }] }), "--no-open", "--style", "terminal", "--out", join(lb.root, "nolib.html")])
  assert.equal(r2.status, 0, r2.stderr)
  assert.match(r2.stderr, /diff 未安装/)
  const nh = readFileSync(join(lb.root, "nolib.html"), "utf8")
  assert.ok(!nh.includes("DiffStubMarker"), "缺库页面不含内联库")
})

test("自测不依赖 renderer/node_modules：全部用例 SHOW_ME_LIB_DIR 指向夹具，真实 node_modules 未被动过", () => {
  const sb = sandbox()
  const r = run(sb, ["render", writeContent(sb), "--no-open"])
  assert.equal(r.status, 0, r.stderr)
  assert.ok(sb.env.SHOW_ME_LIB_DIR!.startsWith(sb.base), "SHOW_ME_LIB_DIR 指向用例夹具")
  if (NM_MTIME !== null) assert.equal(statSync(NM_GUARD).mtimeMs, NM_MTIME, "renderer/node_modules 被改动")
})

// ---------- chart 块（ECharts 按需内联） ----------
const LINE_CHART = { type: "chart", caption: "折线", unit: "ms", kind: "line", point: "两阶段都下降",
  series: [{ key: "p50", label: "P50" }, { key: "p95", label: "P95" }],
  data: [{ stage: "前", p50: 120, p95: 300 }, { stage: "后", p50: 80, p95: 210 }] }

test("chart 块：kind 与 sankey/graph 数据校验、ECharts 按需内联、sketch 手绘转换、bar 缺省不内联、未装库降级数据表", async () => {
  const sb = sandbox()
  const bad = (blocks: unknown, re: RegExp) => { const r = run(sb, ["render", writeContent(sb, { blocks }), "--no-open"]); assert.equal(r.status, 2, JSON.stringify(blocks)); assert.match(r.stderr, re) }
  bad([{ type: "chart", caption: "x", unit: "u", kind: "bubble", series: [{ key: "k", label: "K" }], data: [{ stage: "a", k: 1 }] }], /blocks\[0\]\.kind: 期望 bar \| line/)
  bad([{ type: "chart", caption: "x", unit: "u", kind: "sankey", series: [{ key: "k", label: "K" }], data: [{ stage: "a", k: 1 }] }], /kind 为 sankey 时需要 nodes/)

  // kind ≠ bar：三风格内联 echarts（仅 sketch 再带 svg2roughjs），DOM 挂载图表容器
  await renderStyles(sb, writeContent(sb, { blocks: [LINE_CHART] }), "echart", (style, html, page, dom) => {
    assert.ok(html.includes('data-lib="echarts"'), style + "：echarts 库按需内联")
    if (style === "sketch") {
      assert.ok(html.includes('data-lib="svg2roughjs"'), "sketch 额外内联 svg2roughjs")
      if (dom) assert.ok(dom.includes('data-rough="on"'), "sketch 手绘转换已执行")
    } else assert.ok(!html.includes('data-lib="svg2roughjs"'), style + "：非 sketch 不内联 svg2roughjs")
    if (!dom) return
    assert.ok(dom.includes('data-echarts="on"'), style + "：ECharts 容器挂载")
    assert.ok(!dom.includes("data-chart-fallback"), style + "：装库时不降级")
  })

  // kind 缺省（bar）：paper / sketch 走模板内风格自绘（Tufte / xkcd）不内联；terminal / reader 全 kind 走 ECharts
  const f2 = writeContent(sb, { blocks: [{ type: "chart", caption: "柱状", unit: "ms", series: [{ key: "p50", label: "P50" }], data: [{ stage: "x", p50: 1 }] }] })
  for (const [style, want] of [["paper", false], ["sketch", false], ["terminal", true], ["reader", true], ["tiles", true]] as [string, boolean][]) {
    const r2 = run(sb, ["render", f2, "--no-open", "--style", style, "--out", join(sb.root, "bar-" + style + ".html")])
    assert.equal(r2.status, 0, r2.stderr)
    const h2 = readFileSync(join(sb.root, "bar-" + style + ".html"), "utf8")
    assert.equal(h2.includes('data-lib="echarts"'), want, style + "：bar 内联 echarts 与否")
  }

  // 未装 echarts：stderr 提示 + 降级数据表，页面照常生成
  const lb = sandbox({ libless: true })
  await renderStyles(lb, writeContent(lb, { blocks: [LINE_CHART] }), "noech", (style, html, page, dom) => {
    assert.ok(!html.includes('data-lib="echarts"'), style + "：缺库不内联")
    if (!dom) return
    assert.ok(dom.includes("data-chart-fallback"), style + "：降级为数据表")
    assert.ok(!dom.includes('data-echarts="on"'), style + "：无图表容器")
  })
})

// ---------- mermaid 块 ----------
const FLOW_MMD = "flowchart LR\n  A[甲] --> B[乙]"

test("mermaid 块：code 校验、按需内联三风格渲染（sketch handDrawn）、无库降级源码", async () => {
  const sb = sandbox()
  const bad = (blocks: unknown, re: RegExp) => { const r = run(sb, ["render", writeContent(sb, { blocks }), "--no-open"]); assert.equal(r.status, 2, JSON.stringify(blocks)); assert.match(r.stderr, re) }
  bad([{ type: "mermaid", caption: "x" }], /mermaid 块缺少必填字段/)
  bad([{ type: "mermaid", caption: "x", code: "  " }], /mermaid 图源不能为空/)

  await renderStyles(sb, writeContent(sb, { blocks: [{ type: "mermaid", caption: "流程", point: "两步", code: FLOW_MMD }] }), "mmd", (style, html, page, dom) => {
    assert.ok(html.includes('data-lib="mermaid"'), style + "：mermaid 库按需内联")
    if (!dom) return
    assert.ok(dom.includes('data-mermaid="on"'), style + "：mermaid 容器挂载")
    assert.ok(dom.includes('data-mermaid-run="on"'), style + "：mermaid.run 已执行")
    assert.ok(dom.includes(`data-mmd-look="${style === "sketch" ? "handDrawn" : "classic"}"`), style + "：look 跟随风格")
  })

  // 图形库压缩后随页面带着，正文画出来之后才执行，不拖慢第一屏
  const late = join(sb.root, "late.html")
  assert.equal(run(sb, ["render", writeContent(sb, { blocks: [{ type: "mermaid", caption: "流程", point: "两步", code: FLOW_MMD }] }), "--no-open", "--style", "tiles", "--out", late]).status, 0)
  assert.ok(!readFileSync(late, "utf8").includes("MermaidStubMarker"), "页面里只有压缩后的库")
  if (CHROME) assert.deepEqual(await probe(sb, late, "() => ({ text: window.__textFirst, busy: document.querySelector('[data-mermaid]').getAttribute('aria-busy') })", undefined, undefined, undefined,
    "let v;Object.defineProperty(window,'mermaid',{get:()=>v,set:x=>{v=x;window.__textFirst=!!document.querySelector('#main h1')}})", true), { text: true, busy: "false" }, "先有正文，后有图")

  // 未装 mermaid：stderr 提示 + 降级显示源码，页面照常生成
  const lb = sandbox({ libless: true })
  const r = run(lb, ["render", writeContent(lb, { blocks: [{ type: "mermaid", caption: "流程", code: FLOW_MMD }] }), "--no-open", "--style", "paper", "--out", join(lb.root, "nommd.html")])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /mermaid 未安装/)
  const nh = readFileSync(join(lb.root, "nommd.html"), "utf8")
  assert.ok(!nh.includes('data-lib="mermaid"'), "缺库页面不含内联库")
  assert.ok(nh.includes("flowchart LR"), "图源仍注入页面数据")
})

// ---------- 渲染器差距优化：状态徽标 / callout / rootCause / flow 边标注 / 阅读器工具栏 ----------
test("表格状态徽标：✓ / ✗ / ! 前缀渲染 ok / bad / warn 徽标（三风格 DOM）", async () => {
  const sb = sandbox()
  const f = writeContent(sb, { blocks: [
    { type: "heading", text: "对账" },
    { type: "table", caption: "状态表", point: "状态一眼可见", columns: ["库", "状态"], rows: [["主库", "✓ 已入账"], ["副本", "✗ 冻结中"], ["队列", "! 待确认"]] },
  ] })
  await renderStyles(sb, f, "badge", (style, html, page, dom) => {
    if (!dom) return
    for (const [tone, label] of [["ok", "已入账"], ["bad", "冻结中"], ["warn", "待确认"]] as [string, string][]) {
      assert.ok(dom.includes(`<span data-badge="${tone}">${label}</span>`), style + `：缺 ${tone} 徽标`)
    }
  })
})

const CALLOUT = { type: "callout", tone: "warn", title: "冻结不影响资金安全", body: "资金停在平台结算户，未丢失。" }
const RC = "根因是仓外同步程序写入"
// 页内探针：读 callout / rootCause / flow 失败节点与边标注 / 工具栏 / 正文行距
const NEWBLOCK_FN = String(() => {
  const p = document.querySelector("[data-content] p")
  return {
    callout: document.querySelector('[data-callout="warn"]')?.textContent ?? null,
    rc: document.querySelector("[data-rootcause]")?.textContent ?? null,
    failNode: document.querySelectorAll('[data-flow] [data-flow-node][data-fail]').length,
    decision: [...document.querySelectorAll('[data-flow] [data-flow-node][data-decision]')].map(x => (x.textContent ?? "").trim()),
    edgeLabel: document.querySelector('[data-flow] [data-edge-label]')?.textContent?.trim() ?? null,
    edgeLabels: [...document.querySelectorAll('[data-flow] [data-edge-label]')].map(x => (x.textContent ?? "").trim()).filter(Boolean),
    toolbar: !!document.querySelector("[data-toolbar]"),
    lh: p ? getComputedStyle(p).lineHeight : null, fs: p ? getComputedStyle(p).fontSize : null,
  }
})

test("callout / summary.rootCause / flow 失败节点与边标注 / 工具栏与正文行距：真实内容三风格渲染", async () => {
  const sb = sandbox()
  const f = writeContent(sb, {
    summary: { point: "RCOK", text: "摘要。", points: ["要点一"], rootCause: RC },
    blocks: [
      { ...CALLOUT },
      { type: "callout", tone: "info", title: "中性提示", body: "说明文字。" },
      { type: "callout", tone: "ok", title: "肯定结论", body: "已确认。" },
      { type: "flow", caption: "链路", nodes: [{ id: "a", label: "甲", detail: "a", fail: true, shape: "decision" }, { id: "b", label: "乙", detail: "b" }, { id: "c", label: "丙", detail: "c" }], edges: [{ from: "a", to: "b", label: "未落库", fail: true }, { from: "a", to: "c", label: "跳过中转" }] },
    ],
  })
  await renderStyles(sb, f, "gap", async (style, html) => {
    assert.ok(html.includes('"type":"callout","tone":"warn"') && html.includes('"rootCause"') && html.includes('"edges":[{"from":"a","to":"b"'), style + "：真实内容通过 CLI 校验并注入")
    const path = join(sb.root, "gap-" + style + ".html")
    const x = await probe(sb, path, NEWBLOCK_FN)
    assert.ok(x, style + "：未取到探针结果")
    assert.match(x.callout, /冻结不影响资金安全/, style + "：callout 标题")
    assert.match(x.callout, /未丢失/, style + "：callout 正文")
    assert.ok(String(x.rc).includes(RC), style + "：rootCause 渲染")
    assert.equal(x.edgeLabel, "未落库", style + "：flow 边标注")
    assert.deepEqual(x.edgeLabels.sort(), ["未落库", "跳过中转"], style + "：相邻与非相邻边标注都渲染")
    assert.ok(x.failNode >= 1, style + "：失败节点标记（data-fail）")
    assert.equal(x.decision.length, 1, style + "：判断节点（shape=decision）")
    assert.match(x.decision[0], /甲/, style + "：判断节点是甲")
    assert.ok(x.toolbar, style + "：工具栏存在")
    const ratio = parseFloat(x.lh) / parseFloat(x.fs)
    assert.ok(ratio >= 1.6 && ratio <= (style === "tiles" ? 1.81 : 1.7), style + "：正文行距 " + ratio.toFixed(2))
  })
})

// ---------- flow / graph 自绘：不内联 mermaid 库，DOM 有判断 / 失败 / 标注 ----------
const FG_CONTENT = { blocks: [
  { type: "heading", text: "链路" },
  { type: "flow", caption: "链路", point: "乙处分叉", nodes: [{ id: "a", label: "请求进入", detail: "校验" }, { id: "b", label: "是否合法", detail: "判断", shape: "decision" }, { id: "c", label: "落库失败", detail: "冻结", fail: true }, { id: "d", label: "通知", detail: "推送" }],
    edges: [{ from: "a", to: "b", label: "通过校验" }, { from: "b", to: "c", label: "否", fail: true }, { from: "b", to: "d", label: "是" }, { from: "d", to: "a", label: "重试回路" }] },
  { type: "graph", caption: "依赖", point: "甲调乙", nodes: [{ id: "x", label: "甲" }, { id: "y", label: "乙" }], edges: [{ from: "x", to: "y", label: "调用" }] },
] }
const FG_FN = String(() => ({
  nodes: document.querySelectorAll("[data-flow] [data-flow-node]").length,
  decision: [...document.querySelectorAll("[data-flow] [data-flow-node][data-decision]")].map(x => (x.textContent ?? "").trim()),
  failNodes: [...document.querySelectorAll("[data-flow] [data-flow-node][data-fail]")].map(x => (x.textContent ?? "").trim()),
  failEdges: document.querySelectorAll("[data-flow] [data-flow-edge][data-fail]").length,
  labels: [...document.querySelectorAll("[data-flow] [data-edge-label]")].map(x => (x.textContent ?? "").trim()).sort(),
  svgs: document.querySelectorAll("[data-flow] svg").length,
}))

test("flow + graph 页面：不含 mermaid 库、体积 < 1.5MB，DOM 有 svg 节点 / 判断节点 / 失败标记 / 连线标签（三风格，headless）", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const sb = sandbox()
  const f = writeContent(sb, FG_CONTENT)
  await renderStyles(sb, f, "fg", async (style, html) => {
    assert.ok(!html.includes('data-lib="mermaid"'), style + "：未内联 mermaid 库")
    assert.ok(Buffer.byteLength(html) < 1_500_000, style + "：体积 " + Buffer.byteLength(html))
    const x = await probe(sb, join(sb.root, "fg-" + style + ".html"), FG_FN)
    assert.ok(x, style + "：未取到探针结果")
    assert.equal(x.svgs, 1, style + "：flow svg 渲染")
    assert.equal(x.nodes, 4, style + "：flow 节点数")
    assert.ok(x.decision.length === 1 && x.decision[0].includes("是否合法"), style + "：判断节点 " + JSON.stringify(x.decision))
    assert.ok(x.failNodes.length === 1 && x.failNodes[0].includes("落库失败"), style + "：失败节点 " + JSON.stringify(x.failNodes))
    assert.equal(x.failEdges, 1, style + "：失败边")
    assert.deepEqual(x.labels, ["否", "是", "通过校验", "重试回路"].sort(), style + "：连线标签")
  })
})


// ---------- flow 布局（dagre）：只画源里的边、不重叠、线型可区分；夹具虚构：两个连通分量、两个判断共享汇点、一个失败节点、一条回边 ----------
const FLOW_MD = "---\ntitle: 夹具\ntopic: fx\ntype: explain\npoint: 虚构拓扑\nsummary: 虚构同拓扑夹具。\n---\n" + "## 流程\n\n" + "```flow caption=\"虚构拓扑\" point=\"两个分量\"\n(收到请求) -> 计数加一\n计数加一 -> (处理完成释放)\n每轮扫描 -> 写本地快照\n写本地快照 -> 汇总快照\n汇总快照 -> {超过阈值且未标记?}\n{超过阈值且未标记?} -> 执行降级: 是\n{超过阈值且未标记?} -> (等下一轮): 否\n执行降级 -> 已降级过?\n已降级过? -> (等下一轮): 是\n已降级过? -> 双写状态: 否\n双写状态 -> [失败] 清标记重试\n[失败] 清标记重试 -> 每轮扫描: 下轮重试\n```\n"
const FLOW_SRC_EDGES = 12, FLOW_DECISIONS = 2
const FLOW_LAYOUT_FN = String(() => {
  const svg = document.querySelector("[data-flow] svg")!
  const edges = [...svg.querySelectorAll("path[data-flow-edge]")] as SVGPathElement[]
  const polys = edges.map(p => {
    const pts = [...p.getAttribute("d")!.matchAll(/([MLQ])([-\d.e]+),([-\d.e]+)(?: ([-\d.e]+),([-\d.e]+))?/g)].map(m => (m[1] === "Q" ? [+m[4]!, +m[5]!] : [+m[2]!, +m[3]!]) as [number, number])
    return pts
  })
  // 共线重叠：水平 / 竖直线段同坐标且区间相交 > 1px
  let overlaps = 0
  const segs = polys.map(pts => pts.slice(1).map((q, i) => [pts[i]!, q] as [[number, number], [number, number]]))
  for (let a = 0; a < segs.length; a++) for (let b = a + 1; b < segs.length; b++) for (const [p1, p2] of segs[a]!) for (const [q1, q2] of segs[b]!) {
    for (const k of [0, 1]) {
      const o = 1 - k
      if (Math.abs(p1[k] - p2[k]) < 0.5 && Math.abs(q1[k] - q2[k]) < 0.5 && Math.abs(p1[k] - q1[k]) < 0.5) {
        const lo = Math.max(Math.min(p1[o], p2[o]), Math.min(q1[o], q2[o])), hi = Math.min(Math.max(p1[o], p2[o]), Math.max(q1[o], q2[o]))
        if (hi - lo > 1) overlaps++
      }
    }
  }
  const hit = (r: DOMRect, x: number, y: number) => x > r.x && x < r.x + r.width && y > r.y && y < r.y + r.height
  const nodeBoxes = [...svg.querySelectorAll("[data-flow-node]")].map(n => (n as SVGGraphicsElement).getBBox())
  let labelOnNode = 0, labelOnOtherEdge = 0
  const rects = [...svg.querySelectorAll("rect[data-edge-label-rect]")] as SVGGraphicsElement[]
  for (const r of rects) {
    const b = r.getBBox()
    for (const nb of nodeBoxes) if (b.x < nb.x + nb.width && nb.x < b.x + b.width && b.y < nb.y + nb.height && nb.y < b.y + b.height) labelOnNode++
    for (const p of edges) {
      if (p.getAttribute("data-i") === r.getAttribute("data-i")) continue
      const L = p.getTotalLength()
      for (let s = 0; s <= L; s += 2) { const q = p.getPointAtLength(s); if (hit(b, q.x, q.y)) { labelOnOtherEdge++; break } }
    }
  }
  const info = edges.map(p => ({ neg: p.hasAttribute("data-neg"), back: p.hasAttribute("data-back"), dash: p.getAttribute("stroke-dasharray"), stroke: p.getAttribute("stroke") }))
  return {
    edges: edges.length, overlaps, labelOnNode, labelOnOtherEdge, info, labels: rects.length,
    decisions: svg.querySelectorAll("[data-flow-node][data-decision]").length, nodes: svg.querySelectorAll("[data-flow-node]").length,
  }
})
test("flow 布局：边数 = 源边数、线段无共线重叠、标签不压节点与他边、否边 / 回边线型可区分、判断节点只按源语法（真实 dagre 包，三风格，headless）", { skip: (!existsSync(CHROME) || !existsSync(DAGRE_DIST)) && "缺 Chrome 或 renderer/dist/lib-dagre.js" }, async () => {
  const sb = sandbox()
  const f = join(sb.root, "flowfx.md")
  writeFileSync(f, FLOW_MD)
  for (const style of sm.STYLES) {
    const out = join(sb.root, "flowfx-" + style + ".html")
    const r = run(sb, ["render", f, "--no-open", "--style", style, "--out", out])
    assert.equal(r.status, 0, r.stderr)
    const x = await probe(sb, out, FLOW_LAYOUT_FN, "1280,2400", 1500, 5000)
    assert.ok(x, style + "：未取到探针结果")
    assert.equal(x.edges, FLOW_SRC_EDGES, style + "：边数 = 源边数（无假边）")
    assert.equal(x.nodes, 12, style + "：节点数")
    assert.equal(x.overlaps, 0, style + "：线段共线重叠数")
    assert.equal(x.labelOnNode, 0, style + "：标签压节点数")
    assert.equal(x.labelOnOtherEdge, 0, style + "：标签压他边数")
    assert.equal(x.decisions, FLOW_DECISIONS, style + "：判断节点数 = 源里写成判断的节点数")
    const neg = x.info.filter((e: any) => e.neg && !e.back), yes = x.info.filter((e: any) => !e.neg && !e.back && !e.dash)
    assert.ok(neg.length >= 2 && yes.length >= 1, style + "：有否边与实线边")
    assert.ok(neg.every((e: any) => e.dash), style + "：否边带 dasharray")
    assert.ok(neg[0].dash !== yes[0].dash || neg[0].stroke !== yes[0].stroke, style + "：否边与是边线型不同")
    const back = x.info.filter((e: any) => e.back)
    assert.ok(back.length === 1 && back[0].dash, style + "：回边有 dasharray")
  }
})
test("无 flow 块的页面不内联 dagre；flow 块页面内联", () => {
  const sb = sandbox()
  const f = writeContent(sb)
  const none = join(sb.root, "none.json")
  writeFileSync(none, JSON.stringify({ ...CONTENT, blocks: [{ type: "heading", text: "节" }, { type: "paragraph", text: "正文" }] }))
  const mark = "showmeDagre"
  for (const style of sm.STYLES) {
    const a = run(sb, ["render", none, "--no-open", "--style", style, "--out", join(sb.root, "nd-" + style + ".html")])
    assert.equal(a.status, 0, a.stderr)
    const htmlA = readFileSync(join(sb.root, "nd-" + style + ".html"), "utf8")
    // 模板自身读 window.showmeDagre 一次；内联包会再带赋值，总计数 > 模板基线
    const base = count(readFileSync(sm.template(style), "utf8"), mark)
    assert.equal(count(htmlA, mark), base, style + "：无 flow 页面不含 dagre 包")
    const b = run(sb, ["render", f, "--no-open", "--style", style, "--out", join(sb.root, "wd-" + style + ".html")])
    assert.equal(b.status, 0, b.stderr)
    if (existsSync(DAGRE_DIST)) assert.ok(count(readFileSync(join(sb.root, "wd-" + style + ".html"), "utf8"), mark) > base, style + "：flow 页面内联 dagre 包")
  }
})

test("lint：code 块（text / 缺省 lang）内的 ASCII 流程图警告「流程图请用 flow 块」", () => {
  const sb = sandbox()
  const asc = "[A] --> [B]\n  |\n  v\n[C]"
  const f = writeContent(sb, { blocks: [{ type: "code", caption: "流程", lang: "text", filename: "a.txt", code: asc }, { type: "code", caption: "真代码", lang: "bash", filename: "a.sh", code: "a --> b" }, { type: "code", caption: "普通文本", lang: "text", filename: "b.txt", code: "hello\nworld" }] })
  const r = run(sb, ["render", f, "--no-open", "--no-brief"])
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual([...r.stderr.matchAll(/警告: .*blocks\[(\d+)\]: code 块内是 ASCII 流程图，流程图请用 flow 块/g)].map(m => m[1]), ["0"])
  const strict = run(sb, ["render", f, "--no-open", "--no-brief", "--lint", "strict"])
  assert.equal(strict.status, 2); assert.match(strict.stderr, /流程图请用 flow 块/)
})

test("工具栏：A+ 放大根字号并持久化、复制源数据写剪贴板、@media print 隐藏工具栏（headless Chrome DOM 断言）", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const sb = sandbox()
  const f = writeContent(sb)
  const r = run(sb, ["render", f, "--no-open", "--style", "paper", "--out", join(sb.root, "ui.html")])
  assert.equal(r.status, 0, r.stderr)
  const src = JSON.parse(r.stdout).path as string
  const html = readFileSync(src, "utf8")
  // 内嵌源数据节点：完整内容 JSON，可解析且与输入文件一致
  const sourceText = /<script type="application\/json" id="source-data">([\s\S]*?)<\/script>/.exec(html)![1]
  assert.deepEqual(JSON.parse(sourceText), JSON.parse(readFileSync(f, "utf8")), "source-data = 完整内容 JSON")
  // headless + virtual time 下多个顶层定时器不触发：单击回调内嵌套定时器收尾；navigator.clipboard 是原型只读
  // getter，测试桩用 defineProperty 装；React 合成事件用 dispatchEvent(bubbles) 触发
  const UI = '<script>setTimeout(()=>{try{Object.defineProperty(navigator,"clipboard",{value:{writeText:t=>{window.__copied=(window.__copied||0)+t.length;return Promise.resolve()}},configurable:true});' +
    'const click=el=>el.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true}));click(document.querySelector(\'[data-zoom="in"]\'));' +
    'setTimeout(()=>{document.body.setAttribute("data-mid",document.documentElement.style.getPropertyValue("--showme-zoom"));click(document.querySelector(\'[data-zoom="out"]\'));click(document.querySelector(\'[data-copy-source]\'));' +
    'setTimeout(()=>document.body.setAttribute("data-res",JSON.stringify({rootFs:parseFloat(getComputedStyle(document.documentElement).fontSize),zoom:document.documentElement.style.getPropertyValue("--showme-zoom"),stored:localStorage.getItem("showme-zoom"),copied:window.__copied||0,err:window.__err||null})),600)},600)}catch(e){window.__err=String(e)}},1500)</script>'
  const path = join(sb.root, "ui2.html")
  writeFileSync(path, html.replace("</body>", UI + "</body>"))
  const dom = await new Promise<string>((ok, no) => execFile(CHROME, ["--headless=new", "--accept-lang=zh-CN", "--disable-gpu", "--use-mock-keychain", "--user-data-dir=" + join(sb.base, "chrome-ui"), "--window-size=1280,900", "--virtual-time-budget=6000", "--dump-dom", "file://" + path],
    { timeout: 60000, maxBuffer: 64 << 20 }, (e, out) => (e ? no(e) : ok(out ?? ""))))
  const m = /data-res="([^"]*)"/.exec(dom)
  assert.ok(m, "未取到探针结果")
  const mid = /data-mid="([^"]*)"/.exec(dom)
  assert.ok(mid, "未取到 A+ 中间态")
  const x = JSON.parse(m[1].replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"))
  assert.ok(!x.err, "页内无脚本错误：" + x.err)
  assert.equal(mid![1], "1.15", "A+ 一次 = 1.15")
  assert.equal(x.zoom, "1", "A− 一次回到 1")
  assert.equal(x.stored, "1", "字号持久化到 localStorage")
  assert.ok(Math.abs(x.rootFs - 16) < 0.5, "根字号随 CSS 变量缩放： " + x.rootFs)
  assert.equal(x.copied, sourceText.length, "复制源数据 = source-data 内嵌内容 JSON 全文")
  assert.match(html, /@media print/)
})

// ---------- 视觉缺陷回归：无字面井号 / flow 边标注避让与防裁 / mermaid timeline 深色配色 ----------
// 页内探针：①标题/要点行不以 # / ## 开头 ②flow 边标注包围盒与节点文字不相交且不出画布 ③svg 容器无横向溢出 ④timeline 无纯黑填充
const POLISH_FN = String(() => {
  const inter = (a: DOMRect, b: DOMRect) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1
  // flow 自绘：边标注取 [data-edge-label]，节点文字取 [data-flow-node] text
  const label = document.querySelector('[data-flow] [data-edge-label]')
  const svg = label ? (label.closest("svg") as SVGSVGElement) : null
  const box = svg ? svg.parentElement!.getBoundingClientRect() : null
  const nodeTexts = svg ? [...svg.querySelectorAll("[data-flow-node] text")].filter(n => (n.textContent ?? "").trim()) : []
  const labels = svg ? [...svg.querySelectorAll("[data-edge-label]")].map(t => {
    const r = t.getBoundingClientRect()
    return {
      label: (t.textContent ?? "").trim().slice(0, 24),
      overlap: nodeTexts.filter(n => inter(r, n.getBoundingClientRect())).length,
      inBox: box ? r.left >= box.left - 1 && r.right <= box.right + 1 : false,
    }
  }) : []
  const mer = [...document.querySelectorAll('[data-block="mermaid"] [data-mermaid="on"] rect, [data-block="mermaid"] [data-mermaid="on"] path, [data-block="mermaid"] [data-mermaid="on"] circle, [data-block="mermaid"] [data-mermaid="on"] polygon')]
    .map(e => getComputedStyle(e).fill)
  return {
    hash: document.body.innerText.split("\n").filter(l => /^#{1,2} /.test(l)),
    labels,
    clip: svg ? svg.parentElement!.scrollWidth - svg.parentElement!.clientWidth : -1,
    black: mer.filter(f => f === "rgb(0, 0, 0)" || f === "#000" || f === "black").length,
    merCount: mer.length,
    // mermaid 配色融入主题：实心填充去重、盒内文字色、页面前景/卡片底色作对照
    merFills: [...new Set(mer.filter(f => f && f !== "none"))],
    merText: [...new Set([...document.querySelectorAll('[data-block="mermaid"] [data-mermaid="on"] text')].map(t => getComputedStyle(t).fill))],
    pageFg: getComputedStyle(document.querySelector("[data-content] p") ?? document.body).color,
    termPoint: [...document.querySelectorAll("[data-point]")].map(e => e.textContent),
  }
})

test("视觉缺陷回归：①无字面井号标题/要点 ②flow 边标注不压节点文字不出画布 ③svg 容器无横向溢出 ④mermaid timeline 无纯黑/高饱和糖果填充且文字随前景（三风格 × 深浅主题，headless）", { skip: (!existsSync(CHROME) || !existsSync(NM_DIR)) && "缺 Chrome 或真实 renderer/node_modules" }, async () => {
  for (const theme of ["dark", "light"] as const) {
  const sb = sandbox({ system: { theme } })
  // mermaid timeline 要真渲染：这一例指向真实 renderer/node_modules（只读，不动基线 mtime）
  const env = { ...sb.env, SHOW_ME_LIB_DIR: NM_DIR }
  const f = writeContent(sb, { blocks: [
    { type: "heading", text: "结算现状" },
    { type: "table", caption: "对账", point: "MySQL 已结算，CK 冻结中", columns: ["库", "状态"], rows: [["MySQL", "✓ 已结算"], ["CK", "✗ 冻结中"]] },
    // 6 节点保证三风格都是多行布局：sketch 的 minScale 缩放会放更多列，单行布局里跨节点直连无行间空隙可避让（figures.tsx 已知 shortcut）
    { type: "flow", caption: "机制", nodes: [
      { id: "n1", label: "请求进入", detail: "参数校验" }, { id: "n2", label: "结算处理", detail: "写流水" }, { id: "n3", label: "失败分支", detail: "冻结账户" },
      { id: "n4", label: "归档收尾", detail: "记录结果" }, { id: "n5", label: "对账复核", detail: "核对流水" }, { id: "n6", label: "通知下游", detail: "推送结果" },
    ], edges: [
      { from: "n1", to: "n2", label: "相邻标注" },
      { from: "n1", to: "n3", label: "跨节点标注", fail: true },
      { from: "n5", to: "n6", label: "靠右长标注：写入冻结台账并通知下游" },
    ] },
    { type: "mermaid", caption: "时间线", code: "timeline\n    title 结算时间线\n    section 已结算\n      MySQL 切流 : 完成校验\n    section 冻结中\n      CK 观察期 : 保持只读" },
  ] })
  for (const style of sm.STYLES) {
    const r = spawnSync(process.execPath, [CLI, "render", f, "--no-open", "--style", style, "--out", join(sb.root, "polish-" + style + ".html")], { cwd: sb.root, env, encoding: "utf8" })
    assert.equal(r.status, 0, r.stderr)
    // mermaid 5.7MB 内联脚本解析重，探针延时与虚拟时间预算调大
    const x = await probe(sb, JSON.parse(r.stdout).path, POLISH_FN, "1280,900", 8000, 60000)
    assert.ok(x, style + "：未取到探针结果")
    assert.deepEqual(x.hash, [], style + "：可见文本无井号前缀行 " + JSON.stringify(x.hash))
    assert.ok(x.termPoint.every((t: string) => !t.startsWith("#")), style + "：point 无井号前缀 " + JSON.stringify(x.termPoint))
    assert.ok(x.labels.length >= 3, style + "：边标注数 " + x.labels.length)
    for (const l of x.labels) {
      assert.equal(l.overlap, 0, style + `：标注「${l.label}」压到 ${l.overlap} 个节点文字`)
      assert.ok(l.inBox, style + `：标注「${l.label}」超出画布`)
    }
    assert.ok(x.clip <= 1, style + "：svg 容器横向溢出 " + x.clip)
    assert.ok(x.merCount > 0, theme + "/" + style + "：timeline 未渲染出图形")
    assert.equal(x.black, 0, theme + "/" + style + "：timeline 含纯黑填充 " + x.black + "/" + x.merCount)
    // ⑤融入主题：实心填充全部低饱和（无 mermaid 糖果分区色），盒内文字只用前景色或中性色
    assert.ok(x.merFills.length > 0, theme + "/" + style + "：timeline 无实心填充可断言")
    const sat = (c: string) => { const m = /rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(c); if (!m) return 0; const [r, g, b] = [+m[1], +m[2], +m[3]].map(v => v / 255); const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); return mx && d / mx <= 0.25 ? 0 : d }
    // 判「糖果色」：相对饱和度 >0.25 且通道差（绝对彩量）>0.08——深底微染面板（通道差小）不算糖果，亮蓝通道差 0.62 拦下
    assert.deepEqual(x.merFills.filter((c: string) => sat(c) > 0.25), [], theme + "/" + style + "：timeline 含高饱和糖果填充 " + JSON.stringify(x.merFills))
    assert.ok(x.merText.length > 0, theme + "/" + style + "：timeline 无文字可断言")
    assert.deepEqual(x.merText.filter((c: string) => c !== x.pageFg && sat(c) > 0.25), [], theme + "/" + style + "：盒内文字偏离前景色 " + JSON.stringify({ text: x.merText, fg: x.pageFg }))
  }
  }
})

// ---------- 视觉打磨批 2：timeline 块 / 列表符 / 去双框 ----------
// 页内探针：timeline 排版组件（非 svg 画图）、列表标记非字面「-」、自带卡片形本的块外层无第二层边框、整页无横溢
const POLISH2_FN = String(() => {
  const bw = (sel: string) => {
    const el = document.querySelector(sel)
    return el ? getComputedStyle(el).borderTopWidth + "/" + getComputedStyle(el).borderLeftWidth : null
  }
  return {
    tl: !!document.querySelector('[data-block="timeline"] [data-timeline]'),
    tlItems: [...document.querySelectorAll('[data-block="timeline"] [data-timeline] li')].length,
    tlDots: [...document.querySelectorAll('[data-block="timeline"] [data-timeline-dot]')].length,
    tlSvg: [...document.querySelectorAll('[data-block="timeline"] svg')].length,
    tlText: (document.querySelector('[data-block="timeline"]')?.textContent ?? "").slice(0, 80),
    markers: [...document.querySelectorAll('[data-block="list"] li > :first-child')].map(e => (e.textContent ?? "").trim()),
    wrap: { table: bw('[data-block="table"]'), code: bw('[data-block="code"]'), callout: bw('[data-block="callout"]') },
    card: { table: !!document.querySelector('[data-block="table"] [data-slot="card"]'), code: !!document.querySelector('[data-block="code"] [data-slot="card"]') },
    ovf: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }
})

const POLISH2_TL = { type: "timeline", title: "排查经过", events: [
  { time: "10:00", text: "主库写入成功" },
  { time: "10:02", text: "副本仍未更新", tone: "warn" },
  { time: "10:05", text: "确认数据丢失", tone: "bad" },
] }

test("timeline 块 CLI 校验：缺 events / 非法 tone 报错（退出码 2）", () => {
  const sb = sandbox()
  const bad = run(sb, ["render", writeContent(sb, { blocks: [{ type: "timeline" }] }), "--no-open"])
  assert.equal(bad.status, 2); assert.match(bad.stderr, /timeline 块缺少必填字段/)
  const bad2 = run(sb, ["render", writeContent(sb, { blocks: [{ type: "timeline", events: [{ time: "10:00", text: "x", tone: "info" }] }] }), "--no-open"])
  assert.equal(bad2.status, 2); assert.match(bad2.stderr, /tone\?: ok \| warn \| bad/)
})

test("timeline 排版组件 / 列表符 / 自卡片块无第二层边框：真实内容三风格 headless 断言", async () => {
  const sb = sandbox()
  const f = writeContent(sb, { blocks: [
    { type: "heading", text: "排查" },
    { type: "paragraph", text: "结论先行，证据随后。" },
    { type: "list", items: [{ text: "要点甲" }, { title: "乙", text: "要点乙" }] },
    { ...POLISH2_TL },
    { type: "table", caption: "对照", columns: ["库", "状态"], rows: [["主库", "✓ 已入账"]] },
    { type: "code", caption: "核查", lang: "bash", filename: "check.sh", code: "echo hi" },
    { type: "callout", tone: "warn", title: "别再重试", body: "会重复扣款。" },
  ] })
  await renderStyles(sb, f, "polish2", async (style, html) => {
    assert.ok(html.includes('"type":"timeline"') && html.includes('"tone":"warn"'), style + "：timeline 通过 CLI 校验并注入")
    const path = join(sb.root, "polish2-" + style + ".html")
    for (const size of ["1280,900", "390,844"]) {
      const x = await probe(sb, path, POLISH2_FN, size)
      assert.ok(x, style + "：未取到探针结果 " + size)
      assert.ok(x.tl && x.tlItems === 3 && x.tlDots === 3, style + "：timeline 渲染为排版组件（3 事件 3 圆点）")
      assert.equal(x.tlSvg, 0, style + "：timeline 不走 svg 画图")
      assert.match(x.tlText, /10:00/); assert.match(x.tlText, /副本仍未更新/)
      assert.ok(!x.markers.includes("-"), style + "：列表标记无字面连字符 " + JSON.stringify(x.markers))
      if (style === "paper") {
        assert.equal(x.wrap.table, "0px/0px", style + "：表格自带框线，上方不再加分隔线")      } else {
        assert.equal(x.wrap.table, "0px/0px", style + "：table 外层无边框（自卡片）")
        assert.equal(x.wrap.code, "0px/0px", style + "：code 外层无边框（自卡片）")
        assert.equal(x.wrap.callout, "0px/0px", style + "：callout 外层无边框（自带框）")
        if (style === "terminal") assert.ok(x.card.table && x.card.code, style + "：内层窗口卡片仍在")
      }
      assert.ok(x.ovf <= 1, style + "：整页无横溢 " + size + " ovf=" + x.ovf)
    }
  })
})


test("render 参数：--audience 覆盖内容 audience、非法值 exit 2；--replace 原地覆盖不升版本；--out 与 --replace 互斥", () => {
  const sb = sandbox()
  const f = writeContent(sb, { audience: "backend" })
  const r1 = run(sb, ["render", f, "--no-open", "--audience", "kid-5"])
  assert.equal(r1.status, 0, r1.stderr)
  const p1 = JSON.parse(r1.stdout).path
  assert.equal(pageData(readFileSync(p1, "utf8")).audience, "kid-5")
  const bad = run(sb, ["render", f, "--no-open", "--audience", "ceo"])
  assert.equal(bad.status, 2); assert.match(bad.stderr, /--audience: 期望 .*kid-5/)
  const r2 = JSON.parse(run(sb, ["render", f, "--no-open"]).stdout)
  assert.equal(r2.version, 2)
  const r3 = run(sb, ["render", writeContent(sb, { title: "改过的标题" }), "--no-open", "--replace", r2.path])
  assert.equal(r3.status, 0, r3.stderr)
  const o3 = JSON.parse(r3.stdout)
  assert.equal(o3.path, r2.path); assert.equal(o3.version, 2)
  const pd = pageData(readFileSync(r2.path, "utf8"))
  assert.equal(pd.title, "改过的标题"); assert.equal(pd.meta.version, 2); assert.equal(pd.showme.prev, "demo-v1.html")
  assert.ok(!existsSync(join(dirname(r2.path), "demo-v3.html")))
  const both = run(sb, ["render", f, "--no-open", "--replace", r2.path, "--out", join(sb.root, "x.html")])
  assert.equal(both.status, 2); assert.match(both.stderr, /--out 与 --replace 只给其一/)
  // 自定义文件名（不带 -vN）也原地覆盖，不另写 demo-vN.html
  const custom = join(sb.root, "custom.html")
  assert.equal(run(sb, ["render", f, "--no-open", "--out", custom]).status, 0)
  const vC = pageData(readFileSync(custom, "utf8")).meta.version
  const rc = JSON.parse(run(sb, ["render", f, "--no-open", "--replace", custom]).stdout)
  assert.equal(rc.path, custom); assert.equal(rc.version, vC)
  const miss = run(sb, ["render", f, "--no-open", "--replace", join(sb.root, "nope.html")])
  assert.equal(miss.status, 2); assert.match(miss.stderr, /--replace: 文件不存在/)
})

test("文字检查：套话与多图少字默认警告；--lint strict 不出页；--no-brief 只关少图检查；--lint off 全关", () => {
  const sb = sandbox()
  const f = writeContent(sb, { blocks: [{ type: "heading", text: "只有字" }, { type: "paragraph", text: "值得注意的是，构建从 9 分钟降到 3 分钟。" }] })
  const out = join(sb.root, "lint.html")
  const warn = run(sb, ["render", f, "--no-open", "--out", out])
  assert.equal(warn.status, 0, warn.stderr)
  assert.match(warn.stderr, /blocks\[1\]\.text: 套话「值得注意的是」/)
  assert.match(warn.stderr, /blocks: 多图少字：全页没有图或表/)
  const strict = run(sb, ["render", f, "--no-open", "--out", join(sb.root, "strict.html"), "--lint", "strict"])
  assert.equal(strict.status, 2); assert.match(strict.stderr, /--lint strict：有以上问题不出页/)
  assert.ok(!existsSync(join(sb.root, "strict.html")))
  const nb = run(sb, ["render", f, "--no-open", "--out", out, "--no-brief"])
  assert.equal(nb.status, 0); assert.ok(nb.stderr.includes("套话")); assert.ok(!nb.stderr.includes("多图少字"))
  const off = run(sb, ["render", f, "--no-open", "--out", out, "--lint", "off"])
  assert.equal(off.status, 0); assert.ok(!off.stderr.includes("套话") && !off.stderr.includes("多图少字"), off.stderr)
  const badLv = run(sb, ["render", f, "--no-open", "--lint", "loud"])
  assert.equal(badLv.status, 2); assert.match(badLv.stderr, /--lint: 期望 off \| warn \| strict/)
  // 代码块里的禁用词不算套话；附录节不要求图
  const g = writeContent(sb, { blocks: [{ type: "heading", text: "附", appendix: true }, { type: "paragraph", text: "原文" }, { type: "code", caption: "c", lang: "txt", filename: "a", code: "总之" }] })
  const ok = run(sb, ["render", g, "--no-open", "--out", out])
  assert.equal(ok.status, 0); assert.ok(!ok.stderr.includes("套话") && !ok.stderr.includes("多图少字"), ok.stderr)
})

test("code 块 src + lines：CLI 读文件填 code，filename 缺省取 src；越界行号、项目根外、code 与 src 同给报错", () => {
  const sb = sandbox()
  writeFileSync(join(sb.root, "a.ts"), "l1\nl2\nl3\nl4\n")
  const blk = (x: object) => writeContent(sb, { blocks: [{ type: "heading", text: "码" }, { type: "code", caption: "c", lang: "ts", ...x }] })
  const out = join(sb.root, "code.html")
  const r = run(sb, ["render", blk({ src: "a.ts", lines: "2-3" }), "--no-open", "--out", out])
  assert.equal(r.status, 0, r.stderr)
  const b = pageData(readFileSync(out, "utf8")).blocks[1]
  assert.equal(b.code, "l2\nl3"); assert.equal(b.filename, "a.ts:2-3"); assert.equal(b.src, undefined)
  const whole = run(sb, ["render", blk({ src: "a.ts", filename: "名" }), "--no-open", "--out", out])
  assert.equal(whole.status, 0, whole.stderr)
  const wb = pageData(readFileSync(out, "utf8")).blocks[1]
  assert.equal(wb.code, "l1\nl2\nl3\nl4"); assert.equal(wb.filename, "名")
  const far = run(sb, ["render", blk({ src: "a.ts", lines: "3-9" }), "--no-open", "--out", out])
  assert.equal(far.status, 2); assert.match(far.stderr, /lines: 超出范围，文件共 4 行/)
  writeFileSync(join(sb.base, "outside.ts"), "secret")
  const esc = run(sb, ["render", blk({ src: "../outside.ts" }), "--no-open", "--out", out])
  assert.equal(esc.status, 2); assert.match(esc.stderr, /src: 路径必须在项目根/)
  const both = run(sb, ["render", blk({ src: "a.ts", code: "x", filename: "f" }), "--no-open", "--out", out])
  assert.equal(both.status, 2); assert.match(both.stderr, /code 与 src 只给其一/)
  const badL = run(sb, ["render", blk({ src: "a.ts", lines: "a-b" }), "--no-open", "--out", out])
  assert.equal(badL.status, 2); assert.match(badL.stderr, /lines: 期望/)
})

// ---- 票 04：.md 输入；票 08：别名自动改名与近似键提示 ----
const MD_FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "借阅逾期提醒.md")
test(".md 输入：render 与 .json 同规则（--out、版本号），块数与解析结果一致", () => {
  const sb = sandbox({})
  const out = join(sb.root, "md.html")
  const r = run(sb, ["render", MD_FIXTURE, "--no-open", "--out", out])
  assert.equal(r.status, 0, r.stderr)
  const d = pageData(readFileSync(out, "utf8"))
  assert.equal(d.blocks.length, 11)
  assert.equal(d.meta.version, 1)
  const again = run(sb, ["render", MD_FIXTURE, "--no-open", "--replace", out])
  assert.equal(again.status, 0, again.stderr)
  assert.equal(pageData(readFileSync(out, "utf8")).meta.version, 1)
})
test(".md 未知块名：退出码 2，stderr 带行号", () => {
  const sb = sandbox({})
  const f = join(sb.root, "e.md")
  writeFileSync(f, "---\ntitle: T\ntype: explain\npoint: p\nsummary: s\n---\n## 节\n\n```venn caption=\"x\"\nA | B\n```\n")
  const r = run(sb, ["render", f, "--no-open", "--out", join(sb.root, "e.html")])
  assert.equal(r.status, 2)
  assert.match(r.stderr, /e\.md:9:/)
})
test("别名键 headers / 子项 text 自动改名并警告；拼错的 colums 报「应为 columns」", () => {
  const sb = sandbox({})
  const out = join(sb.root, "a.html")
  const f = join(sb.root, "alias.json")
  const put = (blocks: unknown[]) => writeFileSync(f, JSON.stringify({ ...CONTENT, blocks }))
  put([{ type: "table", caption: "表", headers: ["键", "值"], rows: [["k", "v"]] }, { type: "steps", items: [{ title: "一", text: "做事" }] }])
  const ok = run(sb, ["render", f, "--no-open", "--out", out])
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stderr, /已把 headers 改名为 columns/)
  assert.match(ok.stderr, /已把 text 改名为 detail/)
  assert.deepEqual(pageData(readFileSync(out, "utf8")).blocks[0].columns, ["键", "值"])
  put([{ type: "table", caption: "表", colums: ["键", "值"], rows: [["k", "v"]] }])
  const bad = run(sb, ["render", f, "--no-open", "--out", out])
  assert.equal(bad.status, 2)
  assert.match(bad.stderr, /你写了 colums，应为 columns/)
  assert.match(bad.stderr, /最小示例/)
  put([{ type: "table", label: "表", columns: ["键"], rows: [["k"]] }])
  const cap = run(sb, ["render", f, "--no-open", "--out", out])
  assert.equal(cap.status, 0, cap.stderr)
  assert.match(cap.stderr, /已把 label 改名为 caption/)
})
// ---------- chart 变种：kind × variant 样例（票 11） ----------
const CHART_SAMPLES: (Record<string, unknown> & { type: string })[] = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "chart-samples.json"), "utf8"))
const ECHARTS_DIST = join(NM_DIR, "dist", "lib-echarts.js")
const sampleKey = (b: Record<string, unknown>): string => b.kind + ":" + ((b.variant as string | undefined) ?? "")

test("chart 样例覆盖：每个 kind 至少一份，CHART_VARIANTS 每个 variant 至少一份，样例本身通过 validateContent", () => {
  const kinds = new Set(CHART_SAMPLES.map(b => b.kind as string))
  for (const k of sm.CHART_KINDS) assert.ok(kinds.has(k) || k === "bar", "缺 kind 样例：" + k)
  const toks = new Set(CHART_SAMPLES.flatMap(b => ((b.variant as string | undefined) ?? "").split(",").filter(Boolean).map(v => b.kind + ":" + v)))
  for (const [k, vs] of Object.entries(sm.CHART_VARIANTS)) for (const v of vs) assert.ok(toks.has(k + ":" + v), "缺 variant 样例：" + k + " " + v)
  assert.equal(new Set(CHART_SAMPLES.map(b => b.caption)).size, CHART_SAMPLES.length, "caption 唯一")
  assert.doesNotThrow(() => sm.validateContent({ ...CONTENT, blocks: [{ type: "heading", text: "样例" }, ...CHART_SAMPLES] }, "samples.json"))
  for (const k of Object.keys(sm.CHART_VARIANTS)) assert.ok(sm.CHART_KINDS.includes(k), "CHART_VARIANTS 的 kind 在 CHART_KINDS 里：" + k)
})

test("chart 变种校验：未知 variant 列出该 kind 可选值；新数据形状缺字段时报到行；树形数据报到节点", () => {
  const ser = (...l: string[]) => l.map((label, i) => ({ key: "s" + i, label }))
  const chart = (patch: Record<string, unknown>) => ({ ...CONTENT, blocks: [{ type: "chart", caption: "c", unit: "u", point: "p", kind: "bar", series: ser("甲"), data: [{ stage: "a", s0: 1 }, { stage: "b", s0: 2 }], ...patch }] })
  const bad = (patch: Record<string, unknown>, re: RegExp) => assert.throws(() => sm.validateContent(chart(patch), "t.json"), re, JSON.stringify(patch).slice(0, 120))
  bad({ variant: "bogus" }, /blocks\[0\]\.variant: kind=bar 的 variant 期望 grouped \| stacked \| percent \| horizontal \| butterfly \| polar \| range，实际 "bogus"/)
  bad({ kind: "line", variant: "horizontal" }, /kind=line 的 variant 期望 straight \| smooth \| step \| stacked \| range/)
  bad({ kind: "pie", variant: "half,nested" }, /kind=pie 的 variant 期望 half \| rose-radius \| rose-area，实际 "nested"/)
  bad({ kind: "waterfall", variant: "x" }, /kind=waterfall 没有 variant/)
  bad({ variant: "rose-radius" }, /期望 grouped/)
  bad({ kind: "pie", variant: "rose-radius,rose-area" }, /rose-radius、rose-area 不能同时用/)
  bad({ variant: "" }, /variant: 期望逗号分隔的非空字符串/)
  bad({ kind: "waterfall", data: [{ stage: "期初", s0: 100 }, { stage: "新增", s0: "多" }] }, /blocks\[0\]\.data\[1\]\.s0: 期望数字/)
  bad({ kind: "waterfall", data: [{ stage: "期初", s0: 10 }, { stage: "流失", s0: -30 }] }, /blocks\[0\]\.data\[1\]: 累计值变为 -20/)
  bad({ kind: "bullet", series: ser("实际", "目标", "差") }, /bullet 需要 5 列.*实际 3 列/)
  bad({ kind: "bullet", series: ser("实", "标", "差", "良", "优"), data: [{ stage: "a", s0: 1, s1: 2, s2: 9, s3: 5, s4: 7 }] }, /blocks\[0\]\.data\[0\]: 差、良、优 期望递增/)
  bad({ kind: "candlestick", variant: "volume", series: ser("开", "收", "低", "高") }, /volume 需要 5 列/)
  bad({ kind: "candlestick", variant: "ma", ma: "5,x", series: ser("开", "收", "低", "高") }, /ma: 期望逗号分隔的正整数周期/)
  bad({ kind: "candlestick", ma: "5" }, /ma: 只能配合 kind=candlestick 且 variant 含 ma/)
  bad({ variant: "butterfly" }, /butterfly 需要恰好 2 列系列/)
  bad({ kind: "scatter", variant: "bubble", series: ser("y", "大小"), data: [{ stage: "x", s0: 1, s1: 2 }] }, /data\[0\]\.stage: x 期望数字/)
  bad({ kind: "scatter", variant: "bubble,group", series: ser("y", "大小") }, /需要 4 列/)
  bad({ kind: "heatmap", variant: "calendar", data: [{ stage: "6/1", s0: 1 }] }, /data\[0\]\.stage: 日期期望 YYYY-MM-DD/)
  bad({ kind: "funnel", variant: "compare" }, /funnel compare 需要 3 列/)
  bad({ kind: "donut", variant: "nested" }, /donut nested 需要 tree/)
  // 票 12-14：扩展图表的形状校验
  const vn = (rows: [string, number][]) => ({ kind: "venn", series: ser("人数"), data: rows.map(([stage, s0]) => ({ stage, s0 })) })
  bad(vn([["A", 30], ["B", 20], ["A & B", 25]]), /交集 A & B 的值 25 大于其中某个单集的值 20/)
  bad(vn([["A", 30], ["A & C", 5]]), /交集引用了没有单集行的集合 "C"/)
  bad(vn([["A", 30]]), /venn 支持 2-4 个集合.*实际 1 个/)
  bad(vn([["A", 1], ["B", 1], ["C", 1], ["D", 1], ["E", 1]]), /venn 支持 2-4 个集合.*实际 5 个/)
  bad({ kind: "bundle", nodes: [{ name: "无分组" }], links: [{ source: "无分组", target: "无分组" }] }, /bundle 节点名期望「组\/名」/)
  bad({ kind: "bar", variant: "range", series: ser("低", "高"), data: [{ stage: "a", s0: 9, s1: 3 }] }, /下界应 ≤ 上界/)
  bad({ kind: "bar", variant: "range,stacked" }, /range、stacked 不能同时用/)
  bad({ kind: "bar", variant: "range", series: ser("低") }, /bar range 需要恰好 2 列/)
  bad({ kind: "donut", variant: "segmented", series: ser("完成", "总数"), data: [{ stage: "x", s0: 7, s1: 5 }] }, /0 ≤ 已完成 ≤ 总段数/)
  bad({ kind: "stage", series: ser("开始", "结束"), data: [{ stage: "x", s0: 5, s1: 1 }] }, /开始应 ≤ 结束/)
  bad({ kind: "liquid", series: ser("率"), data: [{ stage: "v", s0: 120 }] }, /水波图值期望 0-100/)
  bad({ kind: "violin", series: ser("a"), data: [{ stage: "1", s0: 1 }] }, /violin 每组至少 5 个样本/)
  bad({ kind: "contour", series: ser("y"), data: [{ stage: "1", s0: 1 }] }, /contour 至少 8 个点/)
  bad({ kind: "treemap", tree: [{ name: "甲", children: [{ name: "乙", value: 1 }, { name: "丙" }] }] }, /blocks\[0\]\.tree\[0\]\.children\[1\]\.value: 叶子节点需要数值/)
  bad({ kind: "line", tree: [{ name: "甲", value: 1 }] }, /tree: 只有 kind 为 treemap \| sunburst \| donut 时使用/)
  // 合法形状不报错：树形数据可省 series / data；donut nested、变种叠加
  const ok = (patch: Record<string, unknown>) => assert.doesNotThrow(() => sm.validateContent(chart(patch), "t.json"), JSON.stringify(patch).slice(0, 120))
  ok({ kind: "treemap", series: undefined, data: undefined, tree: [{ name: "甲", children: [{ name: "乙", value: 1 }] }, { name: "丙", value: 2 }] })
  ok({ kind: "donut", variant: "nested", series: undefined, data: undefined, tree: [{ name: "甲", children: [{ name: "乙", value: 1 }] }] })
  ok({ variant: "horizontal,stacked" })
  ok({ kind: "waterfall", data: [{ stage: "期初", s0: 10 }, { stage: "总计", s0: "" }] })
})

test("chart 样例：三风格各渲染 EXIT=0，variant 令 bar 改走 ECharts（内联 echarts 库），无图表页不内联", () => {
  const sb = sandbox()
  const f = writeContent(sb, { blocks: [{ type: "heading", text: "样例" }, ...CHART_SAMPLES] })
  for (const style of sm.STYLES) {
    const r = run(sb, ["render", f, "--no-open", "--style", style, "--out", join(sb.root, "samples-" + style + ".html")])
    assert.equal(r.status, 0, style + "：" + r.stderr.slice(-600))
    assert.deepEqual(pageData(readFileSync(JSON.parse(r.stdout).path, "utf8")).blocks.length, CHART_SAMPLES.length + 1)
  }
  const bar = (variant?: string) => writeContent(sb, { blocks: [{ type: "chart", caption: "柱", unit: "u", kind: "bar", ...(variant ? { variant } : {}), series: [{ key: "a", label: "A" }], data: [{ stage: "x", a: 1 }] }] })
  for (const [variant, want] of [[undefined, false], ["stacked", true]] as [string | undefined, boolean][]) {
    const r = run(sb, ["render", bar(variant), "--no-open", "--style", "paper", "--out", join(sb.root, "barv.html")])
    assert.equal(r.status, 0, r.stderr)
    assert.equal(readFileSync(join(sb.root, "barv.html"), "utf8").includes('data-lib="echarts"'), want, "paper bar variant=" + variant)
  }
})

// 页内探针：错误收集要在应用脚本前装好（探针脚本插在 </body> 前，module 脚本延后执行）
const CHART_PRE = 'window.__errs=[];addEventListener("error",e=>__errs.push(String(e.message)));addEventListener("unhandledrejection",e=>__errs.push(String(e.reason)));const ce=console.error;console.error=(...a)=>{__errs.push(a.join(" ").slice(0,200));ce(...a)}'
const CHART_FN = String(() => ({
  errs: (window as unknown as { __errs: string[] }).__errs,
  charts: [...document.querySelectorAll("[data-echarts]")].map(el => ({ n: el.querySelectorAll("svg path, svg rect, svg circle, svg polygon, svg text").length })),
  fallback: document.querySelectorAll("[data-chart-fallback]").length,
}))
test("chart 样例：真实 echarts 包下三风格每个 kind × variant 都出图（svg 图形节点 ≥3）、无 JS 报错、无降级数据表", { skip: (!existsSync(CHROME) || !existsSync(ECHARTS_DIST)) && "缺 Chrome 或 renderer/dist/lib-echarts.js" }, async () => {
  for (const style of sm.STYLES) {
    const sb = sandbox()
    const f = writeContent(sb, { blocks: [{ type: "heading", text: "样例" }, ...CHART_SAMPLES] })
    const r = spawnSync(process.execPath, [CLI, "render", f, "--no-open", "--style", style, "--out", join(sb.root, "real-" + style + ".html")], { cwd: sb.root, env: { ...sb.env, SHOW_ME_LIB_DIR: NM_DIR }, encoding: "utf8" })
    assert.equal(r.status, 0, style + "：" + r.stderr.slice(-600))
    // paper / sketch 无 variant 的 bar 由风格自绘，不挂 ECharts 容器
    const shown = CHART_SAMPLES.filter(b => ["tiles", "reader", "terminal"].includes(style) || b.kind !== "bar" || b.variant)
    let x: { errs: string[]; charts: { n: number }[]; fallback: number } | null = null
    // Chrome 偶发 CVDisplayLink 崩溃属环境问题：命令崩溃串行重跑，断言失败不重跑
    for (let t = 0; t < 3 && !x; t++) x = await probe(sb, JSON.parse(r.stdout).path, CHART_FN, "1280,900", 20000, 120000, CHART_PRE).catch(() => null)
    assert.ok(x, style + "：未取到探针结果")
    assert.deepEqual(x.errs, [], style + "：页面 JS 报错 " + JSON.stringify(x.errs).slice(0, 400))
    assert.equal(x.fallback, 0, style + "：不应降级为数据表")
    assert.equal(x.charts.length, shown.length, style + "：图表容器数")
    x.charts.forEach((c, i) => assert.ok(c.n >= 3, style + "：" + sampleKey(shown[i]!) + "（" + shown[i]!.caption + "）图形节点 " + c.n))
  }
})

// 横向图数值轴单位文字（x 轴末端）须落在图表容器内（票 15 R3）
const UNIT_LONG = "百万人民币"
const UNIT_FN = String(() => [...document.querySelectorAll("[data-echarts]")].map(el => {
  const c = el.getBoundingClientRect()
  const t = [...el.querySelectorAll("svg text")].filter(x => x.textContent === "百万人民币").map(x => x.getBoundingClientRect()).filter(r => r.width > 0)
  return { n: t.length, out: t.filter(r => r.left < c.left - 0.5 || r.right > c.right + 0.5 || r.top < c.top - 0.5 || r.bottom > c.bottom + 0.5).length }
}))
test("横向图（bar horizontal / butterfly / bullet / boxplot horizontal）数值轴单位文字落在图表容器内（三风格，headless）", { skip: (!existsSync(CHROME) || !existsSync(ECHARTS_DIST)) && "缺 Chrome 或 renderer/dist/lib-echarts.js" }, async () => {
  const picks = CHART_SAMPLES.filter(b => ["bar:horizontal", "bar:horizontal,stacked", "bar:butterfly", "bullet:", "bullet:horizontal", "boxplot:horizontal"].includes(sampleKey(b))).map(b => ({ ...b, unit: UNIT_LONG }))
  assert.equal(picks.length, 6)
  for (const style of sm.STYLES) {
    const sb = sandbox()
    const f = writeContent(sb, { blocks: [{ type: "heading", text: "样例" }, ...picks] })
    const r = spawnSync(process.execPath, [CLI, "render", f, "--no-open", "--style", style, "--out", join(sb.root, "unit-" + style + ".html")], { cwd: sb.root, env: { ...sb.env, SHOW_ME_LIB_DIR: NM_DIR }, encoding: "utf8" })
    assert.equal(r.status, 0, style + "：" + r.stderr.slice(-600))
    let x: { n: number; out: number }[] | null = null
    for (let t = 0; t < 3 && !x; t++) x = await probe(sb, JSON.parse(r.stdout).path, UNIT_FN, "1280,900", 20000, 120000).catch(() => null)
    assert.ok(x, style + "：未取到探针结果")
    x.forEach((c, i) => { assert.ok(c.n >= 1, style + "：" + sampleKey(picks[i]!) + " 没找到单位文字"); assert.equal(c.out, 0, style + "：" + sampleKey(picks[i]!) + " 单位文字越出图表容器") })
  }
})

test("扩展图表非法输入：CLI 渲染 EXIT=2 并指到行（韦恩图交集大于单集）", () => {
  const sb = sandbox()
  const f = writeContent(sb, { blocks: [{ type: "heading", text: "样例" }, { type: "chart", kind: "venn", caption: "v", unit: "人", point: "p", series: [{ key: "s0", label: "人数" }], data: [{ stage: "A", s0: 10 }, { stage: "B", s0: 8 }, { stage: "A & B", s0: 12 }] }] })
  const r = run(sb, ["render", f, "--no-open", "--out", join(sb.root, "bad-venn.html")])
  assert.equal(r.status, 2, r.stderr)
  assert.match(r.stderr, /blocks\[1\]\.data\[2\]: 交集 A & B 的值 12 大于其中某个单集的值 8/)
})

const EXT_ALL = ["wordcloud", "liquid", "violin", "contour", "stage", "venn", "bundle", "bar:range", "line:range", "donut:segmented"]
const extOf = (b: Record<string, unknown>): string | undefined => [b.kind + ":" + ((b.variant as string | undefined) ?? ""), b.kind as string].find(k => EXT_ALL.includes(k))
test("扩展图表按需内联：页面只含用到的扩展包（按 dist 文件全文判定），无扩展图表的页面一个也不含；包文件缺失时降级提示不失败", { skip: !existsSync(ECHARTS_DIST) && "缺 renderer/dist/lib-echarts.js" }, () => {
  const sb = sandbox()
  const libText = (key: string): string => readFileSync(join(NM_DIR, "dist", "lib-" + sm.CHART_EXT[key] + ".js"), "utf8")
  // 库以 gzip + base64 写在 data-lib 标签里，解开后再比对全文
  const unpack = (html: string): string => [...html.matchAll(/ data-lib="[^"]+">([^<]*)</g)].map(m => gunzipSync(Buffer.from(m[1], "base64")).toString()).join("\n")
  const present = (html: string): string[] => { const libs = unpack(html); return EXT_ALL.filter(k => libs.includes(libText(k))) }
  const marks = (html: string): number => unpack(html).split("showme-ext:").length - 1
  const render = (blocks: unknown[], style = "paper", env: Record<string, string> = { SHOW_ME_LIB_DIR: NM_DIR }) => {
    const f = writeContent(sb, { blocks: [{ type: "heading", text: "样例" }, ...blocks] })
    const out = join(sb.root, "ext-" + Math.random().toString(36).slice(2) + ".html")
    const r = spawnSync(process.execPath, [CLI, "render", f, "--no-open", "--style", style, "--out", out], { cwd: sb.root, env: { ...sb.env, ...env }, encoding: "utf8" })
    assert.equal(r.status, 0, r.stderr.slice(-500))
    return { html: readFileSync(out, "utf8"), stderr: r.stderr }
  }
  const base = Buffer.byteLength(render([CHART_SAMPLES.find(s => s.kind === "pie")!]).html)
  const sizes: Record<string, number> = {}
  for (const key of EXT_ALL) {
    const b = CHART_SAMPLES.find(s => extOf(s) === key)
    assert.ok(b, "缺扩展样例：" + key)
    const { html } = render([b])
    assert.deepEqual(present(html), [key], "只内联自己的扩展包：" + key)
    assert.equal(marks(html), 1, key + "：页面内标记串计数")
    sizes[key] = Buffer.byteLength(html) - base
  }
  console.log("# 扩展包内联后增量字节（相对只含 echarts 的 pie 页）：" + JSON.stringify(sizes))
  for (const style of sm.STYLES) {
    const plain = render(CHART_SAMPLES.filter(b => !extOf(b)), style).html
    assert.deepEqual(present(plain), [], style + "：无扩展图表的页面不含扩展包")
    assert.equal(marks(plain), 0)
    assert.equal(marks(render([], style).html), 0, style + "：无图表页不含扩展包")
    assert.deepEqual(present(render(CHART_SAMPLES.filter(b => extOf(b)), style).html), EXT_ALL, style + "：全部扩展图表页含全部扩展包")
  }
  // 扩展包文件缺失：页面照常生成，stderr 提示缺哪个文件
  const empty = join(sb.root, "emptylib")
  mkdirSync(join(empty, "dist"), { recursive: true })
  copyFileSync(ECHARTS_DIST, join(empty, "dist", "lib-echarts.js"))
  const miss = render([CHART_SAMPLES.find(s => extOf(s) === "venn")!], "paper", { SHOW_ME_LIB_DIR: empty })
  assert.match(miss.stderr, /lib-venn\.js/)
  assert.equal(marks(miss.html), 0)
})

const VENN_FN = String(() => ({
  errs: (window as unknown as { __errs: string[] }).__errs,
  charts: [...document.querySelectorAll("[data-echarts]")].map(el => ({
    // ECharts SVG 渲染把圆画成弧线 path（M … A r r 0 1 1 …），半径取首个 A 命令；捆绑图连线是 fill="none" 的 path（节点圆点有填充）
    r: [...el.querySelector("svg")!.querySelectorAll("path")].map(p => Number(/A([\d.]+)[ ,]/.exec(p.getAttribute("d") ?? "")?.[1])),
    paths: el.querySelector("svg")!.querySelectorAll('path[fill="none"]').length,
  })),
}))
test("韦恩图圆面积比与数据比误差 < 10%；捆绑图连线 path 数 = 边数（真实包，三风格，读 DOM）", { skip: (!existsSync(CHROME) || !existsSync(ECHARTS_DIST)) && "缺 Chrome 或 renderer/dist/lib-echarts.js" }, async () => {
  const venns = CHART_SAMPLES.filter(b => b.kind === "venn"), bundle = CHART_SAMPLES.find(b => b.kind === "bundle")!
  assert.equal(venns.length, 3, "韦恩图样例 2、3、4 组各一份")
  for (const style of sm.STYLES) {
    const sb = sandbox()
    const f = writeContent(sb, { blocks: [{ type: "heading", text: "样例" }, ...venns, bundle] })
    const r = spawnSync(process.execPath, [CLI, "render", f, "--no-open", "--style", style, "--out", join(sb.root, "venn-" + style + ".html")], { cwd: sb.root, env: { ...sb.env, SHOW_ME_LIB_DIR: NM_DIR }, encoding: "utf8" })
    assert.equal(r.status, 0, style + "：" + r.stderr.slice(-500))
    let x: { errs: string[]; charts: { r: number[]; paths: number }[] } | null = null
    for (let t = 0; t < 3 && !x; t++) x = await probe(sb, JSON.parse(r.stdout).path, VENN_FN, "1280,900", 20000, 120000, CHART_PRE).catch(() => null)
    assert.ok(x, style + "：未取到探针结果")
    assert.deepEqual(x.errs, [], style + "：页面 JS 报错")
    venns.forEach((b, i) => {
      const sets = (b.data as { stage: string; v: number }[]).filter(d => !d.stage.includes("&"))
      const radii = x!.charts[i]!.r
      assert.equal(radii.length, sets.length, style + "：" + b.caption + " 圆数")
      sets.forEach((d, k) => {
        const got = (radii[k]! / radii[0]!) ** 2, want = d.v / sets[0]!.v
        assert.ok(Math.abs(got - want) / want < 0.1, style + "：" + b.caption + " 集合 " + d.stage + " 面积比 " + got.toFixed(3) + " 数据比 " + want.toFixed(3))
      })
    })
    assert.equal(x.charts[venns.length]!.paths, (bundle.links as unknown[]).length, style + "：捆绑图连线 path 数 = 边数")
  }
})

// ---------- 票 05 / 06 / 07 / 10 ----------
const HTML_FN = String(() => {
  const h = document.querySelector("[data-html]")
  const body = (document.querySelector("[data-content]") as HTMLElement).cloneNode(true) as HTMLElement
  body.querySelectorAll("script, style").forEach(e => e.remove())
  const lead = document.querySelector("p:has(> [data-evidence])")
  return {
    n: document.querySelectorAll("[data-html]").length,
    script: h ? h.querySelectorAll("script").length : -1,
    onAttr: h ? [...h.querySelectorAll("*")].filter(e => [...e.attributes].some(a => a.name.startsWith("on"))).length : -1,
    remote: h ? [...h.querySelectorAll("[src], [href]")].filter(e => /^(https?:)?\/\//i.test((e.getAttribute("src") ?? e.getAttribute("href") ?? "")) && e.hasAttribute("src")).length : -1,
    jsHref: h ? [...h.querySelectorAll("a")].filter(a => /^\s*javascript:/i.test(a.getAttribute("href") ?? "")).length : -1,
    details: h ? h.querySelectorAll("details").length : -1,
    summary: h?.querySelector("summary")?.textContent,
    evNodes: document.querySelectorAll("[data-evidence]").length,
    evInText: body.textContent!.includes("代码事实") || body.textContent!.includes("{"),
    leadText: lead?.textContent,
    evKinds: [...document.querySelectorAll("[data-evidence]")].map(e => e.getAttribute("data-evidence")),
  }
})
test("05 / 10：html 块内 script、on* 属性、远程 img、javascript: 链接计数均为 0，details 存在；段首 {代码事实} 与表格行证据成徽标、正文文本不含该文字（三风格，读 DOM）", { skip: !existsSync(CHROME) && "缺 Chrome" }, async () => {
  const md = [
    "---", "title: T", "type: explain", "point: p", "summary: s", "---", "## 一节",
    "{代码事实} 这句有证据。", "",
    "<!-- caption=\"表\" point=\"p\" -->", "| 项 | 值 |", "|---|---|", "| {官方契约} a | 1 |", "| b | 2 |", "",
    "<script>alert(1)</script>", "",
    "<details><summary>折叠标题</summary>", "",
    "<p onclick=\"alert(2)\">内容 <kbd>Ctrl</kbd> <a href=\"javascript:alert(3)\">坏链</a> <a href=\"https://example.com\">好链</a></p>",
    "<img src=\"https://evil.example/x.png\" alt=\"远程\">", "</details>", "",
  ].join("\n")
  for (const style of sm.STYLES) {
    const sb = sandbox()
    const f = join(sb.root, "h.md")
    writeFileSync(f, md)
    const r = spawnSync(process.execPath, [CLI, "render", f, "--no-open", "--style", style, "--out", join(sb.root, "h-" + style + ".html")], { cwd: sb.root, env: { ...sb.env, SHOW_ME_LIB_DIR: NM_DIR }, encoding: "utf8" })
    assert.equal(r.status, 0, style + "：" + r.stderr.slice(-500))
    let x: any = null
    for (let t = 0; t < 3 && !x; t++) x = await probe(sb, JSON.parse(r.stdout).path, HTML_FN, "1280,900", 1500, 6000).catch(() => null)
    assert.ok(x, style + "：未取到探针结果")
    assert.deepEqual([x.n, x.script, x.onAttr, x.remote, x.jsHref], [1, 0, 0, 0, 0], style + "：html 块危险节点计数 " + JSON.stringify(x))
    assert.equal(x.details, 1, style + "：details"); assert.equal(x.summary, "折叠标题")
    assert.deepEqual(x.evKinds, ["代码事实", "官方契约"], style + "：徽标节点")
    assert.equal(x.evInText, false, style + "：正文文本不含证据文字或花括号")
    assert.ok(x.leadText.includes("这句有证据。"), style + "：" + x.leadText)
  }
})

test("05：JSON 直写的 html 块同样在 CLI 侧清理；非字符串 html 报错；清理结果再清理不变", () => {
  const sb = sandbox()
  const dirty = '<p onclick="x()">a<script>evil()</script><b>粗</b><iframe src="https://x"></iframe></p><a href="JaVa&#115;cript:alert(1)">l</a><img src="https://x/y.png"><img src="data:image/png;base64,AAAA" alt="ok">'
  const f = writeContent(sb, { blocks: [{ type: "heading", text: "节" }, { type: "html", html: dirty }, { type: "table", caption: "t", columns: ["a"], rows: [["b"]] }] })
  const r = run(sb, ["render", f, "--no-open", "--out", join(sb.root, "hh.html")])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /blocks\[1\]: HTML 片段已去掉/)
  const html = pageData(readFileSync(join(sb.root, "hh.html"), "utf8")).blocks[1].html as string
  assert.ok(!/<script|<iframe|onclick|javascript|https:\/\/x/i.test(html), html)
  assert.ok(html.includes("<b>粗</b>") && html.includes('src="data:image/png;base64,AAAA"'), html)
  assert.equal(sanitizeHtml(html).html, html); assert.deepEqual(sanitizeHtml(html).removed, [])
  const bad = run(sb, ["render", writeContent(sb, { blocks: [{ type: "heading", text: "节" }, { type: "html", html: 5 }] }), "--no-open"])
  assert.equal(bad.status, 2); assert.match(bad.stderr, /blocks\[1\]\.html: 期望 string/)
})

test("06：--patch 只替换指定节，另一节与旧页逐字相同；找不到节 EXIT=2 且 HTML 与内容文件 mtime 不变；缺 --replace 报错；.json 按 heading 分节", async () => {
  const sb = sandbox()
  const md = (a: string, b: string): string => "---\ntitle: T\ntype: explain\npoint: p\nsummary: s\n---\n## 甲\n" + a + "\n\n## 乙\n" + b + "\n"
  const f = join(sb.root, "p.md"), out = join(sb.root, "p.html")
  writeFileSync(f, md("甲节原文。", "乙节原文。"))
  assert.equal(run(sb, ["render", f, "--no-open", "--out", out]).status, 0)
  const textsOf = (): string[] => pageData(readFileSync(out, "utf8")).blocks.filter((b: any) => b.type === "paragraph").map((b: any) => String(b.text).replace(/[\u200b-\u200d\u2060]/g, "")) // 去掉隐水印零宽字符
  assert.deepEqual(textsOf(), ["甲节原文。", "乙节原文。"])
  writeFileSync(f, md("甲节被改。", "乙节被改。"))
  const m0 = statSync(out).mtimeMs, c0 = statSync(f).mtimeMs
  await new Promise(ok => setTimeout(ok, 30))
  const miss = run(sb, ["render", f, "--no-open", "--replace", out, "--patch", "丙"])
  assert.equal(miss.status, 2); assert.match(miss.stderr, /--patch: .*找不到节 "丙"/)
  assert.equal(statSync(out).mtimeMs, m0); assert.equal(statSync(f).mtimeMs, c0)
  assert.deepEqual(textsOf(), ["甲节原文。", "乙节原文。"])
  const noRep = run(sb, ["render", f, "--no-open", "--patch", "乙"])
  assert.equal(noRep.status, 2); assert.match(noRep.stderr, /--patch 必须与 --replace/)
  const ok = run(sb, ["render", f, "--no-open", "--replace", out, "--patch", "乙"])
  assert.equal(ok.status, 0, ok.stderr)
  assert.deepEqual(textsOf(), ["甲节原文。", "乙节被改。"])
  // .json：按 heading 块分节
  const j = join(sb.root, "p.json")
  writeFileSync(j, JSON.stringify({ ...CONTENT, topic: "p", blocks: [{ type: "heading", text: "甲" }, { type: "paragraph", text: "甲 JSON。" }, { type: "heading", text: "乙" }, { type: "paragraph", text: "乙 JSON。" }, { type: "table", caption: "t", columns: ["a"], rows: [["b"]] }] }))
  const oj = run(sb, ["render", j, "--no-open", "--replace", out, "--patch", "甲"])
  assert.equal(oj.status, 0, oj.stderr)
  assert.deepEqual(textsOf(), ["甲 JSON。", "乙节被改。"])
})

function gitRepo(dir: string): string {
  const g = (...a: string[]) => { const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim() }
  g("init", "-q")
  mkdirSync(join(dir, "src"), { recursive: true })
  writeFileSync(join(dir, "src", "a.ts"), Array.from({ length: 10 }, (_, i) => "line" + (i + 1)).join("\n") + "\n")
  g("add", "-A"); g("commit", "-q", "-m", "init")
  return g("rev-parse", "HEAD")
}
const BT = "\x60"
test("07：path:行号 引用校验——1 正确 + 1 文件不存在 + 1 行号越界，警告恰好 2 条（带 md 行号）；commit 页头，工作区脏时 +dirty；有 commit 时读该提交的文件", () => {
  const sb = sandbox()
  const head = gitRepo(sb.root)
  const f = join(sb.base, "r.md"), out = join(sb.base, "r.html")
  const ref = (s: string): string => BT + s + BT
  const body = (fm: string): string => "---\ntitle: T\ntype: explain\npoint: p\nsummary: s\n" + fm + "---\n## 一节\n正确 " + ref("src/a.ts:3") + "，缺文件 " + ref("src/nope.ts:1") + "，越界 " + ref("src/a.ts:99") + "，端口 " + ref("example.com:443") + " 不算引用。\n"
  const refLines = (s: string): string[] => s.split("\n").filter(l => l.includes("引用 "))
  writeFileSync(f, body("commit: " + head.slice(0, 7) + "\n"))
  const r = run(sb, ["render", f, "--no-open", "--out", out])
  assert.equal(r.status, 0, r.stderr)
  const refs = refLines(r.stderr)
  assert.equal(refs.length, 2, r.stderr)
  assert.ok(refs[0]!.includes("r.md:9: 引用 " + ref("src/nope.ts:1") + "：文件不存在"), refs[0]); assert.ok(refs[1]!.includes("r.md:9: 引用 " + ref("src/a.ts:99") + "：行号越界（文件共 10 行）"), refs[1])
  assert.equal(pageData(readFileSync(out, "utf8")).meta.commit, head.slice(0, 7), "工作区干净：commit 无 +dirty")
  writeFileSync(join(sb.root, "new.txt"), "x")
  run(sb, ["render", f, "--no-open", "--out", out])
  assert.equal(pageData(readFileSync(out, "utf8")).meta.commit, head.slice(0, 7) + "+dirty")
  // 有 commit：工作区里改短文件不影响按提交核对；无 commit：读工作区
  writeFileSync(join(sb.root, "src", "a.ts"), "only\n")
  assert.equal(refLines(run(sb, ["render", f, "--no-open", "--out", out]).stderr).length, 2)
  writeFileSync(f, body(""))
  assert.equal(refLines(run(sb, ["render", f, "--no-open", "--out", out]).stderr).length, 3)
  writeFileSync(f, body("commit: deadbeef\n"))
  assert.match(run(sb, ["render", f, "--no-open", "--out", out]).stderr, /meta\.commit "deadbeef" .*不存在/)
})

test("07：code 块 src 先按内容文件目录找，找不到再按仓库根目录找；两处都没有报错", () => {
  const sb = sandbox()
  gitRepo(sb.root)
  const dir = join(sb.root, ".scratch", "x", "reports")
  mkdirSync(dir, { recursive: true })
  const f = join(dir, "c.md"), out = join(sb.base, "c.html")
  const md = (src: string, lines: string): string => "---\ntitle: T\ntype: code\npoint: p\nsummary: s\n---\n## 一节\n文字。\n\n" + BT.repeat(3) + "code src=" + src + " lines=" + lines + "\n" + BT.repeat(3) + "\n"
  const code = (): string => pageData(readFileSync(out, "utf8")).blocks.find((b: any) => b.type === "code").code
  writeFileSync(f, md("src/a.ts", "2-3"))
  const r = run(sb, ["render", f, "--no-open", "--out", out])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(code(), "line2\nline3")
  writeFileSync(join(dir, "src.ts"), "local1\n")
  writeFileSync(f, md("src.ts", "1"))
  assert.equal(run(sb, ["render", f, "--no-open", "--out", out]).status, 0)
  assert.equal(code(), "local1")
  writeFileSync(f, md("src/zzz.ts", "1"))
  const bad = run(sb, ["render", f, "--no-open", "--out", out])
  assert.equal(bad.status, 2); assert.match(bad.stderr, /文件不存在：.*（也不在项目根/)
})

test("10：多图少字改为全页至少 1 张图或表；type=code 不检查；evidence 校验", () => {
  const sb = sandbox()
  const txt = [{ type: "heading", text: "甲" }, { type: "paragraph", text: "甲文字。" }, { type: "heading", text: "乙" }, { type: "paragraph", text: "乙文字。" }]
  const out = join(sb.root, "l.html")
  const tooText = (s: string): number => s.split("\n").filter(l => l.includes("多图少字")).length
  const none = run(sb, ["render", writeContent(sb, { blocks: txt }), "--no-open", "--out", out])
  assert.equal(tooText(none.stderr), 1, none.stderr)
  assert.match(none.stderr, /blocks: 多图少字：全页没有图或表/)
  const code = run(sb, ["render", writeContent(sb, { type: "code", blocks: txt }), "--no-open", "--out", out])
  assert.equal(tooText(code.stderr), 0, code.stderr)
  const one = run(sb, ["render", writeContent(sb, { blocks: [...txt, { type: "table", caption: "t", columns: ["a"], rows: [["b"]], point: "p" }] }), "--no-open", "--out", out])
  assert.equal(tooText(one.stderr), 0, one.stderr)
  const badEv = run(sb, ["render", writeContent(sb, { blocks: [{ type: "heading", text: "甲" }, { type: "paragraph", text: "x", evidence: "猜的" }, { type: "table", caption: "t", columns: ["a"], rows: [["b"]], evidence: ["", ""] }] }), "--no-open", "--out", out])
  assert.equal(badEv.status, 2)
  assert.match(badEv.stderr, /blocks\[1\]\.evidence: 期望 代码事实 \| 官方契约 \| 未证实/)
  assert.match(badEv.stderr, /blocks\[2\]\.evidence: 期望与 rows 等长/)
})

const POLISH3_FN = String(() => {
  const q = (s: string) => document.querySelector(s), fs = (s: string) => parseFloat(getComputedStyle(q(s)!).fontSize)
  const rgb = (a: string) => document.body.getAttribute(a)!.match(/\d+/g)!.map(Number)
  const lum = (c: number[]) => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const [hi, lo] = [lum(rgb("data-mmd-line")), lum(rgb("data-mmd-card"))].sort((a, b) => b - a)
  const table = q("table[data-cards]")!, td = getComputedStyle(table.querySelector("td")!), bar = q("[data-toolbar]")!
  const tr = bar.getBoundingClientRect(), title = q("h1")!.getBoundingClientRect(), text = q("[data-content]")!.textContent!
  const box = q('[data-block="mermaid"]')!.cloneNode(true) as Element
  box.querySelectorAll("[data-mermaid]").forEach(e => e.remove())
  return {
    line: (hi + 0.05) / (lo + 0.05), h1: fs("h1"), point: fs("[data-headpoint]"),
    cell: [td.borderLeftWidth, getComputedStyle(table).borderTopWidth],
    dates: text.split("2020-01-02").length - 1, today: text.split(q("time")?.textContent?.slice(0, 10) ?? new Date().toLocaleDateString("sv")).length - 1,
    mermaid: (box.textContent!.match(/mermaid/gi) ?? []).length, dots: document.querySelectorAll('[data-slot="card-header"] .rounded-full:not([data-slot="badge"])').length,
    rule: (e => e && getComputedStyle(e).borderTopWidth)(q('[data-block="flow"] figure > .border-y')),
    pos: document.querySelector("[data-tilenav]") ? "fixed" : getComputedStyle(bar).position, clear: tr.bottom <= title.top,
  }
})

test("页面细节：图线看得清、标题大于结论、表格无第二圈外框、日期一处、无 Mermaid 字样、窄屏工具栏不盖正文", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const body = { blocks: [{ type: "heading", text: "节" }, { type: "table", caption: "表", point: "p", columns: ["甲", "乙"], rows: [["1", "2"], ["3", "4"]] }, { type: "mermaid", caption: "流程", code: FLOW_MMD }, { type: "flow", caption: "链路", nodes: [{ id: "a", label: "甲", detail: "a" }, { id: "b", label: "乙", detail: "b" }] }] }
  const fails: string[] = [], ok = (pass: boolean, msg: string) => { if (!pass) fails.push(msg) }
  for (const style of sm.STYLES) for (const theme of ["dark", "light"]) {
    const sb = sandbox({ system: { theme } })
    const r = run(sb, ["render", writeContent(sb, body), "--no-open", "--style", style, "--out", join(sb.root, "a.html")])
    assert.equal(r.status, 0, r.stderr)
    const old = run(sb, ["render", writeContent(sb, { ...body, meta: { date: "2020-01-02" } }), "--no-open", "--style", style, "--out", join(sb.root, "b.html")])
    assert.equal(old.status, 0, old.stderr)
    ok((await probe(sb, join(sb.root, "b.html"), POLISH3_FN)).dates === 1, style + "：发布日期与生成日不同时仍显示")
    for (const size of ["1440,900", "500,844"]) {
      const at = [style, theme, size].join("/") + "：", x = await probe(sb, join(sb.root, "a.html"), POLISH3_FN, size)
      assert.ok(x, at + "未取到探针结果")
      ok(x.line >= 3, at + "图线对比度 " + x.line.toFixed(2) + " < 3")
      ok(x.h1 > x.point, at + "标题 " + x.h1 + " ≤ 结论 " + x.point)
      if (style !== "paper") ok(x.cell.join() === "0px,0px", at + "表格外框与外层框重复 " + x.cell)
      else ok(x.rule === "0px", at + "两图之间有两条横线")
      ok(x.today === 1, at + "日期出现 " + x.today + " 次")
      ok(x.mermaid === 0, at + "Mermaid 字样 " + x.mermaid + " 次")
      ok(x.dots === 0, at + "窗口标题栏有装饰圆点 " + x.dots)
      if (size.startsWith("500")) ok(x.pos === "fixed" && x.clear, at + "工具栏盖住正文")
      else ok(x.pos === "fixed", at + "宽屏工具栏固定在目录栏底部")
    }
  }
  assert.deepEqual(fails, [])
})

// ---------- 设计评审修复：目录高亮、手机端图与长表、放大窗口、界面语言、无障碍结构 ----------
const REVIEW_FN = String(async () => {
  const q = (s: string) => document.querySelector(s) as HTMLElement | null, all = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[]
  const wait = () => new Promise(r => setTimeout(r, 200))
  const phone = innerWidth < 640, toc = q('[data-toc="side"]') ? '[data-toc="side"]' : '[data-toc="top"] nav', cur = () => q(toc + " [aria-current]")?.getAttribute("href")
  const links = all(toc + ' a[href^="#"]').map(a => a.getAttribute("href")!)
  const click: string[] = [], up: string[] = []
  if (!phone) {
    for (const h of links) { location.hash = h; dispatchEvent(new Event("scroll")); await wait(); if (cur() !== h) click.push(h + "→" + cur()) }
    history.replaceState(null, "", location.pathname)
    for (const h of [...links].reverse()) { scrollTo(0, scrollY + q(h)!.getBoundingClientRect().top - 24); dispatchEvent(new Event("scroll")); await wait(); const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 2; if (!atEnd && cur() !== h) up.push(h + "→" + cur()) }
  }
  scrollTo(0, 2000); dispatchEvent(new Event("scroll")); await wait()
  const top = q("[data-tilenav]") ?? q('[data-toc="top"]')!, rows = all('[data-block="table"] tbody tr')
  const out: Record<string, unknown> = {
    click, up, stuck: [top.getBoundingClientRect().top, !!q("[data-toc-now]")],
    heads: all("[id^='sec-'] :is(h2, h3)").map(h => h.tagName + h.textContent), main: all("main").length, asides: all("main aside").length,
    kicker: document.body.innerText.includes("评审"), refs: /参考文献|References/.test(document.body.innerText),
    longShown: rows.filter(r => r.checkVisibility()).length, first: getComputedStyle(q('[data-block="table"] td')!, "::before").content,
    small: all("[data-content] button").filter(b => b.checkVisibility() && Math.min(b.offsetHeight, b.offsetWidth) < 44).map(b => b.textContent),
    mermaid: (e => e && e.scrollWidth - e.clientWidth)(q("[data-mermaid=on]")), point: all("[data-point]").map(e => e.textContent),
  }
  const zoom = all("button").filter(b => b.textContent === "放大查看" && b.checkVisibility())
  out.zooms = zoom.length
  const page = zoom[0]!.closest("[data-block]")!.querySelector("[data-mermaid] svg, svg") as SVGSVGElement | null
  const inline = page ? page.getBoundingClientRect().width / page.viewBox.baseVal.width : 0
  zoom[0]!.click(); await wait()
  const dlg = q("dialog[open]")!, box = dlg.querySelector("[role=region]")!.getBoundingClientRect(), pic = dlg.querySelector("svg, img")!.getBoundingClientRect()
  out.fit = [box.top - pic.top, pic.bottom - box.bottom, box.left - pic.left, pic.right - box.right].map(Math.round)
  out.scale = parseFloat(dlg.querySelector("output")!.textContent!); out.inline = Math.round(inline * 100); out.focus = document.activeElement!.textContent
  ;(dlg as HTMLDialogElement).close()
  q("[data-long] > button")?.click(); await wait(); out.longAll = rows.filter(r => r.checkVisibility()).length
  Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.resolve() }, configurable: true })
  const copy = q("[data-copy-source]")!; copy.click(); await wait(); out.copied = copy.textContent
  out.lang = document.documentElement.dataset.lang
  q("[data-lang-toggle]")?.click(); await wait()
  out.en = [(q('[data-toc="side"] p') ?? q('[data-toc="top"] nav')!).getAttribute("aria-label") ?? q('[data-toc="side"] p')!.textContent, document.documentElement.dataset.lang, localStorage.getItem("showme-lang")]
  // 切到英文后仍有中文的界面文字：内容本身全用英文写，剩下的中文只能来自外壳（「自测」是配置里的作者名）
  out.zhLeft = [...new Set([...(document.body.innerText.match(/.*[\u4e00-\u9fff].*/g) ?? []), ...all("[aria-label]").map(e => e.getAttribute("aria-label")!).filter(x => /[\u4e00-\u9fff]/.test(x))])].filter(x => x !== "中文" && x !== "切换到中文" && x !== "自测")
  return out
})

test("设计评审修复：目录高亮跟随点击与回滚、手机图可放大且不裁切、长表先显示 10 行、触控尺寸、放大窗口完整显示、界面语言可切换", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const long = "Body text for the review page. ".repeat(60)
  const body = { type: "review", title: "Review page", summary: { point: "Point", text: "Text", points: ["One"] }, references: [], blocks: [
    { type: "heading", text: "Empty parent", num: "1" }, { type: "heading", text: "Child", num: "1.1" }, { type: "paragraph", text: long },
    { type: "heading", text: "Table", num: "2" }, { type: "table", caption: "Long", point: "Rows", columns: ["Name", "Value"], rows: Array.from({ length: 14 }, (_, i) => ["row " + i, "v" + i]) },
    { type: "heading", text: "Diagram", num: "3" }, { type: "mermaid", caption: "Tall", code: "flowchart TD\n" + Array.from({ length: 12 }, (_, i) => "a" + i + "[Step " + i + "] --> a" + (i + 1) + "[Step " + (i + 1) + "]").join("\n") + "\na0 --> w1[Wide one] --> w2[Wide two]\na0 --> w3[Wide three]\na0 --> w4[Wide four]" },
    { type: "flow", caption: "Flow", nodes: [{ id: "a", label: "Start", detail: "a" }, { id: "b", label: "End", detail: "b" }] },
    { type: "heading", text: "Last", num: "4" }, { type: "paragraph", text: "Short end." }] }
  const real = existsSync(NM_DIR), fails: string[] = [], ok = (pass: boolean, msg: string) => { if (!pass) fails.push(msg) }
  for (const style of sm.STYLES) for (const size of ["1440,900", "500,844"]) {
    const sb = sandbox(), at = style + "/" + size + "："
    const r = spawnSync(process.execPath, [CLI, "render", writeContent(sb, body), "--no-open", "--style", style, "--out", join(sb.root, "a.html")], { cwd: sb.root, encoding: "utf8", env: real ? { ...sb.env, SHOW_ME_LIB_DIR: NM_DIR } : sb.env })
    assert.equal(r.status, 0, r.stderr)
    const x = await probe(sb, join(sb.root, "a.html"), REVIEW_FN, size, 3000, 20000)
    assert.ok(x && !x.error, at + "探针失败 " + JSON.stringify(x))
    const phone = size.startsWith("500")
    ok(!x.click.length, at + "点目录后高亮不符 " + x.click); ok(!x.up.length, at + "往回滚后高亮不符 " + x.up)
    ok(x.heads.some((h: string) => /^H3.*Child/.test(h)) && x.heads.some((h: string) => /^H2.*Table/.test(h)), at + "标题级别 " + x.heads)
    ok(x.main === 1 && x.asides === 0, at + "main " + x.main + "、正文内 aside " + x.asides)
    ok(!x.refs, at + "没有引用仍显示参考文献"); ok(x.kicker, at + "报告类型未显示为中文")
    ok(x.point[0] === "Rows", at + "要点应在图表上方 " + x.point)
    ok(x.longShown === (phone ? 10 : 14) && x.longAll === 14, at + "长表显示行数 " + x.longShown + " / " + x.longAll)
    if (phone) {
      ok(x.stuck[0] === 0 && x.stuck[1], at + "目录未固定在顶端或没有当前节名 " + x.stuck)
      ok(x.first === "none", at + "首列仍带字段名 " + x.first); ok(!x.small.length, at + "按钮小于 44px " + x.small)
      ok(x.zooms === 2, at + "两张图都应能放大 " + x.zooms); if (real) ok(x.fit.every((d: number) => d <= 0), at + "手机打开放大窗口应先看到整张图 " + x.fit)
      if (real) ok(x.mermaid <= 1, at + "mermaid 图右侧被裁 " + x.mermaid)
    } else if (real) ok(x.scale >= x.inline - 1 && x.fit[0] <= 0, at + "放大窗口比页面里小，或没有从图的顶部看起 " + [x.scale, x.inline, x.fit])
    ok(x.focus === "关闭", at + "放大窗口焦点在 " + x.focus)
    ok(x.copied === "已复制", at + "复制源数据没有反馈 " + x.copied)
    ok(x.lang === "zh" && x.en.join() === "Contents,en,en", at + "语言切换 " + x.lang + " / " + x.en); ok(!x.zhLeft.length, at + "英文界面残留中文 " + x.zhLeft)
  }
  assert.deepEqual(fails, [])
  // 默认跟随设备语言：英文浏览器打开就是英文
  const sb = sandbox(), r = run(sb, ["render", writeContent(sb, body), "--no-open", "--out", join(sb.root, "en.html")])
  assert.equal(r.status, 0, r.stderr)
  const en = await probe(sb, join(sb.root, "en.html"), String(() => document.documentElement.dataset.lang), "1280,900", 1500, 4000, 'Object.defineProperty(navigator,"language",{value:"en-US"})', true)
  assert.equal(en, "en")
})

// ---------- 目录折叠：整栏收起、单个条目收起下级 ----------
const FOLD_FN = String(async () => {
  const q = (s: string) => document.querySelector(s) as HTMLElement | null
  const wait = () => new Promise(r => setTimeout(r, 200)), bar = !!document.querySelector("[data-tilenav]"), phone = innerWidth < 1024 || bar
  const box = phone ? '[data-toc="top"]' : '[data-toc="side"]'
  if (phone) { (q(box) as HTMLDetailsElement).open = true; await wait() }
  const links = () => [...document.querySelectorAll(box + " a")].filter(a => a.checkVisibility()).map(a => a.textContent!.trim())
  const out: Record<string, unknown> = { all: links(), branches: document.querySelectorAll(box + " [data-toc-branch]").length }
  const b = q(box + " [data-toc-branch]")!
  b.click(); await wait()
  out.shut = links(); out.expanded = b.getAttribute("aria-expanded"); out.stillOpen = !phone || (q(box) as HTMLDetailsElement).open
  if (!phone) {
    location.hash = "#sec-1"; dispatchEvent(new Event("scroll")); await wait()
    out.active = q(box + " [aria-current]")?.textContent!.trim()
  }
  b.click(); await wait(); out.back = links()
  if (!phone) {
    const width = () => q("#main")!.getBoundingClientRect().width, w0 = width(), rail = q("[data-toc-rail]")!
    rail.click(); await wait()
    const bar = q("[data-toolbar]")!.getBoundingClientRect()
    out.rail = [links().length, width() - w0 > 150, bar.right <= q("#main")!.getBoundingClientRect().left, document.activeElement === rail || rail.checkVisibility(), localStorage.getItem("showme-toc")]
    rail.click(); await wait(); out.railBack = [links().length, width() === w0]
  }
  return out
})

test("目录可折叠：有下级的条目可收起，收起后高亮落在上级；宽屏整栏可收起让出宽度，各风格一致", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const text = "正文内容。".repeat(80)
  const blocks = [["1", "甲"], ["1.1", "甲一"], ["1.2", "甲二"], ["2", "乙"]].flatMap(([num, x]) => [{ type: "heading", text: x, num }, { type: "paragraph", text }])
  for (const style of sm.STYLES) for (const size of ["1440,900", "500,844"]) {
    const sb = sandbox(), at = style + "/" + size + "："
    const r = run(sb, ["render", writeContent(sb, { blocks }), "--no-open", "--style", style, "--out", join(sb.root, "f.html")])
    assert.equal(r.status, 0, r.stderr)
    const x = await probe(sb, join(sb.root, "f.html"), FOLD_FN, size, 1500, 8000)
    assert.ok(x && !x.error, at + "探针失败 " + JSON.stringify(x))
    assert.deepEqual(x.all.slice(0, 4).map((s: string) => s.replace(/\s/g, "")), ["1甲", "1.1甲一", "1.2甲二", "2乙"], at + "默认全部展开")
    assert.equal(x.branches, 1, at + "只有带下级的条目有折叠按钮")
    assert.deepEqual([x.shut.length, x.back.length, x.expanded, x.stillOpen], [x.all.length - 2, x.all.length, "false", true], at + "收起与展开")
    // 拼图风的完整目录在点开的菜单里，本来就不占宽度
    if (size.startsWith("500") || style === "tiles") continue
    assert.match(x.active, /^1\s*甲$/, at + "当前节被收起时高亮上级")
    assert.deepEqual([x.rail, x.railBack], [[0, true, true, true, "closed"], [x.all.length, true]], at + "整栏收起与展开")
  }
})

// ---------- 阅读风：文字对比度、动效不藏内容、减少动态效果时关闭 ----------
const READER_FN = String(async () => {
  const all = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[]
  // 无界面浏览器在虚拟时间下不推进动画：直接快进到结束，再看最终样子
  document.getAnimations().forEach(a => { try { a.finish() } catch { /* 随滚动的进度条没有终点 */ } })
  const cv = document.createElement("canvas"); cv.width = cv.height = 1
  const c2 = cv.getContext("2d", { willReadFrequently: true })!
  const px = (name: string) => { const e = document.createElement("i"); e.style.color = "var(" + name + ")"; document.body.append(e); c2.fillStyle = getComputedStyle(e).color; e.remove(); c2.fillRect(0, 0, 1, 1); return [...c2.getImageData(0, 0, 1, 1).data].slice(0, 3) }
  const lum = (c: number[]) => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const ratio = (a: string, b: string) => { const [h, l] = [lum(px(a)), lum(px(b))].sort((p, q) => q - p); return +((h + 0.05) / (l + 0.05)).toFixed(2) }
  const pairs = [["--foreground", "--background"], ["--foreground", "--card"], ["--foreground", "--hero"], ["--foreground", "--mark"], ["--foreground", "--muted"], ["--muted-foreground", "--background"], ["--muted-foreground", "--card"], ["--muted-foreground", "--hero"], ["--primary", "--background"], ["--primary", "--card"], ["--primary", "--hero"], ["--primary-foreground", "--primary"], ["--destructive", "--hero"], ...["kw", "str", "com", "fn", "num"].map(k => ["--code-" + k, "--code-bg"])]
  // 拼图风：蓝色大块、彩色数字块、公式块各有自己的字色
  if (document.querySelector("[data-tiles]")) {
    for (let i = pairs.length - 1; i >= 0; i--) if (/hero|mark/.test(pairs[i]![1]!)) pairs.splice(i, 1)
    document.documentElement.style.setProperty("--on-hero", getComputedStyle(all("[data-hero]")[0]!).color); document.documentElement.style.setProperty("--on-sun", getComputedStyle(all('[data-kpi="0"]')[0]!).color)
    pairs.push(["--on-hero", "--hero"], ["--on-sun", "--sun"], ["--foreground", "--mint"], ["--primary", "--mint"], ...[1, 2, 3, 4, 5].map(k => ["--math-" + k, "--mint"]))
  }
  const low = pairs.map(([a, b]) => [a, b, ratio(a!, b!)]).filter(x => (x[2] as number) < 4.5)
  const chart = [1, 2, 3, 4, 5].map(k => ratio("--chart-" + k, "--card")).filter(r => r < 3)
  // 每个含文字的元素沿祖先累计不透明度，页头载入动画结束后都应为 1（目录、水印等外壳不在 [data-reader] 内）
  const hidden = all("[data-reader] :is(p, h1, h2, h3, li, td, th, figcaption)").filter(e => { if (!e.checkVisibility()) return false; for (let p: Element | null = e; p; p = p.parentElement) if (getComputedStyle(p).opacity !== "1") return true; return false }).map(e => e.textContent!.slice(0, 20))
  const wait = all("[data-wait]").length, seen = all("[data-seen]").length, was = document.documentElement.dataset.motion
  all("[data-motion-toggle]")[0]!.click(); await new Promise(r => setTimeout(r, 300))
  const toggled = [was, localStorage.getItem("showme-motion"), all("[data-wait]").length]
  return { low, chart, hidden, wait, seen, toggled, pulses: all("[data-pulse]").length, colors: new Set([1, 2, 3, 4, 5].map(k => px("--chart-" + k).join())).size }
})

// 显式指定系统的「减少动态效果」，测试结果不随本机设置变化
const reduce = (on: boolean) => 'const mm=matchMedia.bind(window);window.matchMedia=q=>q.includes("reduced-motion")?{matches:' + on + ',addEventListener(){},removeEventListener(){}}:mm(q)'

test("阅读风与拼图风：文字对比度 ≥4.5、图表五色互不相同且 ≥3；没读到的部分文字也可见；系统要求减少动态效果时不加动效", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const blocks = [{ type: "heading", text: "节一" }, { type: "paragraph", text: "本节结论。" }, { type: "flow", caption: "流程", nodes: [{ id: "a", label: "甲", detail: "a" }, { id: "b", label: "乙", detail: "b" }] },
    ...Array.from({ length: 12 }, (_, i) => ({ type: "paragraph", text: "很长的正文。".repeat(40) + i })),
    { type: "heading", text: "节二" }, { type: "paragraph", text: "第二节结论。" }, { type: "steps", items: [{ title: "一", detail: "第一步" }, { title: "二", detail: "第二步" }] }]
  for (const style of ["reader", "tiles"]) for (const scheme of ["dark", "light"]) {
    const sb = sandbox({ system: { theme: scheme } }), theme = style + "/" + scheme
    const r = run(sb, ["render", writeContent(sb, { blocks, kpis: [{ label: "甲", value: "1,234", note: "n" }] }), "--no-open", "--style", style, "--out", join(sb.root, "r.html")])
    assert.equal(r.status, 0, r.stderr)
    const x = await probe(sb, join(sb.root, "r.html"), READER_FN, "1440,900", 3000, 8000, reduce(false), true)
    assert.ok(x && !x.error, theme + "：探针失败 " + JSON.stringify(x))
    assert.deepEqual([x.low, x.chart, x.hidden], [[], [], []], theme + "：对比度不足的配色 / 图表色 / 看不见的文字")
    assert.equal(x.colors, 5, theme + "：图表五色互不相同")
    assert.ok(x.wait > 0 && x.pulses > 0, theme + "：下方内容等待读到时再动 " + JSON.stringify(x))
    const still = await probe(sb, join(sb.root, "r.html"), READER_FN, "1440,900", 3000, 8000, reduce(true), true)
    assert.ok(still && !still.error, theme + "：探针失败 " + JSON.stringify(still))
    assert.deepEqual([still.wait, still.seen, still.toggled[0]], [0, 0, "off"], theme + "：减少动态效果时不写动效标记")
    assert.ok(still.toggled[1] === "on" && still.toggled[2] > 0, theme + "：读者可在工具栏打开动效 " + still.toggled)
    assert.deepEqual([x.toggled[0], x.toggled[1], x.toggled[2]], ["on", "off", 0], theme + "：读者可在工具栏关掉动效")
  }
})

// ---------- 阅读风评审修复：改动对比、打印、带 #节 的地址、工具栏、图内字号、长表表头 ----------
const FIX_FN = String(async () => {
  const q = (s: string) => document.querySelector(s) as HTMLElement | null, all = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[]
  const wait = (ms = 300) => new Promise(r => setTimeout(r, ms)), txt = (e?: Element | null) => (e?.textContent ?? "").replace(/[\u200b-\u200d\u2060]/g, "").trim()
  const app = q("details[data-appendix]") as HTMLDetailsElement, phone = innerWidth < 640
  const out: Record<string, unknown> = { landed: [app.open, Math.round(app.closest("section")!.getBoundingClientRect().top), innerHeight] }
  app.open = false
  dispatchEvent(new Event("beforeprint")); const printing = app.open; dispatchEvent(new Event("afterprint")); out.print = [printing, app.open]
  out.pairs = all("[data-diff-pair]").map(p => [...p.querySelectorAll("[data-diff]")].map(c => c.getAttribute("data-diff") === "empty" ? "" : txt(c.lastElementChild)))
  out.side = (([a, b]) => Math.round(b!.left - a!.left - a!.width))(all("[data-diff-pair]")[0]!.querySelectorAll(":scope > div").length ? [...all("[data-diff-pair]")[0]!.children].map(e => e.getBoundingClientRect()) : [])
  out.unified = all('[data-block="diff"]')[1]!.querySelectorAll('[data-diff="del"] [data-no]').length && txt(all('[data-block="diff"]')[1]!.querySelector('[data-diff="del"] [data-no]'))
  out.order = !!(q("[data-toolbar]")!.compareDocumentPosition(q("#main")!) & Node.DOCUMENT_POSITION_FOLLOWING)
  out.endFirst = !!(q("#sec-end")!.compareDocumentPosition(app) & Node.DOCUMENT_POSITION_FOLLOWING); out.toc = all('[data-toc="side"] a').map(txt).slice(-2)
  out.mark = all("[data-lead]").map(txt)[0]; out.sparks = all("[data-spark] svg").length
  out.stack = all("[data-stack-list]").map(e => e.checkVisibility())[0]
  out.chart = q("[data-echarts]")?.getAttribute("aria-label")
  const fs = () => parseFloat(getComputedStyle(q("[data-echarts] text") ?? document.body).fontSize), before = fs()
  for (let i = 0; i < 5; i++) q('[data-zoom="in"]')!.click()
  await wait(); out.zoom = [+(fs() / before).toFixed(2), (q('[data-zoom="in"]') as HTMLButtonElement).disabled, txt(q("[data-toolbar] output"))]
  for (let i = 0; i < 5; i++) { q('[data-zoom="out"]')!.click(); await wait(20) }
  const th = q("[data-long] thead th")!, long = q("[data-long]")!
  scrollTo(0, scrollY + long.getBoundingClientRect().top + 300); await wait(); out.head = Math.round(th.getBoundingClientRect().top)
  q("[data-lang-toggle]")!.click(); await wait(); out.lang = [document.documentElement.lang, q("#main")!.lang]
  if (phone) { q("[data-tools-open]")!.click(); await wait(); out.menu = [q("[data-to-top]")!.checkVisibility(), q("[data-motion-toggle]")?.checkVisibility()]; q("[data-to-top]")!.click(); await wait(); out.top = scrollY }
  return out
})

test("阅读风评审修复：改动对比左右配对、打印展开附录、带 #节 的地址停在该节、工具栏可达、图内字随字号放大、长表表头固定", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const body = { title: "评审修复", conclusion: "文末结论。", kpis: [{ label: "甲", value: "1", note: "有说明", spark: [1, 2], sparkLabel: "最近 2 天" }, { label: "乙", value: "0", note: "没说明", spark: [0, 1] }], blocks: [
    { type: "heading", text: "改动" }, { type: "paragraph", text: "这是本节的第一句话。这是第二句话，不该划。" },
    { type: "diff", caption: "并排", view: "split", patch: "--- a\n+++ b\n@@ -1,3 +1,4 @@\n-open: 9\n-close: 18\n+open: 10\n+close: 20\n+rest: 12\n same\n" },
    { type: "diff", caption: "上下", patch: "--- a\n+++ b\n@@ -7,1 +7,1 @@\n-old\n+new\n" },
    { type: "stack", caption: "层级", point: "上层优先", layers: [{ label: "上", detail: "优先" }, { label: "下", detail: "其次" }] },
    { type: "chart", caption: "统计 **图**", unit: "个", kind: "line", series: [{ key: "a", label: "甲" }, { key: "b", label: "乙" }], data: [{ stage: "一", a: 1, b: 2 }, { stage: "二", a: 3, b: 4 }] },
    { type: "heading", text: "长表" }, { type: "table", caption: "表", point: "p", columns: ["名称", "值"], rows: Array.from({ length: 40 }, (_, i) => ["行" + i, "v" + i]) },
    { type: "heading", text: "附录：原文", appendix: true }, { type: "paragraph", text: "附录内容。" }] }
  const real = existsSync(NM_DIR), sb = sandbox(), f = writeContent(sb, body)
  const r = spawnSync(process.execPath, [CLI, "render", f, "--no-open", "--style", "reader", "--out", join(sb.root, "r.html")], { cwd: sb.root, encoding: "utf8", env: real ? { ...sb.env, SHOW_ME_LIB_DIR: NM_DIR } : sb.env })
  assert.equal(r.status, 0, r.stderr); assert.match(r.stderr, /kpis\[1\]\.sparkLabel/); assert.doesNotMatch(r.stderr, /kpis\[0\]/)
  for (const size of ["1440,900", "500,844"]) {
    const x = await probe(sb, join(sb.root, "r.html"), FIX_FN, size, 3000, 12000, 'location.hash="#sec-2";' + reduce(true), true), at = size + "："
    assert.ok(x && !x.error, at + "探针失败 " + JSON.stringify(x))
    assert.ok(x.landed[0] && x.landed[1] < x.landed[2], at + "带 #节 的地址应停在该节并展开附录 " + x.landed)
    assert.deepEqual(x.print, [true, false], at + "打印时展开附录、打印后恢复")
    if (real) {
      assert.deepEqual(x.pairs.slice(1), [["open: 9", "open: 10"], ["close: 18", "close: 20"], ["", "rest: 12"], ["same", "same"]], at + "左旧右新按顺序配对")
      assert.equal(x.unified, "7", at + "删除行显示旧行号"); assert.equal(x.zoom[0], 1.4, at + "图里的字跟随字号")
    }
    assert.equal(x.side, 0, at + "左右两格相邻")
    assert.ok(x.order && x.endFirst, at + "工具栏在正文前、结论在附录前 " + [x.order, x.endFirst]); assert.deepEqual(x.toc, ["结论", "3　附录：原文"])
    assert.equal(x.mark, "这是本节的第一句话。"); assert.equal(x.sparks, 1, "没有说明的迷你柱不画")
    assert.equal(x.stack, size.startsWith("500")); assert.equal(x.chart, real ? "统计 图" : undefined)
    assert.deepEqual(x.zoom.slice(1), [true, "140%"], at + "字号到上限"); assert.deepEqual(x.lang, ["en", "zh-CN"])
    if (size.startsWith("500")) { assert.deepEqual(x.menu, [true, true], at + "工具菜单"); assert.equal(x.top, 0) }
    else assert.equal(x.head, 0, at + "长表表头固定在顶端")
  }
})

// ---------- 公式、嵌入的 Markdown、突出代码行、逐步播放 ----------
// ---------- 坏数据、长内容与打印 ----------
const LONG_WORD = "AnExtremelyLongIdentifierWithoutAnyBreak_".repeat(4)
test("一处出错只影响那一处：本地存储被禁、地址写坏、图画不出来、数据不完整时，页面不空白", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const sb = sandbox(), out = join(sb.root, "safe.html")
  assert.equal(run(sb, ["render", writeContent(sb, { blocks: [{ type: "heading", text: "节" }, { type: "paragraph", text: "正文还在。" }, LINE_CHART] }), "--no-open", "--style", "tiles", "--out", out]).status, 0)
  const look = "() => ({ text: document.getElementById('root').innerText.includes('正文还在'), table: !!document.querySelector('[data-chart-fallback]') })"
  const at = (pre: string) => probe(sb, out, look, undefined, undefined, undefined, pre, true)
  assert.deepEqual(await at("Object.defineProperty(window,'localStorage',{get(){throw new DOMException('denied','SecurityError')}})"), { text: true, table: false }, "本地存储被禁")
  assert.deepEqual(await at("history.replaceState(null,'','#%E0%A4')"), { text: true, table: false }, "地址里的节名写坏")
  assert.deepEqual(await at("Object.defineProperty(window,'showmeOption',{get:()=>()=>{throw new Error('boom')},set(){}})"), { text: true, table: true }, "图画不出来时显示数据表")
  const cut = join(sb.root, "cut.html"), html = readFileSync(out, "utf8")
  writeFileSync(cut, html.replace(/(id="page-data">)([\s\S]{200})[\s\S]*?(<\/script>)/, (_, a, b, c) => a + b + c))
  assert.match(await probe(sb, cut, "() => document.getElementById('root').innerText"), /数据不完整/)
})

test("长内容不撑破页面：没有空格的长串、文字型数字块、宽表、长图例；打印用浅色", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const sb = sandbox(), cols = ["编号", "名称", "三", "四", "五", "六", "七", "八"]
  const file = writeContent(sb, { title: LONG_WORD, kpis: [{ label: "状态", value: "尚未确认是否会再次复现" }, { label: LONG_WORD, value: "1,234,567,890.12", unit: "元人民币" }], blocks: [
    { type: "heading", text: LONG_WORD }, { type: "paragraph", text: LONG_WORD },
    { type: "table", caption: "宽表", point: "p", columns: cols, rows: [["R-1", LONG_WORD, "✓ 正常", ...Array(5).fill("需要在上线前再次确认的说明")]] },
    { type: "callout", tone: "warn", title: LONG_WORD, body: LONG_WORD }, { type: "timeline", events: [{ time: "今天", text: LONG_WORD }] }] })
  for (const style of sm.STYLES) for (const size of ["500,844", "1100,900"]) {
    const out = join(sb.root, "long-" + style + ".html")
    assert.equal(run(sb, ["render", file, "--no-open", "--lint", "off", "--style", style, "--out", out]).status, 0)
    const x = await probe(sb, out, "() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, stick: getComputedStyle(document.querySelector('table[data-cards] td')).position })", size)
    assert.ok(x.over <= 0, style + "/" + size + "：横向溢出 " + x.over)
    if (size.startsWith("1100")) assert.equal(x.stick, style === "tiles" || style === "reader" ? "sticky" : "static", style + "：宽表第一列")
  }
  assert.match(readFileSync(join(sb.root, "long-tiles.html"), "utf8"), /@media not print\s*\{/, "深色变量不用于打印")
})

test("动效：走一步光点先沿连线走到；数字始终是最终值；动效关闭时没有位移、保留变色；走到的节点在屏幕内", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const sb = sandbox(), out = join(sb.root, "motion.html"), ids = [..."abcdefghijkl"]
  const file = writeContent(sb, { kpis: [{ label: "人数", value: "1,900" }, { label: "等待", value: "8.4" }], blocks: [{ type: "heading", text: "节" }, { type: "flow", caption: "长流程", point: "p", nodes: ids.map(id => ({ id, label: "第" + id + "步", detail: "说明" })) }] })
  const fn = "async () => { const q = s => document.querySelector(s), next = q('[data-step=next]'), w = ms => new Promise(r => setTimeout(r, ms)); const kpi = q('[data-roll]').textContent; next.click(); await w(50); next.click(); await w(50); const walk = document.querySelectorAll('[data-walk]').length, anim = getComputedStyle(q('[data-walk]')).animationName, css = getComputedStyle(next).transitionProperty; document.querySelectorAll('[data-flow-node]').forEach(n => { n.style.transition = 'none' }); const dim = [getComputedStyle(q('[data-flow-node][data-at=todo]')).opacity, getComputedStyle(q('[data-flow-node][data-at=todo] text')).opacity].join(); q('[data-step=prev]').click(); await w(50); const back = document.querySelectorAll('[data-walk]').length; for (let i = 0; i < 10; i++) { next.click(); await w(50) } await w(900); const r = q('[data-flow-node][data-at=on]').getBoundingClientRect(), b = q('[data-steps-bar]').getBoundingClientRect(); return { dim, kpi, back, walk, anim, css, seen: r.top >= 60 && r.bottom <= b.top && b.bottom <= innerHeight } }"
  for (const style of ["tiles", "reader"]) for (const on of ["on", "off"]) {
    assert.equal(run(sb, ["render", file, "--no-open", "--style", style, "--out", out]).status, 0)
    const x = await probe(sb, out, style === "tiles" ? fn : fn.replace("q('[data-roll]').textContent", "'1,900'"), "1280,800", 1500, 8000, "localStorage.setItem('showme-motion','" + on + "')", true), at = style + "/" + on + "："
    assert.ok(x && !x.error, at + JSON.stringify(x))
    assert.deepEqual([x.kpi, x.walk, x.back, x.anim], ["1,900", 1, 0, on === "on" ? "flow-walk" : "none"], at)
    assert.equal(x.dim, "1,1", at + "没走到的节点只淡化线框，文字不变淡")
    // 动效开时是平滑滚动，虚拟时钟下不会推进，只在关闭时核对落点
    if (on === "off") assert.ok(x.seen, at + "走到的节点在屏幕内，按钮不挡住它")
    assert.equal(/scale|transform|translate/.test(x.css), on === "on", at + "按钮过渡 " + x.css)
  }
})

test("手绘风的统计图转绘的是画完的图：环形图的环要在", { skip: !(existsSync(CHROME) && existsSync(ECHARTS_DIST)) && "未找到 Chrome 或 lib-echarts.js" }, async () => {
  const sb = sandbox(), out = join(sb.root, "rough.html"), donut = { type: "chart", caption: "环", unit: "人", kind: "donut", point: "p", series: [{ key: "n", label: "人数" }], data: [{ stage: "甲", n: 6 }, { stage: "乙", n: 4 }] }
  const r = spawnSync(process.execPath, [CLI, "render", writeContent(sb, { blocks: [donut] }), "--no-open", "--style", "sketch", "--out", out], { cwd: sb.root, env: { ...sb.env, SHOW_ME_LIB_DIR: NM_DIR }, encoding: "utf8" })
  assert.equal(r.status, 0, r.stderr)
  const h = await probe(sb, out, "() => Math.max(...[...document.querySelectorAll('[data-rough] path')].map(p => p.getBBox().height))", undefined, 2500, 6000)
  assert.ok(h > 100, "最高的一笔只有 " + h + "px")
})

test("字号与断行：图表、流程图、改动对比的字不小于下限；「的」不落到行首；数字列靠右", { skip: !(existsSync(CHROME) && existsSync(ECHARTS_DIST)) && "未找到 Chrome 或 lib-echarts.js" }, async () => {
  const sb = sandbox(), out = join(sb.root, "type.html")
  const file = writeContent(sb, { title: "晚高峰结账排队的原因与处理方案", kpis: [{ label: "甲", value: "1" }, { label: "乙", value: "2" }], blocks: [{ type: "heading", text: "节" }, LINE_CHART,
    { type: "flow", caption: "流程", point: "p", nodes: [{ id: "a", label: "甲", detail: "说明" }, { id: "b", label: "乙", detail: "" }, { id: "c", label: "丙", detail: "" }], edges: [{ from: "a", to: "b", label: "是" }, { from: "a", to: "c", label: "否" }] },
    { type: "diff", caption: "改动", point: "p", before: "a", after: "b" }, { type: "table", caption: "表", point: "p", columns: ["时间", "排队数"], rows: [["21:40", "1240"], ["21:52", "980"]] }] })
  const r = spawnSync(process.execPath, [CLI, "render", file, "--no-open", "--style", "tiles", "--out", out], { cwd: sb.root, env: { ...sb.env, SHOW_ME_LIB_DIR: NM_DIR }, encoding: "utf8" })
  assert.equal(r.status, 0, r.stderr)
  const fn = "() => { const px = s => Math.min(...[...document.querySelectorAll(s)].map(e => parseFloat(getComputedStyle(e).fontSize) * (e.closest('svg') ? e.getScreenCTM().a : 1))); const h = document.querySelector('h1'), tops = new Map(), w = document.createTreeWalker(h, 4); let n; while (n = w.nextNode()) { const g = document.createRange(); for (let i = 0; i < n.data.length; i++) { g.setStart(n, i); g.setEnd(n, i + 1); const t = Math.round(g.getBoundingClientRect().top); if (!tops.has(t) && g.getBoundingClientRect().width) tops.set(t, n.data[i]) } } return { chart: px('[data-echarts] text'), flow: px('[data-flow] text'), diff: px('[data-diff]'), first: [...tops.values()], align: getComputedStyle(document.querySelectorAll('tbody td')[1]).textAlign } }"
  const x = await probe(sb, out, fn, "1440,900", 2500, 6000)
  assert.ok(x.chart >= 13 && x.flow >= 12 && x.diff >= 13, JSON.stringify(x))
  assert.ok(x.first.length > 1 && !x.first.includes("的"), "各行首字 " + x.first)
  assert.equal(x.align, "right")
})

test("关键数字的出处：千分位算同一个数、18.4 不算 8.4；逐处走、Esc 回到数字；正文没写到的不出现", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const sb = sandbox(), out = join(sb.root, "trace.html")
  const file = writeContent(sb, { kpis: [{ label: "人数", value: "1900", unit: "人" }, { label: "等待", value: "8.4", unit: "秒" }, { label: "没写到", value: "77", unit: "%" }], blocks: [
    { type: "heading", text: "从 8.4 秒说起" }, { type: "paragraph", text: "每晚 1,900 人受影响，18.4 秒不是这个数。等待 8.4 秒。" }, { type: "table", caption: "表", point: "p", columns: ["甲", "乙"], rows: [["8.4 秒", "1900 人"]] }] })
  assert.equal(run(sb, ["render", file, "--no-open", "--style", "tiles", "--out", out]).status, 0)
  const x = await probe(sb, out, "async () => { const q = s => document.querySelector(s), w = () => new Promise(r => setTimeout(r, 80)), all = [...document.querySelectorAll('[data-trace]')], labels = all.map(b => b.closest('[data-kpi]').dataset.kpi + ':' + b.textContent.match(/\\d+/)[0]); all[1].click(); await w(); const seen = [], now = () => [...CSS.highlights.get('trace-now')].map(r => r + '').join(); for (let i = 0; i < 4; i++) { seen.push(q('[data-trace-bar] p').textContent.match(/第 (\\d)/)[1] + now()); q('[data-trace-next]').click(); await w() } const focus = 'traceNext' in document.activeElement.dataset; dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await w(); return { labels, seen, focus, closed: !q('[data-trace-bar]') && document.activeElement === all[1] && !CSS.highlights.get('trace').size } }", undefined, undefined, 8000)
  assert.deepEqual(x, { labels: ["0:2", "1:3"], seen: ["18.4 秒", "28.4 秒", "38.4 秒", "18.4 秒"], focus: true, closed: true })
})

// ---------- 读者要做的事、深浅、出处标记、筛选、手机时序图 ----------
const ASK_MD = `---
title: 检查页
type: report
status: 待确认
point: 结论
summary: 摘要
kpis:
  - 失败 | 14 | % | 说明 | bad
  - 成功 | 99 | % | 说明 | ok
  - 数量 | 6 | 个 | 说明
---
## 原因
排队变长[^1]。

\`\`\`chart kind=line caption="图" unit="秒" point="p"
在线人数, 等待
400, 1
800, 2
\`\`\`

\`\`\`sequence caption="时序"
用户 -> 结账服务: 付款
结账服务 --> 用户: 成功
\`\`\`

<!-- caption="长表" point="p" -->
| 编号 | 渠道 |
|---|---|
${Array.from({ length: 14 }, (_, i) => "| D" + (i + 1) + " | " + (i % 7 ? "网页" : "小程序") + " |").join("\n")}

## 需要你决定
选时间。

## 原始记录 {appendix}
日志。

[^1]: 监控 | a.md
`
const ASK_FN = String(async () => {
  const q = (s: string) => document.querySelector(s) as HTMLElement, all = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[], w = () => new Promise(r => setTimeout(r, 120)), root = document.documentElement
  const out: Record<string, unknown> = {}
  const link = q("[data-status-link]"); link.click(); await w(); out.todo = q(link.getAttribute("href")!).querySelector("h2")!.textContent
  const bg = () => all("[data-kpi]").map(e => getComputedStyle(e).backgroundColor); out.tones = [new Set(bg()).size, all("[data-kpi]").map(e => e.dataset.tone ?? "")]
  const shown = (s: string) => q(s)?.checkVisibility({ visibilityProperty: true }) ?? false; out.seq = [shown("[data-seq]"), shown("[data-mermaid]"), all("[data-seq] li").map(e => e.textContent)]
  ;(all('[data-block="chart"] [role="tab"]')[1]!).click(); await w(); out.head = all('[data-block="chart"] th').map(e => e.textContent)
  const f = q("[data-filter] input") as HTMLInputElement; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(f, "小程序"); f.dispatchEvent(new Event("input", { bubbles: true })); await w(); out.filter = [all('[data-block="table"] tbody tr').length, q("[data-filter] [role=status]").textContent]
  const d = q("details[data-appendix]") as HTMLDetailsElement, was = d.open; q("[data-cite] a").click(); await w(); out.cite = [was, d.open, q("#ref-1").textContent!.includes("监控")]
  const dark = getComputedStyle(document.body).backgroundColor; q("[data-theme-toggle]").click(); await w(); out.theme = [root.dataset.theme, getComputedStyle(document.body).backgroundColor !== dark, localStorage.getItem("showme-theme"), q("[data-theme-toggle]").textContent]
  return out
})
test("页头状态跳到要读者决定的一节；数字按好坏上色；数据页用源列名；长表可筛选；出处标记可跳；深浅可切换；手机时序图换成文字步骤", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const sb = sandbox(), md = join(sb.root, "ask.md"), out = join(sb.root, "ask.html")
  writeFileSync(md, ASK_MD)
  const r = run(sb, ["render", md, "--no-open", "--style", "tiles", "--out", out])
  assert.equal(r.status, 0, r.stderr)
  for (const size of ["1280,900", "500,844"]) {
    const x = await probe(sb, out, ASK_FN, size, 1500, 8000), phone = size.startsWith("500")
    assert.deepEqual(x, {
      todo: "2需要你决定", tones: [3, ["bad", "ok", ""]], seq: [phone, !phone, ["1.用户 → 结账服务：付款", "2.结账服务 → 用户：成功"]],
      head: ["在线人数", "等待"], filter: [2, "2 行，共 14 行"], cite: [false, true, true], theme: ["light", true, "light", "切到深色"],
    }, size)
  }
  // 换掉一节时，那一节的出处按合并后的列表重新编号
  const two = join(sb.root, "two.md")
  writeFileSync(two, ASK_MD.replace("排队变长[^1]。", "新的一句[^2]。").replace("[^1]: 监控 | a.md", "[^1]: 没用到 | c.md\n[^2]: 新来源 | b.md"))
  assert.equal(run(sb, ["render", two, "--no-open", "--patch", "原因", "--replace", out]).status, 0)
  const page = pageData(readFileSync(out, "utf8")), text = JSON.stringify(page.blocks).replace(/[\u200b-\u200d\u2060]/g, "")
  const at = page.references.findIndex((x: { source: string }) => x.source === "b.md") + 1
  assert.ok(at === 3 && text.includes("[^3](#ref-3)"), "出处编号 " + at)
  assert.match(run(sb, ["render", writeContent(sb, { kpis: [{ label: "a", value: "1", tone: "good" }] }), "--no-open"]).stderr, /kpis\[0\]\.tone: 期望 ok \| bad/)
})

test("图里读得出数：横轴写列名、柱端写数值、环形图写占比、箱线图写组名；同页两张 mermaid 图各画各的", { skip: !(existsSync(CHROME) && existsSync(ECHARTS_DIST)) && "未找到 Chrome 或 lib-echarts.js" }, async () => {
  const sb = sandbox(), out = join(sb.root, "read.html"), md = join(sb.root, "read.md"), F = "```"
  writeFileSync(md, ["---", "title: t", "type: report", "point: p", "summary: s", "---", "## 节",
    F + "chart kind=bar caption=\"柱\" unit=\"秒\" point=\"p\"", "渠道, 等待", "网页, 7.25", "小程序, 3", F, "",
    F + "chart kind=donut caption=\"环\" unit=\"人\" point=\"p\"", "原因, 人数", "太慢, 30", "缺货, 10", F, "",
    F + "chart kind=boxplot caption=\"箱\" unit=\"ms\" point=\"p\"", "序号, 甲组, 乙组", "1, 12, 10", "2, 15, 11", "3, 14, 13", F, "",
    F + "mermaid caption=\"一\" point=\"p\"", "flowchart TD", "  A[苹果] --> B[梨]", F, "", F + "mermaid caption=\"二\" point=\"p\"", "flowchart TD", "  A[桃] --> B[李]", F, ""].join("\n"))
  const r = spawnSync(process.execPath, [CLI, "render", md, "--no-open", "--style", "tiles", "--out", out], { cwd: sb.root, env: { ...sb.env, SHOW_ME_LIB_DIR: NM_DIR }, encoding: "utf8" })
  assert.equal(r.status, 0, r.stderr)
  const x = await probe(sb, out, "() => ({ c: [...document.querySelectorAll('[data-echarts]')].map(e => [...e.querySelectorAll('text')].map(t => t.textContent).join('|')), m: [...document.querySelectorAll('[data-mermaid] svg')].map(s => [...s.querySelectorAll('.nodeLabel')].map(n => n.textContent).join()) })", "1440,900", 3000, 9000)
  assert.ok(x.c[0].includes("渠道") && x.c[0].includes("7.25"), "柱 " + x.c[0])
  assert.ok(x.c[1].includes("75%（30 人）"), "环 " + x.c[1])
  assert.ok(x.c[2].includes("甲组") && !x.c[2].includes("序号"), "箱 " + x.c[2])
  assert.deepEqual(x.m, ["苹果,梨", "桃,李"])
})

test("长报告不卡：换深浅时不启动过渡、图换成新颜色；第 8 节起离屏幕远时先不排版，跳过去仍停在该节", { skip: !(existsSync(CHROME) && existsSync(ECHARTS_DIST)) && "未找到 Chrome 或 lib-echarts.js" }, async () => {
  const sb = sandbox(), out = join(sb.root, "long.html"), blocks = Array.from({ length: 12 }, (_, i) => [{ type: "heading", text: "第 " + (i + 1) + " 节" }, { type: "paragraph", text: "这一节的正文。".repeat(60) }, ...(i % 6 ? [] : [LINE_CHART])]).flat()
  const r = spawnSync(process.execPath, [CLI, "render", writeContent(sb, { blocks }), "--no-open", "--style", "tiles", "--out", out], { cwd: sb.root, env: { ...sb.env, SHOW_ME_LIB_DIR: NM_DIR }, encoding: "utf8" })
  assert.equal(r.status, 0, r.stderr)
  const x = await probe(sb, out, "async () => { const w = ms => new Promise(r => setTimeout(r, ms)), root = document.documentElement, q = s => document.querySelector(s); root.dataset.motion = 'on'; await w(50); const ink = () => [...document.querySelectorAll('[data-echarts]')].map(e => e.querySelector('svg text').getAttribute('fill')), was = ink(); q('[data-theme-toggle]').click(); getComputedStyle(q('h1')).color; const moving = document.getAnimations().filter(a => a instanceof CSSTransition).length; await w(600); const now = ink(); root.dataset.lazy = ''; await w(100); const cv = i => getComputedStyle(q('#sec-' + i)).contentVisibility; const lazy = [cv(6), cv(7)]; location.hash = '#sec-10'; await w(500); return { moving, redrawn: now.length === 2 && now.every((c, i) => c !== was[i]), off: !('switching' in root.dataset), lazy, top: Math.round(q('#sec-10').getBoundingClientRect().top) } }", "1280,900", 2500, 9000)
  assert.ok(x.top >= 0 && x.top < 120, "跳转后该节离屏幕顶端 " + x.top)
  assert.deepEqual({ ...x, top: 0 }, { moving: 0, redrawn: true, off: true, lazy: ["visible", "auto"], top: 0 })
})

test("公式：转成 MathML、符号按说明标号；行内公式只认成对的 $；写错时指出原文", () => {
  const sb = sandbox()
  const f = writeContent(sb, { blocks: [{ type: "heading", text: "公式" }, { type: "paragraph", text: "起始温度 $T_0$，价格 $5 和 $6，套餐 $5/月,$6/年，变量 `$HOME$`。" },
    { type: "math", caption: "降温", tex: "T(t) = T_0 e^{-kt}", vars: [{ tex: "T_0", text: "起始温度" }, { tex: "k", text: "快慢" }] }] })
  const r = run(sb, ["render", f, "--no-open", "--out", join(sb.root, "m.html")])
  assert.equal(r.status, 0, r.stderr)
  const page = pageData(readFileSync(join(sb.root, "m.html"), "utf8")), m = page.blocks[2]
  assert.deepEqual(Object.keys(page.math), ["T_0"], "只有 $T_0$ 是公式")
  assert.match(page.math.T_0, /^<math[\s\S]*<msub>/)
  assert.match(m.html, /^<math[^>]*display="block"/); assert.ok(!/annotation|<span/.test(m.html), "只留 MathML")
  assert.match(m.html, /<mrow data-v="1"><msub><mi>T<\/mi><mn>0<\/mn><\/msub><\/mrow>/); assert.match(m.html, /<mrow data-v="2"><mi>k<\/mi><\/mrow>/)
  assert.deepEqual(m.vars.map((v: { n: number }) => v.n), [1, 2])
  const bad = run(sb, ["render", writeContent(sb, { blocks: [{ type: "math", tex: "\\frac{1" }] }), "--no-open"])
  assert.equal(bad.status, 2); assert.match(bad.stderr, /blocks\[0\]: 公式写法不对："\\\\frac\{1"/)
  const inl = run(sb, ["render", writeContent(sb, { blocks: [{ type: "paragraph", text: "坏的 $\\nope{x}$ 公式" }] }), "--no-open"])
  assert.equal(inl.status, 2); assert.match(inl.stderr, /这段不是公式时，把 \$ 放进反引号里/)
  const shape = run(sb, ["render", writeContent(sb, { blocks: [{ type: "math", tex: "x", vars: ["k"] }] }), "--no-open"])
  assert.equal(shape.status, 2); assert.match(shape.stderr, /blocks\[0\]\.vars: 期望/)
})

test("嵌入的 Markdown：按那份文件的目录找图、跳过它的页头、远程图换成链接、用到的库一并内联；项目外的文件与套娃报错", () => {
  const sb = sandbox()
  mkdirSync(join(sb.root, "notes"))
  writeFileSync(join(sb.root, "notes", "p.png"), encodePng(4, 4, Buffer.alloc(4 * 4 * 4, 200), true))
  writeFileSync(join(sb.root, "notes", "n.md"), "---\nany: 1\n---\n# 笔记\n\n式子 $x^2$ 与出处[^1]。\n\n| a | b |\n|---|---|\n| 1 |\n\n![图](p.png)\n\n![远程](https://example.com/a.png)\n\n```flow\n甲 -> 乙 -> 丙\n```\n\n[^1]: 来源 | https://example.com\n")
  const embed = (b: object) => run(sb, ["render", writeContent(sb, { blocks: [{ type: "heading", text: "节" }, { type: "embed", ...b }] }), "--no-open", "--out", join(sb.root, "e.html")])
  const r = embed({ src: "notes/n.md", caption: "原笔记" })
  assert.equal(r.status, 0, r.stderr)
  const html = readFileSync(join(sb.root, "e.html"), "utf8"), page = pageData(html), b = page.blocks[1]
  assert.deepEqual([b.filename, b.src, b.blocks.map((x: { type: string }) => x.type)], ["n.md", undefined, ["heading", "paragraph", "table", "image", "paragraph", "flow"]])
  assert.deepEqual(b.blocks[2].rows, [["1", ""]], "缺的格子补空")
  assert.match(b.blocks[3].src, /^data:image\/png/); assert.equal(b.blocks[4].text.replace(/[\u200b-\u200d\u2060]/g, ""), "[远程](https://example.com/a.png)")
  assert.ok(page.math["x^2"], "里面的行内公式也转"); assert.ok(page.references.some((x: { text: string }) => x.text === "来源"), "里面的出处并进参考文献")
  if (existsSync(DAGRE_DIST)) assert.ok(html.includes(readFileSync(DAGRE_DIST, "utf8")), "里面的流程图带上布局库")
  assert.equal(embed({ markdown: "只有一段。" }).status, 0)
  for (const [bad, re] of [[{}, /embed 块需要 src/], [{ src: "a.md", markdown: "x" }, /只给其一/], [{ src: "none.md" }, /blocks\[1\]\.src: 文件不存在/], [{ markdown: "```embed src=notes/n.md\n```" }, /不能再嵌入/]] as [object, RegExp][]) {
    const x = embed(bad)
    assert.equal(x.status, 2, JSON.stringify(bad)); assert.match(x.stderr, re)
  }
  writeFileSync(join(sb.base, "out.md"), "外面")
  const outside = embed({ src: "../out.md" })
  assert.equal(outside.status, 2); assert.match(outside.stderr, /必须在项目根/)
})

test("代码突出行：引用文件时按文件行号换算，超出范围报错", () => {
  const sb = sandbox()
  writeFileSync(join(sb.root, "a.py"), "l1\nl2\nl3\nl4\nl5\n")
  const code = (b: object) => run(sb, ["render", writeContent(sb, { blocks: [{ type: "code", caption: "c", lang: "python", ...b }] }), "--no-open", "--out", join(sb.root, "c.html")])
  assert.equal(code({ src: "a.py", lines: "2-5", mark: "3,5" }).status, 0)
  assert.deepEqual(pageData(readFileSync(join(sb.root, "c.html"), "utf8")).blocks[0].mark, [2, 4])
  assert.equal(code({ filename: "x", code: "a\nb\nc", mark: "1-2" }).status, 0)
  assert.deepEqual(pageData(readFileSync(join(sb.root, "c.html"), "utf8")).blocks[0].mark, [1, 2])
  const far = code({ src: "a.py", lines: "2-3", mark: "4" })
  assert.equal(far.status, 2); assert.match(far.stderr, /mark: 超出范围，这段代码是第 2-3 行/)
  assert.match(code({ filename: "x", code: "a", mark: "x" }).stderr, /mark: 期望行号/)
})

const PLAY_FN = String(async () => {
  const q = (s: string) => document.querySelector(s) as HTMLElement | null, all = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[]
  const wait = (ms = 200) => new Promise(r => setTimeout(r, ms)), at = () => all("[data-flow-node]").map(e => e.getAttribute("data-at"))
  const out: Record<string, unknown> = { idle: at() }
  q('[data-step="next"]')!.click(); await wait(); q('[data-step="next"]')!.click(); await wait()
  out.two = at(); out.say = q("[data-steps-bar] p")!.textContent
  q('[data-step="all"]')!.click(); await wait(); out.all = at()
  const play = q("[data-steps-bar] [data-play]")!
  play.click(); await wait(300); out.playing = [at(), play.textContent]; await wait(6000); out.done = [at(), play.textContent]
  out.figs = all("[data-block] figcaption, [data-block] [data-slot=card-title]").map(e => e.textContent!.replace(/\s+/g, " ")).filter(x => /^(图|Fig)/.test(x)).length
  out.embed = [q("[data-embed]")?.textContent?.includes("n.md"), all("[data-embed] [role=heading]").length]
  out.math = [all("[data-eq] math").length, all("[data-math-inline] math").length]
  q("[data-vars] li")!.focus(); await wait(); out.hot = q("[data-math]")!.dataset.hot
  out.line = all("mark[data-line]").map(e => e.textContent)
  const range = q("[data-scrub] input") as HTMLInputElement | null
  if (range) {
    const before = q("[data-scrub] p")!.textContent
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(range, "1"); range.dispatchEvent(new Event("input", { bubbles: true })); await wait()
    out.scrub = [before, q("[data-scrub] p")!.textContent, range.getAttribute("aria-valuetext")]
  }
  out.over = document.documentElement.scrollWidth - document.documentElement.clientWidth
  return out
})

test("五种外观：流程图逐步播放、折线图滑块、公式、嵌入文档、突出代码行都能用，手机上不横向溢出", { skip: (!existsSync(CHROME) || !existsSync(DAGRE_DIST)) && "未找到 Chrome 或 dagre 包" }, async () => {
  const blocks = [{ type: "heading", text: "节" }, { type: "paragraph", text: "行内 $x^2$ 公式。" },
    { type: "flow", caption: "流程", nodes: [{ id: "a", label: "甲", detail: "第一" }, { id: "b", label: "乙", detail: "第二" }, { id: "c", label: "丙", detail: "" }] },
    { type: "chart", kind: "line", caption: "折线", unit: "℃", series: [{ key: "v", label: "温度" }], data: [90, 80, 72, 66].map((v, i) => ({ stage: i * 5 + " 分", v })) },
    { type: "math", tex: "T = T_0 e^{-kt}".repeat(6), vars: [{ tex: "T_0", text: "起始" }] },
    { type: "code", caption: "代码", lang: "python", filename: "a.py", code: "x = 1\ny = 2", mark: "2" },
    { type: "embed", markdown: "# 标题\n正文。", caption: "n.md" }]
  for (const style of sm.STYLES) for (const size of ["1440,900", "500,844"]) {
    const sb = sandbox(), at = style + "/" + size + "："
    const r = spawnSync(process.execPath, [CLI, "render", writeContent(sb, { blocks }), "--no-open", "--style", style, "--out", join(sb.root, "p.html")], { cwd: sb.root, encoding: "utf8", env: { ...sb.env, SHOW_ME_LIB_DIR: NM_DIR } })
    assert.equal(r.status, 0, r.stderr)
    const x = await probe(sb, join(sb.root, "p.html"), PLAY_FN, size, 2000, 16000, reduce(true), true)
    assert.ok(x && !x.error, at + "探针失败 " + JSON.stringify(x))
    assert.deepEqual([x.idle, x.all], [[null, null, null], [null, null, null]], at + "没播放时整张图不变淡")
    assert.deepEqual(x.two, ["done", "on", "todo"], at + "下一步"); assert.match(x.say, /第 2 步，共 3 步：乙。第二/)
    assert.deepEqual(x.playing, [["on", "todo", "todo"], "暂停"], at + "播放从第一步开始"); assert.deepEqual(x.done, [["done", "done", "on"], "播放"], at + "走到最后自动停")
    assert.deepEqual([x.math, x.hot, x.embed, x.line], [[1, 1], "1", [true, 1], ["y = 2"]], at + "公式、嵌入、突出行")
    if (style === "sketch") assert.equal(x.scrub, undefined, at + "手绘风没有滑块")
    else { assert.match(x.scrub[0], /15 分.*66 ℃/); assert.match(x.scrub[1], /5 分.*80 ℃/); assert.equal(x.scrub[2], "5 分", at + "滑块读数") }
    assert.ok(x.over <= 0, at + "横向溢出 " + x.over)
  }
})

test("拼图风：短说明与图并排、两块小内容并排、长文字与宽图独占一行；手机上全部从上到下，数字不超出色块", { skip: !existsSync(CHROME) && "未找到 Chrome" }, async () => {
  const sb = sandbox(), chart = { type: "chart", caption: "图", unit: "个", series: [{ key: "a", label: "甲" }], data: [{ stage: "x", a: 1 }] }
  const f = writeContent(sb, { kpis: [{ label: "长数字", value: "1,234,567,890", unit: "次/秒", note: "" }, { label: "短", value: "7", note: "n" }, { label: "三", value: "99.95%", note: "" }], blocks: [
    { type: "heading", text: "一" }, { type: "paragraph", text: "短说明。" }, chart,
    { type: "heading", text: "二" }, { type: "callout", tone: "ok", title: "甲", body: "a" }, { type: "callout", tone: "warn", title: "乙", body: "b" },
    { type: "heading", text: "三" }, { type: "paragraph", text: "很长的说明文字。".repeat(60) }, chart] })
  const r = run(sb, ["render", f, "--no-open", "--style", "tiles", "--out", join(sb.root, "t.html")])
  assert.equal(r.status, 0, r.stderr)
  const fn = String(() => ({ rows: [...document.querySelectorAll("[data-row]")].map(e => e.getAttribute("data-row")), cols: [...document.querySelectorAll("[data-row]")].map(e => new Set([...e.children].map(c => Math.round(c.getBoundingClientRect().left))).size),
    out: [...document.querySelectorAll("[data-kpi]")].filter(e => e.scrollWidth > e.clientWidth || [...e.querySelectorAll("span")].some(s => s.getBoundingClientRect().right > e.getBoundingClientRect().right)).length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }))
  const wide = await probe(sb, join(sb.root, "t.html"), fn, "1440,900"), phone = await probe(sb, join(sb.root, "t.html"), fn, "500,844")
  assert.deepEqual([wide.rows, wide.cols], [["2", "2", "1", "1"], [2, 2, 1, 1]])
  assert.deepEqual(phone.cols, [1, 1, 1, 1]); assert.deepEqual([wide.out, phone.out, wide.over, phone.over], [0, 0, 0, 0])
})

test("test-markdown.mjs：解析器单测全部通过", () => {
  const r = spawnSync(process.execPath, ["--test", join(dirname(fileURLToPath(import.meta.url)), "test-markdown.mjs")], { encoding: "utf8" })
  assert.equal(r.status, 0, r.stdout.slice(-1500))
})
