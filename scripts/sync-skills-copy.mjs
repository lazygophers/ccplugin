#!/usr/bin/env node
// skills/ 与运行副本 ~/.agents/skills/<name>/ 的同步。Claude Code 加载的是副本，不是本仓库。
//   node scripts/sync-skills-copy.mjs <name>...   把仓库版本同步过去
//   node scripts/sync-skills-copy.mjs --check     暂存区涉及的 skill 与副本不一致时退出码 1
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = dirname(dirname(fileURLToPath(import.meta.url)));
const git = (...args) => execFileSync('git', ['-C', repo, ...args, '-z'], { encoding: 'utf8', maxBuffer: 64 << 20 }).split('\0').filter(Boolean);
const copyOf = (name) => join(homedir(), '.agents', 'skills', name);
const skillOf = (path) => path.match(/^skills\/(?:git|project|tools)\/([^/]+)\//)?.[1];
const same = (a, b) => existsSync(a) && existsSync(b) && readFileSync(a).equals(readFileSync(b));

const args = process.argv.slice(2);
if (args[0] === '--check') {
  const names = new Set(git('diff', '--cached', '--name-only').map(skillOf).filter((n) => n && existsSync(copyOf(n))));
  const stale = [...names].filter((n) => git('ls-files').some((p) => {
    if (skillOf(p) !== n) return false;
    const rel = p.split('/').slice(3).join('/');
    return existsSync(join(repo, p)) ? !same(join(repo, p), join(copyOf(n), rel)) : existsSync(join(copyOf(n), rel));
  }));
  if (stale.length) {
    console.error(`✖ 运行副本与仓库不一致，先跑：node scripts/sync-skills-copy.mjs ${stale.join(' ')}`);
    process.exit(1);
  }
} else {
  for (const name of args) {
    const src = ['git', 'project', 'tools'].map((c) => join(repo, 'skills', c, name)).find(existsSync);
    if (!src) throw new Error(`skills/ 下没有 ${name}`);
    if (!existsSync(copyOf(name))) { console.log(`${name}：没有运行副本，跳过`); continue; }
    execFileSync('rsync', ['-a', '--delete', '--exclude', 'node_modules', '--exclude', '.ask-me', src + '/', copyOf(name)], { stdio: 'inherit' });
    console.log(`${name} → ${copyOf(name)}`);
  }
}
