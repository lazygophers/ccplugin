import { Fragment, useEffect, useState } from "react"
import { patternUrl, watermarkImage } from "@/watermark"
import { cn } from "@/lib/utils"
import type { Page } from "@/types"

/* 三种风格共用的页面外壳：页头元信息行、固定页脚、显性水印；作者名只在页头作者处出现一次 */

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

// author：只有 terminal 风格把作者放在元信息行，paper / sketch 各有自己的作者位
export function MetaLine({ page, className, author = false }: { page: Page; className?: string; author?: boolean }) {
  const m = page.meta
  const items = [
    author && <span><Authors page={page} /></span>,
    m.generated && <span>生成于 <time>{m.generated}</time></span>,
    m.version && <span>文档 v{m.version}</span>,
    page.showme?.prev && <a href={page.showme.prev} className={link}>上一版 {page.showme.prev}</a>,
    m.kind && <span>产物类型 {m.kind}</span>,
    m.status && <span className="rounded-sm border border-current/40 px-1.5 leading-5">{m.status}</span>,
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
    <footer className="grid grid-cols-1 gap-1 border-t border-current/20 px-8 py-4 text-xs text-muted-foreground sm:grid-cols-2">
      <span>{SKILL.name} v{page.showme?.version ?? "0.0.0"} · <a href={SKILL.url} className={link}>{SKILL.repo}</a></span>
      <span className="sm:text-right">文档 v{m.version ?? 1} · 生成于 {m.generated ?? m.date}</span>
    </footer>
  )
}

// 隐水印背景编码图案：约 1% 不透明度平铺，不拦截点击；图案作遮罩、颜色取前景色，深浅主题（含 auto）自动跟随
// 平铺遮罩：只取图案的 alpha，不透明处露出背景色
const mask = (url: string) => ({ maskImage: url, WebkitMaskImage: url, maskRepeat: "repeat", WebkitMaskRepeat: "repeat" })

export function PatternMark({ page }: { page: Page }) {
  const s = page.showme
  if (!s?.payload || !s.pattern) return null
  return <div aria-hidden data-pattern className="pointer-events-none fixed inset-0 z-0 select-none" style={{ backgroundColor: "var(--foreground)", ...mask(patternUrl(s.payload)), printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" }} />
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
      style={{ backgroundColor: "var(--foreground)", ...mask(`url("data:image/svg+xml,${encodeURIComponent(svg)}")`), printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" }} />
  )
}
