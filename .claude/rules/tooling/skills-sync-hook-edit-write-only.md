# 同步副本的 hook 只认 Edit/Write：agent 走 Bash 改 skills/** 或 build 产物不触发，收尾手动 rsync 并 diff 核对

`.claude/settings.json` 的 PostToolUse 只匹配 `Write|Edit`，`sync-skills-copy.mjs`
读的是 `tool_input.file_path`。以下写法都不会触发，`~/.agents/skills/<name>/`
副本不更新：

- agent 用 Bash 写文件（`sed -i`、heredoc、`python3` 的 `open()`）
- `npm run build` / tsc 生成的 `.mjs`
- 子会话里没有 Edit/Write 工具的 agent

固定动作：改过 `skills/**` 的任务收尾，不信 hook，直接跑
`rsync`（命令见项目 CLAUDE.md）再 `diff -rq skills/<类>/<name> ~/.agents/skills/<name>`。
diff 的 `EXIT=1` 属预期；差异全部为「Only in <仓库侧>」的 gitignored 产物
（`.mjs` 编译产物、`node_modules`、`.ask-me`）才算同步完，出现内容差异即未同步。
派 agent 改 skill 时把这条写进派单。

派单前核对该 agent 有没有可用的 Bash 工具：定义上「All tools」不保证
（先例：caveman:cavecrew-builder 改完 README 无 Bash 可用，rsync / diff /
git add 全跑不了）。没有 Bash 的 builder agent 只负责改文件，任务书写明
同步、diff 核对、暂存三步回落主对话补跑；要 agent 一条龙就派带 Bash 的。

## `npx skills update <name>` 会用 GitHub 版本覆盖副本，并删掉 gitignored 编译产物

push 前跑 update 拉到的是旧远端版本，会覆盖刚 rsync 的副本；副本里的 `.mjs` 编译产物也被清掉。
固定顺序：先 push，再 update，最后 `diff -rq` 核对。副本里的 skill 入口脚本（先例：
show-me.sh）首跑自动重建产物（已实测 EXIT=0），以首跑 EXIT 为准，不手工补产物。
