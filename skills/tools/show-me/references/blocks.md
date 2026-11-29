# 内容块清单

风格无关；各风格下的样子见 `references/styles/<风格>.md`，只读所选风格那一份。

页面结构：① 页头 ② 结论区 ③ 指标卡 ④ 左侧目录 + 单栏正文面板 ⑤ 需要你做的事 ⑥ 出处 ⑦ 页脚 ⑧ 显性水印（默认关闭）。必有：页头、结论区、正文面板（≥1）、出处、页脚。

| 块 | 用途 | 必填字段 |
|---|---|---|
| 页头 | 标题与元信息（作者、生成时间、版本、类型、状态、上一版链接）；作者名全页只出现一次，在页头作者处（paper：页头「作者」栏；sketch：标题区「作者 · 日期」；terminal：页头元信息行） | `title`（可选 `subtitle`、`meta`，配置 `logo` / `author`） |
| 结论区 | 一句话结论 + 至多 3 条要点 | `summary.point`、`summary.text`、`summary.points` |
| 指标卡 | 2–4 个关键数字 | `kpis[]`：`label`、`value`、`note` |
| 目录 | 宽屏左栏固定、窄屏顶部可展开，按面板标题生成 | 自动（取带标题的 `heading` 与 `conclusion`） |
| 正文面板 | 每个面板回答一个子问题 | `heading`：`text` |
| 段落 | 正文 | `paragraph`：`text` |
| 列表 | 要点、风险与限制 | `list`：`items` |
| 流程图 | 纯顺序步骤或数据流 | `flow`：`caption`、`nodes` |
| 有向图 | 分叉与合并：git 分支、调用树、架构依赖 | `graph`：`caption`、`nodes`、`edges` |
| 对比表 | 方案对比 | `table`：`caption`、`columns`、`rows`，必带 `point`（结论 ≤30 字），可选 `note`（表后解读）；表前一句 `paragraph` 引导（≤40 字） |
| 术语表 / 配置表 | 键值、配置项、术语 | `kv`：`caption`、`columns`、`rows`，必带 `point`，可选 `note` |
| 统计图 | 数值对比 | `chart`：`caption`、`unit`、`series`、`data`，必带 `point` |
| 代码块 | 关键实现 | `code`：`caption`、`lang`、`filename`、`code` |
| 并排代码 | 多文件 / 前后对照 | `codes`：`caption`、`panes` |
| 编号步骤 | 操作步骤、需要你做的事、时间线 | `steps`：`items`（每项 `title` + `detail`） |
| 叠放图 | 优先级 / 层次 | `stack`：`caption`、`layers` |
| 整页线框 | 页面结构示意 | `wireframe`：`caption`、`regions` |
| 图片 | 截图、示意图 | `image`：`caption`、`src` |
| 旁注 | 块要点：读者该得出的结论（表 / 图必带，缺时 CLI 警告） | 各块 `point` |
| 需要你做的事 | 待确认、待决定、操作步骤 | 末节 `heading` + `steps` |
| 与上一版的变更 | 版本差异（v≥2 显示） | `changes` |
| 结论 | 文末一句话 | `conclusion` |
| 出处 | 编号参考 | `references`：`text`、`source` |
| 页脚 | 左：show-me v<版本> · github.com/lazygophers/ccplugin（锁定）；右：文档 v<N> · 生成时间；不含作者名 | CLI 填写 |
| 显性水印 | 版权标识（默认关闭） | 配置 `watermark.visible.enabled` |

其余按需块的对应：时间线用 `steps`（`title` 写日期）；附录用 `heading`（`level: 1` 分部标题）+ 任意块；风险与限制用 `list`。
