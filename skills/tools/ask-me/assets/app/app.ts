// 表单页前端：渲染、答题交互、预览弹层。app.js 由 esbuild 打包生成。
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import * as viewState from './view-state.js';
import { answersForForm, displayAnswer, selectionCount } from './view-state.js';
import type { ConditionOption, ConditionQuestion } from './conditions.js';
import type { DraftAnswer, FormState } from './view-state.js';

interface Question extends ConditionQuestion {
  text: string;
  title: string;
  required?: boolean;
  background?: string;
  recommendedDraft?: string;
  recommendationReason?: string;
  maxLength?: number;
  multiline?: boolean;
  minSelections?: number;
  maxSelections?: number;
}

interface AskInfo {
  status: string;
  updatedAt: string;
  createdAt: string;
  title: string;
  summary?: string;
  projectName?: string;
  workspace?: string;
  background?: string;
  purpose?: string;
  deliveryMode?: string;
}

interface AskBundle {
  ask: AskInfo;
  questions: { questions: Question[] };
  answers?: { answers: DraftAnswer[] } | null;
  draft?: { answers?: DraftAnswer[] } | null;
}

// mermaid / highlight 体积大，构建时由 esbuild 拆成懒加载 chunk（assets/app/dist/），
// 页面按需动态 import；这里只声明页面用到的表面。
interface MermaidApi {
  initialize(config: Record<string, unknown>): void;
  render(id: string, text: string): Promise<{ svg: string }>;
}
interface HLJSApi {
  getLanguage(name: string): { name: string } | undefined;
  highlight(code: string, options: { language: string }): { value: string };
}
// 加载失败要带 component 名，让出错的地方知道「重试」有没有意义。
type LoadError = Error & { component?: string };

const app = document.querySelector('#app') as HTMLElement;
const toast = document.querySelector('#toast') as HTMLElement;

const SUPPLEMENTARY_TEXT_MAX_LENGTH = 2000;
const THEME_STORAGE_KEY = 'ask-me-theme';
// 新题高亮的存活时长，和 fallback.css 里 .question-card.is-new 的动画时长保持一致。
const QUESTION_HIGHLIGHT_MS = 1800;
const askId = decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1) || '');

let bundle: AskBundle | null = null;
let focusedQuestionId: string | null = null;
let pendingAnswers: DraftAnswer[] = [];
let answeredCountElement: HTMLElement | null = null;
let progressCellsElement: HTMLElement | null = null;
let railNavElement: HTMLElement | null = null;
let lastUpdatedAt: string | null = null;
let submitting = false;
let submissionConfirmationTimer: ReturnType<typeof setTimeout> | null = null;
let submissionConfirmationInterval: ReturnType<typeof setInterval> | null = null;
let lastVisibilitySignature = '';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// 页面报错上报到服务端运行日志（/tmp/ask-me.log）。上报本身失败一律吞掉，防止递归。
const reportedErrors = new Set<string>();
function reportClientError(where: string, error: unknown): void {
  try {
    const e = error instanceof Error ? error : new Error(String(error));
    // 同一处同一条报错只报一次：3 秒一轮的轮询失败不能把日志灌满。
    const key = `${where}|${e.message}`;
    if (reportedErrors.has(key)) return;
    reportedErrors.add(key);
    const body = JSON.stringify({ where, message: e.message, stack: e.stack || '', url: location.href });
    if (navigator.sendBeacon?.('/api/client-error', new Blob([body], { type: 'application/json' }))) return;
    fetch('/api/client-error', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch {
    // 上报失败不再上报。
  }
}
window.addEventListener('error', (event) => reportClientError('window.onerror', event.error ?? event.message));
window.addEventListener('unhandledrejection', (event) => reportClientError('unhandledrejection', event.reason));

function element(tag: 'button', className?: string, text?: string): HTMLButtonElement;
function element(tag: 'iframe', className?: string, text?: string): HTMLIFrameElement;
function element(tag: 'img', className?: string, text?: string): HTMLImageElement;
function element(tag: 'input', className?: string, text?: string): HTMLInputElement;
function element(tag: 'label', className?: string, text?: string): HTMLLabelElement;
function element(tag: string, className?: string, text?: string): HTMLElement;
function element(tag: string, className = '', text = ''): HTMLElement {
  const value = document.createElement(tag);
  if (className) value.className = className;
  if (text !== '') value.textContent = text;
  return value;
}

const MERMAID_BLOCK = /^[ \t]*```mermaid[ \t]*\r?\n([\s\S]*?)^[ \t]*```[ \t]*$/gm;

// 富文本的一组底板配色 token，定义见 fallback.css 的 .rich-text。
const RICH_TOKENS = [
  '--rich-bg',
  '--rich-fg',
  '--rich-muted',
  '--rich-accent',
  '--rich-accent-fg',
  '--rich-accent-2',
  '--rich-accent-2-fg',
];

// 动态 import 失败不进模块缓存，重试会重新发起加载；这里缓存进行中的 promise
// 让并发调用共享同一次加载，失败时清掉以便重试。
const mermaidLoader: { value: Promise<MermaidApi> | null } = { value: null };
const highlightLoader: { value: Promise<HLJSApi> | null } = { value: null };

function loadOnce<T>(cache: { value: Promise<T> | null }, component: string, load: () => Promise<T>): Promise<T> {
  if (!cache.value) {
    cache.value = load().catch((error: unknown) => {
      cache.value = null;
      const annotated: LoadError = error instanceof Error ? error : new Error(String(error));
      annotated.component = component;
      reportClientError(`component ${component}`, annotated);
      throw annotated;
    });
  }
  return cache.value;
}

function loadMermaid(): Promise<MermaidApi> {
  return loadOnce(mermaidLoader, 'mermaid', async () =>
    (await import('mermaid')).default as unknown as MermaidApi);
}

function loadHighlight(): Promise<HLJSApi> {
  return loadOnce(highlightLoader, 'highlight', async () =>
    (await import('@highlightjs/cdn-assets/es/highlight.js')).default as unknown as HLJSApi);
}

let diagramSequence = 0;
const pendingRichText = new Set<Promise<unknown>>();

// 首屏要滚到第一道未答题，而正文和图表是异步渲染的：不等它们渲染完，卡片高度
// 还在变，刚滚到的位置立刻就偏掉了。
function trackRichText(promise: Promise<unknown>): Promise<unknown> {
  pendingRichText.add(promise);
  promise.finally(() => pendingRichText.delete(promise));
  return promise;
}

async function richTextSettled(): Promise<void> {
  while (pendingRichText.size) {
    await Promise.allSettled([...pendingRichText]);
  }
}

// 组件加载失败时，除 toast 外在受影响的那段正文里留一个可点的出口。点它只
// 重跑这一段的渲染（重新动态 import），页面不重新加载，用户已填的答案与草稿都留在原处。
function appendRetry(host: HTMLElement, label: string, rerender: () => Promise<unknown>): void {
  const button = element('button', 'rich-retry', `重试加载${label}`);
  button.type = 'button';
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    button.disabled = true;
    button.textContent = `重新加载${label}…`;
    trackRichText(rerender());
  });
  host.append(button);
}

// 图表用它所在底板的配色，不用全局 token：黄色左栏里的图必须是黄色系的，
// 否则一块 surface 色的图钉在黄底上，整页就散了。明暗主题同样跟着换。
function mermaidTheme(host: HTMLElement) {
  const styles = getComputedStyle(host);
  const read = (name: string) => styles.getPropertyValue(name).trim();
  const background = read('--rich-bg');
  const line = read('--rich-fg');
  const muted = read('--rich-muted');
  const mutedText = read('--ink');
  const accent = read('--rich-accent');
  const accentText = read('--rich-accent-fg');
  const accent2 = read('--rich-accent-2');
  const accent2Text = read('--rich-accent-2-fg');
  return {
    theme: 'base',
    fontFamily: styles.fontFamily,
    themeVariables: {
      background,
      primaryColor: accent,
      primaryTextColor: accentText,
      primaryBorderColor: line,
      secondaryColor: accent2,
      secondaryTextColor: accent2Text,
      secondaryBorderColor: line,
      tertiaryColor: muted,
      tertiaryTextColor: mutedText,
      tertiaryBorderColor: line,
      lineColor: line,
      textColor: line,
      mainBkg: accent,
      nodeBorder: line,
      clusterBkg: muted,
      clusterBorder: line,
      titleColor: line,
      edgeLabelBackground: background,
      actorBkg: accent,
      actorBorder: line,
      actorTextColor: accentText,
      signalColor: line,
      signalTextColor: line,
      labelBoxBkgColor: accent2,
      labelBoxBorderColor: line,
      labelTextColor: accent2Text,
      noteBkgColor: muted,
      noteBorderColor: line,
      noteTextColor: mutedText,
    },
    // themeVariables 管不到线宽，也管不到连线标签的文字色——后者在暗色主题下
    // 会留在默认深色上，压在深色背景里看不见。
    themeCSS: `
      .node rect, .node circle, .node ellipse, .node polygon, .node path,
      .cluster rect, .actor, .labelBox, .note {
        stroke-width: 3px;
      }
      .edgePath .path, .flowchart-link, .messageLine0, .messageLine1 {
        stroke-width: 2.5px;
      }
      .edgeLabel, .edgeLabel p, .edgeLabel span, .edgeLabel foreignObject div {
        color: ${line};
        background: ${background};
      }
      .edgeLabel rect {
        fill: ${background};
      }
    `,
  };
}

// mermaid 11.16.1 的 render(id, text, container) 没有配置参数，主题只能写进全局
// initialize，所以按底板算配色的行为必须留在 initialize 上。于是改成两件事：
// 配色签名没变就不再 initialize，以及把「initialize + render」排成一条队列——
// 否则同一页两张不同底板的图会在 await 之间互相覆盖对方的全局配置。
let mermaidThemeSignature: string | null = null;
let diagramQueue: Promise<unknown> = Promise.resolve();

function renderDiagram(host: HTMLElement, code: string): Promise<void> {
  // 组件下载仍然并发（并发调用共享同一个 promise），排队的只是改全局配置那一段。
  const loading = loadMermaid();
  // 排队等待期间先接住失败，真正的处理在 renderDiagramNow 的 try 里。
  loading.catch(() => {});
  const task = diagramQueue.then(() => renderDiagramNow(host, code, loading));
  diagramQueue = task.catch((error: unknown) => reportClientError('diagramQueue', error));
  return task;
}

async function renderDiagramNow(host: HTMLElement, code: string, loading: Promise<MermaidApi>): Promise<void> {
  diagramSequence += 1;
  const id = `ask-me-diagram-${diagramSequence}`;
  try {
    const mermaid = await loading;
    const theme = mermaidTheme(host);
    const signature = JSON.stringify(theme);
    if (signature !== mermaidThemeSignature) {
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', ...theme });
      mermaidThemeSignature = signature;
    }
    const { svg } = await mermaid.render(id, code);
    host.innerHTML = svg;
    host.dataset.state = 'ready';
    makePreviewable(host, '图表');
  } catch (error) {
    reportClientError('mermaid', error);
    // 渲染不出来时把原始图表源码亮出来，比留一个空框有用。
    host.replaceChildren();
    host.dataset.state = 'failed';
    host.append(element('p', 'diagram-error', `图表无法渲染：${messageOf(error)}`));
    // 只有「chunk 加载不到」才值得重试；图表语法错误重试多少次都是同一个结果。
    if ((error as LoadError).component) appendRetry(host, '图表', () => renderDiagram(host, code));
    host.append(element('pre', 'diagram-source', code));
  }
}

let markdownWarned = false;
let highlightWarned = false;

// 代码块按 ```lang 标注的语言上色。hljs 只认自己注册过的语言，标注是别名或
// 没标注的就保持素色，不猜。
async function highlightCode(host: HTMLElement): Promise<void> {
  const blocks = [...host.querySelectorAll('pre code[class*="language-"]')];
  if (!blocks.length) return;
  try {
    const hljs = await loadHighlight();
    for (const block of blocks) {
      const language = block.className.match(/language-([\w+#.-]+)/)?.[1];
      if (!language || !hljs.getLanguage(language)) continue;
      block.innerHTML = hljs.highlight(block.textContent || '', { language }).value;
      block.classList.add('hljs');
    }
  } catch (error) {
    reportClientError('highlight', error);
    // 高亮 chunk 加载不到时代码块保持素色，正文和答题都不受影响。
    if (highlightWarned) return;
    highlightWarned = true;
    showToast('代码高亮加载失败，代码块按素色显示');
  }
}

// 点「新标签打开」= 让服务端把文件投给默认浏览器开新标签页，地址栏里是真 file://
// 地址。不能直接导航过去：Chrome 禁止 http:// 页面跳 file://，点了静默失败。所以
// href 只负责显示和复制（右键「复制链接」拿到的就是 file:// 全路径），真正的动作
// 在 click 里。
function openLocalFile(target: string, hash: string): Promise<void> {
  const query = [
    `path=${encodeURIComponent(target)}`,
    `hash=${encodeURIComponent(hash)}`,
  ].join('&');
  return fetch(`/local?${query}`)
    .then(async (response) => {
      if (response.ok) return;
      const body: unknown = await response.json().catch(() => ({}));
      reportClientError('open-local', new Error(`${target}: ${(body as { error?: string }).error || response.status}`));
      showToast((body as { error?: string }).error || `打不开 ${target}`);
    })
    .catch((error: unknown) => {
      reportClientError('open-local', error);
      showToast(`打不开 ${target}：${messageOf(error)}`);
    });
}

// 文件预览弹层：点链接先按扩展名把内容渲染进宿主，渲染好再交给 openPreview——
// 缩放、平移、焦点陷阱、Esc 全是现成的；工具栏加一颗「新标签打开」复用 /local。
async function openLocalPreview(target: string, hash: string): Promise<void> {
  const host = element('div', 'file-preview');
  try {
    await renderLocalFile(host, target, hash);
  } catch (error) {
    // 目录没法在弹层里预览（服务端标记 directory）：降级交给系统直接打开。
    if ((error as { directory?: boolean }).directory) {
      openLocalFile(target, hash);
      return;
    }
    reportClientError('preview', new Error(`${target}: ${messageOf(error)}`));
    showToast(`打不开 ${target}：${messageOf(error)}`);
    return;
  }
  const newTab = element('button', 'preview-button', '新标签打开');
  newTab.type = 'button';
  newTab.setAttribute('aria-label', '在浏览器新标签页打开');
  newTab.addEventListener('click', (event) => {
    event.stopPropagation();
    openLocalFile(target, hash);
  });
  openPreview(host, '文件', { extraToolbar: [newTab] });
}

// /preview 与表单页同源，fetch 走 connect-src 'self' 放行；非 2xx 的错误体是 JSON。
async function fetchPreviewText(target: string): Promise<string> {
  const response = await fetch(`/preview?path=${encodeURIComponent(target)}`);
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => ({}));
    const error = new Error((body as { error?: string }).error || `请求失败：${response.status}`) as Error & { directory?: boolean };
    error.directory = Boolean((body as { directory?: boolean }).directory);
    throw error;
  }
  return response.text();
}

async function renderLocalFile(host: HTMLElement, target: string, hash: string): Promise<void> {
  const ext = (target.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  if (['md', 'markdown'].includes(ext)) {
    // 套上 .rich-text 外壳再走 renderProse：marked+DOMPurify 照常，mermaid 照常，
    // 弹层内渲染出的本地文件链接由 renderProse 里的 rewriteLocalLinks 再拦截一轮。
    host.classList.add('rich-text');
    const block = element('div', 'prose');
    host.append(block);
    await renderProse(block, await fetchPreviewText(target));
  } else if (['html', 'htm', 'pdf'].includes(ext)) {
    // html 预览完整跑脚本（用户拍板 full 模式）：iframe 子文档吃 /preview 响应，
    // 该响应不挂 CSP 和 X-Frame-Options，嵌入和内联脚本都放行。锚点进 src 供跳转。
    // 文件身份长在 path 段（/preview/<abs>）里：原型用 `?v=a` 这类查询形式相对链接
    // 切方案，相对解析只换 query 不动 path，文档内的相对链接也能落回 /preview 下。
    const frame = element('iframe', 'file-frame');
    frame.src = `/preview${encodeURI(target).replace(/\?/g, '%3F').replace(/#/g, '%23')}${hash}`;
    frame.addEventListener('error', () => reportClientError('preview-iframe', new Error(`iframe 加载失败：${target}`)));
    host.append(frame);
  } else if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) {
    const image = element('img', 'file-image');
    image.src = `/preview?path=${encodeURIComponent(target)}`;
    image.alt = target;
    image.addEventListener('error', () => reportClientError('preview-img', new Error(`图片加载失败：${target}`)));
    host.append(image);
  } else {
    // 剩下的白名单类型（json/yaml/csv/txt/log）一律 fetch 原文进代码块；hljs 只上色
    // 自己认得的语言，csv/txt/log 按素色显示，不猜。
    const code = element('code', `language-${ext === 'yml' ? 'yaml' : ext}`);
    code.textContent = await fetchPreviewText(target);
    const pre = element('pre');
    pre.append(code);
    host.append(pre);
    await highlightCode(host);
  }
}

// 指向本机文件的链接和图片（`.scratch/report.html`、`/abs/notes.md`、`file:///…`）。
// 判据是「不像网址」：带已知协议、`//` 开头、纯锚点、纯 query 的一律不动。
// 不像本机文件路径的返回 null，调用方保持原样。
function resolveLocalTarget(raw: string): string | null {
  if (!raw || /^(https?:|mailto:|tel:|data:|blob:|#|\?|\/\/)/i.test(raw)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^file:/i.test(raw)) return null;
  // `notes.md#某章节` 的 `#` 之后是页内锚点，不属于文件名。混进路径会让服务端
  // 去找一个带 `#` 的文件，直接报文件不存在。
  const hashAt = raw.indexOf('#');
  // `file:///C:/a` 剥协议后要留 `C:/a` 而不是 `/C:/a`，盘符前那道斜杠是协议格式的一部分。
  const written = (hashAt < 0 ? raw : raw.slice(0, hashAt))
    .replace(/^file:\/\//i, '')
    .replace(/^\/(?=[a-zA-Z]:)/, '');
  // 绝对路径三种写法都要认：POSIX 的 `/a/b`、Windows 的 `C:\a\b`、UNC 的 `\\host\share`。
  const workspace = bundle?.ask.workspace || '';
  const absolute = /^([a-zA-Z]:[\\/]|\/|\\\\)/.test(written)
    ? written
    : `${workspace}/${written.replace(/^\.\//, '')}`;
  let target = absolute.replace(/\\/g, '/');
  // marked 对 href/src 做 encodeURI，非 ASCII 路径到这里是百分号编码；解码回文件系统
  // 原样。路径含裸 % 不是编码串，解码会抛 URIError，保留原样。
  try {
    target = decodeURIComponent(target);
  } catch {}
  return target;
}

function rewriteLocalLinks(host: HTMLElement): void {
  for (const anchor of host.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const href = anchor.getAttribute('href');
    const target = href ? resolveLocalTarget(href) : null;
    if (target === null) continue;
    const hashAt = href!.indexOf('#');
    const hash = hashAt < 0 ? '' : href!.slice(hashAt);
    // 三道斜杠固定要有：`file:///C:/a` 和 `file:///a/b` 都靠它，少一道 Windows 认不出。
    anchor.href = `file:///${target.replace(/^\/+/, '')}${hash}`;
    anchor.classList.add('local-link');
    anchor.title = `预览：${target}`;
    anchor.addEventListener('click', (event) => {
      event.preventDefault();
      openLocalPreview(target, hash);
    });
  }
  // 正文 markdown 里的 `![…](/本地路径.png)`：直接留在 src 上会被当成站内相对路径
  // 请求、404 碎图。改写成 /preview 由服务端投递（img-src 'self' 放行同源）。
  // 必须幂等：openPreview 克隆体会重跑本函数，src 已是 /preview 形式时先解包，
  // 不然会叠成 /preview?path=%2Fpreview%3Fpath%3D… 再次 404。
  for (const image of host.querySelectorAll<HTMLImageElement>('img[src]')) {
    const src = image.getAttribute('src');
    let target = src ? resolveLocalTarget(src) : null;
    if (target === null) continue;
    const wrapped = target.match(/^\/preview\?path=(.+)$/);
    if (wrapped) {
      try {
        target = decodeURIComponent(wrapped[1]);
      } catch {}
    }
    image.src = `/preview?path=${encodeURIComponent(target)}`;
    image.classList.add('local-image');
    image.addEventListener('error', () => reportClientError('prose-img', new Error(`图片加载失败：${target}`)));
    // 点图放大：和链接同一套弹层预览（缩放、平移、「新标签打开」都是现成的）。
    image.style.cursor = 'zoom-in';
    image.addEventListener('click', (event) => {
      event.preventDefault();
      openLocalPreview(target, '');
    });
  }
}

// DOMPurify 默认 URI 白名单不认 file:，file:// 链接的 href 会被整体剥掉，链接变
// 成点了没反应的文字。加一个 file: 分支；javascript: 等危险 scheme 依然被默认
// 正则的第三条分支拦下，其余放行/拦截行为保持默认。
const SANITIZE_URI_REGEXP = /^(?:(?:(?:f|ht)tps?|file|mailto|tel|callto|sms|cid|xmpp):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i;

// 文本里的 hex 色值（#D8F36A、#9EB9E5 这类）就地显示成实际颜色：小色块 + 原文本，
// 题干、背景、选项文字共用。链接文字里的 #锚点 不处理。
const COLOR_HEX = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;

function applyColorChips(root: ParentNode): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const targets: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    COLOR_HEX.lastIndex = 0;
    if (!COLOR_HEX.test(text.data)) continue;
    if (text.parentElement?.closest('a, pre')) continue;
    targets.push(text);
  }
  for (const text of targets) {
    COLOR_HEX.lastIndex = 0;
    const fragment = document.createDocumentFragment();
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = COLOR_HEX.exec(text.data))) {
      if (match.index > last) fragment.append(text.data.slice(last, match.index));
      const chip = element('span', 'color-chip');
      const swatch = element('span', 'color-swatch');
      swatch.style.backgroundColor = match[0];
      chip.append(swatch, document.createTextNode(match[0]));
      fragment.append(chip);
      last = match.index + match[0].length;
    }
    if (last < text.data.length) fragment.append(text.data.slice(last));
    text.replaceWith(fragment);
  }
}

async function renderProse(host: HTMLElement, source: string, foldLongDiffs = false): Promise<void> {
  try {
    // marked 只负责结构，DOMPurify 负责把脚本和事件属性剥干净，两步都不能省。
    host.innerHTML = DOMPurify.sanitize(marked.parse(source, { gfm: true, breaks: true }) as string, { ALLOWED_URI_REGEXP: SANITIZE_URI_REGEXP });
    host.dataset.state = 'ready';
    rewriteLocalLinks(host);
    for (const table of host.querySelectorAll('table')) {
      const frame = element('div', 'table-frame');
      table.replaceWith(frame);
      frame.append(table);
      makePreviewable(frame, '表格');
    }
    // 代码块窄栏（左侧背景、题卡）里横向滚动看不出结构，和表格一样包一层框，
    // 框上挂放大预览——预览克隆时只搬子节点，外壳留在原地，所以框必须是外层。
    for (const code of host.querySelectorAll('pre')) {
      const frame = element('div', 'code-frame');
      code.replaceWith(frame);
      frame.append(code);
      makePreviewable(frame, '代码块');
      const diff = foldLongDiffs && code.querySelector('code.language-diff');
      if (diff) {
        // marked 会给代码块追加换行，只去掉这个换行，保留补丁中的空行。
        const lineCount = (diff.textContent ?? '').replace(/\n$/, '').split('\n').length;
        if (lineCount > 10) {
          const fold = element('details', 'diff-fold');
          const summary = element('summary', '', `Diff（${lineCount} 行）`);
          frame.replaceWith(fold);
          fold.append(summary, frame);
        }
      }
    }
    highlightCode(host);
    applyColorChips(host);
  } catch (error) {
    reportClientError('markdown', error);
    // 渲染失败时保持纯文本：内容照样读得懂，答题不受影响。重试按钮是它的
    // 补充，不是替代——按钮没被点之前，正文照样读得到、表单照样能提交。
    host.dataset.state = 'plain';
    host.textContent = source;
    appendRetry(host, '正文排版', () => renderProse(host, source, foldLongDiffs));
    if (markdownWarned) return;
    markdownWarned = true;
    showToast('正文排版渲染失败，正文按纯文本显示');
  }
}

// 文本里的 ```mermaid 块渲染成图，其余部分按 Markdown 渲染再净化，绝不直出原始 HTML。
// diagrams 为 false 时整段只走 Markdown——选项卡片一人一张图会挤得没法比较。
// foldDiffs：```diff 代码块超过 10 行时折叠（details 默认收起）；选项描述开它，
// 题干与背景的 diff 不折——正文位置讲的就是这道题，默认展开读得下去。
function appendRichText(container: HTMLElement, text: string | undefined, { diagrams = true, foldDiffs = false }: { diagrams?: boolean; foldDiffs?: boolean } = {}): HTMLElement {
  const value = text || '';
  const host = element('div', 'rich-text');
  container.append(host);

  const addProse = (prose: string): void => {
    const trimmed = prose.trim();
    if (!trimmed) return;
    // Markdown 组件到位前先按纯文本显示，加载完再整体替换。
    const block = element('div', 'prose', trimmed);
    block.dataset.state = 'plain';
    host.append(block);
    trackRichText(renderProse(block, trimmed, foldDiffs));
  };

  if (!diagrams) {
    addProse(value);
    return host;
  }

  MERMAID_BLOCK.lastIndex = 0;
  let cursor = 0;
  let match = MERMAID_BLOCK.exec(value);
  while (match) {
    addProse(value.slice(cursor, match.index));
    const diagram = element('div', 'diagram');
    diagram.dataset.state = 'loading';
    diagram.append(element('p', 'diagram-loading', '图表加载中…'));
    host.append(diagram);
    trackRichText(renderDiagram(diagram, match[1].trim()));
    cursor = match.index + match[0].length;
    match = MERMAID_BLOCK.exec(value);
  }
  addProse(value.slice(cursor));
  return host;
}

// 图表和表格常常比题卡宽。点开进全屏预览，滚轮缩放、拖拽平移。

// 打开中的预览层，后开在上。预览可以嵌套（背景阅读层里再点开表格），每层都在
// document 上挂了键盘监听，不区分层级的话一次 Esc 会把所有层一起关掉。
const previewStack: HTMLElement[] = [];

// 入口只在角上那颗按钮上：整块可点的时候，想拖选表格里的文字、想点表格里的链接，
// 都会被误判成「要放大」。内容本身照常排在正文里，按钮不改变它看不看得见。
function makePreviewable(host: HTMLElement, label: string): void {
  host.classList.add('previewable');
  host.append(previewButton(host, label));
}

function previewButton(host: HTMLElement, label: string): HTMLButtonElement {
  const button = element('button', 'preview-hint', '预览');
  button.type = 'button';
  button.setAttribute('aria-label', `放大查看${label}`);
  button.title = `放大查看${label}`;
  // 按钮坐在可预览块内部，不拦住冒泡的话外层（阅读层里的正文）会再收到一次点击。
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    openPreview(host, label);
  });
  return button;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  'summary',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]',
  '[tabindex]',
].join(',');

// 按 DOM 顺序取出真正能被 Tab 停留的元素：禁用的、tabindex="-1" 的、
// 以及没有盒子（display:none 之类）的都不算。
function focusableWithin(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    (node) => !('disabled' in node && node.disabled)
      && node.tabIndex >= 0
      && Boolean(node.offsetWidth || node.offsetHeight || node.getClientRects().length),
  );
}

function openPreview(host: HTMLElement, label: string, { readable = false, extraToolbar = [] }: { readable?: boolean; extraToolbar?: HTMLElement[] } = {}): void {
  const overlay = element('div', 'preview-overlay');
  const stage = element('div', 'preview-stage');
  const canvas = element('div', 'preview-canvas');
  const toolbar = element('div', 'preview-toolbar');
  const readout = element('span', 'preview-readout');

  // 阅读模式给整段正文（如「本次背景」）用：文字保持原尺寸、可选中复制，
  // 舞台改为滚动而不是缩放平移——transform 一缩放，选中文字就成了拖拽的牺牲品。
  if (readable) stage.classList.add('readable');

  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', `${label}预览`);
  // 克隆体离开了原来的底板，配色 token 一并带过来，预览里的图表表格才不变色。
  // token 挂在 .rich-text 上：宿主是表格框时自己就带，宿主是整段正文（「本次背景」）
  // 时取它内部第一个 .rich-text，取不到再退回宿主本身。
  const tokenSource = host.querySelector('.rich-text') || host;
  const hostStyles = getComputedStyle(tokenSource);
  for (const token of RICH_TOKENS) {
    canvas.style.setProperty(token, hostStyles.getPropertyValue(token));
  }
  // 宿主是游离节点时（如文件预览的宿主还没挂进文档），getComputedStyle 取不到
  // token，上面的拷贝全是空串——弹层底板就透明了。给 canvas 挂 .rich-text，
  // 入文档后由 CSS 规则兜底出主题色；文档内宿主的 inline 拷贝照常覆盖它。
  canvas.classList.add('rich-text');
  // append 会把节点从克隆体上摘走，先固化成数组再遍历，否则会漏掉一半。
  for (const node of [...host.cloneNode(true).childNodes]) {
    if (node instanceof Element && node.classList.contains('preview-hint')) continue;
    canvas.append(node);
  }
  // 本机文件链接的 click 监听同样没被克隆带过来，点了会走 href 的 file:// 导航，
  // 被浏览器静默拦掉。重新挂一遍：href 已是 file:// 全路径，rewriteLocalLinks 认它。
  rewriteLocalLinks(canvas);
  // 宿主是整段正文（如「本次背景」）时，克隆体里还嵌着表格、代码块的预览框：
  // 克隆不带走监听器，按钮点了没反应。阅读模式下换上新按钮，表格在阅读层里还能
  // 二次点开自己的缩放预览；缩放模式下按钮连同 .previewable 一起剥掉。
  for (const nested of canvas.querySelectorAll<HTMLElement>('.previewable')) {
    const staleButton = nested.querySelector<HTMLElement>(':scope > .preview-hint');
    staleButton?.remove();
    if (readable) {
      const nestedLabel = nested.classList.contains('table-frame')
        ? '表格'
        : nested.classList.contains('diagram') ? '图表' : '代码块';
      nested.append(previewButton(nested, nestedLabel));
    } else {
      nested.classList.remove('previewable');
    }
  }

  // mermaid 的 svg 带 width="100%"，脱离原容器后量不出宽度。按 viewBox 写死尺寸，
  // 舞台才有东西可以量、可以缩放。
  for (const svg of canvas.querySelectorAll<SVGSVGElement>('svg')) {
    const box = svg.viewBox?.baseVal;
    if (!box?.width) continue;
    svg.style.width = `${box.width}px`;
    svg.style.height = `${box.height}px`;
  }

  // 图表按原始尺寸渲染，多半比屏幕小得多。打开预览时先缩放到铺满舞台，
  // 留一圈边距，再由用户滚轮微调。
  const fitScale = (): number => {
    const margin = 48;
    const width = canvas.offsetWidth;
    const height = canvas.offsetHeight;
    if (!width || !height) return 1;
    const ratio = Math.min(
      (stage.clientWidth - margin) / width,
      (stage.clientHeight - margin) / height,
    );
    return Math.min(8, ratio);
  };

  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;
  let manuallyAdjusted = false;
  const apply = (): void => {
    canvas.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${scale})`;
    readout.textContent = `${Math.round(scale * 100)}%`;
  };
  const fitLoadedImages = (): void => {
    const images = [...canvas.querySelectorAll('img')];
    if (manuallyAdjusted || images.some((image) => !image.complete)) return;
    scale = fitScale();
    offsetX = 0;
    offsetY = 0;
    apply();
  };
  const zoomTo = (next: number, anchorX = 0, anchorY = 0): void => {
    manuallyAdjusted = true;
    const clamped = Math.min(8, Math.max(0.2, next));
    const ratio = clamped / scale;
    offsetX = anchorX - (anchorX - offsetX) * ratio;
    offsetY = anchorY - (anchorY - offsetY) * ratio;
    scale = clamped;
    apply();
  };
  // 监听克隆后真正显示的图片；未完成加载时等 load，缓存命中则由末尾初始适配处理。
  for (const image of canvas.querySelectorAll('img')) {
    if (!image.complete) image.addEventListener('load', fitLoadedImages, { once: true });
  }

  const close = (): void => {
    overlay.remove();
    document.removeEventListener('keydown', onKeydown);
    previewStack.splice(previewStack.indexOf(overlay), 1);
    // 焦点回到刚才那颗预览按钮；宿主是整段正文（阅读层）时没有按钮，退回宿主自己。
    (host.querySelector<HTMLElement>(':scope > .preview-hint') || host).focus();
  };

  let focusables: HTMLElement[] = [];
  // 弹层是模态的，Tab 必须留在里面：走到尾就回到头，Shift+Tab 走到头就回到尾。
  // 焦点若因任何原因落到弹层外（或落在弹层内不可聚焦的地方），下一次 Tab 直接拉回来。
  const trapTab = (event: KeyboardEvent): void => {
    // 弹层里一个可聚焦元素都没有时，焦点原地不动。放 Tab 出去等于取消焦点陷阱，
    // 用户会在看不见的情况下操作背后的表单；这里的退路是 Esc，它照常关得掉弹层。
    // 工具栏的四个按钮都不会被禁用，所以这一支实际走不到，留着是防御。
    if (!focusables.length) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    const index = active instanceof HTMLElement ? focusables.indexOf(active) : -1;
    if (index === -1) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
      return;
    }
    if (event.shiftKey && index === 0) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && index === focusables.length - 1) {
      event.preventDefault();
      first.focus();
    }
  };

  function onKeydown(event: KeyboardEvent): void {
    // 嵌套时键盘只归最上层：下层的 Esc/Tab 都让开，否则一次 Esc 关掉整串。
    if (previewStack[previewStack.length - 1] !== overlay) return;
    if (event.key === 'Escape') {
      close();
      return;
    }
    if (event.key === 'Tab') trapTab(event);
  }

  const button = (text: string, onClick: () => void, buttonLabel: string): HTMLButtonElement => {
    const control = element('button', 'preview-button', text);
    control.type = 'button';
    control.setAttribute('aria-label', buttonLabel);
    control.addEventListener('click', (event) => {
      event.stopPropagation();
      onClick();
    });
    return control;
  };
  toolbar.append(
    ...(readable ? [] as HTMLButtonElement[] : [
      button('－', () => zoomTo(scale / 1.25), '缩小'),
      readout,
      button('＋', () => zoomTo(scale * 1.25), '放大'),
      button('重置', () => { manuallyAdjusted = false; scale = fitScale(); offsetX = 0; offsetY = 0; apply(); }, '重置缩放'),
    ]),
    ...extraToolbar,
    button('关闭', close, '关闭预览'),
  );

  // 阅读模式下滚轮和拖拽都让给原生行为：滚轮滚内容，拖动选中文字。
  if (!readable) {
    stage.addEventListener('wheel', (event) => {
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      zoomTo(
        scale * (event.deltaY < 0 ? 1.12 : 1 / 1.12),
        event.clientX - rect.left - rect.width / 2,
        event.clientY - rect.top - rect.height / 2,
      );
    }, { passive: false });

    let dragging: { pointerId: number; x: number; y: number } | null = null;
    stage.addEventListener('pointerdown', (event) => {
      manuallyAdjusted = true;
      dragging = { pointerId: event.pointerId, x: event.clientX - offsetX, y: event.clientY - offsetY };
      stage.setPointerCapture(event.pointerId);
      stage.classList.add('dragging');
    });
    stage.addEventListener('pointermove', (event) => {
      if (dragging?.pointerId !== event.pointerId) return;
      offsetX = event.clientX - dragging.x;
      offsetY = event.clientY - dragging.y;
      apply();
    });
    const endDrag = (event: PointerEvent): void => {
      if (dragging?.pointerId !== event.pointerId) return;
      dragging = null;
      stage.classList.remove('dragging');
    };
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
  }

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  stage.append(canvas);
  overlay.append(stage, toolbar);
  document.body.append(overlay);
  // 内容是打开时的静态克隆，之后不会变，可聚焦元素收集一次就够，不用监听 DOM 变化。
  focusables = focusableWithin(overlay);
  previewStack.push(overlay);
  document.addEventListener('keydown', onKeydown);
  // iframe（html/svg 文件预览）里的按键不冒泡到父文档：同源子文档上直接监听，Esc 照
  // 常关弹层。导航/重载换掉子文档后 load 里重绑；同一函数引用，重复绑定会被去重。
  // PDF 走浏览器内置查看器，键拿不到，仍靠工具栏「关闭」和点遮罩收场。
  const frameEsc = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && previewStack[previewStack.length - 1] === overlay) close();
  };
  for (const frame of canvas.querySelectorAll('iframe')) {
    try {
      frame.contentDocument?.addEventListener('keydown', frameEsc);
    } catch {}
    frame.addEventListener('load', () => {
      try {
        frame.contentDocument?.addEventListener('keydown', frameEsc);
      } catch {}
    });
  }
  if (!readable) {
    fitLoadedImages();
  }
  toolbar.querySelector<HTMLElement>('.preview-button')?.focus();
}

async function api(path: string, options: RequestInit = {}): Promise<unknown> {
  const response = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data: unknown = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as { error?: string }).error || `请求失败：${response.status}`);
  return data;
}

function showToast(message: string): void {
  toast.textContent = message;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2200);
}

function currentForm(): FormState<Question> {
  return { questions: bundle!.questions, answers: bundle!.answers };
}

function editableNow(): boolean {
  return bundle?.ask.status === 'waiting_for_user';
}

function currentTheme(): 'dark' | 'light' {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function setTheme(theme: 'dark' | 'light'): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // The visual theme still works when browser storage is unavailable.
  }
  if (bundle) render();
}

function answerFor(questionId: string): DraftAnswer {
  let answer = pendingAnswers.find((item) => item.questionId === questionId);
  if (!answer) {
    answer = {
      questionId,
      selectedOptionIds: [],
      customText: '',
      supplementaryText: '',
    };
    pendingAnswers.push(answer);
  }
  return answer;
}

// 下面几个只是把模块级的草稿与当前题绑上去，推导本身在 view-state.js 里，
// 页面这一侧不再重复实现一遍。
function visibleQuestionsOf(form: FormState<Question>, editable: boolean) {
  return viewState.visibleQuestionsOf(form, editable, pendingAnswers);
}

function visibilitySignature(form: FormState<Question>, editable: boolean): string {
  return viewState.visibilitySignature(form, editable, pendingAnswers);
}

function isAnswered(question: Question, editable: boolean, submittedAnswers: DraftAnswer[] | null | undefined): boolean {
  return viewState.isAnswered(question, editable, submittedAnswers, pendingAnswers);
}

function answeredQuestionCount(form: FormState<Question>, editable: boolean): number {
  return viewState.answeredQuestionCount(form, editable, pendingAnswers);
}

function questionState(question: Question, editable: boolean, submittedAnswers: DraftAnswer[] | null | undefined): 'current' | 'done' | 'todo' {
  return viewState.questionState(question, editable, submittedAnswers, pendingAnswers, focusedQuestionId);
}

function firstUnansweredId(form: FormState<Question>, editable: boolean): string | null {
  return viewState.firstUnansweredId(form, editable, pendingAnswers);
}

function scrollToQuestion(questionId: string, behavior: ScrollBehavior = 'smooth'): void {
  document
    .querySelector(`.question-card[data-question-id="${CSS.escape(questionId)}"]`)
    ?.scrollIntoView({ block: 'center', behavior });
}

// 新出现的卡片挂一段短暂的高亮，眼睛能定位到「刚才多了这一题」。
// 开了「减少动态效果」时 animationend 不会触发（样式表里动画被整体关掉），
// 所以另外用计时器兜底，否则高亮会一直挂着不摘。
function markAsNew(card: HTMLElement): void {
  const clear = () => card.classList.remove('is-new');
  card.classList.add('is-new');
  card.addEventListener('animationend', clear, { once: true });
  setTimeout(clear, QUESTION_HIGHLIGHT_MS);
}

// 条件题出现或消失时只增删这几张卡，不重建整页：整页重建会打断正在输入的
// 那一行、丢掉滚动位置，还要把已经渲染好的图表和代码高亮全部重做一遍。
function syncVisibleQuestions(form: FormState<Question>, editable: boolean): void {
  lastVisibilitySignature = visibilitySignature(form, editable);
  const visible = visibleQuestionsOf(form, editable);
  const visibleIds = new Set(visible.map((question) => question.id));
  const scroll = document.querySelector<HTMLElement>('.question-scroll');
  if (!scroll) return;
  const cardsInScroll = [...scroll.children] as HTMLElement[];
  for (const card of cardsInScroll) {
    if (!visibleIds.has(card.dataset.questionId || '')) card.remove();
  }
  const cards = new Map(cardsInScroll.map((card) => [card.dataset.questionId || '', card]));
  visible.forEach((question, index) => {
    let card = cards.get(question.id);
    if (!card) {
      card = renderQuestion(question, index, editable, form.answers?.answers);
      markAsNew(card);
    }
    // 序号是按可见顺序排的，分支一变就得跟着改。
    const number = card.querySelector('.question-number');
    if (number) number.textContent = String(index + 1).padStart(2, '0');
    if (scroll.children[index] !== card) scroll.insertBefore(card, scroll.children[index] || null);
  });
  if (railNavElement) fillRailNav(railNavElement, form, editable, visible);
  if (progressCellsElement) {
    while (progressCellsElement.children.length > visible.length) {
      progressCellsElement.lastElementChild?.remove();
    }
    while (progressCellsElement.children.length < visible.length) {
      progressCellsElement.append(element('span', 'progress-cell'));
    }
  }
}

// 单选选完就把用户送到下一道没答的题，不用自己回去找。
function advanceFrom(questionId: string): void {
  const form = currentForm();
  const editable = editableNow();
  const pending = viewState.nextUnansweredIdFrom(form, editable, pendingAnswers, questionId);
  if (!pending) return;
  focusedQuestionId = pending;
  if (railNavElement) refreshRailStates(form, editable);
  refreshCardStates(form, editable);
  scrollToQuestion(pending);
}

async function alignToFocusedQuestion(): Promise<void> {
  if (!bundle || !focusedQuestionId || !editableNow()) return;
  const form = currentForm();
  const visible = visibleQuestionsOf(form, true);
  // 第一题就是待答题时不动，页面本来就从它开始。
  if (visible[0]?.id === focusedQuestionId) return;
  await richTextSettled();
  scrollToQuestion(focusedQuestionId, 'auto');
}

// 每改一下就把草稿写回服务端，但不是每个按键都发一次请求：停手 400 毫秒再发，
// 连打一串字只落一次盘。关页来不及等防抖，走 sendBeacon 补一枪。
const DRAFT_DEBOUNCE_MS = 400;
let draftTimer: ReturnType<typeof setTimeout> | null = null;

function draftPayload(): { answers: DraftAnswer[] } {
  return { answers: pendingAnswers };
}

function saveDraftNow(): void {
  if (draftTimer) clearTimeout(draftTimer);
  draftTimer = null;
  if (!editableNow()) return;
  // 草稿写失败不打扰答题：它只是防丢，提交那一步才是正式落盘。
  api(`/api/asks/${encodeURIComponent(askId)}/draft`, {
    method: 'PUT',
    body: JSON.stringify(draftPayload()),
  }).catch((error: unknown) => reportClientError('draft', error));
}

function saveDraftSoon(): void {
  if (!editableNow()) return;
  if (draftTimer) clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraftNow, DRAFT_DEBOUNCE_MS);
}

// 关标签页时 fetch 会被浏览器掐断，sendBeacon 是唯一保证发出去的方式。
function flushDraftOnExit(): void {
  if (!editableNow() || !draftTimer) return;
  if (draftTimer) clearTimeout(draftTimer);
  draftTimer = null;
  const url = `/api/asks/${encodeURIComponent(askId)}/draft`;
  const body = new Blob([JSON.stringify(draftPayload())], { type: 'application/json' });
  if (!navigator.sendBeacon?.(url, body)) saveDraftNow();
}

window.addEventListener('pagehide', flushDraftOnExit);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushDraftOnExit();
});

// 服务端存着的草稿盖回内存里这份：刷新、关页重开、换浏览器、服务重启都接得上。
function applyDraft(draft: AskBundle['draft']): void {
  for (const saved of draft?.answers || []) {
    const answer = pendingAnswers.find((item) => item.questionId === saved.questionId);
    if (!answer) continue;
    answer.selectedOptionIds = [...(saved.selectedOptionIds || [])];
    answer.customText = saved.customText || '';
    answer.supplementaryText = saved.supplementaryText || '';
  }
}

function refreshProgress(): void {
  if (!bundle) return;
  saveDraftSoon();
  const form = currentForm();
  const editable = editableNow();
  if (visibilitySignature(form, editable) !== lastVisibilitySignature) {
    syncVisibleQuestions(form, editable);
  }
  const visible = visibleQuestionsOf(form, editable);
  const answered = answeredQuestionCount(form, editable);
  if (answeredCountElement) {
    answeredCountElement.textContent = `已答 ${answered} / ${visible.length}`;
  }
  if (progressCellsElement) {
    // 每个格子对应同序号的那一题，跳答时空格留在原位，不做左对齐填充。
    [...progressCellsElement.children].forEach((cell, index) => {
      const question = visible[index];
      cell.classList.toggle('on', Boolean(question) && isAnswered(question, editable, form.answers?.answers));
    });
  }
  if (editable && focusedQuestionId) {
    const focused = form.questions.questions.find((item) => item.id === focusedQuestionId);
    if (focused && isAnswered(focused, editable, form.answers?.answers)) {
      focusedQuestionId = firstUnansweredId(form, editable);
    }
  }
  if (railNavElement) refreshRailStates(form, editable);
  refreshCardStates(form, editable);
}

function refreshRailStates(form: FormState<Question>, editable: boolean): void {
  if (!railNavElement) return;
  for (const button of railNavElement.querySelectorAll<HTMLElement>('.nav-button')) {
    const question = form.questions.questions.find((item) => item.id === button.dataset.questionId);
    if (!question) continue;
    const state = questionState(question, editable, form.answers?.answers);
    button.dataset.state = state;
    const status = button.querySelector('.st');
    if (status) status.textContent = { done: '已答', current: '当前', todo: '未答' }[state];
  }
  const counter = railNavElement.parentElement?.querySelector('.rail-count');
  if (counter) {
    counter.textContent = `${answeredQuestionCount(form, editable)} / ${visibleQuestionsOf(form, editable).length}`;
  }
}

function refreshCardStates(form: FormState<Question>, editable: boolean): void {
  for (const card of document.querySelectorAll<HTMLElement>('.question-card')) {
    const question = form.questions.questions.find((item) => item.id === card.dataset.questionId);
    if (!question) continue;
    card.dataset.state = questionState(question, editable, form.answers?.answers);
    card.querySelector('.question-flag')?.remove();
    if (card.dataset.state === 'current') {
      card.prepend(element('span', 'question-flag', '现在轮到这一题'));
    }
  }
}

function badge(text: string, variant = ''): HTMLElement {
  return element('span', `badge${variant ? ` ${variant}` : ''}`, text);
}

function makeThemeButton(theme: 'dark' | 'light', label: string): HTMLButtonElement {
  const button = element('button', 'theme-button', label);
  button.type = 'button';
  button.setAttribute('aria-pressed', String(currentTheme() === theme));
  button.addEventListener('click', () => setTheme(theme));
  return button;
}

function projectName(): string {
  if (bundle!.ask.projectName) return bundle!.ask.projectName as string;
  const workspace = bundle!.ask.workspace || '';
  return workspace.split('/').filter(Boolean).at(-1) || 'ask-me';
}

function renderHeader(container: HTMLElement): void {
  if (!bundle) return;
  document.title = `${projectName()}-Ask Me`;
  const header = element('header', 'ask-header');
  for (const variant of ['d1', 'd2', 'd3']) {
    const deco = element('span', `header-deco ${variant}`);
    deco.setAttribute('aria-hidden', 'true');
    header.append(deco);
  }

  const copy = element('div', 'header-copy');
  copy.append(element('span', 'project-badge', bundle.ask.title));
  copy.append(element('h1', 'ask-title', projectName()));
  copy.append(element(
    'p',
    'ask-summary',
    bundle.ask.summary || 'Agent 已暂停，正在等你的答复。',
  ));

  const tools = element('div', 'header-tools');
  const themes = element('div', 'theme-toggle');
  themes.setAttribute('aria-label', '页面主题');
  themes.append(makeThemeButton(currentTheme() === 'dark' ? 'light' : 'dark', currentTheme() === 'dark' ? '切换浅色主题' : '切换暗色主题'));
  tools.append(themes);

  header.append(copy, tools);
  container.append(header);
}

function renderRail(container: HTMLElement): void {
  if (!bundle) return;
  const form = currentForm();
  const editable = editableNow();
  const rail = element('aside', 'rail');
  rail.setAttribute('aria-label', '问题导航');

  if (bundle.ask.background) {
    const context = element('div', 'rail-block context');
    context.append(element('h2', '', '本次背景'));
    // 背景整块放进预览的宿主。块本身不挂点击——背景里有链接和表格，
    // 整块可点会吞掉它们的交互，所以放大只走右上角独立按钮。
    const body = element('div', 'context-body');
    body.tabIndex = -1;
    appendRichText(body, bundle.ask.background);
    context.append(body);
    const expand = element('button', 'context-expand', '放大');
    expand.type = 'button';
    expand.setAttribute('aria-label', '放大查看本次背景');
    expand.title = '放大查看本次背景';
    // 阅读模式：文字原尺寸可复制，嵌在里面的表格还能二次点开自己的缩放预览。
    expand.addEventListener('click', () => openPreview(body, '本次背景', { readable: true }));
    context.append(expand);
    rail.append(context);
  }

  const titleBlock = element('div', 'rail-block title');
  titleBlock.append(element('span', 'kicker', '本次提问'));
  titleBlock.append(element('h2', '', bundle.ask.title || '需求确认'));
  if (bundle.ask.purpose) titleBlock.append(element('p', '', bundle.ask.purpose));
  rail.append(titleBlock);

  const visible = visibleQuestionsOf(form, editable);
  const head = element('div', 'rail-head');
  head.append(element('span', '', '队列里还有谁在等'));
  head.append(element(
    'span',
    'rail-count',
    `${answeredQuestionCount(form, editable)} / ${visible.length}`,
  ));
  rail.append(head);

  const nav = element('ul', 'rail-nav');
  railNavElement = nav;
  fillRailNav(nav, form, editable, visible);
  rail.append(nav);
  container.append(rail);
}

// 导航条目只当索引用：剥掉 markdown 链接/强调语法，只留文字，免得左栏出现
// 「[预览测试文件](.scratch/…)」这类原始记号。
function railTitleText(title: string): string {
  return title.split('\n')[0].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '');
}

function fillRailNav(nav: HTMLElement, form: FormState<Question>, editable: boolean, visible: Question[]): void {
  nav.replaceChildren();
  visible.forEach((question, index) => {
    const item = element('li');
    const state = questionState(question, editable, form.answers?.answers);
    const button = element('button', 'nav-button');
    button.type = 'button';
    button.dataset.questionId = question.id;
    button.dataset.state = state;
    button.append(element('span', 'n', String(index + 1).padStart(2, '0')));
    // 导航是索引不是正文：多行标题只取第一行，免得把左栏撑乱。
    button.append(element('span', 't', railTitleText(question.title)));
    button.append(element('span', 'st', { done: '已答', current: '当前', todo: '未答' }[state]));
    button.addEventListener('click', () => {
      if (editable) focusedQuestionId = question.id;
      scrollToQuestion(question.id);
      refreshRailStates(form, editable);
      refreshCardStates(form, editable);
    });
    item.append(button);
    nav.append(item);
  });
}

function renderChoiceQuestion(card: HTMLElement, question: Question, answer: DraftAnswer, editable: boolean): void {
  const list = element('div', 'option-list');
  question.options?.forEach((option: ConditionOption, optionIndex: number) => {
    const optionCard = element('label', 'option-card');
    const input = document.createElement('input');
    input.className = 'option-selector';
    input.type = question.type === 'single' ? 'radio' : 'checkbox';
    input.name = `question-${question.id}`;
    input.value = option.id;
    input.checked = answer.selectedOptionIds.includes(option.id);
    input.disabled = !editable;

    // 单选也要能反悔：再点一次选中项就清空。radio 点自己不触发 change，
    // 所以按下时先记住原状态，click 里据此撤销。
    let checkedBeforeClick = false;
    const rememberState = () => { checkedBeforeClick = input.checked; };
    input.addEventListener('pointerdown', rememberState);
    input.addEventListener('keydown', rememberState);
    optionCard.addEventListener('pointerdown', rememberState);
    input.addEventListener('click', () => {
      if (question.type !== 'single' || !checkedBeforeClick) return;
      input.checked = false;
      answer.selectedOptionIds = [];
      refreshProgress();
    });

    input.addEventListener('change', () => {
      if (question.type === 'single') {
        answer.selectedOptionIds = input.checked ? [option.id] : [];
      } else if (input.checked) {
        answer.selectedOptionIds = [...new Set([...answer.selectedOptionIds, option.id])];
      } else {
        answer.selectedOptionIds = answer.selectedOptionIds.filter((id) => id !== option.id);
      }
      refreshProgress();
      // 多选和文本题不自动前进：用户还要继续选、继续写。
      if (question.type === 'single' && input.checked) advanceFrom(question.id);
    });

    const content = element('span', 'option-content');
    const title = element('span', 'option-label');
    title.append(element('span', '', option.text || ''));
    applyColorChips(title);
    if (option.recommended) title.append(badge('推荐', 'recommended'));
    content.append(title);
    if (option.description) {
      const description = element('span', 'option-description');
      appendRichText(description, option.description, { diagrams: false, foldDiffs: true });
      content.append(description);
    }
    if (option.recommended && option.reason) {
      content.append(element('span', 'option-reason', `推荐理由：${option.reason}`));
    }
    // 序号由渲染顺序自动生成，QuestionSet 不需要也不应该传。
    optionCard.append(input, element('span', 'option-number', String(optionIndex + 1)), content);
    list.append(optionCard);
  });

  card.append(list);
}

function renderTextQuestion(card: HTMLElement, question: Question, answer: DraftAnswer, editable: boolean): void {
  const input = question.multiline === false ? document.createElement('input') : document.createElement('textarea');
  const counter = element('span', 'text-counter');
  input.className = 'text-input';
  input.dataset.questionId = question.id;
  input.dataset.answerField = 'text';
  if (input instanceof HTMLTextAreaElement) input.rows = 3;
  if (question.recommendedDraft) input.placeholder = `建议：${question.recommendedDraft}`;
  input.maxLength = question.maxLength || 4000;
  input.value = answer.customText || '';
  input.disabled = !editable;
  const updateCounter = (): void => {
    counter.textContent = `${input.value.length}/${input.maxLength}`;
  };
  input.addEventListener('input', () => {
    answer.customText = input.value;
    updateCounter();
    refreshProgress();
  });
  updateCounter();
  card.append(input, counter);
}

function renderSupplementaryInput(card: HTMLElement, question: Question, answer: DraftAnswer): void {
  const field = element('div', 'supplement-field');
  const trigger = element('button', 'supplement-trigger');
  const triggerIcon = element('span', 'supplement-trigger-icon', '＋');
  const triggerText = element('span', 'supplement-trigger-text');
  const triggerBadge = element('span', 'supplement-badge');
  const panel = element('div', 'supplement-panel');
  const heading = element('div', 'supplement-heading');
  const inputId = `supplement-${question.id}`;
  const helperId = `${inputId}-helper`;
  const panelId = `${inputId}-panel`;
  const label = element('label', 'supplement-label', '补充说明');
  const optional = element('span', 'supplement-optional', '选填');
  const counter = element('span', 'supplement-counter');
  const helper = element(
    'p',
    'supplement-helper',
    '选项里没有合适的？在这里直接写你的答案、限制条件或偏好，Agent 会一并读到。',
  );
  const input = document.createElement('textarea');

  trigger.type = 'button';
  trigger.setAttribute('aria-controls', panelId);
  trigger.append(triggerIcon, triggerText, triggerBadge);
  panel.id = panelId;
  label.htmlFor = inputId;
  label.append(' ', optional);
  input.id = inputId;
  input.className = 'supplement-input';
  input.dataset.questionId = question.id;
  input.dataset.answerField = 'supplement';
  input.rows = 2;
  input.maxLength = SUPPLEMENTARY_TEXT_MAX_LENGTH;
  input.placeholder = '例如：都不合适，我想要按项目分组；或：仅适用于首期版本';
  input.value = answer.supplementaryText || '';
  input.setAttribute('aria-describedby', helperId);
  helper.id = helperId;

  const setExpanded = (expanded: boolean, focusInput = false): void => {
    const filled = Boolean(answer.supplementaryText?.trim());
    trigger.setAttribute('aria-expanded', String(expanded));
    field.classList.toggle('has-content', filled);
    triggerIcon.textContent = expanded ? '－' : '＋';
    triggerText.textContent = filled
      ? (expanded ? '收起补充说明' : '编辑补充说明')
      : (expanded ? '收起补充说明' : '添加补充说明');
    triggerBadge.textContent = filled ? '已填写' : '';
    panel.hidden = !expanded;
    if (expanded && focusInput) input.focus();
  };

  const updateCounter = (): void => {
    counter.textContent = `${input.value.length}/${input.maxLength}`;
  };
  input.addEventListener('input', () => {
    answer.supplementaryText = input.value;
    updateCounter();
    setExpanded(true);
    refreshProgress();
  });
  trigger.addEventListener('click', () => {
    const expanded = trigger.getAttribute('aria-expanded') === 'true';
    setExpanded(!expanded, !expanded);
  });
  updateCounter();
  heading.append(label, counter);
  panel.append(heading, input, helper);
  field.append(trigger, panel);
  setExpanded(Boolean(answer.supplementaryText?.trim()));
  card.append(field);
}

function showSubmissionConfirmation(): void {
  document.querySelector('.submission-overlay')?.remove();
  if (submissionConfirmationTimer) clearTimeout(submissionConfirmationTimer);
  if (submissionConfirmationInterval) clearInterval(submissionConfirmationInterval);
  // 两条路径都倒计时关页：direct（ask）提交即唤醒等待的 Agent；manual（create）
  // 没有进程在等，靠确认卡上的「回会话说已提交」指引交代下一步，3 秒后由服务端关页。
  const direct = bundle?.ask?.deliveryMode === 'direct';

  const overlay = element('div', 'submission-overlay');
  const card = element('div', 'submission-confirmation');
  const title = element('strong', 'submission-confirmation-title', direct ? '已提交给 Agent' : '已提交');
  const message = element('p', 'submission-confirmation-message', direct
    ? '答案已安全保存，Agent 正在继续工作。'
    : '答案已安全保存，请回到 Agent 会话回复「已提交」继续。');
  const countdown = element('span', 'submission-confirmation-countdown', '此页面将在 3 秒后自动关闭');
  let remaining = 3;

  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-live', 'assertive');
  overlay.setAttribute('aria-atomic', 'true');
  card.append(title, message, countdown);
  overlay.append(card);
  document.body.append(overlay);

  submissionConfirmationInterval = setInterval(() => {
    remaining -= 1;
    if (remaining > 0) countdown.textContent = `此页面将在 ${remaining} 秒后自动关闭`;
  }, 1000);
  submissionConfirmationTimer = setTimeout(() => {
    if (submissionConfirmationInterval) clearInterval(submissionConfirmationInterval);
    window.close();
    // 浏览器只允许关闭脚本自己打开的标签页；表单是从外面打开的，所以这一步多半
    // 失败，真正关页的是服务端（同样 3 秒后从外面关，见 ask-me.mjs 的 closeBrowserTab）。
    countdown.textContent = '可以关闭这个标签页了';
  }, 3000);
}

const TYPE_LABELS: Record<string, string | undefined> = { single: '单选', multiple: '多选', text: '文本' };

function questionFlags(question: Question): HTMLElement {
  const flags = element('div', 'question-flags');
  flags.append(badge(question.required ? '必填' : '选填', question.required ? 'required' : 'optional'));
  const typeLabel = TYPE_LABELS[question.type];
  flags.append(badge(typeLabel || '', question.type === 'multiple' ? 'multi' : ''));
  return flags;
}

function renderQuestion(question: Question, index: number, editable: boolean, submittedAnswers: DraftAnswer[] | null | undefined): HTMLElement {
  const card = element('section', 'question-card');
  const state = questionState(question, editable, submittedAnswers);
  card.dataset.questionId = question.id;
  card.dataset.state = state;
  if (state === 'current') {
    card.append(element('span', 'question-flag', '现在轮到这一题'));
  }

  const header = element('div', 'question-header');
  header.append(element('span', 'question-number', String(index + 1).padStart(2, '0')));
  const copy = element('div', 'question-copy');
  const body = element('div', 'question-body');
  appendRichText(body, question.text);
  copy.append(body);
  header.append(copy, questionFlags(question));
  card.append(header);

  if (question.background) {
    const background = element('div', 'question-background');
    // 正文可能以表格或图表开头，标签独立成块，不再往第一段里插。
    background.append(element('b', 'background-lead', '背景 ·'));
    appendRichText(background, question.background);
    card.append(background);
  }

  if (editable) {
    const answer = answerFor(question.id);
    if (question.type === 'text') {
      renderTextQuestion(card, question, answer, true);
      if (question.recommendationReason) {
        card.append(element('p', 'recommendation', `推荐理由：${question.recommendationReason}`));
      }
    } else {
      renderChoiceQuestion(card, question, answer, true);
    }
    renderSupplementaryInput(card, question, answer);
  } else {
    const answer = submittedAnswers?.find((item) => item.questionId === question.id);
    card.append(element('div', 'history-answer', displayAnswer(question, answer)));
  }
  return card;
}

function clientValidation(form: FormState<Question>): string[] {
  const errors: string[] = [];
  for (const question of visibleQuestionsOf(form, true)) {
    const answer = answerFor(question.id);
    const count = selectionCount(question, answer);
    const answeredBySupplement = Boolean(answer.supplementaryText?.trim());
    if (question.required && count === 0 && !answeredBySupplement) {
      errors.push(`请回答“${question.title}”`);
    }
    if (question.type === 'single' && count > 1) errors.push(`“${question.title}”只能选择一项`);
    if (question.type === 'multiple' && !(count === 0 && answeredBySupplement)) {
      if (question.minSelections !== undefined && count < question.minSelections) {
        errors.push(`“${question.title}”至少选择 ${question.minSelections} 项`);
      }
      if (question.maxSelections !== undefined && count > question.maxSelections) {
        errors.push(`“${question.title}”最多选择 ${question.maxSelections} 项`);
      }
    }
  }
  return errors;
}


// 问题正文是 markdown，复制出去给人读时格式标记只会添噪：链接只留文字、
// 加粗和行内代码拆掉、标题井号去掉。表格与列表保持原样——本来就是可读文本。
// 拓展信息（background）不进副本：用户要的是问题与结果本身。
function plainQuestionText(markdown: string | undefined): string {
  return (markdown || '')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/(\*\*|`|\*)/g, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '');
}

function buildTranscript(): string {
  const form = currentForm();
  const editable = editableNow();
  return visibleQuestionsOf(form, editable).map((question, index) => {
    const answer = editable
      ? answerFor(question.id)
      : form.answers?.answers?.find((item) => item.questionId === question.id);
    return [
      `Q${index + 1}. ${plainQuestionText(question.text)}`,
      `答：${displayAnswer(question, answer)}`,
    ].join('\n');
  }).join('\n\n');
}

async function copyTranscript(): Promise<void> {
  const text = buildTranscript();
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // 旧浏览器或非安全上下文没有 Async Clipboard：退回隐藏文本框 + execCommand。
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    document.body.append(helper);
    helper.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch (error) { reportClientError('copy', error); }
    helper.remove();
    if (!copied) reportClientError('copy', new Error('clipboard 与 execCommand 均失败'));
  }
  showToast('已复制全部问答（含补充说明）');
}

async function submitForm(submitButton: HTMLButtonElement): Promise<void> {
  const form = currentForm();
  const errors = clientValidation(form);
  if (errors.length) {
    showToast(errors[0]);
    return;
  }
  if (submitting) return;
  // 隐藏题的草稿只留在页面上供用户切回分支时复用，不进提交：Agent 读到的答案
  // 必须和用户屏幕上的表单一一对应。
  const visible = new Set(visibleQuestionsOf(form, true).map((question) => question.id));
  submitting = true;
  submitButton.disabled = true;
  submitButton.textContent = '正在提交…';
  try {
    await api(
      `/api/asks/${encodeURIComponent(askId)}/answers`,
      {
        method: 'POST',
        body: JSON.stringify({
          submissionId: `submit-${crypto.randomUUID()}`,
          answers: pendingAnswers.filter((answer) => visible.has(answer.questionId)),
        }),
      },
    );
    showSubmissionConfirmation();
    // 提交后答案以服务端存下的为准，内存里的草稿不再代表任何状态。
    await loadBundle(true);
  } catch (error) {
    reportClientError('submit', error);
    showToast(messageOf(error));
  } finally {
    submitting = false;
    submitButton.disabled = false;
    submitButton.textContent = '提交答案';
  }
}

function renderQuestions(container: HTMLElement): void {
  if (!bundle) return;
  const form = currentForm();
  const scroll = element('main', 'question-scroll');
  const editable = editableNow();
  visibleQuestionsOf(form, editable).forEach((question, index) => {
    scroll.append(renderQuestion(question, index, editable, form.answers?.answers));
  });
  container.append(scroll);
}

function renderSubmitDock(container: HTMLElement): void {
  if (!bundle) return;
  const form = currentForm();
  const dock = element('footer', 'submit-dock');
  const editable = editableNow();
  const directReturn = bundle.ask.deliveryMode === 'direct';

  if (editable) {
    dock.append(element(
      'p',
      'submit-readme',
      directReturn
        ? '提交后 Agent 会立即用你的答案继续工作，提交后不可再修改。'
        : '提交后显示确认卡，3 秒后页面自动关闭；请回到 Agent 会话回复「已提交」继续。',
    ));
    const status = element('div', 'dock-status');
    progressCellsElement = element('div', 'progress-cells');
    for (let index = 0; index < visibleQuestionsOf(form, editable).length; index += 1) {
      progressCellsElement.append(element('span', 'progress-cell'));
    }
    answeredCountElement = element('span', 'answered-count');
    status.append(progressCellsElement, answeredCountElement);
    dock.append(status);

    const copy = element('button', 'btn-secondary', '复制问答');
    copy.type = 'button';
    copy.title = '复制全部问题与你的回答（含补充说明），方便粘贴到别处';
    copy.addEventListener('click', () => copyTranscript());
    dock.append(copy);
    const submit = element('button', 'btn-primary', '提交答案');
    submit.type = 'button';
    submit.addEventListener('click', () => submitForm(submit));
    dock.append(submit);
    refreshProgress();
  } else {
    dock.append(element(
      'p',
      'submit-readme',
      bundle.ask.status === 'submitted'
        ? (directReturn
            ? '答案已返回 Agent，可以回到会话查看后续处理。'
            : '答案已提交，请回到 Agent 会话回复「已提交」。')
        : bundle.ask.status === 'expired' ? '本次提问已过期，无法再提交答案。' : '本次提问已结束，以上内容只读。',
    ));
    const status = element('div', 'dock-status');
    status.append(element(
      'span',
      'answered-count',
      `共 ${visibleQuestionsOf(form, editable).length} 题 · 只读`,
    ));
    dock.append(status);
    const copy = element('button', 'btn-secondary', '复制问答');
    copy.type = 'button';
    copy.title = '复制全部问题与你的回答（含补充说明），方便粘贴到别处';
    copy.addEventListener('click', () => copyTranscript());
    dock.append(copy);
  }
  container.append(dock);
}

function renderError(error: unknown): void {
  app.replaceChildren();
  const panel = element('div', 'error-panel');
  panel.append(element('strong', '', 'Ask Me 无法加载'));
  panel.append(element('p', '', messageOf(error)));
  app.append(panel);
}

function render(): void {
  lastVisibilitySignature = bundle ? visibilitySignature(currentForm(), editableNow()) : '';
  answeredCountElement = null;
  progressCellsElement = null;
  railNavElement = null;
  app.replaceChildren();
  renderHeader(app);
  const workspace = element('div', 'workspace');
  renderRail(workspace);
  renderQuestions(workspace);
  app.append(workspace);
  renderSubmitDock(app);
}

async function loadBundle(force = false): Promise<void> {
  const next = (await api(`/api/asks/${encodeURIComponent(askId)}`)) as AskBundle;
  const changed = force || next.ask.updatedAt !== lastUpdatedAt || next.ask.status !== bundle?.ask.status;
  const firstLoad = !bundle;
  bundle = next;
  lastUpdatedAt = next.ask.updatedAt;
  if (firstLoad && next.ask.status === 'waiting_for_user') {
    pendingAnswers = answersForForm(currentForm());
    applyDraft(next.draft);
    focusedQuestionId = firstUnansweredId(currentForm(), true);
  }
  if (changed) render();
  // 首次打开把视口停在第一道待答题上；轮询中的普通刷新不动视口，
  // 那会把正在答题的人推走。
  if (force) alignToFocusedQuestion();
}

// macOS 上 Home/End 在文本框里不移动光标，而是滚动页面。这里把它们接管成
// 行首/行尾，配合 Shift 扩选、配合 Cmd/Ctrl 跳到全文首尾。
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Home' && event.key !== 'End') return;
  if (event.altKey) return;
  const field = event.target;
  // radio 和 checkbox 也是 input，但没有文本光标，selectionStart 为 null。
  if (!(field instanceof HTMLInputElement) && !(field instanceof HTMLTextAreaElement)) return;
  if (field.selectionStart === null || field.selectionEnd === null) return;

  const value = field.value;
  const toStart = event.key === 'Home';
  const backward = field.selectionDirection === 'backward';
  const caret = event.shiftKey
    ? (backward ? field.selectionStart : field.selectionEnd)
    : (toStart ? field.selectionStart : field.selectionEnd);

  let target: number;
  if (event.metaKey || event.ctrlKey) {
    target = toStart ? 0 : value.length;
  } else if (toStart) {
    target = value.lastIndexOf('\n', caret - 1) + 1;
  } else {
    const lineEnd = value.indexOf('\n', caret);
    target = lineEnd === -1 ? value.length : lineEnd;
  }

  event.preventDefault();
  if (event.shiftKey) {
    const anchor = backward ? field.selectionEnd : field.selectionStart;
    field.setSelectionRange(
      Math.min(anchor, target),
      Math.max(anchor, target),
      target < anchor ? 'backward' : 'forward',
    );
  } else {
    field.setSelectionRange(target, target);
  }
});

// Command/Ctrl+回车 = 提交：与点「提交答案」按钮同一条路，校验和提示条都照走。
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
  if (previewStack.length) return;
  const submit = document.querySelector<HTMLButtonElement>('.submit-dock .btn-primary');
  if (submit && !submit.disabled) submit.click();
});

if (!askId) {
  renderError(new Error('页面链接缺少提问 id。请使用 Agent 返回的完整链接。'));
} else {
  loadBundle(true)
    .then(() => {
      setInterval(() => {
        if (bundle?.ask.status === 'waiting_for_user' && Date.now() - Date.parse(bundle.ask.createdAt) >= 24 * 60 * 60 * 1000) {
          bundle.ask.status = 'expired';
          render();
        }
        if (bundle?.ask.status !== 'expired') loadBundle(false).catch((error: unknown) => reportClientError('poll', error));
      }, 3000);
    })
    .catch((error: unknown) => {
      reportClientError('load', error);
      renderError(error);
    });
}
