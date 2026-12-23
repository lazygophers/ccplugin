# ccplugin

Claude Code 插件市场：正式插件在 `plugins/tools/`，清单是 `.claude-plugin/marketplace.json`；独立 skill 在 `skills/`。

- 改完把本次任务的文件 `git add` 到暂存区，然后跑 `make check`，退出码 0 才算完成。git 不会自动执行它。
- 多个会话共用这份工作区和暂存区：提交用 `git commit -- <本次任务的文件>`，不带上别人暂存的内容。
- `skills/tools/ask-me` 和 `skills/tools/show-me` 只改 `.mts` / `.ts` / `.tsx`；`.mjs`、`assets/app/*.js`、`assets/renderer-*.html` 是构建产物，不入库。
- Claude Code 加载的是 `~/.agents/skills/<name>/` 里的独立副本。改完 skill 跑 `node scripts/sync-skills-copy.mjs <name>`；`npx skills update` 会用 GitHub 上的版本覆盖副本，先 push 再跑。
- 改 command / skill / agent 文件后，用 `sh scripts/ask-bare.sh <文件> "<问题>"` 确认它能被正确理解。

## Agent skills

- Issue tracker：规划类任务单是 `.scratch/<feature>/` 下的 markdown，GitHub Issues 只收外部反馈。见 `docs/agents/issue-tracker.md`
- Triage labels：见 `docs/agents/triage-labels.md`
- Domain docs：single-context，见 `docs/agents/domain.md`
