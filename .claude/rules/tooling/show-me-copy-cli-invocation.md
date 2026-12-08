# 调副本 show-me：入口是 `show-me.sh <脚本名> <子命令> ...`，脚本名 `show-me.mjs` 不能省

副本在 `~/.agents/skills/show-me/scripts/show-me.sh`，第一个参数是要跑的脚本名，不是子命令。漏掉 `show-me.mjs` 时，sh 把 `render` 当脚本名，报错且不渲染。固定写法：

```sh
bash ~/.agents/skills/show-me/scripts/show-me.sh show-me.mjs render <md绝对路径> --out <html绝对路径> > /tmp/<名>.log 2>&1; echo EXIT=$?
```

给 agent 的任务书里写渲染命令时整行抄这个形态（`--out` 要求见 show-me-render-out.md）；验收看 EXIT 和 stdout JSON 的 `path`。
