# 共享检出上多会话并行：提交用 pathspec 限定本次文件，status 全量落盘再判读

另一会话在同一检出、同一分支上改同一插件（现状：master 上多会话并行改 `skills/tools/show-me/**`）时：

- **提交**：`git commit -- <本次任务的文件列表>`（pathspec 版）。暂存区是多会话共享的，
  别会话的 staged 内容随时混入；先例：hex 色值提交 e2e616e 用 pathspec 限定 5 文件，
  避开了另一会话 staged 的 show-me 改造半成品（含不应上公开仓的测试样例）。
  本条是项目级例外，优先于全局规则「暂存完直接 `git commit` 不用 pathspec 版」。
- **判读 status**：`git status --porcelain` 全量输出落盘或整段读取后再判读，
  截断查看（`| head`）会把别会话的文件行切掉，误判自己的改动消失或残留。
  判断「本次改动在不在」时按文件名 grep 全量输出，不按行数或截断印象。
