# darwin 盲评：要对照执行记录的检查项交程序核对，评委判定不作数

darwin pair 生成的盲评目录只含产物，不含执行记录（transcript）。「引用能在执行记录中找到」这类检查项评委核对不了，会判不通过或无法核对（实例：show-me 第 2 轮 j1、j2 据此投旧版，程序核对后改判 keep，见 `.scratch/阅读页-skill/darwin/W/checks/corrections.md`）。

固定动作：派评委前把这类检查项标为程序核对项；派只读核对 agent 对照 `W/runs/<版本>/<题>/transcript.md` 逐条查，结果写 `W/checks/`；tally 前用核对结果覆盖评委对该项的判定，覆盖记进 `corrections.md`。
