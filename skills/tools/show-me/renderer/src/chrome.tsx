import { Fragment, useEffect, useReducer, useRef, useState } from "react"
import { patternUrl, watermarkImage } from "@/watermark"
import { CopyButton } from "@/figures"
import { kindName, lang, setLang, t } from "@/lang"
import { decisionId, reveal } from "@/layout"
import { cn } from "@/lib/utils"
import { motionOn, setMotion } from "@/motion"
import { isDark, setTheme } from "@/theme"
import { SOFT, TILES, type Page } from "@/types"
import { stepZoom, ZOOM_MAX, ZOOM_MIN, zoomLevel } from "@/zoom"

/* 各风格共用的页面外壳：页头元信息行、固定页脚、显性水印；作者名只在页头作者处出现一次 */

// 页脚左段锁定：名称与仓库地址写死，版本取 CLI 注入的 SKILL.md version；配置无对应键，无法移除
const SKILL = { name: "show-me", repo: "github.com/lazygophers/ccplugin", url: "https://github.com/lazygophers/ccplugin/blob/master/skills/tools/show-me/README.md" }
const link = "underline decoration-current/40 underline-offset-2 hover:decoration-current"

// 作者名全页只出现在页头作者处：配置作者逐个显示，有 url 的带链接，作者间用「、」；内容写了 meta.author 时显示其文字、不带链接
// 头像（CLI 已内联成 data: URI）约 20px 圆形放在名字左侧；白底衬托，深色单色图标在暗色主题下也看得清
export function Authors({ page }: { page: Page }) {
  const by = [page.meta.byline ?? []].flat()
  if (!by.length) return page.meta.author
  return by.map((b, i) => <Fragment key={i}>{i > 0 && "、"}{b.avatar && <img src={b.avatar} alt="" data-avatar className="mr-1 inline-block size-5 rounded-full bg-white object-contain p-px align-[-0.3em] ring-1 ring-current/20" />}{b.url ? <a href={b.url} className={link}>{b.name}</a> : <span>{b.name}</span>}</Fragment>)
}

// 发布日期与生成时间是同一天：日期只显示一处
export const sameDay = ({ meta: m }: Page) => !!m.generated?.startsWith(m.date)

// author：terminal 与 reader 把作者放在元信息行，paper / sketch 各有自己的作者位
export function MetaLine({ page, className, author = false, generated = true, kind = true, version = true }: { page: Page; className?: string; author?: boolean; generated?: boolean; kind?: boolean; version?: boolean }) {
  const m = page.meta, todo = decisionId(page)
  const items = [
    author && <span><Authors page={page} /></span>,
    generated && m.generated && <span>{t("生成于", "Generated")} <time>{m.generated}</time></span>,
    version && m.version && <span>{t("文档", "Document")} v{m.version}</span>,
    version && page.showme?.prev && <a href={page.showme.prev} className={link}>{t("上一版", "Previous version")} {page.showme.prev}</a>,
    kind && m.kind && <span>{t("类型", "Type")} {kindName(m.kind)}</span>,
    m.commit && <span>commit <code>{m.commit}</code></span>,
    m.status && (todo
      ? <a href={"#" + todo} data-status-link onClick={() => reveal(todo)} aria-label={m.status + t("，跳到要你决定的那一节", ": go to the section that needs your decision")} className="relative rounded-sm border border-current/40 px-1.5 leading-5 after:absolute after:inset-x-0 after:-inset-y-3 hover:underline">{m.status} ↓</a>
      : <span className="rounded-sm border border-current/40 px-1.5 leading-5">{m.status}</span>),
  ].filter(Boolean)
  return (
    <p className={cn("flex flex-wrap items-center gap-x-2 gap-y-1", className)}>
      {m.logo && <WmImg page={page} src={m.logo} className="mr-1 h-6 w-auto" />}
      {items.map((x, i) => <Fragment key={i}>{i > 0 && <span aria-hidden className="opacity-50">·</span>}{x}</Fragment>)}
    </p>
  )
}

export function PageFooter({ page }: { page: Page }) {
  const m = page.meta
  return (
    <footer className="grid grid-cols-1 gap-1 border-t border-current/20 px-8 py-4 text-xs text-muted-foreground sm:grid-cols-2 lg:pl-[calc(var(--toc)+2rem)]">
      <span>{SKILL.name} v{page.showme?.version ?? "0.0.0"} · <a href={SKILL.url} className={link}>{SKILL.repo}</a></span>
      {/* 阅读风的版本号已在页头元信息行；拼图风的页头只留作者、时间与状态，类型和版本放这里 */}
      {(TILES || !SOFT) && <span className="sm:text-right">{TILES && m.kind && t("类型 ", "Type ") + kindName(m.kind) + " · "}{t("文档", "Document")} v{m.version ?? 1}{TILES && page.showme?.prev && <> · <a href={page.showme.prev} className={link}>{t("上一版", "Previous version")} {page.showme.prev}</a></>}</span>}
    </footer>
  )
}

// 隐水印背景编码图案：约 1% 不透明度平铺，不拦截点击；图案作遮罩、颜色取前景色，深浅主题（含 auto）自动跟随
// 平铺方式写在 index.css：屏幕上当遮罩用，颜色随前景色；打印时遮罩只画得出第一块、其余整片实色，改成直接铺图案
const tile = (url: string) => ({ "--wm": url }) as React.CSSProperties

export function PatternMark({ page }: { page: Page }) {
  const s = page.showme
  if (!s?.payload || !s.pattern) return null
  return <div aria-hidden data-pattern className="pointer-events-none fixed inset-0 z-0 select-none" style={tile(patternUrl(s.payload))} />
}

// 位图渲染期写入最低位水印后替换 src；SVG 的 <metadata> 由 CLI 写入
export function WmImg({ page, src, alt, className }: { page: Page; src: string; alt?: string; className?: string }) {
  const [s, setS] = useState(src)
  const p = page.showme
  useEffect(() => {
    if (p?.payload && p.images) watermarkImage(src, p.payload).then(setS)
    else setS(src)
  }, [src, p?.payload, p?.images])
  return <img src={s} alt={alt ?? ""} className={className} data-wm={s !== src ? "lsb" : undefined} />
}

// 全页 -30° 平铺文字，透明度 0.06；位于正文下层（z-0，正文容器 z-10）；不拦截点击与选中；打印保留（print-color-adjust: exact）；文字作遮罩、颜色取前景色
export function Watermark({ page }: { page: Page }) {
  if (page.watermark === null) return null
  const text = page.watermark ?? `${page.meta.author} · ${page.meta.date}`
  const opacity = page.showme?.watermarkOpacity ?? 0.06
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;")
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="240"><text x="210" y="120" text-anchor="middle" dominant-baseline="middle" transform="rotate(-30 210 120)" font-family="sans-serif" font-size="18" fill="#000" fill-opacity="${opacity}">${esc}</text></svg>`
  return (
    <div aria-hidden data-watermark className="pointer-events-none fixed inset-0 z-0 select-none"
      style={tile(`url("data:image/svg+xml,${encodeURIComponent(svg)}")`)} />
  )
}

// 阅读器工具栏：字号 A−/A+（见 zoom.ts）、复制内容数据、界面语言与深浅切换，阅读风与拼图风另有动效开关；拼图风的工具栏在横向目录条右端，始终点开才显示；打印时由 index.css @media print 隐藏
// 窄屏（<1024px）是固定目录行右端的「工具」按钮，点开才显示各项与「回到开头」；宽屏固定在左侧目录栏底部，两处都不盖住正文与页脚
// （源数据 = CLI 内嵌在 #source-data 的完整内容 JSON，复制后可再交给 show-me render 重渲染）
export function Toolbar({ onChange }: { onChange: () => void }) {
  const [, tick] = useReducer((n: number) => n + 1, 0), [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    // 按 Esc 关闭时焦点回到「工具」按钮；焦点移到别处就收起
    const away = (e: Event) => {
      const el = box.current!, esc = e instanceof KeyboardEvent
      if (esc ? e.key !== "Escape" : el.contains(e.target as Node)) return
      if (esc && el.contains(document.activeElement)) el.querySelector<HTMLElement>("[data-tools-open]")!.focus()
      setOpen(false)
    }
    const on = ["pointerdown", "keydown", "focusin"]
    on.forEach(k => addEventListener(k, away))
    return () => on.forEach(k => removeEventListener(k, away))
  }, [open])
  // 优先复制内嵌的完整内容 JSON；旧产物无 #source-data 时回落 #page-data（处理后的页面数据）
  const source = () => document.getElementById("source-data")?.textContent ?? document.getElementById("page-data")?.textContent ?? ""
  const item = "px-2 py-1 whitespace-nowrap hover:bg-muted disabled:opacity-40", row = "flex items-center justify-between gap-1"
  const zoom = zoomLevel(), step = (d: 1 | -1) => { stepZoom(d); onChange() }
  return (
    <div ref={box} data-toolbar className={TILES ? "relative ml-auto shrink-0" : "fixed top-0 right-0 z-50 bg-background lg:top-auto lg:right-auto lg:bottom-0 lg:left-0 lg:w-[calc(var(--toc)-1px)] lg:border-t lg:border-current/15 lg:px-3 lg:py-1.5"} style={{ fontSize: TILES ? "14px" : "12px" }}>
      <button type="button" data-tools-open aria-expanded={open} className={cn("px-4 text-sm", TILES ? "bg-card font-semibold" : "lg:hidden")} onClick={() => setOpen(!open)}>{t("工具", "Tools")}</button>
      <div data-tools className={cn("absolute top-full right-0 w-60 flex-col gap-1 border border-current/15 bg-background p-3 shadow-lg", TILES ? "z-50 mt-2 rounded-3xl border-0 bg-card shadow-2xl" : "lg:static lg:flex lg:w-auto lg:gap-0 lg:border-0 lg:p-0 lg:shadow-none", open ? "flex" : "hidden")}>
        <div className={row}>
          <button type="button" data-zoom="out" disabled={zoom <= ZOOM_MIN} aria-label={t("缩小字号", "Smaller text")} className={item} onClick={() => step(-1)}>A−</button>
          <output aria-label={t("当前字号", "Text size")} className="tabular-nums">{Math.round(zoom * 100)}%</output>
          <button type="button" data-zoom="in" disabled={zoom >= ZOOM_MAX} aria-label={t("放大字号", "Larger text")} className={item} onClick={() => step(1)}>A+</button>
          <button type="button" data-lang-toggle aria-label={t("Switch to English", "切换到中文")} lang={lang() === "zh" ? "en" : "zh-CN"} className={item} onClick={() => { setLang(lang() === "zh" ? "en" : "zh"); onChange() }}>{t("EN", "中文")}</button>
        </div>
        <div className={row}>
          <button type="button" data-theme-toggle className={item} onClick={() => { setTheme(isDark() ? "light" : "dark"); tick() }}>{isDark() ? t("切到浅色", "Light theme") : t("切到深色", "Dark theme")}</button>
          {SOFT && <button type="button" data-motion-toggle className={item} onClick={() => { setMotion(!motionOn()); onChange() }}>{motionOn() ? t("关闭动效", "Turn motion off") : t("打开动效", "Turn motion on")}</button>}
        </div>
        <CopyButton data-copy-source text={source} label={t("复制内容，给 AI 修改", "Copy content for AI")} className={item + " text-left"} />
        <button type="button" data-to-top className={cn(item, "text-left", !TILES && "lg:hidden")} onClick={() => { setOpen(false); scrollTo(0, 0) }}>{t("回到开头", "Back to top")}</button>
      </div>
    </div>
  )
}
