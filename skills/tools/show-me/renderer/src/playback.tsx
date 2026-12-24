import { useEffect, useRef, useState } from "react"
import { t } from "@/lang"
import { SOFT } from "@/types"

/* 逐步播放：流程图一步步走，折线图沿横轴拖动。只由读者按按钮或拖动触发，不自动开始，所以「减少动态效果」打开时也能用（只是不做过渡） */

const btn = "min-h-9 rounded-full px-4 text-sm font-semibold"
const solid = btn + " bg-primary text-primary-foreground", ghost = btn + " border border-current/40 hover:bg-muted disabled:opacity-40"

// at 为当前步（-1 = 还没开始），fwd 为这一步是不是往前走；播放到最后一步自动停
export function usePlayback(n: number, every: number, start = -1) {
  const [at, setAt] = useState(start), [on, setOn] = useState(false), [fwd, setFwd] = useState(true), timer = useRef(0)
  useEffect(() => {
    if (!on) return
    if (at >= n - 1) { setOn(false); return }
    timer.current = window.setTimeout(() => { setFwd(true); setAt(at + 1) }, every)
    return () => clearTimeout(timer.current)
  }, [on, at, n, every])
  return { at, on, fwd, go: (i: number) => { setOn(false); setFwd(i > at); setAt(Math.max(0, Math.min(n - 1, i))) }, reset: () => { setOn(false); setAt(-1) }, toggle: () => { if (!on && (at >= n - 1 || at < 0)) setAt(0); setOn(!on) } }
}
type P = ReturnType<typeof usePlayback>

export const PlayButton = ({ p }: { p: P }) => <button type="button" data-play aria-pressed={p.on} className={solid} onClick={p.toggle}>{p.on ? t("暂停", "Pause") : t("播放", "Play")}</button>

// 流程图下方的步进按钮；没开始时只有「播放」与一句提示
export function Steps({ p, steps }: { p: P; steps: { label: string; detail: string }[] }) {
  const s = steps[p.at]
  return (
    <div data-steps-bar className={"mt-4 flex flex-wrap items-center gap-2 print:hidden" + (SOFT && p.at >= 0 ? " sticky bottom-0 z-10 bg-card py-3" : "")}>
      <PlayButton p={p} />
      <button type="button" data-step="prev" className={ghost} disabled={p.at <= 0} onClick={() => p.go(p.at - 1)}>{t("上一步", "Back")}</button>
      <button type="button" data-step="next" className={ghost} disabled={p.at >= steps.length - 1} onClick={() => p.go(p.at + 1)}>{t("下一步", "Next")}</button>
      {s && <button type="button" data-step="all" className={ghost} onClick={p.reset}>{t("看全图", "Show all")}</button>}
      <p aria-live="polite" className="min-w-48 flex-1 text-sm">{s ? <><b>{t(`第 ${p.at + 1} 步，共 ${steps.length} 步：`, `Step ${p.at + 1} of ${steps.length}: `)}{s.label}</b>{s.detail && t("。", ". ") + s.detail}</> : <span className="text-muted-foreground">{t("逐步看这张图", "Walk through this diagram step by step")}</span>}</p>
    </div>
  )
}
