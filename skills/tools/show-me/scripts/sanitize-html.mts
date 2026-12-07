// Markdown / 内容 JSON 里的 HTML 片段清理：按白名单重写标签与属性，不依赖 DOM（CLI 在 node 里做）
// sanitizeHtml(html) 返回清理后的片段与被去掉内容的说明；输出里的属性值一律重新转义，标签按栈配平
const TAGS = new Set(["details", "summary", "kbd", "sup", "sub", "br", "hr", "mark", "abbr", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption",
  "ul", "ol", "li", "dl", "dt", "dd", "p", "strong", "b", "em", "i", "u", "s", "del", "ins", "small", "q", "cite", "code", "pre", "span", "a", "img", "blockquote"])
const VOID = new Set(["br", "hr", "img"])
// 连内容一起丢掉的标签（只丢标签会让脚本 / 样式正文变成页面文字）
const DROP_WITH_CONTENT = new Set(["script", "style", "iframe", "object", "embed", "noscript", "template", "textarea", "title", "svg", "math", "frameset", "applet"])
const GLOBAL_ATTRS = new Set(["title", "lang", "dir"])
const TAG_ATTRS: Record<string, string[]> = { details: ["open"], th: ["colspan", "rowspan", "align"], td: ["colspan", "rowspan", "align"], ol: ["start"], abbr: [], a: ["href"], img: ["src", "alt", "width", "height"] }

const escAttr = (s: string): string => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
function decodeEntities(s: string): string {
  return s.replace(/&#x([0-9a-f]+);?/gi, (_m, h: string) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff)))
    .replace(/&#(\d+);?/g, (_m, d: string) => String.fromCodePoint(Math.min(Number(d), 0x10ffff)))
    .replace(/&(colon|tab|newline);?/gi, (_m, n: string) => ({ colon: ":", tab: "\t", newline: "\n" })[n.toLowerCase()]!)
    .replace(/&lt;?/gi, "<").replace(/&gt;?/gi, ">").replace(/&quot;?/gi, '"').replace(/&amp;?/gi, "&")
}
// 取链接：只放行 http(s)、mailto 与页内锚点；其余（javascript:、data:、相对路径…）整条属性丢弃
function safeHref(v: string): string | null {
  const t = decodeEntities(v).replace(/[\u0000-\u0020\u007f-\u009f]/g, "")
  return /^(https?:\/\/|mailto:|#)/i.test(t) ? decodeEntities(v).trim() : null
}
// 内联图只认 data:image 位图 / svg（页面离线，远程与相对路径都无法显示）
function safeImg(v: string): string | null {
  const t = decodeEntities(v).trim()
  return /^data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,]/i.test(t) ? t.replace(/\s+/g, "") : null
}

export interface Sanitized { html: string; removed: string[] }

export function sanitizeHtml(input: string): Sanitized {
  const removed: string[] = []
  const note = (s: string): void => { if (!removed.includes(s)) removed.push(s) }
  let out = ""
  const stack: string[] = []
  let i = 0
  const n = input.length
  while (i < n) {
    const lt = input.indexOf("<", i)
    if (lt < 0) { out += input.slice(i); break }
    out += input.slice(i, lt)
    // 注释
    if (input.startsWith("<!--", lt)) { const e = input.indexOf("-->", lt + 4); note("注释"); i = e < 0 ? n : e + 3; continue }
    const m = /^<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/.exec(input.slice(lt))
    if (!m) {
      // 不是标签起始：<! / <? 等声明整段丢弃，其余孤立的 < 转义成文字
      if (/^<[!?]/.test(input.slice(lt, lt + 2))) { const e = input.indexOf(">", lt); note("声明"); i = e < 0 ? n : e + 1 }
      else { out += "&lt;"; i = lt + 1 }
      continue
    }
    const close = m[1] === "/", name = m[2]!.toLowerCase(), rawAttrs = m[3]!
    i = lt + m[0].length
    if (!close && DROP_WITH_CONTENT.has(name)) {
      const re = new RegExp("</" + name + "\\s*>", "i"), rest = input.slice(i), e = re.exec(rest)
      note("<" + name + ">")
      i = e ? i + e.index + e[0].length : n
      continue
    }
    if (!TAGS.has(name)) { note("<" + name + ">"); continue }
    if (close) {
      const k = stack.lastIndexOf(name)
      if (k < 0) continue
      while (stack.length > k) out += "</" + stack.pop() + ">"
      continue
    }
    // 属性
    const attrs: string[] = []
    const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/g
    let am: RegExpExecArray | null
    let drop = false
    while ((am = re.exec(rawAttrs))) {
      const an = am[1]!.toLowerCase(), av = am[2] ?? am[3] ?? am[4] ?? ""
      if (name === "a" && (an === "target" || an === "rel")) continue // 链接的 target / rel 由本函数统一补
      if (an.startsWith("on")) { note("事件属性 " + an); continue }
      if (an === "style" || an === "class" || an === "id") { if (an === "style") note("style 属性"); continue }
      if (!(GLOBAL_ATTRS.has(an) || (TAG_ATTRS[name] ?? []).includes(an))) { note("属性 " + an); continue }
      if (an === "href") { const h = safeHref(av); if (h === null) { note("不安全或非 https 的链接 " + an + "=" + av.slice(0, 30)); continue } attrs.push('href="' + escAttr(h) + '"'); continue }
      if (an === "src") { const s = safeImg(av); if (s === null) { note("远程或非 data:image 的图片 src=" + av.slice(0, 30)); drop = true; continue } attrs.push('src="' + escAttr(s) + '"'); continue }
      if (an === "open") { attrs.push("open"); continue }
      attrs.push(an + '="' + escAttr(decodeEntities(av)) + '"')
    }
    if (name === "img" && (drop || !attrs.some(a => a.startsWith("src=")))) { if (!drop) note("没有 src 的 <img>"); continue }
    if (name === "a" && attrs.some(a => a.startsWith("href="))) attrs.push('target="_blank"', 'rel="noreferrer noopener"')
    out += "<" + name + (attrs.length ? " " + attrs.join(" ") : "") + ">"
    if (!VOID.has(name)) stack.push(name)
  }
  while (stack.length) out += "</" + stack.pop() + ">"
  return { html: out, removed }
}

// 顶层是否已配平：解析器据此判断 HTML 片段在哪个空行结束
export function htmlDepth(s: string): number {
  let d = 0
  for (const m of s.matchAll(/<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g)) {
    const name = m[2]!.toLowerCase()
    if (VOID.has(name) || m[3]!.trimEnd().endsWith("/")) continue
    d += m[1] ? -1 : 1
  }
  return d
}
