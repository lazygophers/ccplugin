// 页面外壳文字（目录、按钮、图表编号等）的语言：读者手动选过就用选的，否则跟随浏览器语言（中文以外一律英文）；报告内容本身不翻译
// 当前语言放在 <html data-lang>，模板与按需图表包各自打包，靠它共用同一个值
import { load, save } from "@/store"

export type Lang = "zh" | "en"
const KEY = "showme-lang"

// lang 属性决定读屏软件的发音：<html> 用界面语言，正文与目录另标内容语言（contentLang）
function apply(l: Lang) {
  document.documentElement.dataset.lang = l
  document.documentElement.lang = l === "zh" ? "zh-CN" : "en"
}
export function initLang() {
  const saved = load(KEY)
  apply(saved === "zh" || saved === "en" ? saved : /^zh/i.test(navigator.language) ? "zh" : "en")
}
export const contentLang = (text: string) => (/[\u4e00-\u9fff]/.test(text) ? "zh-CN" : "en")
export const lang = () => document.documentElement.dataset.lang as Lang
export function setLang(l: Lang) {
  save(KEY, l)
  apply(l)
}
export const t = (zh: string, en: string) => (lang() === "en" ? en : zh)

const KIND: Record<string, [string, string]> = {
  research: ["调研报告", "Research"], plan: ["方案", "Plan"], compare: ["对比", "Comparison"], review: ["评审", "Review"],
  explain: ["讲解", "Explainer"], report: ["报告", "Report"], spec: ["规格说明", "Spec"], code: ["代码说明", "Code notes"],
}
// 内容 type → 读者看得懂的名称；没见过的值原样显示
export const kindName = (k: string) => (KIND[k] ? t(...KIND[k]) : k)
