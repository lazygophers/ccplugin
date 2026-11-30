# 并行 agent 不共享可变目录：只读约束或改串行，二选一

派并行 agent 前先列每个 thunk 要写的路径；两个 thunk 写同一目录（更不用说
同一文件，先例：两个 agent 都要改 skills/tools/show-me/SKILL.md）就不是并行。
派单前还要查该文件是否已被在跑的 agent 占用（查已知未回报派单的写路径清单）：
被占用就排队，不开新单。冲突解法：要么给验证类一方加只读约束（见
agents/verify-phase-read-only.md），要么按目录互斥改串行。

改串行时按序排队：下一棒等上一棒回报并经主对话验收（重跑判据命令）后才派，
不预派并发；排队项记 checkpoint（见 agents/relay-dispatch-diminishing-returns.md
的多棒交接要求）。
