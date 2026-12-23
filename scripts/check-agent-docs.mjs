#!/usr/bin/env node
// 面向 agent 的文档检查：用法 node scripts/check-agent-docs.mjs [仓库根]，有违规退出码 1。
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// 每个会话都会加载的文本上限：CLAUDE.md 加上没有 paths: 限定的规则。
export const ALWAYS_LOADED_MAX_BYTES = 4096;
// SKILL.md 正文上限（估算 token）。已超限的只许变小：缩短后同步调低这里的数字，低于上限就删掉该行。
export const SKILL_MAX_TOKENS = 5000;
const OVERSIZED = JSON.parse(readFileSync(new URL('./skill-size-baseline.json', import.meta.url), 'utf8'));

// 匹配源码文字的断言在改写实现后会误报、在行为坏掉时会漏报；只许减少，新行为写进 test-preview-browser.mts。
export const SOURCE_TEXT_ASSERTS = { file: 'skills/tools/ask-me/scripts/test-assets.mts', max: 28 };

// shortcut: 按「非 ASCII 1 token、ASCII 4 字符 1 token」估算，需要精确计费时换成官方 token 计数接口
export const estimateTokens = (text) => {
  const wide = [...text].filter((c) => c.codePointAt(0) > 0x7f).length;
  return Math.round(wide + (text.length - wide) / 4);
};

export function check(root) {
  const read = (p) => readFileSync(join(root, p), 'utf8');
  const files = execFileSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 64 << 20 })
    .split('\0').filter((p) => p && existsSync(join(root, p)));
  const known = new Set(files);
  for (const p of files) for (let d = posix.dirname(p); d !== '.'; d = posix.dirname(d)) known.add(d);
  const errors = [];

  const rules = files.filter((p) => p.startsWith('.claude/rules/') && p.endsWith('.md'));
  const scoped = (p) => /^---\n(?:(?!---)[^\n]*\n)*?paths:/.test(read(p));
  const loaded = ['CLAUDE.md', ...rules.filter((p) => !scoped(p))];
  const size = loaded.reduce((n, p) => n + Buffer.byteLength(read(p)), 0);
  if (size > ALWAYS_LOADED_MAX_BYTES) errors.push(`每个会话都加载的文本共 ${size} 字节，上限 ${ALWAYS_LOADED_MAX_BYTES}：${loaded.join('、')}`);

  for (const p of files.filter((f) => f === 'CLAUDE.md' || f === 'README.md' || rules.includes(f))) {
    const text = read(p);
    const refs = [
      ...[...text.matchAll(/`((?:plugins|skills|scripts|docs|\.claude|\.claude-plugin)\/[^`\s]*)`/g)].map((m) => m[1]),
      ...[...text.matchAll(/\]\((?![a-z]+:|#)([^)\s#]+)/g)].map((m) => posix.normalize(posix.join(posix.dirname(p), m[1]))),
    ];
    for (const ref of refs) {
      const path = ref.replace(/(::|:\d).*$/, '').replace(/\/$/, '');
      if (!/[<>*{}$…]/.test(path) && !known.has(path)) errors.push(`${p}: 引用的路径不存在：${ref}`);
    }
  }

  const listed = new Set(JSON.parse(read('.claude-plugin/marketplace.json')).plugins.map((x) => x.source.replace(/^\.\//, '')));
  const onDisk = [...known].filter((p) => /^plugins\/tools\/[^/]+$/.test(p) && known.has(`${p}/.claude-plugin`)).map((p) => posix.basename(p));
  for (const name of onDisk) {
    if (!listed.has(`plugins/tools/${name}`)) errors.push(`marketplace.json 没有登记 plugins/tools/${name}`);
    if (!read('README.md').includes(`| \`${name}\` |`)) errors.push(`README.md 可用插件表缺 ${name}`);
  }

  for (const p of files.filter((f) => /^(skills|plugins)\/.*\/SKILL\.md$/.test(f))) {
    const n = estimateTokens(read(p));
    const max = OVERSIZED[p] ?? SKILL_MAX_TOKENS;
    if (n > max) errors.push(`${p}: 估算 ${n} token，上限 ${max}；整节移到 references/`);
  }

  for (const p of files.filter((f) => /^skills\/tools\/show-me\/renderer\/src\/.*\.tsx?$/.test(f))) {
    if (/-\[#[0-9a-fA-F$]/.test(read(p))) errors.push(`${p}: 颜色写成了 tailwind 任意值 class，改用 style={{...}}（每个色值都会给产物 CSS 多加一条规则）`);
  }

  if (known.has(SOURCE_TEXT_ASSERTS.file)) {
    const n = read(SOURCE_TEXT_ASSERTS.file).split('assert.match(').length - 1;
    if (n > SOURCE_TEXT_ASSERTS.max) errors.push(`${SOURCE_TEXT_ASSERTS.file}: 匹配源码文字的断言有 ${n} 条，上限 ${SOURCE_TEXT_ASSERTS.max}；改在 test-preview-browser.mts 里用真实浏览器验证`);
  }
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const errors = check(process.argv[2] ?? dirname(dirname(fileURLToPath(import.meta.url))));
  for (const e of errors) console.error('✖ ' + e);
  if (errors.length) process.exit(1);
  console.log('agent 文档检查通过');
}
