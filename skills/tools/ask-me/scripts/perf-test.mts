#!/usr/bin/env node
// ask-me 性能测试（独立命令，不进 self-test）：实测正常流程的 CPU 与峰值 RSS。
// 计量口径：CPU% = (user+sys CPU 时间 / 实际墙钟) × 100，一核 = 100%；峰值 RSS 取
// /usr/bin/time rusage 的 maximum resident set size（1 MB = 1,000,000 字节）。
// 计入范围与阶段：
//   A 直连 ask（CLI 进程，time rusage 整链 sh→mise→node）：启动+等待+提交活动+收尾；
//     detached 常驻服务是独立进程、不进 CLI 的 rusage，活动期用 ps 采样单独标明。
//   B 常驻空闲（serve 进程，time rusage）：启动+空闲等待，空闲窗后经 cancel 收摊拿全量 rusage；
//     空闲窗内 ps 采样 RSS 佐证常驻稳定。浏览器不计入（--no-open）。
// 阈值（严格小于）：CPU < 0.01%，RSS < 1,000,000 字节。
// 用法：node scripts/perf-test.mjs [--idle-ms <毫秒，默认 120000，上限 120000>] [--record <perf.json>]
// 退出码：0 门禁全过；1 门禁未过（原始测量照常打印）；2 运行出错。
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPTS = path.dirname(fileURLToPath(import.meta.url));
const ASK_ME_SH = path.join(SCRIPTS, 'ask-me.sh');
const THRESHOLD_CPU_PCT = 0.01;
const THRESHOLD_RSS_BYTES = 1_000_000;
const IDLE_MS = Math.min(Number(process.env.ASK_ME_PERF_IDLE_MS) || 120_000, 120_000);

const QUESTION_SET = {
  projectName: 'perf', title: 'perf', summary: 'perf run',
  background: 'local perf test', purpose: 'measure',
  questions: [{ id: 'q1', type: 'text', text: 'Say done.', required: true }],
};

// darwin `-l` 报字节；linux `-v` 报 kB（1 kB = 1000 B，与阈值口径一致）
function parseTimeRusage(text: string, platform: string): { real: number; user: number; sys: number; rss: number } | null {
  const num = (re: RegExp): number | null => {
    const m = re.exec(text);
    return m ? Number(m[1]) : null;
  };
  const real = num(/([\d.]+) real/);
  const user = num(/([\d.]+) user/);
  const sys = num(/([\d.]+) sys/);
  const rss = platform === 'darwin'
    ? num(/(\d+)\s+maximum resident set size/)
    : num(/Maximum resident set size \(kbytes\): (\d+)/);
  if (real === null || user === null || sys === null || rss === null) return null;
  return { real, user, sys, rss: platform === 'darwin' ? rss : rss * 1000 };
}

function timeFlag(): string {
  return process.platform === 'darwin' ? '-l' : '-v';
}

// ps 采样：darwin 用 `ps -o rss=,time=`（KB / 0:00.cc）；linux 读 /proc（VmRSS KB、stat 里 utime+stime，clock tick=100Hz）
function sampleProcess(pid: number): { rssBytes: number; cpuSec: number } | null {
  if (process.platform === 'darwin') {
    const r = spawnSync('ps', ['-o', 'rss=,time=', '-p', String(pid)], { encoding: 'utf8' });
    const m = /^\s*(\d+)\s+(\d+):(\d+)\.(\d+)\s*$/m.exec(r.stdout ?? '');
    if (!m) return null;
    return { rssBytes: Number(m[1]) * 1024, cpuSec: Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 100 };
  }
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8');
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const rssKb = Number(/VmRSS:\s+(\d+)/.exec(status)?.[1]);
    const fields = stat.split(' ');
    const cpuSec = (Number(fields[13]) + Number(fields[14])) / 100; // utime+stime, 100Hz tick
    return Number.isFinite(rssKb) ? { rssBytes: rssKb * 1000, cpuSec } : null;
  } catch {
    return null;
  }
}

function gate(cpuPct: number, rssBytes: number) {
  return {
    cpu: { threshold: `< ${THRESHOLD_CPU_PCT}%`, actual: cpuPct, pass: cpuPct < THRESHOLD_CPU_PCT },
    rss: { threshold: `< ${THRESHOLD_RSS_BYTES} 字节`, actual: rssBytes, pass: rssBytes < THRESHOLD_RSS_BYTES },
  };
}

// 每个场景返回：report（原始测量 + gate 判定）与 pass（该场景门禁是否全过）
interface ScenarioResult { report: Record<string, unknown>; pass: boolean }

// 场景 A：直连 ask 端到端（真实回环：起 ask → POST 答案 → CLI 退出）
async function scenarioDirectAsk(): Promise<ScenarioResult> {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'ask-me-perf-a-'));
  const dataRoot = path.join(cwd, 'data');
  const inputFile = path.join(cwd, 'qs.json');
  await fs.writeFile(inputFile, JSON.stringify(QUESTION_SET));
  const child = spawn('/usr/bin/time', [timeFlag(), 'sh', ASK_ME_SH, 'ask',
    '--input', inputFile, '--data-dir', dataRoot, '--no-open'],
  { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (c: string) => { stdout += c; });
  child.stderr.on('data', (c: string) => { stderr += c; });
  const exitPromise = new Promise<number>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  try {
    const readyUrl = await new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`ask readiness timeout: ${stderr}`)), 30_000);
      child.stderr.on('data', (chunk: string) => {
        const m = /Ask Me ready at (http:\/\/127\.0\.0\.1:\d+\/\S+)/.exec(stderr + chunk);
        if (m) { clearTimeout(timeout); resolve(m[1]); }
      });
    });
    const parsed = new URL(readyUrl);
    const askId = decodeURIComponent(parsed.pathname.split('/').at(-1) ?? '');
    const serverInfo = JSON.parse(await fs.readFile(path.join(dataRoot, 'server.json'), 'utf8')) as { pid: number };
    const serveStart = sampleProcess(serverInfo.pid);
    // 真实本机回环交互：按页面同一条 API 提交答案
    const submitted = await fetch(`${parsed.origin}/api/asks/${encodeURIComponent(askId)}/answers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ submissionId: `perf-${askId}`, answers: [{ questionId: 'q1', selectedOptionIds: [], customText: 'done', supplementaryText: '' }] }),
    });
    assert.equal(submitted.status, 200);
    assert.equal(((await submitted.json()) as { duplicate: boolean }).duplicate, false);
    const exitCode = await exitPromise;
    assert.equal(exitCode, 0, stderr);
    const submittedOut = JSON.parse(stdout);
    assert.equal(submittedOut.status, 'submitted');
    const serveEnd = sampleProcess(serverInfo.pid);
    const rusage = parseTimeRusage(stderr, process.platform);
    assert.ok(rusage, `无法解析 time 输出：${stderr}`);
    const cpuPct = ((rusage.user + rusage.sys) / rusage.real) * 100;
    const result = {
      phase: 'A 直连 ask：CLI 启动+等待+提交活动+收尾（detached 服务经 ps 采样单独标明）',
      platform: process.platform,
      realSec: rusage.real, userSec: rusage.user, sysSec: rusage.sys,
      cliCpuPctOneCore: cpuPct, cliMaxRssBytes: rusage.rss,
      serveActivitySampleStart: serveStart, serveActivitySampleEnd: serveEnd,
      gate: gate(cpuPct, rusage.rss),
    };
    return { report: result, pass: result.gate.cpu.pass && result.gate.rss.pass };
  } finally {
    await fs.rm(cwd, { recursive: true, force: true });
  }
}

// 场景 B：常驻空闲（serve 在 time 下整链运行，空闲窗后 cancel 收摊拿全量 rusage）
async function scenarioIdle(): Promise<ScenarioResult> {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'ask-me-perf-b-'));
  const dataRoot = path.join(cwd, 'data');
  const inputFile = path.join(cwd, 'qs.json');
  await fs.writeFile(inputFile, JSON.stringify(QUESTION_SET));
  const created = JSON.parse(spawnSync('sh', [ASK_ME_SH, 'create', '--input', inputFile,
    '--no-open', '--no-serve', '--data-dir', dataRoot], { encoding: 'utf8', timeout: 60_000 }).stdout) as { askId: string };
  const child = spawn('/usr/bin/time', [timeFlag(), 'sh', ASK_ME_SH, 'serve', '--data-dir', dataRoot],
    { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (c: string) => { stderr += c; });
  const exitPromise = new Promise<number>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  try {
    // 等 serve 就绪（server.json 落盘），上限 10s
    const serverJson = path.join(dataRoot, 'server.json');
    await new Promise<void>((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error(`serve readiness timeout (${serverJson})`)), 10_000);
      const poll = setInterval(() => {
        fs.access(serverJson).then(() => { clearInterval(poll); clearTimeout(deadline); resolve(); })
          .catch(() => {});
      }, 200);
    });
    const serverInfo = JSON.parse(await fs.readFile(serverJson, 'utf8')) as { pid: number };
    // 空闲等待期：周期采样 RSS/CPU，佐证常驻稳定
    const samples: { rssBytes: number; cpuSec: number }[] = [];
    const idleStart = Date.now();
    while (Date.now() - idleStart < IDLE_MS) {
      await new Promise((r) => setTimeout(r, 1000));
      const s = sampleProcess(serverInfo.pid);
      if (s) samples.push(s);
    }
    // 经正式收摊命令（cancel）停服务，让 time 拿到全量 rusage
    const cancel = spawnSync('sh', [ASK_ME_SH, 'cancel', '--id', created.askId, '--data-dir', dataRoot],
      { encoding: 'utf8', timeout: 60_000 });
    assert.equal(cancel.status, 0, cancel.stderr);
    const exitCode = await exitPromise;
    assert.equal(exitCode, 0, stderr);
    const rusage = parseTimeRusage(stderr, process.platform);
    assert.ok(rusage, `无法解析 time 输出：${stderr}`);
    const cpuPct = ((rusage.user + rusage.sys) / rusage.real) * 100;
    const rssSamples = samples.map((s) => s.rssBytes);
    const result = {
      phase: `B 常驻空闲：serve 启动+空闲等待 ${IDLE_MS}ms（同一进程 rusage 含启动段；窗内 ps 采样佐证）`,
      platform: process.platform,
      realSec: rusage.real, userSec: rusage.user, sysSec: rusage.sys,
      serveCpuPctOneCore: cpuPct, serveMaxRssBytes: rusage.rss,
      idleSamples: samples.length,
      idleRssMinBytes: rssSamples.length ? Math.min(...rssSamples) : null,
      idleRssMaxBytes: rssSamples.length ? Math.max(...rssSamples) : null,
      // 首末采样 CPU 差：区分启动段与纯空闲段（0.00 即窗口内采样精度下无 CPU 活动）
      idleCpuFirstSec: samples[0]?.cpuSec ?? null,
      idleCpuLastSec: samples.at(-1)?.cpuSec ?? null,
      gate: gate(cpuPct, rusage.rss),
    };
    return { report: result, pass: result.gate.cpu.pass && result.gate.rss.pass };
  } finally {
    await fs.rm(cwd, { recursive: true, force: true });
  }
}

const report: Record<string, unknown> = {
  scope: 'ask-me：A=CLI 整链（sh→mise→node，rusage 含子进程）；detached 常驻服务独立测量（B=serve 整链）。浏览器不计入（--no-open）',
  thresholds: { cpuPctOneCore: `< ${THRESHOLD_CPU_PCT}%`, maxRssBytes: `< ${THRESHOLD_RSS_BYTES}` },
};
try {
  const direct = await scenarioDirectAsk();
  const idle = await scenarioIdle();
  report.scenarioDirectAsk = direct.report;
  report.scenarioIdle = idle.report;
  const pass = direct.pass && idle.pass;
  const text = JSON.stringify(report, null, 2);
  process.stdout.write(text + '\n');
  const record = process.argv[process.argv.indexOf('--record') + 1];
  if (process.argv.includes('--record') && record) await fs.writeFile(record, text);
  process.exit(pass ? 0 : 1);
} catch (error) {
  process.stderr.write(`perf-test: 运行出错：${(error as Error).message}\n`);
  process.exit(2);
}
