import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export type VendorName = 'mermaid' | 'marked' | 'purify' | 'highlight';

export const VENDOR: Record<VendorName, string> = {
  mermaid: 'mermaid/dist/mermaid.min.js',
  marked: 'marked/marked.min.js',
  purify: 'dompurify/dist/purify.min.js',
  highlight: '@highlightjs/cdn-assets/highlight.min.js',
};

// 测试用 ASK_ME_VENDOR_LIB_DIR 把包目录指到夹具；默认读 skill 自带的 node_modules。
export function vendorFile(name: VendorName, libDir = process.env.ASK_ME_VENDOR_LIB_DIR || fileURLToPath(new URL('../node_modules/', import.meta.url))): string {
  return path.join(libDir, VENDOR[name]);
}

