# 并行 agent 不共享可变目录：只读约束或改串行，二选一

派并行 agent 前先列每个 thunk 要写的路径；两个 thunk 写同一目录就不是并行，
要么给验证类一方加只读约束（见 agents/verify-phase-read-only.md），要么按目
录互斥改串行。

改串行时按序排队：下一棒等上一棒回报并经主对话验收（重跑判据命令）后才派，
不预派并发；排队项记 checkpoint（见 agents/relay-dispatch-diminishing-returns.md
的多棒交接要求）。
