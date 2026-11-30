---
name: show-me
version: 0.1.0
argument-hint: "[config [list | show | get <key> | set <key> <value> | unset <key>] [--project]]"
description: 把给人读的产物排成一页离线 HTML 阅读页，原理讲解、画图讲解也用它：用户要求讲清楚、画出来、用图讲某样东西怎么工作时（架构图、依赖图、调用链、原理图解，"讲讲原理", "画个图"），以及调研报告、技术方案、对比选型、评审与审计结论、进度报告、复盘、规格说明（research report, proposal, comparison, review, status report, retrospective, spec, "write it up", "给我一份报告"）。凡是要交给人阅读的成品都用它，用户没点名也用。模型只写内容 JSON，预编译渲染器负责排版、配色、图表、页脚与水印，每页取三种风格（科研风 paper / 手绘风 sketch / 程序员风 terminal）之一，页面只打包这一种。不用于：闲聊、一两句能答完的问题、原样转述命令输出、commit message / 邮件 / Slack 消息等指定格式成品、派给 agent 的内部回报。
---

# show-me

内容与样式分离：模型写一份只有内容的 JSON，`show-me render` 把它注入预编译渲染器模板，写出单文件 HTML（离线可开、≤1.5MB）。不在现场构建前端项目，不手写 HTML/CSS。

使用中遇到问题，请[提交 issue](https://github.com/lazygophers/ccplugin/issues)。

## 第 0 节：参数

- `$ARGUMENTS` 以 `config` 开头：只处理配置，不生成页面。把参数原样传给 CLI：

  ```bash
  sh <本 SKILL.md 所在目录>/scripts/show-me.sh show-me.mjs $ARGUMENTS
  ```

  然后用一两句话告诉用户结果：`show`（或只有 `config`）列出每个键的值与来源层（default 内置默认 / system 系统级 / project 项目级）；`list` 每个配置项一行 = 生效值 + 来源（项目/全局/默认）+ 全部可选值（从 schema 生成）；`get` 报值与来源；`set` / `unset` 报写入的层与文件路径。退出码 2 时原样转述 stderr 里的键名与期望类型。
- 无参数：走下面的主流程出页。

## 主流程

1. **判断是否出页**。产物要交给人读，且属于下表任一类型，就出页；否则直接在对话里回答。

   | type | 产物 |
   |---|---|
   | `research` | 调研报告 |
   | `plan` | 方案、计划 |
   | `compare` | 对比、选型 |
   | `review` | 评审、审计 |
   | `explain` | 原理讲解 |
   | `report` | 进度报告、复盘 |
   | `spec` | 规格说明 |

2. **确定风格**：用户点名的风格写进内容 JSON 的 `style`；未点名时运行 `sh <本 SKILL.md 所在目录>/scripts/show-me.sh show-me.mjs config get byType.<type>`，`value` 非 null 即是，否则 `config get style` 的 `value`（未配置为 `sketch` 手绘风）。之后只读 [references/styles/<风格>.md](references/styles/)，另两份风格指南不读；确定受众后，同时只读 [references/audiences.md](references/audiences.md) 中所选受众的那一节，其余 13 节不读。
3. **写内容 JSON**，写到项目 `.scratch/<feature>/content.json`。确定受众：用户当轮明确指定了读者（如「给后端工程师看」）→ `audience` 取对应值；没有 → `general`；不从说话方式猜测。必填：`topic`（安全文件名，决定输出文件名）、`type`、`title`、`summary`（`point` 一句话结论 + `text` 摘要 + 至多 3 条 `points`）、`blocks`（≥1）、`references`（出处，可为空数组）。块类型与字段见 [references/content-schema.md](references/content-schema.md)。
4. **渲染**：

   ```bash
   sh <本 SKILL.md 所在目录>/scripts/show-me.sh show-me.mjs render .scratch/<feature>/content.json
   ```

   stdout 一行 JSON：`{"path": "<绝对路径>", "style": "sketch", "version": 1}`。退出码 0 成功，2 为输入或配置错误（stderr 列出文件、键名、期望类型），1 为内部错误。
5. **回复用户**：一句结论 + 产物文件的绝对路径链接（取 stdout 的 `path`）。不在回复里复述页面内容。

同一 topic 再次渲染时自动写成下一版（`<topic>-v2.html`…），旧版保留；v≥2 时页头链接上一版。内容里写 `changes`（字符串数组）会在正文前显示「与上一版的变更」。

## 写内容的规则

- `topic` 使用所属 feature 目录名，即 `.scratch/<feature>/` 的 `<feature>`，与 spec / ticket 的归属单位一致，使调研 Markdown 和渲染 HTML 落在同一 `reports/`。也可在渲染时用 `--out` 显式指定该 feature 的 `reports/` 内的输出文件。
- 图多字少：优先用图、表、流程块承载信息，文字做引导和解读；这是原则而非硬指标，无字数或结构上限。
- 先写结论：`summary.point` 是一句话结论；`points` 至多 3 条，写读者最需要知道的事，有待拍板项时必须含它。
- 每节第一句写本节结论：每个 `heading` 后第一块是一句 `paragraph`，写本节得出的结论，不写方法、体例或「本节介绍…」；这一句兼作与上一节的过渡。
- 按读者的问题排节。要读者拍板的文档（方案、评审、选型），第一节写「需要你决定的事」（`steps` 或 `list`，每项写事实、影响与推荐方案，并注明「决定经 ask-me 提出」，不列「请选择」式选项）；之后依次是推荐方案、依据、代价与风险；规则原文、脚本、完整数据放附录（末尾的 `heading` 写 `appendix: true`，默认折叠）。读者照做、不用拍板的操作步骤放末节，标题写「需要你做的事」。
- 每件事只写一处：同一事项不在两节重复，别处用名称指过去；`conclusion` 写下一步行动，不复述 `summary.point`。
- 一个 `heading` 开一个面板，每个面板回答一个子问题；面板内的图、表、代码各带 `caption`。
- 表 / 图（`table` / `kv` / `chart` / `flow` / `graph` / `diff` / `mermaid`）的 `point` 写读者看完该得出的结论，不复述 `caption`；每节只给最关键的一块写 `point`，最多 1 个，页面只给它和页头结论加强调。`table` / `kv` 需要跨行比较时加 `note` 写表后解读。本节有表 / 图却没有 `point` 时 CLI 在 stderr 警告。
- `steps` / `flow` / `stack` / `wireframe` 的子项写 `detail`，不是 `list` 的 `text`；`conclusion` 不写「一句话：」前缀。
- 数据用结构化块（`table` / `kv` / `chart` / `flow` / `graph` / `steps`），不要把表格写进段落。
- 图表优先：数据对比、多项并列信息用 `table`；流程用 `flow` 或 `steps`；时间相关内容（事件序列、里程碑、历史沿革）用时间线形式——`table`（时间列＋事件列）、`steps`（`title` 写日期）或 `mermaid`（sequence / gantt）。连续段落罗列多项信息是反例。反例：一段文字里依次介绍三个方案的优缺点；正例：三行 `table`，一方案一行。
- 文字友好：不写套话与机械过渡（「值得注意的是」「综上所述」「总而言之」「首先/其次/最后」）；不写空洞大词（赋能、闭环、抓手、底层逻辑）；句子短，每句一个意思；给非技术读者的节不用术语缩写（写「持续集成」不写 CI）。反例：「综上所述，得益于底层逻辑的赋能，本方案形成了完整闭环。」正例：「方案把重试次数从 3 降到 1，失败率降了一半。」
- 时间粒度：凡写时间相关内容必须显式给出时间粒度（年月或日期）。反例：「最近优化了构建速度」；正例：「2026-11 把构建从 9 分钟降到 3 分钟」。
- 不承载拍板：show-me 产物不写需要用户拍板的内容——问题、选项、表单类「请选择 / 请确认」一律不进 HTML；遇需用户决定的事项，只写事实、影响与推荐方案，并注明「决定经 ask-me 提出」。反例：报告里列「选项 A / 选项 B / 选项 C，请选择」；正例：「推荐方案 B，理由…；决定经 ask-me 提出」。
- 画关系图：有分叉或合并（git 分支、调用树、架构依赖）用 `graph`，纯顺序步骤用 `flow`；复杂图（时序、状态、ER、甘特）用 `mermaid`。
- 事实性结论在 `references` 给出处，一条 `source` 只写一种：URL、`file::symbol`（代码不只写文件）或命令原文，且只列本轮实际读过的；凭记忆的知识不列为出处，确需提及时在该条 `text` 末尾标「未核对」。来源列表渲染在附录折叠节（`details[data-appendix]`，加载时折叠、点标题展开）内，页面无附录节时在页脚。
- `source` 链接约定：尽可能用 http(s) URL，渲染成 `text` 文字链接（不显示裸 URL）；必须用本地路径时不用绝对路径，写相对产物 HTML 位置的路径，且只有该条数据带 `link` 字段（生成侧核实目标存在）才渲染成链接，否则显示为纯文本。
- 图片只用本地文件路径（相对内容 JSON 所在目录）或 `data:` URI；远程 URL 会被拒绝，页面必须离线。
- 不写样式、颜色、字号；不写页脚、水印、署名、生成时间，这些由 CLI 按配置填写。

## 派单附最小上下文

把内容 JSON 或整份报告派给别的 agent 写时，任务书直接附本 SKILL.md、所选 [references/styles/<风格>.md](references/styles/) 与 [references/audiences.md](references/audiences.md) 所选受众那一节的绝对路径，被派方按路径直读；禁止让被派方全目录检索这些文件。

## 风格选择

`paper` 科研风 / `sketch` 手绘风 / `terminal` 程序员风。决定顺序：`--style` > 内容 `style` > 配置 `byType[type]` > 配置 `style` > `terminal`（默认程序员风）。每页只打包一种，换风格用 `--style` 重渲染。

## 命令

| 命令 | 作用 |
|---|---|
| `render <content.json> [--out <file>] [--no-open] [--style paper\|sketch\|terminal]` | 渲染；`--out` 指定输出文件（版本号按该目录计算），`--no-open` 不打开浏览器 |
| `decode <file \| ->` | 从 HTML、粘贴文本（`-` 读 stdin）或 PNG 读出隐水印载荷 |
| `config [show]` | 打印合并后的配置、每个键的来源（default / system / project）与两份配置文件路径、是否存在 |
| `config list` | 每个配置项一行 = 生效值 + 来源（项目/全局/默认）+ 全部可选值（从 schema 生成）；不接受 `--project` |
| `config get <key>` | 读取单个键（点路径，如 `watermark.visible.text`），输出值与来源 |
| `config set <key> <value> [--project]` | 写入系统级（默认）或项目级配置；值按键类型解析，校验不通过不写 |
| `config unset <key> [--project]` | 删除该层的该键，空对象一并清理 |

## 常见错误与处理

| 现象 | 原因 | 处理 |
|---|---|---|
| `<file>: <键>: 未知键（可用：…）` | 配置或内容 JSON 键名拼错 | 按提示的可用键改名 |
| `<file>: <键>: 期望 <类型>，实际 <类型>` | 值类型不符 | 改成期望类型；要沿用下一层配置时写 `null` |
| `topic: 期望安全文件名` | topic 含 `/`、空格或以符号开头 | 改成字母、数字、`. _ -` 组成的短名 |
| `blocks[i].<字段>: <块> 块缺少必填字段` | 块缺字段 | 按 content-schema 补齐 |
| `blocks[i].items[j].detail: steps 子项缺 detail（不是 text）` | 子项写成了 `text` | 改名为 `detail` |
| stderr `警告: blocks[i].point: … 块缺 point` | 本节有表 / 图却没有 `point`（页面照常生成） | 给本节最关键的一块补 `point` 后重渲染 |
| `logo: 路径必须在项目根内` / `outDir: 不得指向项目根之外` | 项目级配置越界 | 改成项目根内的相对路径 |
| `页面须离线` | 图片 src 是远程 URL | 先下载到本地，再写相对路径 |
| `产物 N 字节，超过上限` | 内联图片过大 | 压缩或移除图片 |
| 浏览器没有打开 | 默认不自动打开（配置 `open: true` 可打开），`--no-open` 也可显式禁止 | 直接给用户文件链接 |

## 参考

- 内容 JSON schema 与示例：见 [references/content-schema.md](references/content-schema.md)
- 受众写作规则（`audience` 14 类读者，只读所选那一节）：见 [references/audiences.md](references/audiences.md)
- 内容块清单（块 → 用途 → 必填字段）：见 [references/blocks.md](references/blocks.md)
- 配置（两层、配置项、合并与校验）：见 [references/config.md](references/config.md)
- 水印与 decode：见 [references/watermark.md](references/watermark.md)

维护：重建渲染器：见 [references/maintenance.md](references/maintenance.md)
