import { Component, type ReactNode } from "react"
import { t } from "@/lang"

/* 一处出错只影响那一处：读者的设置存不进去、地址写坏、某一块画不出来时，其余内容照常显示 */

// 画不出来时显示替代内容
export class Safe extends Component<{ children: ReactNode; fallback: ReactNode }, { bad: boolean }> {
  state = { bad: false }
  static getDerivedStateFromError() { return { bad: true } }
  render() { return this.state.bad ? this.props.fallback : this.props.children }
}

// 块的替代内容：说明一句，再把原文照抄出来
const strings = (v: unknown): string[] => typeof v === "string" ? [v] : typeof v === "number" ? [String(v)] : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => k === "type" || k === "html" || k === "src" ? [] : strings(x)) : []
export const RawText = ({ of }: { of: unknown }) => (
  <div role="note" data-raw className="border border-current/40 p-4 text-sm">
    <p className="font-semibold">{t("这部分没有画出来，下面是它的文字内容。", "This part could not be drawn. Its text is shown below.")}</p>
    <p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{strings(of).join("\n")}</p>
  </div>
)
