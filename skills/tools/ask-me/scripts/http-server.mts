// HTTP module：seam 只做三件事——鉴权、按路径分发、错误出口。提交后的生命周期
// （回调、唤醒、收摊）全部经 afterSubmitted 一个出口驱动，不散落在路由分支里。
import {
  closeSync,
  createReadStream,
  existsSync,
  openSync,
  statSync,
} from 'node:fs';
import fs from 'node:fs/promises';
import http, { type Server, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  assertSafeId,
  hasPendingAsk,
  loadAskBundle,
  readAsk,
  readJson,
  saveDraft,
  submitAnswers,
  type AskBundle,
} from './store.mjs';
import { closeBrowserTab, openInBrowser } from './browser.mjs';
import { triggerWake } from './wake.mjs';
import { log, logError } from './log.mjs';

const SCRIPT_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'ask-me.mjs');
const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP_ROOT = path.join(SKILL_ROOT, 'assets', 'app');
const MAX_BODY_BYTES = 1_048_576;
const CLIENT_ERROR_MAX = 2000;

// 提交后等这么久再关页、关进程：留一眼看「已提交」那张卡的时间。
const SUBMIT_TEARDOWN_MS = Number(process.env.ASK_ME_CLOSE_DELAY_MS) || 3000;

function contentType(file: string): string {
  if (file.endsWith('.html')) return 'text/html; charset=utf-8';
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (file.endsWith('.css')) return 'text/css; charset=utf-8';
  return 'application/octet-stream';
}

function addSecurityHeaders(response: ServerResponse): void {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'",
  );
}

function sendJson(response: ServerResponse, statusCode: number, value: unknown): void {
  addSecurityHeaders(response);
  response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(`${JSON.stringify(value)}\n`);
}

// /preview 直出各扩展名的正确 MIME：浏览器拿 octet-stream 的 pdf 只会下载不会渲染，
// img 标签也认不出 octet-stream 的图片。
function previewContentType(file: string): string {
  if (/\.html?$/i.test(file)) return 'text/html; charset=utf-8';
  if (/\.svg$/i.test(file)) return 'image/svg+xml';
  if (/\.png$/i.test(file)) return 'image/png';
  if (/\.jpe?g$/i.test(file)) return 'image/jpeg';
  if (/\.gif$/i.test(file)) return 'image/gif';
  if (/\.webp$/i.test(file)) return 'image/webp';
  if (/\.pdf$/i.test(file)) return 'application/pdf';
  if (/\.json$/i.test(file)) return 'application/json; charset=utf-8';
  return 'text/plain; charset=utf-8';
}

function sendFile(response: ServerResponse, file: string, type = contentType(file), securityHeaders = true): void {
  const stream = createReadStream(file);
  // 读文件的错误是异步从流里冒出来的，路由里的 try/catch 接不住。不挂这个监听，
  // 一个权限不对的组件文件就会让整个服务连同全部活跃会话一起退出。
  stream.on('error', (error) => {
    logError(`sendFile ${file}`, error);
    if (response.headersSent) {
      response.destroy();
      return;
    }
    sendJson(response, 500, { error: error.message });
  });
  // 头留到确认打得开文件之后再发，否则失败时已经发出去 200，改不回错误状态码。
  stream.on('open', () => {
    if (securityHeaders) addSecurityHeaders(response);
    response.writeHead(200, { 'Content-Type': type });
    stream.pipe(response);
  });
}

// 4xx 也进运行日志（event=error），带出处、状态码、原因和请求的路径；不记答案内容。
function reject(response: ServerResponse, where: string, statusCode: number, message: string, requested = ''): void {
  log('error', { where, status: statusCode, message, path: requested });
  sendJson(response, statusCode, { error: message });
}

async function readRequestJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error('Request body is too large');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    const error = new Error('Request body must be valid JSON');
    error.statusCode = 400;
    throw error;
  }
}

// 正文里的本地文件链接点下去走这里：交给默认浏览器开新标签页，地址栏里看到的
// 就是真的 file:// 地址。不能让页面自己跳——Chrome 禁止 http:// 页面导航到
// file://，`window.open('file://…')` 直接返回 null，点了静默失败。
// 服务只绑 127.0.0.1，能连上的就是本机。
async function openLocalFile(response: ServerResponse, requestUrl: URL, dataRoot: string): Promise<void> {
  const requested = requestUrl.searchParams.get('path') || '';
  const hash = requestUrl.searchParams.get('hash') || '';
  if (!requested) {
    reject(response, 'GET /local', 400, 'path is required');
    return;
  }
  // 相对路径按工作区解析：dataRoot 是 <workspace>/.ask-me。
  const target = path.resolve(path.dirname(dataRoot), requested.replace(/^file:\/\//, ''));
  if (!existsSync(target)) {
    reject(response, 'GET /local', 404, `文件不存在：${target}`, requested);
    return;
  }
  const url = `${pathToFileURL(target).href}${hash}`;
  if (!process.env.ASK_ME_OPENER && await openInBrowser(url)) {
    sendJson(response, 200, { opened: target });
    return;
  }
  // Windows 的 start 是 cmd 内建、不是可执行文件，必须由 cmd 转一手；它后面那个
  // 空字符串是窗口标题，省掉的话带引号的路径会被当成标题，文件反而不开。
  const openers: Record<string, [string, string[]]> = {
    darwin: ['open', []],
    win32: ['cmd', ['/c', 'start', '']],
  };
  const [opener, openerArgs] = process.env.ASK_ME_OPENER
    ? [process.env.ASK_ME_OPENER, []]
    : openers[process.platform] || ['xdg-open', []];
  // Windows 的 start 和 Linux 的 xdg-open 把 file:// URL 整条转交给默认处理器，
  // `#锚点` 留得住；macOS 只有上面那条 AppleScript 路留得住，这里是它的兜底。
  // 不挂 error 监听的话，opener 不存在会抛未处理的 'error' 事件、带崩整个服务。
  const child = spawn(opener, [...openerArgs, url], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.once('close', (code) => {
    if (code) log('error', { where: 'GET /local opener-exit', message: `opener exited with code ${code}`, path: requested });
  });
  child.unref();
  // spawn 成功才回 200；起不来如实回 500，页面会把 error 弹成提示。
  const failure = await new Promise<Error | null>((resolve) => {
    child.once('spawn', () => resolve(null));
    child.once('error', resolve);
  });
  if (failure) {
    reject(response, 'GET /local opener', 500, `打开器 ${opener} 启动失败：${failure.message}`, requested);
    return;
  }
  sendJson(response, 200, { opened: target });
}

// /preview：表单页内弹层预览的取内容端点，解析与 /local 完全同宽——同样剥
// file:// 前缀、同样相对路径按工作区解析，服务只绑 127.0.0.1。
// 两种形式：旧查询形式 /preview?path=<abs>；路径形式 /preview/<abs>。iframe 里的
// html 原型用 `?v=a` 这类查询形式相对链接切方案，相对解析只换 query 不动 path，
// 文件身份必须长在 path 段里才保得住，所以 iframe 用路径形式。
// html（连带 svg）要被 iframe 嵌进表单页：X-Frame-Options: DENY 和 CSP 的
// frame-ancestors 'none' 会挡掉嵌入，严格 CSP 还会掐死预览页里的内联脚本
// （用户拍板预览要完整跑脚本），所以这两类不挂那两样，只留 nosniff；其余类型照旧。
function previewLocalFile(response: ServerResponse, requestUrl: URL, dataRoot: string): void {
  const pathForm = requestUrl.pathname.match(/^\/preview(\/.+)$/);
  const requested = pathForm
    ? decodeURIComponent(pathForm[1])
    : requestUrl.searchParams.get('path') || '';
  if (!requested) {
    reject(response, 'GET /preview', 400, 'path is required');
    return;
  }
  const target = path.resolve(path.dirname(dataRoot), requested.replace(/^file:\/\//, ''));
  if (!existsSync(target)) {
    reject(response, 'GET /preview', 404, `文件不存在：${target}`, requested);
    return;
  }
  // 目录没法 createReadStream：真读到那一步 200 响应头已发出、连接只能销毁，前端
  // 只会看到莫名的 Failed to fetch。在这里拦下，带 directory 标记让前端降级。
  if (statSync(target).isDirectory()) {
    log('error', { where: 'GET /preview', status: 400, message: '目录不支持弹层预览', path: requested });
    sendJson(response, 400, { error: `目录不支持弹层预览：${target}`, directory: true });
    return;
  }
  const type = previewContentType(target);
  if (/\.(html?|svg)$/i.test(target)) {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    sendFile(response, target, type, false);
  } else {
    sendFile(response, target, type);
  }
}

interface Lifecycle {
  dataRoot: string;
  server: Server;
  onSubmitted: ((payload: { askId: string; result: unknown }) => void) | null;
  enableWake: boolean;
  shutdownAfterSubmit: boolean;
  persistServerInfo: boolean;
}

// 本进程收下的提交：目录被 complete 删掉后，GET 仍按这份回「已提交」。
// shortcut: 不淘汰，随进程退出清空；单进程提交量大到占内存时再加上限。
const submittedBundles = new Map<string, AskBundle>();

async function handleAskApi(response: ServerResponse, requestUrl: URL, request: IncomingMessage, dataRoot: string, lifecycle: Partial<Lifecycle>): Promise<void> {
  const apiMatch = requestUrl.pathname.match(
    /^\/api\/asks\/([^/]+)(?:\/(answers|status|draft))?$/,
  );
  if (!apiMatch) {
    reject(response, `${request.method} ${requestUrl.pathname}`, 404, 'Not found');
    return;
  }
  const askId = assertSafeId(decodeURIComponent(apiMatch[1]), 'askId');
  const operation = apiMatch[2] || null;

  if (request.method === 'GET' && (operation === 'status' || operation === null)) {
    try {
      sendJson(response, 200, operation === 'status'
        ? { ask: await readAsk(dataRoot, askId) }
        : await loadAskBundle(dataRoot, askId));
    } catch (error) {
      // 标准 ask 写完 stdout 就 complete 删掉目录；页面提交后的轮询和重开链接靠这份记忆回「已提交」。
      const remembered = submittedBundles.get(askId);
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || !remembered) throw error;
      sendJson(response, 200, operation === 'status' ? { ask: remembered.ask } : remembered);
    }
    return;
  }
  // PUT 是正常路径；关标签页那一下只能靠 sendBeacon，而它只发 POST。
  if ((request.method === 'PUT' || request.method === 'POST') && operation === 'draft') {
    sendJson(response, 200, await saveDraft(dataRoot, askId, await readRequestJson(request)));
    return;
  }
  if (request.method === 'POST' && operation === 'answers') {
    // 提交前取题面：提交一落盘，等着的 ask 进程随时可能 complete 删目录，事后再读会 ENOENT。
    const before = await loadAskBundle(dataRoot, askId);
    const result = await submitAnswers(
      dataRoot,
      askId,
      await readRequestJson(request),
    );
    if (!result.duplicate) submittedBundles.set(askId, { ...before, ask: result.ask, answers: result.answerSet, draft: null });
    sendJson(response, 200, result);
    if (!result.duplicate) afterSubmitted({ askId, result, ...lifecycle } as Parameters<typeof afterSubmitted>[0]);
    return;
  }
  reject(response, `${request.method} ${requestUrl.pathname}`, 405, 'Method not allowed');
}

// 提交后的全部副作用集中在这一个出口：日志、调用方回调、唤醒、收摊。
// wake 与 teardown 由同一个生命周期点驱动，路由层只管转发。
function afterSubmitted({ askId, result, dataRoot, server, onSubmitted, enableWake, shutdownAfterSubmit, persistServerInfo }: {
  askId: string;
  result: { ask: { deliveryMode: string } };
} & Partial<Lifecycle>): void {
  log('ask-submitted', { askId });
  if (onSubmitted) {
    setTimeout(() => {
      try {
        onSubmitted({ askId, result });
      } catch (error) {
        logError('onSubmitted', error);
        // Submission is already durable; observer failures must not alter it.
      }
    }, 0);
  }
  if (enableWake && result.ask.deliveryMode !== 'direct') {
    setTimeout(() => {
      triggerWake(dataRoot as string, askId).catch((error) => logError('triggerWake', error));
    }, 0);
  }
  // 答完就收摊：关掉那一页，没有别的提问还等着人答就连进程一起退。
  // manual/create 路径同样收摊：确认卡先展示「回会话说已提交」的指引，3 秒后关页。
  if (shutdownAfterSubmit) {
    setTimeout(() => {
      teardownAfterSubmit({ server, dataRoot, askId, persistServerInfo });
    }, SUBMIT_TEARDOWN_MS);
  }
}

// 答完收摊：关浏览器页、清 server.json、按条件退出进程。
async function teardownAfterSubmit({ server, dataRoot, askId, persistServerInfo }: {
  server?: Server;
  dataRoot?: string;
  askId: string;
  persistServerInfo?: boolean;
}): Promise<void> {
  await closeBrowserTab(askId).catch((error) => { logError('closeBrowserTab', error); return false; });
  if (!dataRoot || await hasPendingAsk(dataRoot)) return;
  process.stderr.write(`[${new Date().toISOString()}] serve exiting: ${askId} submitted\n`);
  if (persistServerInfo && dataRoot) {
    await fs.rm(path.join(dataRoot, 'server.json'), { force: true });
  }
  server?.close(() => process.exit(0));
  // keep-alive 连接会拖住 close，直接断掉；再兜一层超时，绝不留下僵尸进程。
  server?.closeAllConnections?.();
  setTimeout(() => process.exit(0), 1000).unref();
}

export interface ServerInfo {
  pid: number;
  host: string;
  port: number;
  dataRoot: string;
  startedAt: string;
  codeVersion: number;
}

export interface StartServerOptions {
  dataRoot: string;
  port?: number;
  persistServerInfo?: boolean;
  enableWake?: boolean;
  onSubmitted?: ((payload: { askId: string; result: unknown }) => void) | null;
  shutdownAfterSubmit?: boolean;
}

export async function startHttpServer({
  dataRoot,
  port = 0,
  persistServerInfo = true,
  enableWake = true,
  onSubmitted = null,
  shutdownAfterSubmit = false,
}: StartServerOptions): Promise<{ server: Server; info: ServerInfo }> {
  if (!dataRoot) throw new Error('dataRoot is required');
  await fs.mkdir(dataRoot, { recursive: true });

  const server = http.createServer(async (request: IncomingMessage, response: ServerResponse) => {
    const requestUrl = new URL(request.url || '/', 'http://127.0.0.1');
    if (request.method === 'GET' && requestUrl.pathname === '/app.js') {
      sendFile(response, path.join(APP_ROOT, 'app.js'));
      return;
    }
    if (request.method === 'GET' && requestUrl.pathname === '/conditions.js') {
      sendFile(response, path.join(APP_ROOT, 'conditions.js'));
      return;
    }
    if (request.method === 'GET' && requestUrl.pathname === '/view-state.js') {
      sendFile(response, path.join(APP_ROOT, 'view-state.js'));
      return;
    }
    if (request.method === 'GET' && requestUrl.pathname === '/fallback.css') {
      sendFile(response, path.join(APP_ROOT, 'fallback.css'));
      return;
    }
    // esbuild 拆出的懒加载 chunk（assets/app/chunks/chunk-<hash>.js）。文件名限
    // 单段字符集，路径段进不来，不存在目录遍历；不认识的路径走下面的 404。
    const chunkMatch = requestUrl.pathname.match(/^\/chunks\/([A-Za-z0-9._-]+\.js)$/);
    if (request.method === 'GET' && chunkMatch) {
      const chunkFile = path.join(APP_ROOT, 'chunks', chunkMatch[1]);
      if (!existsSync(chunkFile)) {
        reject(response, 'GET /chunks', 404, `chunk 不存在：${chunkMatch[1]}（先跑 npm run build 生成构建产物）`, chunkMatch[1]);
        return;
      }
      sendFile(response, chunkFile);
      return;
    }

    try {
      if (request.method === 'GET' && requestUrl.pathname === '/local') {
        await openLocalFile(response, requestUrl, dataRoot);
        return;
      }
      if (request.method === 'GET' && /^\/preview(?:$|\/)/.test(requestUrl.pathname)) {
        previewLocalFile(response, requestUrl, dataRoot);
        return;
      }
      if (request.method === 'POST' && requestUrl.pathname === '/api/client-error') {
        // 页面自己的报错上报：字段各限 2000 字符，只记出处和报错，不收答案内容。
        const body = await readRequestJson(request);
        const field = (key: string) => String(body[key] ?? '').slice(0, CLIENT_ERROR_MAX);
        log('error', { where: `client ${field('where')}`, message: field('message'), stack: field('stack'), url: field('url') });
        sendJson(response, 200, { ok: true });
        return;
      }
      if (requestUrl.pathname === '/health') {
        sendJson(response, 200, { ok: true, pid: process.pid });
        return;
      }
      if (
        request.method === 'GET'
        && (requestUrl.pathname === '/' || /^\/[^/]+$/.test(requestUrl.pathname))
      ) {
        sendFile(response, path.join(APP_ROOT, 'index.html'));
        return;
      }
      await handleAskApi(response, requestUrl, request, dataRoot, {
        dataRoot,
        server,
        onSubmitted,
        enableWake,
        shutdownAfterSubmit,
        persistServerInfo,
      });
    } catch (error) {
      logError(`${request.method} ${requestUrl.pathname}`, error);
      sendJson(response, (error as Error).statusCode || 500, { error: (error as Error).message });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen({ port: Number(port) || 0, host: '127.0.0.1' }, () => resolve());
  });
  const address = server.address();
  const info: ServerInfo = {
    pid: process.pid,
    host: '127.0.0.1',
    port: (address as import('node:net').AddressInfo).port,
    dataRoot,
    startedAt: new Date().toISOString(),
    codeVersion: codeVersion(),
  };
  if (persistServerInfo) await fs.writeFile(
    path.join(dataRoot, 'server.json'),
    `${JSON.stringify(info)}\n`,
    'utf8',
  );
  return { server, info };
}

export function watchForIdle(server: Server, dataRoot: string, { idleMs, onExit }: {
  idleMs: number;
  onExit: (reason: string) => void;
}): NodeJS.Timeout {
  let lastRequestAt = Date.now();
  server.on('request', () => { lastRequestAt = Date.now(); });

  const timer = setInterval(async () => {
    // 数据目录被删掉，服务再挂着也没有意义——测试和临时会话都是这样留下垃圾进程的。
    if (!existsSync(dataRoot)) {
      onExit('data directory is gone');
      return;
    }
    if (Date.now() - lastRequestAt < idleMs) return;
    if (await hasPendingAsk(dataRoot)) return;
    onExit(`idle for ${Math.round(idleMs / 60000)} minutes with no unanswered form`);
  }, Math.min(idleMs, 30_000));
  timer.unref();
  return timer;
}

// 只在没有任何一次提问还等着人回答时才停，且只按 server.json 里记的 pid 精确停。
export async function stopIdleServer(dataRoot: string): Promise<boolean> {
  if (await hasPendingAsk(dataRoot)) return false;
  const info = await readJson<ServerInfo | null>(path.join(dataRoot, 'server.json'), null);
  if (!info?.pid || !await serverIsAlive(info)) return false;
  process.kill(info.pid, 'SIGTERM');
  await fs.rm(path.join(dataRoot, 'server.json'), { force: true });
  return true;
}

async function serverIsAlive(info: ServerInfo | null): Promise<boolean> {
  if (!info?.port) return false;
  try {
    const response = await fetch(
      `http://127.0.0.1:${info.port}/health`,
      { signal: AbortSignal.timeout(800) },
    );
    return response.ok;
  } catch {
    return false;
  }
}

// 常驻服务把代码读进内存就不再看磁盘了，所以改完 skill 必须换掉旧进程，
// 否则页面拿的是新前端、服务端还是旧逻辑，新加的路由一律 404。
function codeVersion(): number {
  return statSync(SCRIPT_FILE).mtimeMs;
}

export async function ensureServer(dataRoot: string, { port = 0 } = {}): Promise<ServerInfo> {
  const serverFile = path.join(dataRoot, 'server.json');
  const existing = await readJson<ServerInfo | null>(serverFile, null);
  const alive = await serverIsAlive(existing);
  if (alive && existing && existing.codeVersion === codeVersion()) return existing;
  // 旧进程照样得换：页面是每次从磁盘现读的新前端，配上内存里的旧服务端，新加的
  // 路由一律 404（本地文件链接就是这么点不开的）。有人正在答题也照换，只是端口
  // 原样留着——答案本来就在磁盘上，那一页几秒后重新轮询就接上了。
  let reusePort: number | null = null;
  if (alive && existing) {
    if (await hasPendingAsk(dataRoot)) {
      reusePort = existing.port;
      process.stderr.write(
        `ask-me: 服务跑的是旧代码（pid ${existing.pid}），换成新代码，端口 ${existing.port} 和链接不变。\n`,
      );
      log('server-restarted', { oldPid: existing.pid, port: existing.port });
    }
    process.kill(existing.pid);
    await fs.rm(serverFile, { force: true });
    // 旧进程收到 SIGTERM 到真正放掉端口有个窗口，沿用端口时新进程抢进去会 EADDRINUSE。
    const releaseDeadline = Date.now() + 5000;
    while (Date.now() < releaseDeadline && await serverIsAlive(existing)) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  if (reusePort) port = reusePort;
  await fs.mkdir(dataRoot, { recursive: true });
  // stdio 全丢弃时，服务为什么退出就永远查不到了：退出原因和崩溃栈都走 stderr。
  const logFd = openSync(path.join(dataRoot, 'server.log'), 'a');
  const child = spawn(
    process.execPath,
    [SCRIPT_FILE, 'serve', '--data-dir', dataRoot, '--port', String(Number(port) || 0)],
    { detached: true, stdio: ['ignore', logFd, logFd], windowsHide: true },
  );
  closeSync(logFd);
  child.unref();

  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    const info = await readJson<ServerInfo | null>(serverFile, null);
    if (await serverIsAlive(info)) return info as ServerInfo;
  }
  throw new Error('Ask Me server did not start');
}
