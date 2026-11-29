// vendor module 的测试：包文件来自 node_modules 安装位置，路径映射与实际存在性。
// 不联网：断言的是装好的包文件本身。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

import { vendorFile, VENDOR } from './vendor.mjs';
import { makeTempRoot } from './test-helpers.mjs';

export async function test() {
  // 真实安装位置：四个包都在 dependencies 里，对应浏览器构建文件必须存在。
  for (const name of Object.keys(VENDOR) as (keyof typeof VENDOR)[]) {
    const file = vendorFile(name);
    await fs.access(file);
    const body = await fs.readFile(file, 'utf8');
    assert.ok(body.length > 1000, `${name} 的包文件应有实际内容`);
  }

  // 夹具目录：路径映射按 VENDOR 表拼，不依赖安装布局。
  const temporaryRoot = await makeTempRoot('vendor');
  try {
    const libDir = path.join(temporaryRoot, 'node_modules');
    await fs.mkdir(path.join(libDir, 'marked'), { recursive: true });
    await fs.writeFile(path.join(libDir, 'marked', 'marked.min.js'), 'fixture-body');
    process.env.ASK_ME_VENDOR_LIB_DIR = libDir;
    try {
      const file = vendorFile('marked');
      assert.equal(file, path.join(libDir, VENDOR.marked), '夹具目录下应按映射拼出路径');
      assert.equal(await fs.readFile(file, 'utf8'), 'fixture-body');
    } finally {
      delete process.env.ASK_ME_VENDOR_LIB_DIR;
    }
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
}
