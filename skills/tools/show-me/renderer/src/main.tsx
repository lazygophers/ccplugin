import { createRoot } from "react-dom/client"
import App from "@/App"
import { initLang, t } from "@/lang"
import { initMotion } from "@/motion"
import { RawText, Safe } from "@/safe"
import { initTheme } from "@/theme"
import { STYLE, type Page } from "@/types"
import { initZoom } from "@/zoom"
import "./index.css"
import "@theme-css"

// 内容数据由 CLI 注入到 #page-data，渲染器本身不随内容重新构建
const raw = document.getElementById("page-data")?.textContent?.trim()
const parse = (s: string) => { try { return JSON.parse(s) as Page } catch { return null } }
initLang()
initMotion()
initTheme()
initZoom()
const root = createRoot(document.getElementById("root")!)
if (!raw) root.render(<p style={{ padding: 24 }}>{t("缺少页面数据：#page-data 为空。", "Page data is missing: #page-data is empty.")}</p>)
else {
  const page = parse(raw)
  // 首帧前定风格（构建期常量，模板只含这一种风格），避免先按默认风格绘制再切换引发颜色过渡
  document.documentElement.dataset.style = STYLE
  // 长报告先只排版屏幕附近的几节（index.css）。无头浏览器多半在截整页图，仍一次排完
  if (!/Headless/.test(navigator.userAgent)) document.documentElement.dataset.lazy = ""
  if (page?.title) document.title = page.title
  root.render(page ? <Safe fallback={<div style={{ padding: 24 }}><h1>{page.title}</h1><RawText of={[page.summary, page.blocks]} /></div>}><App page={page} /></Safe> : <p style={{ padding: 24 }}>{t("页面数据不完整，文件可能没有下载全。请重新获取这份报告。", "The page data is incomplete. The file may not have downloaded fully. Please get the report again.")}</p>)
}
