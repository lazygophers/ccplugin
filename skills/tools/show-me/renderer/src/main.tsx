import { createRoot } from "react-dom/client"
import App from "@/App"
import { initLang, t } from "@/lang"
import { initMotion } from "@/motion"
import { STYLE, type Page } from "@/types"
import { initZoom } from "@/zoom"
import "./index.css"
import "@theme-css"

// 内容数据由 CLI 注入到 #page-data，渲染器本身不随内容重新构建
const raw = document.getElementById("page-data")?.textContent?.trim()
initLang()
initMotion()
initZoom()
const root = createRoot(document.getElementById("root")!)
if (!raw) root.render(<p style={{ padding: 24 }}>{t("缺少页面数据：#page-data 为空。", "Page data is missing: #page-data is empty.")}</p>)
else {
  const page = JSON.parse(raw) as Page
  // 首帧前定风格（构建期常量，模板只含这一种风格），避免先按默认风格绘制再切换引发颜色过渡
  document.documentElement.dataset.style = STYLE
  if (page.title) document.title = page.title
  root.render(<App page={page} />)
}
