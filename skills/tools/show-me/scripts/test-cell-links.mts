// 表格单元格 Markdown 链接回归：table / kv 单元格与表头里的 [文字](地址) 生成可点击链接，三种风格
// 用法：sh scripts/show-me.sh test-cell-links.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { execFile, spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const CLI = join(dirname(fileURLToPath(import.meta.url)), "show-me.mjs")
const TMP = realpathSync(mkdtempSync(join(tmpdir(), "show-me-cell-links-")))
const CHROME: string = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

const CONTENT = {
  topic: "links", type: "report", title: "单元格链接", subtitle: "回归",
  summary: { point: "一句话结论", text: "摘要。", points: ["要点一"] },
  blocks: [
    { type: "heading", text: "链接" },
    // 表头带链接（与单元格同一路径）、http 链接、本地相对链接、普通文字、数字、非链接方括号、无效链接、危险协议
    { type: "table", caption: "对照表", columns: ["名称", "[文档](https://example.com/docs)", "数值"], rows: [
      ["主仓", "[GitHub](https://github.com/lazygophers/ccplugin)", "42"],
      ["规格", "[规格说明](spec-v2.html)", "7"],
      ["括号", "方括号 [占位] 不是链接", "3"],
      ["无效", "[坏]() 保持原文", "9"],
      ["危险", "[点我](javascript:alert(1)) [拒绝](javascript:alert) 保持原文", "5"],
      ["协议相对", "[外站](//example.com/path) 保持原文", "6"],
    ] },
    { type: "kv", caption: "键值表", columns: ["键", "值"], rows: [
      ["[仓库](https://example.com/repo)", "见 [手册](./manual.html)"],
    ] },
  ],
  references: [{ text: "出处", source: "x.md" }],
}

// 页内探针：收集正文里的链接与可见文字特征
const FN = String(() => {
  const links = [...document.querySelectorAll("[data-content] a")].map(a => ({ href: a.getAttribute("href"), text: a.textContent }))
  const txt = document.body.innerText
  return {
    links,
    relHref: links.some(l => ["spec-v2.html", "./manual.html"].includes(l.href ?? "")),
    rawUrlVisible: txt.includes("https://github.com/lazygophers"),
    plainBracket: txt.includes("[占位]"),
    plainNum: txt.includes("42"),
    invalidLiteral: txt.includes("[坏]()"),
    dangerPlain: txt.includes("[点我](javascript:alert(1))") && txt.includes("[拒绝](javascript:alert)"),
    protocolRelativePlain: txt.includes("[外站](//example.com/path)"),
    jsHref: links.some(l => (l.href ?? "").toLowerCase().startsWith("javascript:")),
  }
})
const probe = (dir: string, html: string): Promise<any> => new Promise((ok, no) => {
  const p = html.replace(/\.html$/, "-probe.html")
  writeFileSync(p, readHtml(html).replace("</body>", "<script>setTimeout(()=>document.body.setAttribute('data-res',JSON.stringify((" + FN + ")())),1500)</script></body>"))
  execFile(CHROME, ["--headless=new", "--disable-gpu", "--use-mock-keychain", "--user-data-dir=" + join(dir, "chrome"), "--virtual-time-budget=4000", "--dump-dom", "file://" + p],
    { timeout: 60000, maxBuffer: 64 << 20 }, (e, out) => {
      if (e) return no(e)
      const m = /data-res="([^"]*)"/.exec(out!)
      ok(m ? JSON.parse(m[1].replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&")) : null)
    })
})
import { readFileSync } from "node:fs"
const readHtml = (p: string) => readFileSync(p, "utf8")

const STYLES = ["tiles", "paper", "reader", "sketch", "terminal"]

test("table/kv 单元格与表头的 [文字](地址)：三风格生成链接、相对地址落真实文件、危险协议与无效写法保持普通文字", async () => {
  const dir = join(TMP, "case"), out = join(dir, "out")
  mkdirSync(out, { recursive: true })
  // 相对链接的真实目标：与生成的 HTML 同目录
  writeFileSync(join(out, "spec-v2.html"), "<html><body>规格</body></html>")
  writeFileSync(join(out, "manual.html"), "<html><body>手册</body></html>")
  writeFileSync(join(dir, "config.json"), JSON.stringify({ open: false }))
  const root = join(dir, "proj")
  mkdirSync(root, { recursive: true })
  const f = join(root, "content.json")
  writeFileSync(f, JSON.stringify(CONTENT))
  const env = { ...process.env, SHOW_ME_HOME: dir, SHOW_ME_ICON_DIR: join(dir, "icons") }
  for (const style of STYLES) {
    const r = spawnSync(process.execPath, [CLI, "render", f, "--no-open", "--style", style, "--out", join(out, style + ".html")], { cwd: root, env, encoding: "utf8" })
    assert.equal(r.status, 0, style + " render: " + r.stderr)
    assert.ok(existsSync(join(out, style + ".html")), style + "：产物存在")
    const x = await probe(dir, join(out, style + ".html"))
    const at = style + "："
    assert.ok(x, at + "未取到探针结果")
    const byHref = (h: string) => x.links.filter((l: any) => l.href === h)
    // http(s) 链接：单元格、键、表头各自成链，文字为链接文字
    assert.deepEqual(byHref("https://github.com/lazygophers/ccplugin").map((l: any) => l.text), ["GitHub"], at + "http 链接")
    assert.deepEqual(byHref("https://example.com/repo").map((l: any) => l.text), ["仓库"], at + "kv 键链接")
    assert.deepEqual(byHref("https://example.com/docs").map((l: any) => l.text), ["文档"], at + "表头链接")
    // 本地相对链接指向真实目标文件
    assert.ok(x.relHref, at + "相对链接缺失：" + JSON.stringify(x.links))
    for (const h of ["spec-v2.html", "./manual.html"]) {
      const target = join(out, h)
      assert.ok(existsSync(target), at + "相对目标不存在：" + target)
      assert.ok(byHref(h).length, at + "相对链接 " + h + " 未生成")
    }
    // 链接原始地址不进可见文字；危险协议静态拒绝；非链接写法保持普通文字；数字与方括号原样
    assert.ok(!x.rawUrlVisible, at + "可见文字暴露原始 URL")
    assert.ok(x.plainBracket, at + "方括号普通文字丢失")
    assert.ok(x.plainNum, at + "数字丢失")
    assert.ok(x.invalidLiteral, at + "无效链接未保持原文")
    // 危险协议：javascript: 链接保持普通文字，生成的链接里无 javascript: href
    assert.ok(x.dangerPlain, at + "危险协议链接未保持原文")
    assert.ok(x.protocolRelativePlain, at + "协议相对地址未保持原文")
    assert.ok(!x.links.some((l: any) => (l.href ?? "").startsWith("//")), at + "出现协议相对 href")
    assert.ok(!x.jsHref, at + "出现 javascript: href：" + JSON.stringify(x.links))
  }
})
