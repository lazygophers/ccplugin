# 给 agent 的任务书里串行锁用单条命令，进度文件要求逐项追加并验收时核对

两条，先例均来自 show-me 改造会话：

1. **不要在给 agent 的任务书里写 `until mkdir <lock>; do sleep N; done` 这类循环锁**：Bash 权限拒绝该形态（`Permission denied for Bash: ... until mkdir ...`），agent 拿不到锁，只能退回直接跑。需要互斥构建时，主对话按「同一时刻只派一个写 skill 目录的 agent」串行排队（见 parallel-agent-shared-dir-race.md），任务书不写锁命令；确需锁时用单次 `mkdir <lock> || echo BUSY`，BUSY 就停下回报，不写等待循环。
2. **agent 漏写进度文件**：任务书里写「每完成一项立即追加到 <路径>」仍有 agent 只在回报里交代。验收固定加一步：回报前后 `ls -l` 进度文件并 `wc -l`，文件缺失或为空按「做了没验证」处理；任务书把进度文件路径放在任务书靠前位置，并写「上一个 agent 漏写过，本单必须写」。
