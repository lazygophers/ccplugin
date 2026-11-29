// deps 模块测试：包管理器探测顺序 pnpm > yarn > npm、缺包检测与安装命令提示。
// 全程不真跑包管理器，用 PATH 假程序与夹具目录验证。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { detectPackageManager, installCommand, missingVendors } from './deps.mjs';
import { makeTempRoot } from './test-helpers.mjs';
export async function test(): Promise<void> {
    const temporaryRoot = await makeTempRoot('deps');
    try {
        // PATH 假程序：只有名字、不需要可执行——探测只看 PATH 里有没有。
        const binDir = (name: string) => {
            const dir = path.join(temporaryRoot, `bin-${name}`);
            return dir;
        };
        for (const name of ['pnpm', 'yarn']) {
            await fs.mkdir(binDir(name), { recursive: true });
            await fs.writeFile(path.join(binDir(name), name), '#!/bin/sh\n', { mode: 0o755 });
        }
        // 三家都不在 → 兜底 npm。
        assert.equal(detectPackageManager('/usr/bin:/bin'), 'npm');
        // 只有 yarn → yarn。
        assert.equal(detectPackageManager(`${binDir('yarn')}:/usr/bin:/bin`), 'yarn');
        // yarn 在前、pnpm 在后 → 优先级 pnpm 赢，不是按 PATH 顺序。
        assert.equal(detectPackageManager(`${binDir('yarn')}:${binDir('pnpm')}:/usr/bin:/bin`), 'pnpm');
        // 安装命令按探测结果走，且含「<pm> install」。
        assert.match(installCommand('npm'), /npm install/);
        assert.match(installCommand('pnpm'), /pnpm install/);
        assert.match(installCommand('yarn'), /yarn install/);
        // 缺包检测：夹具目录为空 → 四个全缺。
        const emptyLib = path.join(temporaryRoot, 'empty-node_modules');
        await fs.mkdir(emptyLib, { recursive: true });
        process.env.ASK_ME_VENDOR_LIB_DIR = emptyLib;
        try {
            assert.equal(missingVendors().length, 4, '空夹具目录下四个渲染包全缺');
        } finally {
            delete process.env.ASK_ME_VENDOR_LIB_DIR;
        }
        assert.equal(missingVendors().length, 0, '装好的 skill 不应报缺包');
        // CLI 侧：create（起服务）遇到缺包要在 stderr 提示安装命令，命令本身照常完成。
        const cliScript = fileURLToPath(new URL('./ask-me.mjs', import.meta.url));
        const dataDir = path.join(temporaryRoot, 'data');
        const inputFile = path.join(temporaryRoot, 'questions.json');
        await fs.writeFile(inputFile, JSON.stringify({
            title: 'deps 测试',
            questions: [{ id: 'q1', type: 'text', text: '随便', required: false }],
        }));
        const result = await new Promise<{ status: number | null; stderr: string }>((resolve, reject) => {
            const child = spawn(process.execPath, [cliScript, 'ask', '--input', path.join(temporaryRoot, 'missing.json'), '--data-dir', dataDir, '--no-open'], {
                env: {
                    ...process.env,
                    ASK_ME_VENDOR_LIB_DIR: emptyLib,
                    PATH: `${binDir('pnpm')}:/usr/bin:/bin`,
                },
                stdio: ['ignore', 'pipe', 'pipe'],
            });
            let stderr = '';
            child.stderr.on('data', (chunk) => { stderr += chunk; });
            child.on('error', reject);
            child.on('close', (status) => resolve({ status, stderr }));
        });
        assert.equal(result.status, 1, '不存在的输入文件应报错');
        assert.match(result.stderr, /依赖未安装/);
        assert.match(result.stderr, /pnpm install/, 'PATH 里有 pnpm 时提示 pnpm install');
        const { stopDetachedServer } = await import('./test-helpers.mjs');
        await stopDetachedServer(dataDir);
    } finally {
        await fs.rm(temporaryRoot, { recursive: true, force: true });
    }
}
