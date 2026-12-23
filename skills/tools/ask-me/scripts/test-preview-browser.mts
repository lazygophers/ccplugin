// 真实 Chrome 打开表单，验证本机图片在正文、「放大」弹层、弹层里的表格预览中都能加载。
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stopDetachedServer } from './test-helpers.mjs';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CLI = fileURLToPath(new URL('./ask-me.mjs', import.meta.url));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function until<T>(what: string, probe: () => Promise<T | undefined | false | null> | T | undefined | false | null): Promise<T> {
  for (let i = 0; i < 150; i += 1) {
    const value = await probe();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`等待超时：${what}`);
}

export async function test() {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'ask-me-browser-'));
  const children: ChildProcess[] = [];
  try {
    // 空格与中文要编码，文件名里的字面 %25 不能被多解码一次
    const images = ['plain.png', '图 1.png', '100%25.png'].map((name) => path.join(dir, name));
    for (const image of images) await fs.writeFile(image, PNG);
    const markdown = (image: string) => `![x](<${encodeURI(image)}>)`;
    const input = path.join(dir, 'ask.json');
    await fs.writeFile(input, JSON.stringify({
      title: '图片预览',
      background: `${images.map(markdown).join('\n\n')}\n\n| 图 |\n|---|\n| ${markdown(images[1])} |`,
      questions: [{ id: 'q', type: 'text', text: '问' }],
    }));

    const cli = spawn(process.execPath, [CLI, 'ask', '--input', input, '--data-dir', path.join(dir, 'data'), '--no-open'], {
      cwd: dir,
      env: { ...process.env, ASK_ME_LOG: path.join(dir, 'ask-me.log') },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    children.push(cli);
    let stderr = '';
    cli.stderr!.on('data', (chunk) => { stderr += chunk; });
    const url = await until('表单启动', () => stderr.match(/ready at (http\S+)/)?.[1]);

    const profile = path.join(dir, 'chrome');
    children.push(spawn(CHROME, ['--headless=new', '--disable-gpu', '--use-mock-keychain', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1400,1000', url], { stdio: 'ignore' }));
    const portFile = path.join(profile, 'DevToolsActivePort');
    const port = await until('Chrome 启动', async () => existsSync(portFile) && (await fs.readFile(portFile, 'utf8')).split('\n')[0]);
    const page = await until('页面', async () => {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json() as { type: string; webSocketDebuggerUrl: string }[];
      return targets.find((target) => target.type === 'page');
    });
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    const pending = new Map<number, (value: unknown) => void>();
    socket.onmessage = (message) => {
      const reply = JSON.parse(String(message.data));
      pending.get(reply.id)?.(reply.result?.result?.value);
    };
    const evaluate = (expression: string) => new Promise<unknown>((resolve) => {
      const id = pending.size + 1;
      pending.set(id, resolve);
      socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
    });

    const expectImages = async (where: string, scope: string, expected: string[]) => {
      const want = JSON.stringify(expected.map((image) => [image, true]));
      let got = '';
      await until(where, async () => {
        got = String(await evaluate(`JSON.stringify([...(${scope})?.querySelectorAll('img') ?? []].map((i) => [new URL(i.src, location.href).searchParams.get('path'), i.naturalWidth > 0]))`));
        return got === want;
      }).catch(() => assert.equal(got, want, `${where}的图片没有全部加载`));
    };
    const click = (what: string, element: string) => until(what, () => evaluate(`(() => { const e = ${element}; e?.click(); return Boolean(e); })()`));

    await expectImages('正文', "document.querySelector('.context-body')", [...images, images[1]]);
    await click('放大按钮', "document.querySelector('.context-expand')");
    await expectImages('放大弹层', "document.querySelector('.preview-overlay')", [...images, images[1]]);
    await click('表格预览按钮', "[...document.querySelectorAll('.preview-overlay .table-frame .preview-hint')].at(-1)");
    await expectImages('表格预览弹层', "[...document.querySelectorAll('.preview-overlay')][1]", [images[1]]);
    socket.close();
  } finally {
    await Promise.all(children.map((child) => new Promise((resolve) => {
      if (child.exitCode !== null) return resolve(null);
      child.once('exit', resolve);
      child.kill();
    })));
    await stopDetachedServer(path.join(dir, 'data'));
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
