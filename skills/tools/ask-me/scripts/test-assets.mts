// 前端资产回归：弹层底板配色与导航条目净化。跑不了真浏览器，断言关键代码存在——
// 真实渲染由 agent-browser 截图验收兜底（2026-11-06 预览弹层透明 session）。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export async function test() {
  const app = await fs.readFile(fileURLToPath(new URL('../assets/app/app.ts', import.meta.url)), 'utf8');
  const css = await fs.readFile(fileURLToPath(new URL('../assets/app/fallback.css', import.meta.url)), 'utf8');

  // 弹层透明修复：canvas 必须挂 .rich-text，token 由 CSS 规则兜底出主题色，
  // 游离宿主（文件预览）getComputedStyle 拷不到 token 时不再透明。
  assert.match(app, /canvas\.classList\.add\('rich-text'\)/, 'openPreview 必须给 canvas 挂 rich-text class');

  // canvas 底板取 token：--rich-bg 由 .rich-text 规则定义（fallback.css .rich-text 块）。
  assert.match(css, /\.rich-text \{[^}]*--rich-bg:/s, '.rich-text 必须定义 --rich-bg token');
  assert.match(css, /\.preview-canvas \{[^}]*background: var\(--rich-bg\)/s, '.preview-canvas 底板必须取 --rich-bg');

  // 导航条目净化：question.title 里的 markdown 链接不再原样进左栏。
  assert.match(app, /function railTitleText\(/, 'fillRailNav 必须经 railTitleText 净化标题');
  assert.match(app, /railTitleText\(question\.title\)/, 'fillRailNav 必须调用 railTitleText');

  // 中文路径链接：marked 对 href 做 encodeURI，rewriteLocalLinks 必须解码回文件系统
  // 原样；裸 % 不是编码串，解码抛 URIError 时保留原样（try/catch 兜底，不能裸调用）。
  assert.match(
    app,
    /try \{\s*target = decodeURIComponent\(target\);\s*\}\s*catch \{\s*\}/,
    'rewriteLocalLinks 必须解码 href 且带 URIError 兜底',
  );

  // 正文 markdown 的 `![…](/本地路径.png)`：src 直接留在标签上会被当站内相对路径
  // 请求、404 碎图。必须改写成 /preview 投递，加载失败要上报 client-error。
  assert.match(
    app,
    /for \(const image of host\.querySelectorAll<HTMLImageElement>\('img\[src\]'\)\)/,
    'rewriteLocalLinks 必须改写本地图片的 src',
  );
  assert.match(
    app,
    /image\.src = `\/preview\?path=\$\{encodeURIComponent\(target\)\}`/,
    '本地图片必须改写成 /preview 直出',
  );
  assert.match(
    app,
    /image\.addEventListener\('error', \(\) => reportClientError\('prose-img'/,
    '正文图片加载失败必须上报 client-error',
  );
  // 改写必须幂等：openPreview 克隆体重跑 rewriteLocalLinks，src 已是 /preview 形式
  // 时要先解包，否则叠两层再次 404（先例：弹层里碎图，服务端日志 requested 是
  // /preview?path=/preview?path=… 双层串）。
  assert.match(
    app,
    /const wrapped = target\.match\(.+\);\s*if \(wrapped\) \{\s*try \{\s*target = decodeURIComponent\(wrapped\[1\]\);/,
    '图片改写必须识别已改写的 /preview 形式并解包',
  );
  assert.match(
    app,
    /image\.style\.cursor = 'zoom-in';\s*image\.addEventListener\('click', \(event\) => \{\s*event\.preventDefault\(\);\s*openLocalPreview\(target, ''\);/,
    '正文图片必须点开弹层放大预览',
  );

  // 目录点开不能弹莫名的 Failed to fetch：服务端 400 带 directory 标记，前端
  // openLocalPreview 认标记降级走系统打开（新标签/Finder）。
  assert.match(
    app,
    /error\.directory = Boolean\(\(body as \{ directory\?: boolean \}\)\.directory\)/,
    'fetchPreviewText 必须透传服务端的 directory 标记',
  );
  assert.match(
    app,
    /if \(\(error as \{ directory\?: boolean \}\)\.directory\) \{\s*openLocalFile\(target, hash\);/,
    'openLocalPreview 遇目录必须降级走 openLocalFile',
  );

  // 预览初始适配必须等图片加载完再算：img 未 complete 时 fitScale 量到旧尺寸，
  // 缩放会超出屏幕。图片 load 后补适配，用户已手动缩放/拖动（manuallyAdjusted）
  // 时不再覆盖其操作。
  assert.match(app, /image\.addEventListener\('load', fitLoadedImages, \{ once: true \}\)/, '克隆体里的 img 必须挂一次性 load 监听补适配');
  assert.match(app, /const fitLoadedImages = \(\): void => \{/, '必须用 fitLoadedImages 统一初始与图片加载后的适配');
  assert.match(app, /if \(manuallyAdjusted \|\| images\.some\(\(image\) => !image\.complete\)\)\s*return;/, 'fitLoadedImages 必须在用户手动操作后或图片未加载完时跳过');
  assert.match(app, /manuallyAdjusted = true;\s*const clamped = Math\.min\(8, Math\.max\(0\.2, next\)\);/, 'zoomTo 必须标记用户已手动缩放');

  // iframe（html 文件预览）里的按键不冒泡到父文档：必须在同源子文档上监听 Esc，
  // 且导航/重载换掉子文档后经 load 重绑——只绑一次的话切换方案后 Esc 就失效了。
  assert.match(app, /const frameEsc = \(event: KeyboardEvent\) => \{/, 'iframe 内 Esc 必须经 frameEsc 关弹层');
  assert.match(app, /frame\.contentDocument\?\.addEventListener\('keydown', frameEsc\)/, '必须把 frameEsc 绑到 iframe 子文档');
  assert.match(
    app,
    /frame\.addEventListener\('load', \(\) => \{\s*try \{\s*frame\.contentDocument\?\.addEventListener\('keydown', frameEsc\);/,
    'iframe 导航/重载后必须在 load 里重绑 frameEsc',
  );

  // 正文与选项文字里的 hex 色值（#D8F36A 这类）就地显示成实际颜色：题干/背景走
  // renderProse，选项文字是纯文本节点，两处都必须过 applyColorChips。
  assert.match(app, /function applyColorChips\(/, 'applyColorChips 必须存在');
  assert.match(app, /highlightCode\(host\);\s*applyColorChips\(host\);/, 'renderProse 必须在代码高亮后跑 applyColorChips');
  assert.match(app, /applyColorChips\(title\);/, '选项文字必须过 applyColorChips');
  assert.match(css, /\.color-swatch \{/, 'fallback.css 必须有 .color-swatch 样式');

  // diff 代码块超过 10 行自动折叠：只对选项描述开启（foldDiffs），阈值 10 行，
  // details 默认收起；重试路径必须带上同一开关。
  assert.match(app, /foldDiffs: true/, '选项描述必须开 foldDiffs');
  assert.match(app, /if \(lineCount > 10\)/, '折叠阈值必须是 10 行');
  assert.match(app, /element\('details', 'diff-fold'\)/, '折叠容器必须是 details.diff-fold');
  assert.match(app, /renderProse\(host, source, foldLongDiffs\)/, '重试路径必须保留 foldLongDiffs');
  assert.match(css, /\.diff-fold > summary \{/, 'fallback.css 必须有 .diff-fold summary 样式');
}
