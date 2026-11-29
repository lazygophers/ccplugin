import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = mkdtempSync(path.join(tmpdir(), 'ask-me-routing-'));
const script = fileURLToPath(new URL('./ask-me.sh', import.meta.url));
try {
  for (const selected of ['mise', 'nvm', 'node']) {
    const dir = path.join(root, selected);
    mkdirSync(dir);
    // Each case has its own PATH so the system's Node managers cannot interfere.
    for (const name of ['mise', 'nvm', 'node'].slice(['mise', 'nvm', 'node'].indexOf(selected))) {
      const fake = path.join(dir, name);
      writeFileSync(fake, `#!/bin/sh\nprintf '%s\\n' '${name}' "$@"\nexit 37\n`);
      chmodSync(fake, 0o755);
    }
    const result = spawnSync('/bin/sh', [script, '--example', 'two words'], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:/usr/bin:/bin`, HOME: root, NVM_DIR: path.join(root, 'missing') },
    });
    const expected = selected === 'mise' ? ['mise', 'exec', 'node@24', '--', 'node'] : selected === 'nvm' ? ['nvm', 'exec', '24', 'node'] : ['node'];
    assert.deepEqual(result.stdout.trimEnd().split('\n'), [...expected, path.join(path.dirname(script), 'ask-me.mjs'), '--example', 'two words']);
    assert.equal(result.status, 37);
  }
  console.log('node routing: 3 branches passed');
} finally {
  rmSync(root, { recursive: true, force: true });
}
