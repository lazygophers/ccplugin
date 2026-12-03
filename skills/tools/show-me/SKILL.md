---
name: show-me
version: 0.1.0
argument-hint: "[config [list | show | get <key> | set <key> <value> | unset <key>] [--project]]"
description: 将交给人阅读的成品自动排成离线单页 HTML，适用于原理图解、架构图、调研、方案、选型、评审、审计、进度、复盘和规格。模型写内容 JSON，渲染器排版并绘图。闲聊、简答、原始命令输出、指定格式成品和内部回报除外。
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

2. **理解意图并检查材料**：先确定读者、用途、要回答的问题和范围；读者未明确时用 `general`，不凭口吻猜测。意图清楚就先使用用户给定的材料，按问题检查关键事实、依据、边界和例外是否足够。只有歧义会影响结果时才澄清；能查证的缺口按授权范围补证，不能补证的标明缺失及其影响，禁止捏造。
   - 用户已有完整报告、要求直接渲染时，保留原文的事实、结构、限定与出处，不擅自改写或补入新结论；下列写作规则与保留原文冲突时以原文为准，必填摘要忠实摘取原文。发现影响理解的缺口，交付时说明。若用户授权编排草稿或材料，可按读者问题组织、精简和补证，区分事实、推断和未证实内容。
3. **确定风格**：用户点名的风格写进内容 JSON 的 `style`；未点名时运行 `sh <本 SKILL.md 所在目录>/scripts/show-me.sh show-me.mjs config get byType.<type>`，`value` 非 null 即是，否则 `config get style` 的 `value`（未配置为 `terminal` 程序员风）。之后只读 [references/styles/<风格>.md](references/styles/)，另两份风格指南不读；确定受众后，同时只读 [references/audiences.md](references/audiences.md) 中所选受众的那一节，其余 13 节不读。
4. **编排稿件并写内容 JSON**，写到项目 `.scratch/<feature>/content.json`。按照[写内容的规则](#写内容的规则)组织事实、选图和审读文案。确定受众：用户当轮明确指定了读者（如「给后端工程师看」）→ `audience` 取对应值；没有 → `general`；不从说话方式猜测。必填：`topic`（安全文件名，决定输出文件名）、`type`、`title`、`summary`（`point` 一句话结论 + `text` 摘要 + 至多 3 条 `points`；排查 / 复盘类加可选 `rootCause` 根因行）、`blocks`（≥1）、`references`（出处，可为空数组）。块类型与字段见 [references/content-schema.md](references/content-schema.md)。
5. **渲染前核对**：核心问题是否答全，关键证据和例外是否可见，图形是否合适，是否有可删的套话。材料已有但正文遗漏的内容补回；资料未给且无法补证的缺口，标明缺失及影响。完整报告仅作渲染时保持原文，影响理解的遗漏或资料缺口在交付时说明。
6. **渲染**：

   ```bash
   sh <本 SKILL.md 所在目录>/scripts/show-me.sh show-me.mjs render .scratch/<feature>/content.json
   ```

   stdout 一行 JSON：`{"path": "<绝对路径>", "style": "sketch", "version": 1}`。退出码 0 成功，2 为输入或配置错误（stderr 列出文件、键名、期望类型），1 为内部错误。
7. **回复用户**：一句结论 + 产物文件的绝对路径链接（取 stdout 的 `path`）；说明影响理解的关键缺口及其影响。不在回复里复述页面内容。
   - 下一步是 ask-me 拍板时：先确认渲染成功（退出码 0），再把报告链接交给表单读者——优先用已有有效 http(s) 链接；本地文件写相对工作区的路径，以 Markdown 链接形式放进本轮表单的整体 `background`，或与报告直接相关的题目的 `background`。链接只指向已渲染成功的产物。
   - 直接交付（不经 ask-me）时附产物链接；存在影响理解的关键缺口时一并说明。

同一 topic 再次渲染时自动写成下一版（`<topic>-v2.html`…），旧版保留；v≥2 时页头链接上一版。内容里写 `changes`（字符串数组）会在正文前显示「与上一版的变更」。

## 写内容的规则

- `topic` 使用所属 feature 目录名，即 `.scratch/<feature>/` 的 `<feature>`，与 spec / ticket 的归属单位一致，使调研 Markdown 和渲染 HTML 落在同一 `reports/`。也可在渲染时用 `--out` 显式指定该 feature 的 `reports/` 内的输出文件。
- 按事实选择图、表与文字：动笔前先用一句话确定读者在问什么，图、表、文字都只为回答它。图表有助于解释时才用；资料不足以支持图形时标明缺口，用文字或表格表达已有事实；少量计数或金额直接放正文 / 表格，只有比较或趋势本身回答核心问题才图表化；机制 / 故障问题优先一张真实系统、表、查询为节点的有向图，箭头写动作 / 条件 / 失败，节点或箭头标注已知与待证。减少引导性套话，不减少证据细节，无字数或结构上限。数值、代码位置、来源等证据必须保留在正文。反例：读者问「为什么副本没更新」，画一张统计各节点数量的柱状图；正例：读者问「为什么副本没更新」，画主库、仓外同步程序、副本表为节点（表和查询写真实名字）的有向图，箭头标「写入 / 复制」，同步程序到副本的箭头标「待证：未观测到写入」。
- 先总结后细节：页面开头（摘要之后的第一节）用一张最直白的图或表讲清「是什么 / 怎么走」，细节小节放在后面，读者需要时再往下看；不要每节都同样细，让读者从头读到尾。
- 先写结论：`summary.point` 是一句话结论；`points` 至多 3 条，写读者最需要知道的事，有待拍板项时必须含它。
- 每节第一块写本节结论：每个 `heading` 后第一块是 `paragraph`，先写本节得出的结论，不写方法、体例或「本节介绍…」；兼作与上一节的过渡。
- 段落信息量：`paragraph` 按事实需要决定句数，表达清楚即可；事实性判断附可核查细节（数据、代码位置 `file::symbol`、来源或时间粒度）。关键证据不允许只塞进表格，表格装不下的证据写进正文。反例：「结算在主数据库里完成了，问题出在同步。」正例：「结算在主数据库耗时 2.7 秒完成，问题出在之后的数据同步：写副本表的是仓外同步程序（HttpClient/4.5.13，Java 1.8），bcpay 各仓内没有写该表的代码（`repo/sync/DogWriter.java::sync`）。」
- 信息保全：内容 JSON 必须承载原材料的关键事实——数字、时间点、代码位置、程序 / 命令指纹（版本号、UA、命令原文）、来源、影响面、已试过的方法；禁止为版面简洁丢证据，篇幅由事实量决定，不设固定段数。反例：把「写 CK 的是仓外 Java 同步程序（HttpClient/4.5.13、Java 1.8）」压成「问题出在同步程序」；正例：程序身份、客户端版本、JDK 版本、代码位置全部保留在正文。
- 结论前置：排查 / 复盘类内容（`type` 为 `report` / `review`，或问题排查）尽量先给结论 / 根因（配 `summary.rootCause`），再列带数据的支撑证据；叙事时间线位置服从内容，通常靠后。位置是原则不是模板：结论靠前是给读者的承诺，不是规定的章节名或位置。
- 章节按材料组织：不设固定章节清单，不套固定模板；章节名、数量、顺序由这份材料自身的事实结构决定。选择节和块型时问「这份材料的事实需要什么」，不问「模板里有什么」。反例：材料只查清根因和证据，硬套「结论 / 影响 / 处理 / 附录」四段，「影响」一节没有事实就空写套话。正例：只有根因加两条证据时，就用两个面板写完；材料自带时间线、方案对比和待办时，各设一节，标题随内容命名。
- 按读者的问题排节。要读者拍板的文档（方案、评审、选型），拍板事项显眼且靠前（`steps` 或 `list`，每项写事实、影响与推荐方案，并注明「决定经 ask-me 提出」，不列「请选择」式选项），标题随内容命名；依据、代价与风险等节按材料逻辑展开，不设固定先后。附录（`heading` 写 `appendix: true`，默认折叠）只放正文引用的原始材料（规则原文、脚本、命令输出原文）；细节写进正文后段小节，不整体移入附录。节数多于 5 个时分两级：`level: 1` 分部标题配 `num: "1"`，其下小节写 `num: "1.1"`，目录按层级缩进。读者照做、不用拍板的操作步骤靠后（通常在末尾），标题随内容命名（如「需要你做的事」）。
- 每件事只写一处：同一事项不在两节重复，别处用名称指过去；`conclusion` 写下一步行动，不复述 `summary.point`。
- 一个 `heading` 开一个面板，每个面板回答一个子问题；面板内的图、表、代码各带 `caption`。
- 表 / 图（`table` / `kv` / `chart` / `flow` / `graph` / `diff` / `mermaid`）的 `point` 写读者看完该得出的结论，不复述 `caption`；每节只给最关键的一块写 `point`，最多 1 个，页面只给它和页头结论加强调。`table` / `kv` 需要跨行比较时加 `note` 写表后解读。本节有表 / 图却没有 `point` 时 CLI 在 stderr 警告。
- `steps` / `flow` / `stack` / `wireframe` 的子项写 `detail`，不是 `list` 的 `text`；`conclusion` 不写「一句话：」前缀。
- 数据用结构化块（`table` / `kv` / `chart` / `flow` / `graph` / `steps`），不要把表格写进段落。
- 图表对内容：每张图必须能回答「替掉了哪段文字」；只画材料中有依据的数据与机制，不画装饰性示意图。数值对比用 `chart`，时间经过首选 `mermaid` 时序图 / 甘特图，机制与数据流用 `flow`，用节点 `fail` 和 `edges` 标出已证实的失败点；分叉合并用 `graph`。反例：材料只说同步失败，凭空画数据库、队列和服务的架构图；正例：材料记录构建耗时从 9 分钟降到 3 分钟，用 `chart` 画 9 与 3 的对比。类型选择与可抄示例见 [references/blocks.md](references/blocks.md)。
- 文字友好：像给同事讲排查过程一样写；禁模板化排比与匀速句长，不写「首先 / 其次 / 总之」「值得注意的是」「需要指出的是」等套话和空洞大词。每句一个意思，按事实需要变化句长；结论给明确判断，不两头堵。给非技术读者的节不用术语缩写（写「持续集成」不写 CI）。反例：「首先定位问题，其次分析原因，最后总结经验。值得注意的是，可能是同步问题，也可能不是。」正例：「主库写入用了 2.7 秒。副本没有更新，写副本的仓外同步程序是下一步排查对象；现有证据尚不能确认它失败的原因。」
- 时间粒度：凡写时间相关内容必须显式给出时间粒度（年月或日期）。反例：「最近优化了构建速度」；正例：「2026-11 把构建从 9 分钟降到 3 分钟」。
- 不承载拍板：show-me 产物不写需要用户拍板的内容——问题、选项、表单类「请选择 / 请确认」一律不进 HTML；遇需用户决定的事项，只写事实、影响与推荐方案，并注明「决定经 ask-me 提出」。反例：报告里列「选项 A / 选项 B / 选项 C，请选择」；正例：「推荐方案 B，理由…；决定经 ask-me 提出」。
- Mermaid 方案：时序 / 流程 / 甘特类内容首选 `mermaid` 块：时间经过 / 排查经过优先用 `timeline` 块（阅读页排版组件），`mermaid` 留给 `sequenceDiagram` / `flowchart` / `gantt`（状态流转 / 机制用 `flowchart`，阶段耗时用 `gantt`）；纯顺序数据流需突出失败节点时用 `flow`。Mermaid 是表达机制 / 时序的手段，只有图能独立回答读者的问题才加；图与文字讲同一件事时，保留能解释因果的一份。字段及示例见 [references/content-schema.md](references/content-schema.md) 与 [references/blocks.md](references/blocks.md)。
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
