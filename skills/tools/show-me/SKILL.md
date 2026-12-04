---
name: show-me
version: 0.1.0
argument-hint: "[config [list | show | get <key> | set <key> <value> | unset <key>] [--project]]"
description: 将交给人阅读的成品自动排成离线单页 HTML，适用于原理图解、架构图、调研、方案、选型、评审、审计、进度、复盘和规格。模型写内容 JSON，渲染器排版并绘图。用户说「画个图 / 讲讲原理 / 没看懂」时也适用。闲聊、简答、原始命令输出、指定格式成品和内部回报除外。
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
- 其他参数：开头的 `--xxx` 是渲染参数，余下文字是本次要出页的主题或请求，走主流程；渲染时把这些参数原样加在第 6 步 `render` 命令后。可用参数：`--style paper|sketch|terminal`、`--audience <受众>`、`--out <file>`、`--replace <file>`、`--no-brief`、`--lint off|warn|strict`、`--no-open`，含义见「命令」表。例：`/show-me --style sketch --audience general 讲讲 git rebase`。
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
4. **编排稿件并写内容 JSON**，写到项目 `.scratch/<topic>.content.json`。按照[写内容的规则](#写内容的规则)组织事实、选图和审读文案。确定受众：调用时带 `--audience` → 用它，内容 JSON 不写 `audience`；用户当轮明确指定了读者（如「给后端工程师看」）→ `audience` 取对应值；用户自述不懂（「我完全不懂」「越简单越好」）也算指定 → `general`；都没有 → `general`；不从语气猜测。必填：`topic`（安全文件名，决定输出文件名）、`type`、`title`、`summary`（`point` 一句话结论 + `text` 摘要 + 至多 3 条 `points`；排查 / 复盘类加可选 `rootCause` 根因行）、`blocks`（≥1）、`references`（出处，可为空数组）。块类型与字段见 [references/content-schema.md](references/content-schema.md)。
5. **渲染前核对**：核心问题是否答全，关键证据和例外是否可见，图形是否合适，是否有可删的套话。材料已有但正文遗漏的内容补回；资料未给且无法补证的缺口，标明缺失及影响。完整报告仅作渲染时保持原文，影响理解的遗漏或资料缺口在交付时说明。
6. **渲染**：

   ```bash
   sh <本 SKILL.md 所在目录>/scripts/show-me.sh show-me.mjs render .scratch/<topic>.content.json
   ```

   调用时带了渲染参数就原样加在命令后。同一轮修警告或小改后重渲染，加 `--replace <上次 stdout 的 path>` 原地覆盖、不升版本；内容有实质修改要留旧版时才不加，自动写成下一版。

   stdout 一行 JSON：`{"path": "<绝对路径>", "style": "sketch", "version": 1}`。退出码 0 成功，2 为输入或配置错误（stderr 列出文件、键名、期望类型），1 为内部错误。
7. **回复用户**：一句结论 + 产物文件的绝对路径链接（取 stdout 的 `path`）；说明影响理解的关键缺口及其影响。不在回复里复述页面内容。
   - 下一步是 ask-me 拍板时：先确认渲染成功（退出码 0），再把报告链接交给表单读者——优先用已有有效 http(s) 链接；本地文件写相对工作区的路径，以 Markdown 链接形式放进本轮表单的整体 `background`，或与报告直接相关的题目的 `background`。链接只指向已渲染成功的产物。
   - 直接交付（不经 ask-me）时附产物链接；存在影响理解的关键缺口时一并说明。

同一 topic 再次渲染时自动写成下一版（`<topic>-v2.html`…），旧版保留（带 `--replace` 时原地覆盖，不出新版）；v≥2 时页头链接上一版。内容里写 `changes`（字符串数组）会在正文前显示「与上一版的变更」。

## 写内容的规则

写内容的规则：见 [references/writing.md](references/writing.md)。动笔写内容 JSON 前先读它。

### 选块速查

| 信息形状 | 块 | 备注 |
|---|---|---|
| 数值（比大小、看趋势、看占比、看分布、看流向） | `chart` | 按 [图表选择指南](references/blocks.md#图表选择指南chart-的-kind) 选 `kind`；1–3 个数字直接写正文或 `kpis` |
| 时间经过、排查 / 复盘事件序列 | `timeline` | 阅读页排版组件 |
| 角色之间的消息往来 | `mermaid` `sequenceDiagram` | |
| 阶段耗时 | `mermaid` `gantt` | |
| 状态流转、带分支的机制 | `mermaid` `flowchart` | |
| 纯顺序数据流 | `flow` | 节点 `fail` 与 `edges` 标已证实的失败点 |
| 分叉与合并（git 分支、调用树、依赖） | `graph` | |
| 方案多维对比 | `table` | 单元格 `✓ ` / `✗ ` / `! ` 状态徽标 |
| 键值、配置、术语 | `kv` | |
| 操作步骤、待拍板事项 | `steps` | |
| 代码 / 配置前后差异 | `diff` | |

字段与可抄示例见 [references/blocks.md](references/blocks.md) 与 [references/content-schema.md](references/content-schema.md)。

## 派单附最小上下文

把内容 JSON 或整份报告派给别的 agent 写时，任务书直接附本 SKILL.md、所选 [references/styles/<风格>.md](references/styles/) 与 [references/audiences.md](references/audiences.md) 所选受众那一节的绝对路径，被派方按路径直读；禁止让被派方全目录检索这些文件。

## 风格选择

`paper` 科研风 / `sketch` 手绘风 / `terminal` 程序员风。决定顺序：`--style` > 内容 `style` > 配置 `byType[type]` > 配置 `style` > `terminal`（默认程序员风）。每页只打包一种，换风格用 `--style` 重渲染。

## 命令

| 命令 | 作用 |
|---|---|
| `render <content.json> [--out <file> \| --replace <file>] [--no-open] [--style paper\|sketch\|terminal] [--audience <受众>] [--no-brief] [--lint off\|warn\|strict]` | 渲染；`--out` 指定输出文件（版本号按该目录计算）；`--replace` 原地覆盖已有页面，版本号沿用该页，与 `--out` 只给其一；`--no-open` 不打开浏览器；`--audience` 覆盖内容 JSON 的 `audience`；`--no-brief` 关闭多图少字检查；`--lint` 文字检查档位：`warn`（默认，套话与少图只警告）/ `strict`（有问题不出页，退出码 2）/ `off`（不检查） |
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
| stderr `警告: … 套话「…」` | 正文用了「首先 / 值得注意的是」等禁用词 | 删掉或换成具体事实后用 `--replace` 重渲染 |
| stderr `警告: … 多图少字：本节没有图或表` | 该节只有文字 | 补一块图 / 表；确需纯文字时加 `--no-brief` |
| `blocks[i].src: 路径必须在项目根 … 内` / `lines: 超出范围` | code 块引用的文件在项目外，或行号超出文件 | 改成项目内路径、按报错给的总行数改 `lines` |
| `产物 N 字节，超过上限` | 内联图片过大 | 压缩或移除图片 |
| 浏览器没有打开 | 默认不自动打开（配置 `open: true` 可打开），`--no-open` 也可显式禁止 | 直接给用户文件链接 |

## 参考

- 内容 JSON schema 与示例：见 [references/content-schema.md](references/content-schema.md)
- 受众写作规则（`audience` 14 类读者，只读所选那一节）：见 [references/audiences.md](references/audiences.md)
- 内容块清单（块 → 用途 → 必填字段）：见 [references/blocks.md](references/blocks.md)
- 写内容的规则（选图表、段落、证据、套话）：见 [references/writing.md](references/writing.md)
- 配置（两层、配置项、合并与校验）：见 [references/config.md](references/config.md)
- 水印与 decode：见 [references/watermark.md](references/watermark.md)

维护：重建渲染器：见 [references/maintenance.md](references/maintenance.md)
