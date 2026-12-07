# 提交确认表单的 diff 上限：超过 50 行不附原文，落盘文件 + 表单链接 + 行数摘要

提交 / 应用修改的 ask-me 确认表单，diff 原文代码块只贴 **≤50 行**的（用户 2026-12-07 拍板，
先例：diff 折叠功能确认表单嵌了 107 行 / 5KB 的 diff 全文，表单过重）：

- **超过 50 行**：不附原文。diff 全文落盘到项目 `.scratch/` 下（如
  `.scratch/commit-<简述>.diff`），表单正文写 Markdown 文件链接（点开页内弹层预览，
  `.diff` 按纯文本直出全文）加行数摘要：改动文件数、+N/−M 行。`git diff --cached --stat`
  取摘要数字，不手估。
- **≤50 行**：照旧贴原文代码块（rtk 压缩环境下先重定向到 `/tmp` 再 Read 全文后贴，
  见 `rtk-compression-swallows-verification.md` 第 3 条；被压缩的 diff 不得贴）。
- 全局 `~/.claude/CLAUDE.md`「提交、合并和高影响操作」段同日已写入同一限制；
  本文件是项目侧的执行细则。
- 落盘的 diff 文件随对应提交结束即可删；commit 后表单文件按 ask-me 常规清理。
