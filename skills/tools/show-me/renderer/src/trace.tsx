import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { t } from "@/lang"
import { motionOn } from "@/motion"
import type { Kpi } from "@/types"

/* 关键数字的出处：点页头的数字，正文里写到同一个数的地方全部标亮，可以一处处看过去 */

// 隐水印字符可能夹在字与字之间；「1900」与「1,900」算同一个数；前后还有数字的不算（8.4 不匹配 18.4）
const Z = "[\\u200b-\\u200d\\u2060]*"
function pattern({ value, unit = "" }: Kpi) {
  if (value.length < 3 && !unit) return null // 太短又没有单位，会标到不相干的地方
  const esc = (s: string) => [...s].map(c => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(Z)
  const num = [...value.replace(/,/g, "")].map(c => (/\d/.test(c) ? c + Z + ",?" : esc(c) + Z)).join("")
  return new RegExp("(?<![\\d.,])" + num + "(?![\\d.])" + (unit ? "\\s*" + Z + esc(unit) : ""), "g")
}

// 标题里的词分在不同标签里，所以先把同一段的文字接起来再找
const PART = "p, li, td, th, h2, h3, h4, [data-lead], [data-diff], pre"
export function places(k: Kpi): Range[] {
  const re = pattern(k), out: Range[] = []
  if (!re) return out
  const walk = document.createTreeWalker(document.getElementById("main")!, NodeFilter.SHOW_TEXT)
  let part: Element | null = null, nodes: Text[] = []
  const flush = () => {
    const text = nodes.map(n => n.data).join("")
    const at = (i: number) => { for (const n of nodes) { if (i <= n.length) return [n, i] as const; i -= n.length } return [nodes.at(-1)!, nodes.at(-1)!.length] as const }
    for (const m of text.matchAll(re)) { const r = document.createRange(); r.setStart(...at(m.index + 0.5 | 0)); r.setEnd(...at(m.index + m[0].length)); if (r.getClientRects().length) out.push(r) }
    nodes = []
  }
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    const el = n.parentElement!, p = el.closest(PART)
    if (!p || !el.closest("section[id^=sec-]") || el.closest("svg, dialog, button, [data-scrub], [data-cite]")) continue
    if (p !== part) { flush(); part = p }
    nodes.push(n)
  }
  flush()
  return out
}

const css = CSS as unknown as { highlights?: Map<string, unknown> }, Mark = (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight
const paint = (all: Range[], now?: Range) => {
  if (!css.highlights || !Mark) return // 不支持标亮的浏览器仍会滚到那里
  css.highlights.set("trace", new Mark(...all))
  css.highlights.set("trace-now", new Mark(...(now ? [now] : [])))
}

// 数字块里的按钮，整块都能点；正文里没写到这个数就不出现
export function Trace({ k }: { k: Kpi }) {
  const [n, setN] = useState(0), [at, setAt] = useState(-1), found = useRef<Range[]>([]), from = useRef<HTMLButtonElement>(null), next = useRef<HTMLButtonElement>(null)
  useEffect(() => setN(places(k).length), [k])
  const go = (i: number) => {
    if (at < 0) { found.current = places(k); setN(found.current.length) } // 附录可能刚展开，处数重新数
    const all = found.current, r = all[(i + all.length) % all.length]
    if (!r) return
    setAt((i + all.length) % all.length)
    paint(all, r)
    r.startContainer.parentElement!.scrollIntoView({ block: "center", behavior: motionOn() ? "smooth" : "instant" })
  }
  const close = () => { setAt(-1); paint([]); from.current!.focus({ preventScroll: true }); from.current!.scrollIntoView({ block: "center", behavior: motionOn() ? "smooth" : "instant" }) }
  useEffect(() => {
    if (at < 0) return
    const stop = (e: Event) => { if ((e as CustomEvent).detail !== k) { setAt(-1) } }, esc = (e: KeyboardEvent) => { if (e.key === "Escape") close() }
    addEventListener("showme-trace", stop)
    addEventListener("keydown", esc)
    return () => { removeEventListener("showme-trace", stop); removeEventListener("keydown", esc) }
  }, [at < 0])
  useEffect(() => { if (at >= 0) next.current!.focus({ preventScroll: true }) }, [at < 0])
  if (!n) return null
  const btn = "min-h-9 rounded-full px-3 font-semibold hover:bg-muted"
  return <>
    <button ref={from} type="button" data-trace aria-label={t(`${k.label}，在正文里看 ${n} 处出处`, `${k.label}: see ${n} mentions in the text`)} className="shrink-0 text-[0.85em] underline underline-offset-4 print:hidden" onClick={() => { dispatchEvent(new CustomEvent("showme-trace", { detail: k })); go(0) }}>{t(`出处 ${n} 处`, `${n} in text`)}</button>
    {/* 放到数字块外面，不沿用色块自己的文字颜色 */}
    {at >= 0 && createPortal(<div data-trace-bar role="region" aria-label={t("数字的出处", "Where this figure appears")} className="fixed inset-x-3 bottom-4 z-50 mx-auto flex w-fit max-w-full flex-wrap items-center gap-1 rounded-3xl bg-card px-4 py-2 text-sm text-foreground shadow-2xl print:hidden">
      <p aria-live="polite" className="px-1 tabular-nums"><b>{k.value}{k.unit && " " + k.unit}</b><span className="max-sm:hidden">{t(`　第 ${at + 1} 处，共 ${n} 处`, `  ${at + 1} of ${n}`)}</span><span className="sm:hidden">　{at + 1} / {n}</span></p>
      {n > 1 && <button type="button" data-trace-prev className={btn} onClick={() => go(at - 1)}>{t("上一处", "Previous")}</button>}
      <button ref={next} type="button" data-trace-next className={btn} onClick={() => (n > 1 ? go(at + 1) : close())}>{n > 1 ? t("下一处", "Next") : t("返回", "Return")}</button>
      {n > 1 && <button type="button" data-trace-close className={btn} onClick={close}>{t("返回", "Return")}</button>}
    </div>, document.querySelector("[data-content]")!)}
  </>
}
