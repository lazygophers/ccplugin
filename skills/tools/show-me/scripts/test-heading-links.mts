// 节标题与目录 Markdown 链接回归 + 重复文本 key + terminal 空 subtitle 孤立点号
// F2：heading.text 里的 [文字](地址) 在三风格的节标题 <h2> 与左侧目录都生成 <a>，危险协议保持普通文字
// F4：重复 steps.title / summary.points 渲染为独立条目，控制台无 React 重复 key 告警
// F5：subtitle 缺省时 terminal 页头不出现孤立「·」
// 用法：sh scripts/show-me.sh test-heading-links.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { execFile, spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const CLI = join(dirname(fileURLToPath(import.meta.url)), "show-me.mjs")
const TMP = realpathSync(mkdtempSync(join(tmpdir(), "show-me-heading-links-")))
const CHROME: string = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

const CONTENT = {
  topic: "headlinks", type: "report", title: "节标题链接",
  summary: { point: "一句话结论", text: "摘要。", points: ["重复要点", "重复要点"] },
  blocks: [
    { type: "heading", text: "第一节 [标题链接](https://example.com/h)" },
    { type: "paragraph", text: "正文。" },
    { type: "heading", text: "危险 [点我](javascript:alert(1)) 与 [相对](spec.html) 保持" },
    { type: "steps", items: [{ title: "同名步骤", detail: "甲" }, { title: "同名步骤", detail: "乙" }] },
  ],
  references: [{ text: "出处", source: "x.md" }],
}

// 页内探针：标题/目录锚点、危险协议原文、嵌套 a、重复条目数、孤立点号
const FN = String(() => {
  const all = [...document.querySelectorAll("a")]
  const pick = (as: Element[]) => as.map(a => ({ href: a.getAttribute("href"), text: a.textContent }))
  const toc = pick([...document.querySelectorAll("[data-toc] a")])
  const h2a = pick([...document.querySelectorAll("h2 a")])
  return {
    h2a, toc,
    h2Http: h2a.some(l => l.href === "https://example.com/h" && l.text === "标题链接"),
    tocHttp: toc.some(l => l.href === "https://example.com/h" && l.text === "标题链接"),
    h2Rel: h2a.some(l => l.href === "spec.html"),
    tocRel: toc.some(l => l.href === "spec.html"),
    h2DangerLiteral: h2a.every(l => !(l.href ?? "").toLowerCase().startsWith("javascript:")) && document.body.innerText.includes("[点我](javascript:alert(1))"),
    tocSecAnchor: toc.some(l => (l.href ?? "").startsWith("#sec-")),
    nestedA: all.some(a => a.querySelector("a")),
    jsHref: all.some(l => (l.href ?? "").toLowerCase().startsWith("javascript:")),
    stepsItems: document.querySelectorAll("[data-steps] li").length,
    headpoints: document.querySelectorAll("[data-headpoints] li").length,
    strayDot: [...document.querySelectorAll("p")].some(p => (p.textContent ?? "").trim().startsWith("· ")),
  }
})
const probe = (dir: string, html: string): Promise<{ res: any; stderr: string }> => new Promise((ok, no) => {
  const p = html.replace(/\.html$/, "-probe.html")
  writeFileSync(p, readFileSync(html, "utf8").replace("</body>", "<script>setTimeout(()=>document.body.setAttribute('data-res',JSON.stringify((" + FN + ")())),1500)</script></body>"))
  execFile(CHROME, ["--headless=new", "--disable-gpu", "--use-mock-keychain", "--enable-logging=stderr", "--user-data-dir=" + join(dir, "chrome"), "--virtual-time-budget=4000", "--dump-dom", "file://" + p],
    { timeout: 60000, maxBuffer: 64 << 20 }, (e, out, stderr) => {
      if (e) return no(e)
      const m = /data-res="([^"]*)"/.exec(out!)
      ok({ res: m ? JSON.parse(m[1].replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&")) : null, stderr: stderr ?? "" })
    })
})

const STYLES = ["tiles", "paper", "reader", "sketch", "terminal"]

test("F2/F4/F5：标题与目录链接、危险协议原文、重复条目、无嵌套 a、无孤立点号、无 React key 告警", async () => {
  const dir = join(TMP, "case"), out = join(dir, "out")
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, "spec.html"), "<html><body>规格</body></html>")
  writeFileSync(join(dir, "config.json"), JSON.stringify({ open: false }))
  const root = join(dir, "proj")
  mkdirSync(root, { recursive: true })
  const f = join(root, "content.json")
  writeFileSync(f, JSON.stringify(CONTENT))
  const env = { ...process.env, SHOW_ME_HOME: dir, SHOW_ME_ICON_DIR: join(dir, "icons") }
  const keyWarn = /same key|should have a unique key/i
  for (const style of STYLES) {
    const r = spawnSync(process.execPath, [CLI, "render", f, "--no-open", "--style", style, "--out", join(out, style + ".html")], { cwd: root, env, encoding: "utf8" })
    assert.equal(r.status, 0, style + " render: " + r.stderr)
    assert.ok(existsSync(join(out, style + ".html")), style + "：产物存在")
    const { res: x, stderr } = await probe(dir, join(out, style + ".html"))
    const at = style + "："
    assert.ok(x, at + "未取到探针结果")
    // F2：节标题与目录里的 http / 相对链接各自生成 <a>，文字为链接文字；目录仍保留节锚点
    assert.ok(x.h2Http, at + "h2 http 链接缺失：" + JSON.stringify(x.h2a))
    assert.ok(x.tocHttp, at + "目录 http 链接缺失：" + JSON.stringify(x.toc))
    assert.ok(x.h2Rel, at + "h2 相对链接缺失")
    assert.ok(x.tocRel, at + "目录相对链接缺失")
    assert.ok(x.tocSecAnchor, at + "目录节锚点缺失：" + JSON.stringify(x.toc))
    // 安全口径与单元格一致：危险协议在标题/目录保持普通文字，页面无 javascript: href
    assert.ok(x.h2DangerLiteral, at + "危险协议未保持原文")
    assert.ok(!x.jsHref, at + "出现 javascript: href：" + JSON.stringify(x.h2a.concat(x.toc)))
    // 目录 <a> 不嵌套（外层节锚点内不放外链）
    assert.ok(!x.nestedA, at + "出现嵌套 <a>")
    // F4：重复文本 steps/points 各渲染 2 条，无 React key 告警（production 构建下为负向守卫）
    assert.equal(x.stepsItems, 2, at + "重复标题 steps 条目数：" + x.stepsItems)
    assert.equal(x.headpoints, 2, at + "重复 points 条目数：" + x.headpoints)
    assert.ok(!keyWarn.test(stderr), at + "出现 React key 告警：" + stderr.split("\n").filter((l: string) => keyWarn.test(l)).join(" | ").slice(0, 400))
    // F5：subtitle 缺省时无孤立「·」开头的页头行
    assert.ok(!x.strayDot, at + "出现孤立「·」页头行")
  }
  rmSync(join(TMP, "case"), { recursive: true, force: true })
})
