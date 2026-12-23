import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { check } from './check-agent-docs.mjs';

// 最小合规仓库；每个用例只加一处违规，断言恰好报出那一条。
function violations(extra) {
  const root = mkdtempSync(join(tmpdir(), 'agent-docs-'));
  try {
    const files = {
      'CLAUDE.md': '见 `docs/a.md`\n',
      'README.md': '| `demo` | x |\n',
      'docs/a.md': 'a\n',
      '.claude-plugin/marketplace.json': '{"plugins":[{"source":"./plugins/tools/demo"}]}',
      'plugins/tools/demo/.claude-plugin/plugin.json': '{}',
      ...extra,
    };
    for (const [p, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, p)), { recursive: true });
      writeFileSync(join(root, p), text);
    }
    execFileSync('git', ['init', '-q', root]);
    return check(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('合规仓库不报错', () => assert.deepEqual(violations({}), []));
for (const [name, extra, expected] of [
  ['常驻文本超限', { '.claude/rules/x.md': 'x'.repeat(5000) }, /上限 4096/],
  ['引用不存在的路径', { 'CLAUDE.md': '见 `docs/missing.md`\n' }, /docs\/missing\.md/],
  ['插件未登记', { 'README.md': '| `demo` | `x` |\n| `new` | y |\n', 'plugins/tools/new/.claude-plugin/plugin.json': '{}' }, /没有登记 plugins\/tools\/new/],
  ['README 缺插件', { 'README.md': 'x\n' }, /表缺 demo/],
  ['SKILL.md 过长', { 'skills/tools/x/SKILL.md': '字'.repeat(5001) }, /估算 5001 token/],
  ['渲染器用任意值颜色 class', { 'skills/tools/show-me/renderer/src/a.tsx': '<i className="bg-[#fff]" />' }, /任意值 class/],
  ['匹配源码文字的断言变多', { 'skills/tools/ask-me/scripts/test-assets.mts': 'assert.match(a, /x/);\n'.repeat(29) }, /有 29 条，上限 28/],
]) {
  test(name, () => {
    const got = violations(extra);
    assert.equal(got.length, 1, got.join('\n'));
    assert.match(got[0], expected);
  });
}
test('带 paths: 的规则不计入常驻文本', () =>
  assert.deepEqual(violations({ '.claude/rules/x.md': '---\npaths:\n  - "skills/**"\n---\n' + 'x'.repeat(5000) }), []));
