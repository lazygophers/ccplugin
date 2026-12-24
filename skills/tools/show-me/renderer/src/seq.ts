// 时序图 → 文字步骤：手机上整张缩小后字看不清，改成「1. 甲 → 乙：做什么」。遇到不认识的写法返回 null，仍显示图
export type SeqStep = { depth: number; from?: string; to?: string; text: string }

const text = (s: string) => s.replace(/<br\s*\/?>/gi, " ").replace(/#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n))).trim()
const GROUP: Record<string, string> = { loop: "循环", alt: "如果", opt: "可选", par: "同时", critical: "关键", break: "中断", else: "否则", and: "同时", option: "或者" }

export function seqSteps(code: string, zh: boolean): SeqStep[] | null {
  const lines = code.split("\n").map(l => l.replace(/%%.*$/, "").trim()).filter(Boolean)
  if (lines.shift()?.replace(/;$/, "") !== "sequenceDiagram") return null
  const names = new Map<string, string>(), name = (k: string) => names.get(k.trim()) ?? text(k), out: SeqStep[] = []
  let depth = 0
  const open: boolean[] = [] // rect / box 只是底色，不算一层
  for (const l of lines) {
    let m: RegExpExecArray | null
    if (/^(autonumber|activate|deactivate|destroy|title|accTitle|accDescr|links?)\b/.test(l)) continue
    if ((m = /^(?:create\s+)?(?:participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/.exec(l))) { names.set(m[1]!.trim(), text(m[2] ?? m[1]!)); continue }
    if (/^(rect|box)\b/.test(l)) { open.push(false); continue }
    if (l === "end") { if (open.pop()) depth--; continue }
    if ((m = /^(loop|alt|opt|par|critical|break)\b\s*(.*)$/.exec(l))) { out.push({ depth: depth++, text: (zh ? GROUP[m[1]!]! : m[1]!) + (m[2] ? (zh ? "：" : ": ") + text(m[2]) : "") }); open.push(true); continue }
    if ((m = /^(else|and|option)\b\s*(.*)$/.exec(l))) { out.push({ depth: depth - 1, text: (zh ? GROUP[m[1]!]! : m[1]!) + (m[2] ? (zh ? "：" : ": ") + text(m[2]) : "") }); continue }
    if ((m = /^note\s+(?:left of|right of|over)\s+(.+?)\s*:\s*(.*)$/i.exec(l))) { out.push({ depth, text: m[1]!.split(",").map(name).join(zh ? "、" : ", ") + (zh ? "：" : ": ") + text(m[2]!) }); continue }
    if ((m = /^(.+?)\s*(?:<<)?--?(?:>>|>|x|\))\s*[+-]?\s*(.+?)\s*:\s*(.*)$/.exec(l))) { out.push({ depth, from: name(m[1]!), to: name(m[2]!), text: text(m[3]!) }); continue }
    return null
  }
  return out.some(s => s.from) ? out : null
}
