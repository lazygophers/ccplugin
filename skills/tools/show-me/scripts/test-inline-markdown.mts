// 正文文字载体行内 Markdown 回归：粗体→<strong>、斜体→<em>、行内码→<code>、链接→<a>，
// 危险协议 / 协相对 / 不成对语法保持原文，code span 内不嵌套解析，`</script>` 不逃逸；三种风格
// 用法：sh scripts/show-me.sh test-inline-markdown.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { execFile, spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const CLI = join(dirname(fileURLToPath(import.meta.url)), "show-me.mjs")
const TMP = realpathSync(mkdtempSync(join(tmpdir(), "show-me-inline-md-")))
const CHROME: string = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

const CONTENT = {
  topic: "inline", type: "report", title: "行内 Markdown", subtitle: "回归",
  summary: { point: "结论 **加粗** 完成", text: "摘要含 *斜体* 与 `行内码`。", points: ["要点 **粗**", "要点 [链](https://example.com/pt)"] },
  kpis: [{ label: "覆盖", value: "4", note: "支持 **粗体** 注" }],
  blocks: [
    { type: "heading", text: "正文" },
    { type: "paragraph", text: "**粗体** 与 *斜体*、_下划线斜体_、__下划线粗体__ 加 `行内码` 与 [站点](https://example.com/site)。标识符 foo_bar_baz 和 foo__bar__baz 保持原文。坏写法：[x](javascript:alert(1))、[y](//host/path)、[z]()、不成对 ** 与单独 * 保持原文。码内 `**不嵌套**` 与 `</script>` 不逃逸。hex 色值 #D8F36A 与 `#9EB9E5` 就地上色。" },
    { type: "list", items: [{ text: "清单项 **粗** 与 `码`" }] },
    { type: "code", caption: "代码 **题注**", lang: "js", filename: "a.js", code: "const s = '**not md**';" },
    { type: "diff", caption: "差异 *题注*", patch: "--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new", note: "差异注 **粗**" },
    { type: "kv", point: "**重点** 注", caption: "键值 `题注`", columns: ["键", "值"], rows: [["k", "v"]], note: "表注 `码`" },
    { type: "stack", caption: "层叠", layers: [{ label: "层", detail: "描述" }], note: "层注 **原文**" },
  ],
  conclusion: "收束 **粗** 与 [尾链](https://example.com/end)",
  references: [{ text: "出处", source: "x.md" }],
}

// 页内探针：正文里的 strong/em/code/a 与可见文字
const FN = String(() => {
  const inC = (s: string) => [...document.querySelectorAll("[data-content] " + s)]
  return {
    strong: inC("strong").map(e => e.textContent),
    em: inC("em").map(e => e.textContent),
    codes: inC("code").map(e => e.textContent),
    svgText: inC("svg text").map(e => e.textContent),
    links: inC("a").map(a => [a.getAttribute("href"), a.textContent]),
    chips: inC("[data-color-chip]").map(e => [e.textContent, getComputedStyle(e.firstElementChild!).backgroundColor]),
    txt: document.body.innerText,
  }
})
const probe = (dir: string, html: string): Promise<any> => new Promise((ok, no) => {
  const p = html.replace(/\.html$/, "-probe.html")
  writeFileSync(p, readFileSync(html, "utf8").replace("</body>", "<script>setTimeout(()=>document.body.setAttribute('data-res',JSON.stringify((" + FN + ")())),1500)</script></body>"))
  execFile(CHROME, ["--headless=new", "--disable-gpu", "--use-mock-keychain", "--user-data-dir=" + join(dir, "chrome"), "--virtual-time-budget=4000", "--dump-dom", "file://" + p],
    { timeout: 60000, maxBuffer: 64 << 20 }, (e, out) => {
      if (e) return no(e)
      const m = /data-res="([^"]*)"/.exec(out!)
      ok(m ? JSON.parse(m[1].replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&")) : null)
    })
})

const STYLES = ["tiles", "paper", "reader", "sketch", "terminal"]

test("正文行内 Markdown：三风格渲染 strong/em/code/a，坏写法保持原文，码 span 不嵌套、</script> 不逃逸", async () => {
  const dir = join(TMP, "case"), out = join(dir, "out")
  mkdirSync(out, { recursive: true })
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
    // 四种语法各自渲染成对应元素，三风格一致
    for (const t of ["粗体", "加粗", "粗", "重点", "下划线粗体"]) assert.ok(x.strong.includes(t), at + "strong 缺 " + t + "：" + JSON.stringify(x.strong) + " text=" + x.txt)
    for (const t of ["斜体", "题注", "下划线斜体"]) assert.ok(x.em.includes(t), at + "em 缺 " + t + "：" + JSON.stringify(x.em))
    for (const t of ["foo_bar_baz", "foo__bar__baz"]) assert.ok(x.txt.includes(t), at + "标识符未保持原文：" + t)
    // stack.note 标在 SVG 箭头旁，按原文显示：** 不解析
    assert.ok(x.svgText.includes("层注 **原文**"), at + "stack.note 未按原文显示：" + JSON.stringify(x.svgText))
    for (const t of ["行内码", "码", "题注", "</script>"]) assert.ok(x.codes.includes(t), at + "code 缺 " + t + "：" + JSON.stringify(x.codes))
    for (const [href, text] of [["https://example.com/site", "站点"], ["https://example.com/pt", "链"], ["https://example.com/end", "尾链"]])
      assert.ok(x.links.some((l: any) => l[0] === href && l[1] === text), at + "链接缺失 " + href + "：" + JSON.stringify(x.links))
    // 坏写法保持原文：危险协议、协议相对、空地址、不成对语法
    for (const t of ["[x](javascript:alert(1))", "[y](//host/path)", "[z]()", "不成对 ** 与单独 * 保持原文"])
      assert.ok(x.txt.includes(t), at + "未保持原文：" + t)
    // code span 内不嵌套解析：**不嵌套** 保持原样；代码本体不解析
    assert.ok(x.txt.includes("**不嵌套**"), at + "码 span 内嵌套语法被解析")
    assert.ok(x.txt.includes("**not md**"), at + "代码本体被解析")
    // 安全：生成的链接里无 javascript: / 协议相对 href
    assert.ok(!x.links.some((l: any) => { const h = (l[0] ?? "").toLowerCase(); return h.startsWith("javascript:") || h.startsWith("//") }), at + "出现不安全 href：" + JSON.stringify(x.links))
    // hex 色值就地上色：裸写与 code span 都渲染成色块 chip，原文本保留
    assert.deepEqual(x.chips, [["#D8F36A", "rgb(216, 243, 106)"], ["#9EB9E5", "rgb(158, 185, 229)"]], at + "色块应显示原色并保留色值")
  }
})

test("清理临时目录", async () => {
  // 读取已确认成功后再删（唯一副本内容已断言完毕）
  rmSync(TMP, { recursive: true, force: true })
  assert.ok(!existsSync(TMP))
})
