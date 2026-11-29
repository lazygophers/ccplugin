#!/usr/bin/env node
// show-me 性能测试（独立命令，不进 self-test）：实测 render CLI 的 CPU 与峰值 RSS。
// 计量口径：CPU% = (user+sys CPU 时间 / 实际墙钟) × 100，一核 = 100%；峰值 RSS 取
// /usr/bin/time rusage 的 maximum resident set size（1 MB = 1,000,000 字节）。
// 计入范围：`sh scripts/show-me.sh show-me.mjs render …` 整条链路（sh → mise → node，
// rusage 含已回收子进程）；浏览器不计入（--no-open）。阶段只有一段：启动+渲染。
// 阈值（严格小于）：CPU < 0.01%，RSS < 1,000,000 字节。
// 用法：node scripts/perf-test.mjs [--content <content.json>] [--out <file>] [--record <perf.json>]
// 退出码：0 门禁全过；1 门禁未过（原始测量照常打印）；2 运行出错。
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"

const SCRIPTS = dirname(fileURLToPath(import.meta.url))
const THRESHOLD_CPU_PCT = 0.01
const THRESHOLD_RSS_BYTES = 1_000_000

// 默认渲染负载：有效非空 Markdown 内容（标题/摘要/正文/列表，无图表依赖）
const DEFAULT_CONTENT = {
  topic: "perf-test",
  type: "report",
  title: "性能测试渲染负载",
  summary: { point: "这是一份性能测试内容", text: "用于实测 render CLI 的 CPU 与内存占用，内容非空且通过校验。" },
  blocks: [
    { type: "heading", text: "负载一：正文" },
    { type: "paragraph", text: "渲染负载需要覆盖模板注入的主要路径，本段提供有效正文。" },
    { type: "heading", text: "负载二：列表", appendix: true },
    { type: "list", items: ["列表项一", "列表项二", "列表项三"] },
  ],
  references: [],
}

function parseTimeRusage(text: string, platform: string): { real: number; user: number; sys: number; rss: number } | null {
  const num = (re: RegExp): number | null => {
    const m = re.exec(text)
    return m ? Number(m[1]) : null
  }
  const real = num(/([\d.]+) real/)
  const user = num(/([\d.]+) user/)
  const sys = num(/([\d.]+) sys/)
  // darwin -l 报字节；linux -v 报 kB，换算成字节（1 kB = 1000 B，与阈值口径一致）
  const rss = platform === "darwin"
    ? num(/(\d+)\s+maximum resident set size/)
    : num(/Maximum resident set size \(kbytes\): (\d+)/)
  if (real === null || user === null || sys === null || rss === null) return null
  return { real, user, sys, rss: platform === "darwin" ? rss : rss * 1000 }
}

function argValue(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

const tmp = mkdtempSync(join(tmpdir(), "show-me-perf-"))
try {
  const contentFile = argValue("--content") ?? (() => {
    const f = join(tmp, "content.json")
    writeFileSync(f, JSON.stringify(DEFAULT_CONTENT))
    return f
  })()
  const outFile = argValue("--out") ?? join(tmp, "perf-out.html")
  const record = argValue("--record")

  // 走 SKILL.md 的真实入口：sh wrapper 保留 mise/nvm → node 的启动顺序
  const timeFlag = process.platform === "darwin" ? "-l" : "-v"
  const started = Date.now()
  const run = spawnSync("/usr/bin/time", [
    timeFlag, "sh", join(SCRIPTS, "show-me.sh"), "show-me.mjs",
    "render", contentFile, "--no-open", "--out", outFile,
  ], { encoding: "utf8", cwd: tmp, timeout: 120_000 })
  const wallMs = Date.now() - started
  if (run.status !== 0) {
    process.stderr.write(`perf-test: render 运行失败 exit=${run.status}\n${run.stderr}\n`)
    process.exit(2)
  }
  const rusage = parseTimeRusage(run.stderr, process.platform)
  if (!rusage) {
    process.stderr.write(`perf-test: 无法解析 time 输出（平台 ${process.platform}）\n${run.stderr}\n`)
    process.exit(2)
  }
  // 阈值口径：CPU% 以一核为分母，时间取 time 报告值（比 Date.now 更贴近被测进程）
  const cpuPct = ((rusage.user + rusage.sys) / rusage.real) * 100
  const result = {
    scope: "show-me render CLI：sh→mise→node 链路整体（rusage 含子进程）；浏览器不计入（--no-open）",
    phase: "启动+渲染",
    platform: process.platform,
    realSec: rusage.real,
    userSec: rusage.user,
    sysSec: rusage.sys,
    cpuPctOneCore: cpuPct,
    maxRssBytes: rusage.rss,
    outputBytes: run.stdout.length,
    gate: {
      cpu: { threshold: `< ${THRESHOLD_CPU_PCT}%`, actual: cpuPct, pass: cpuPct < THRESHOLD_CPU_PCT },
      rss: { threshold: `< ${THRESHOLD_RSS_BYTES} 字节`, actual: rusage.rss, pass: rusage.rss < THRESHOLD_RSS_BYTES },
    },
  }
  const text = JSON.stringify(result, null, 2)
  process.stdout.write(text + "\n")
  if (record) writeFileSync(record, text)
  process.exit(result.gate.cpu.pass && result.gate.rss.pass ? 0 : 1)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
