import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = mkdtempSync(path.join(tmpdir(), 'show-me-routing-'));
const script = fileURLToPath(new URL('./show-me.sh', import.meta.url));
const fake = (dir: string, name: string, body: string): void => {
  writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`);
  chmodSync(path.join(dir, name), 0o755);
};
try {
  const cleanEnv = { ...process.env, PATH: '/usr/bin:/bin', HOME: root, NVM_DIR: path.join(root, 'missing') };
  // Node 选路三分支：PATH 前置假 mise / nvm / node 程序，脚本参数原样透传
  for (const selected of ['mise', 'nvm', 'node'] as const) {
    const dir = path.join(root, selected);
    mkdirSync(dir);
    for (const name of ['mise', 'nvm', 'node'].slice(['mise', 'nvm', 'node'].indexOf(selected))) {
      fake(dir, name, `printf '%s\\n' '${name}' "$@"\nexit 37`);
    }
    const result = spawnSync('/bin/sh', [script, 'show-me.mjs', 'render', '--no-open'], {
      encoding: 'utf8',
      env: { ...cleanEnv, PATH: `${dir}:${cleanEnv.PATH}` },
    });
    const expected = selected === 'mise' ? ['mise', 'exec', 'node@24', '--', 'node'] : selected === 'nvm' ? ['nvm', 'exec', '24', 'node'] : ['node'];
    assert.deepEqual(result.stdout.trimEnd().split('\n'), [...expected, path.join(path.dirname(script), 'show-me.mjs'), 'render', '--no-open']);
    assert.equal(result.status, 37);
  }
  // 包管理器探测：pnpm > yarn > npm，只看 PATH 里存在哪一个
  for (const [present, expected] of [
    [['pnpm', 'yarn', 'npm'], 'pnpm'],
    [['yarn', 'npm'], 'yarn'],
    [['npm'], 'npm'],
  ] as const) {
    const dir = path.join(root, 'pm-' + expected);
    mkdirSync(dir);
    for (const name of present) fake(dir, name, `echo ${name}-invoked\nexit 0`);
    const result = spawnSync('/bin/sh', [script, 'pm'], { encoding: 'utf8', env: { ...cleanEnv, PATH: `${dir}:${cleanEnv.PATH}` } });
    assert.equal(result.stdout.trim(), expected);
    assert.equal(result.status, 0);
  }
  // 一个都没有：stderr 提示，退出码 1
  const none = spawnSync('/bin/sh', [script, 'pm'], { encoding: 'utf8', env: cleanEnv });
  assert.equal(none.status, 1);
  assert.match(none.stderr, /未找到 pnpm \/ yarn \/ npm/);
  console.log('node routing + pm detection: 7 cases passed');
} finally {
  rmSync(root, { recursive: true, force: true });
}
