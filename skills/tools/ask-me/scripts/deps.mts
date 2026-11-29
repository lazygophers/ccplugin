// 依赖检查与包管理器探测：页面渲染组件装在 skill 自带 node_modules 里，缺了
// 就给用户一条能直接照抄的安装命令。包管理器按 pnpm > yarn > npm 优先级探测。
import path from 'node:path';
import process from 'node:process';
import { accessSync, constants, existsSync } from 'node:fs';
import { vendorFile, VENDOR, type VendorName } from './vendor.mjs';

const PACKAGE_MANAGERS = ['pnpm', 'yarn', 'npm'] as const;
export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

// 按 pnpm > yarn > npm 的固定顺序扫 PATH，同名包管理器装在后面目录也让位给优先级高的。
export function detectPackageManager(searchPath: string = process.env.PATH ?? ''): PackageManager {
  const dirs = searchPath.split(path.delimiter);
  const available = (name: PackageManager) => dirs.some((dir) => {
    try { accessSync(path.join(dir || '.', name), constants.X_OK); return true; } catch { return false; }
  });
  return PACKAGE_MANAGERS.find(available) ?? 'npm';
}

// ASK_ME_VENDOR_LIB_DIR 可把包目录指到夹具（测试用），默认读 skill 自带 node_modules。
export function missingVendors(libDir?: string): VendorName[] {
  return (Object.keys(VENDOR) as VendorName[]).filter((name) => !existsSync(vendorFile(name, libDir)));
}

// 三家的 install 都认「<pm> install + 目录旗标」，提示文案里保证含「<pm> install」。
export function installCommand(pm: PackageManager = detectPackageManager()): string {
  const dirFlag = pm === 'pnpm' ? '--dir' : pm === 'yarn' ? '--cwd' : '--prefix';
  return `${pm} install ${dirFlag} <ASK_ME_SKILL_DIR>`;
}
