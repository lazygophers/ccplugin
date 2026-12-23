---
name: show-me
version: 0.1.0
argument-hint: "[config [list | show | get <key> | set <key> <value> | unset <key>] [--project]]"
description: 将交给人阅读的成品自动排成离线单页 HTML，适用于原理图解、架构图、调研、方案、选型、评审、审计、进度、复盘和规格。模型写 Markdown，渲染器排版并绘图。用户说「画个图 / 讲讲原理 / 没看懂」时也适用。闲聊、简答、原始命令输出、指定格式成品和内部回报除外。
---

# show-me

内容与样式分离：模型写一份只有内容的 Markdown（`.md`），`show-me render` 注入预编译渲染器模板，写出单文件 HTML（离线可开；体积上限 1.5MB，不含按需内联的图形库）。不在现场构建前端项目，不手写 HTML/CSS。内容文件也可写 JSON（`.json`，兼容旧流程，schema 见 [references/content-schema.md](references/content-schema.md)），`render` 按扩展名区分。

使用中遇到问题，请[提交 issue](https://github.com/lazygophers/ccplugin/issues)。

## 第 0 节：参数

- `$ARGUMENTS` 以 `config` 开头：只处理配置，不生成页面。参数原样传给 CLI：

  ```bash
  sh <本 SKILL.md 所在目录>/scripts/show-me.sh show-me.mjs $ARGUMENTS
  ```

  然后用一两句话告诉用户结果：`show`（或只有 `config`）列出每个键的值与来源层；`list` 每项一行 = 生效值 + 来源 + 全部可选值；`get` 报值与来源；`set` / `unset` 报写入的层与文件路径。退出码 2 时原样转述 stderr 里的键名与期望类型。配置细节见 [references/config.md](references/config.md)。
- 其他参数：开头的 `--xxx` 是渲染参数，余下文字是本次主题，走主流程；渲染时把这些参数原样加在第 6 步 `render` 命令后。可用：`--style tiles|paper|reader|sketch|terminal`、`--audience <受众>`、`--out <file>`、`--replace <file>`、`--no-brief`、`--lint off|warn|strict`、`--no-open`，含义见「命令」。例：`/show-me --style sketch --audience general 讲讲 git rebase`。
- 无参数：走主流程。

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
   | `code` | 实现说明、分支 / PR 讲解、代码库结构 |

   type 为 `code` 时先读 [references/codebase.md](references/codebase.md)。

2. **理解意图并检查材料**：确定读者、用途、要回答的问题和范围。意图清楚就先用用户给的材料，检查关键事实、依据、边界和例外是否足够。只有歧义会影响结果时才澄清；能查证的缺口按授权补证，不能补证的标明缺失及影响，禁止捏造。
   - 用户已有完整报告、要求直接渲染时，保留原文的事实、结构、限定与出处，不改写或补入新结论；与写作规则冲突时以原文为准，必填摘要忠实摘取原文。影响理解的缺口在交付时说明。
3. **风格与受众**：用户点名风格才在 frontmatter 写 `style`，并读 [references/styles/<风格>.md](references/styles/)；没点名就不写、不查配置，`render` 按「`--style` > 内容 `style` > 配置 `byType[type]` > 配置 `style` > `tiles`」自动选。受众：带 `--audience` 用它，内容不写 `audience`；用户当轮指定读者（「给后端工程师看」）或自述不懂（→ `general`）写对应值；都没有则按请求对象推断：问代码、分支、PR、架构、实现 → `backend`（前后端两层 `fullstack`），其余 → `general`，推断结果写进 `audience`。读 [references/audiences.md](references/audiences.md) 中所选受众的那一节，其余不读。
4. **写 Markdown**：动笔前读 [references/writing.md](references/writing.md)（选图、段落、证据、套话），语法与全部块见 [references/markdown.md](references/markdown.md)。写到 `.scratch/<topic>/reports/<topic>.md`，与默认产物 `outDir`（`.scratch/{topic}/reports`）同目录。frontmatter 必填 `title`、`type`、`point`（一句话结论）、`summary`；`topic` 缺省取文件名，须为安全文件名（字母、数字、`. _ -`）。出处用脚注 `[^1]`。最小可抄示例：

   ````markdown
   ---
   title: 渠道自动冷却说明
   type: explain
   point: 在途请求数达到阈值时，渠道被暂时移出选路。
   summary: 在途请求指已交给渠道、尚未结束的请求。默认关闭，阈值默认 300。
   ---

   ## 触发条件
   开启开关后，定期扫描每个渠道的在途数，达到阈值即写入冷却标记[^1]。

   <!-- caption="两个设置项" point="只有开关和阈值两项" -->
   | 设置项 | 默认 | 说明 |
   |---|---|---|
   | enabled | false | ✗ 默认关闭 |
   | threshold | 300 | ✓ 单实例阈值 |

   ```flow caption="冷却流程" point="只有扫描到的峰值才触发冷却"
   (请求开始) -> 计数加 1
   计数加 1 -> {达到阈值?}
   {达到阈值?} -> 写入冷却: 是
   {达到阈值?} -> (等下一轮): 否
   ```

   ```code src=skills/tools/show-me/scripts/markdown.mts lines=1-8
   ```

   [^1]: 项目来源 | skills/tools/show-me/scripts/markdown.mts

   ````

   `code src` 先按内容文件所在目录找，找不到再按项目（git）根目录找，所以内容放在 `.scratch/<topic>/reports/` 时直接写仓库根相对路径，不用写 `../../../`；须在项目根内，正文必须为空。正文里的 `path:行号` 行内代码会按 frontmatter 的 `commit`（缺省读工作区）校验，文件不存在或行号越界时 stderr 警告；事实判断可在段首写 `{代码事实}` / `{官方契约}` / `{未证实}` 标证据状态（徽标，不进正文）；排版需要折叠、键帽等时可在行首写安全 HTML 片段（见 markdown.md 第 4 节）。
5. **渲染前核对**：type=`code` 时逐项对照 codebase.md 的 6 项必含清单。核心问题是否答全，关键证据和例外是否可见，图形是否合适，有无可删的套话。材料已有但正文遗漏的补回；无法补证的缺口标明缺失及影响。
6. **渲染**：

   ```bash
   sh <本 SKILL.md 所在目录>/scripts/show-me.sh show-me.mjs render .scratch/<topic>/reports/<topic>.md
   ```

   调用时带了渲染参数就原样加在命令后。同一轮修警告或小改后重渲染，加 `--replace <上次 stdout 的 path>` 原地覆盖；内容有实质修改要留旧版时不加，自动写成下一版（`<topic>-v2.html`…，v≥2 时页头链接上一版；frontmatter 的 `changes` 列表显示「与上一版的变更」）。

   stdout 一行 JSON：`{"path": "<绝对路径>", "style": "sketch", "version": 1}`。退出码 0 成功，2 为输入或配置错误（stderr 列出文件、行号或键名、期望类型），1 为内部错误。有警告先修再交付。

   内容文件（`.md` / `.json`）是 HTML 的渲染输入，与 HTML 一并留存、不删：后续更新与重渲染都靠它。需要修正副本才能过 lint（如补 frontmatter、表格 caption、转义表格里的 `|`）时，优先把修正直接改进内容文件本身；确需独立副本时不删，与 HTML 同名留存（`<topic>.content.md` / `<topic>.content.json`）——副本渲染后删掉，下次更新只能对 HTML 做锚点补丁。
7. **回复用户**，固定三行，不复述页面内容：
   1. 一句结论（含影响理解的关键缺口）。
   2. 验证：渲染退出码、警告数（如「渲染 EXIT=0，警告 0 条」）。
   3. 产物：取 stdout 的 `path` 写成文件链接。

   下一步是 ask-me 拍板时：先确认渲染成功（退出码 0），再把报告链接放进本轮表单的整体 `background`，或与报告直接相关的题目的 `background`；优先用已有有效 http(s) 链接，本地文件写相对工作区的路径；链接只指向已渲染成功的产物。

## 选块速查

| 信息形状 | Markdown 写法 | 备注 |
|---|---|---|
| 数值（比大小、趋势、占比、分布、流向） | `chart` 块（CSV 数据） | 按 [图表选择指南](references/blocks.md#图表选择指南chart-的-kind) 选 `kind`（含词云、水波、小提琴、等高线、阶段、区间柱 / 区间线、分段环、韦恩、边捆绑）；1–3 个数字直接写正文 |
| 时间经过、排查 / 复盘事件序列 | `timeline` 块 | |
| 角色之间的消息往来 | `sequence` 块 | |
| 状态流转 | `state` 块 | |
| 阶段耗时 | `mermaid` 块写 gantt | 其余块表达不了时才用 |
| 顺序流程、带判断分支 | `flow` 块 | 页内自绘；`[失败]` 前缀标已证实的失败点 |
| 分叉与合并（git 分支、调用树、依赖） | `graph` 块 | |
| 方案多维对比 | 管道表格 | 单元格 `✓ ` / `✗ ` / `! ` 状态徽标 |
| 键值、配置、术语 | `kv` 块 | |
| 操作步骤、待拍板事项 | `steps` 块 | |
| 代码 / 配置前后差异 | `diff` 块 | |
| 引用项目代码 | `code src= lines=` 块 | CLI 读文件并校验行号，`mark=` 突出关键行；`path:行号` 行内码同样被校验 |
| 数学公式 | `math` 块、`$$` 独立公式、行内 `$…$` | LaTeX；符号说明写在 `---` 之后 |
| 另一份现成的 Markdown | `embed src=` 块 | 按当前外观排版，不用改原文件 |
| 2–4 个关键数字 | frontmatter `kpis` | 默认风格放在页头旁 |

块的属性与完整示例见 [references/markdown.md](references/markdown.md)，图表种类见 [references/blocks.md](references/blocks.md)。

## 派单附最小上下文

把整份报告派给别的 agent 写时，任务书附本 SKILL.md、所选风格指南与 [references/audiences.md](references/audiences.md) 所选受众那一节的绝对路径，被派方按路径直读；禁止让被派方全目录检索这些文件。

## 命令

`render <file.md|file.json> [--out <file> | --replace <file>] [--no-open] [--style …] [--audience …] [--no-brief] [--lint off|warn|strict]`：`--out` 指定输出文件；`--replace` 原地覆盖并沿用版本号，与 `--out` 只给其一；`--no-brief` 关闭多图少字检查（全页没有图或表才警告，`type: code` 不检查）；`--replace` 可再加 `--patch "节标题"`，只把内容文件里同名一节换进旧页，其余不动；`--lint` 默认 `warn`（套话与少图只警告），`strict` 有问题不出页（退出码 2）。另有 `decode` 与 `config` 子命令，完整命令表见 [README.md](README.md)。

## 常见错误与处理

| 现象 | 原因 | 处理 |
|---|---|---|
| `<file>:<行号>: …`（Markdown 报错带行号） | 语法或属性写错 | 按行号和提示改，语法对照 markdown.md |
| `<file>: <键>: 未知键（可用：…）` | frontmatter 或属性键名拼错 | 按提示的可用键改名 |
| `<file>: <键>: 期望 <类型>，实际 <类型>` | 值类型不符 | 改成期望类型；沿用下一层配置时写 `null` |
| `topic: 期望安全文件名` | topic 含 `/`、空格或以符号开头 | 改成字母、数字、`. _ -` 组成的短名 |
| stderr `警告: … 已把 headers 改名为 columns`（text → detail 同） | 用了别名键，渲染器自动改名 | 页面照常生成；下次写正名（表头 `columns`、子项 `detail`） |
| `blocks[i].<字段>: <块> 块缺少必填字段` | 块缺字段 | 按 markdown.md 补齐 |
| stderr `警告: … 块缺 point` | 本节有表 / 图却没有 `point` | 给本节最关键的一块补 `point` 后重渲染 |
| `logo: 路径必须在项目根内` / `outDir: 不得指向项目根之外` | 项目级配置越界 | 改成项目根内的相对路径 |
| `公式写法不对` | LaTeX 写错，或文字里成对的 `$` 被当成公式 | 改公式；不是公式就把 `$` 放进反引号 |
| `页面里有公式，但缺 katex` | 渲染器依赖没装全 | 按报错里的目录运行 install |
| `页面须离线` | 图片 src 是远程 URL | 先下载到本地，再写相对路径 |
| stderr `警告: … 套话「…」` | 正文用了「首先 / 值得注意的是」等禁用词 | 删掉或换成具体事实后用 `--replace` 重渲染 |
| stderr `警告: … 多图少字：全页没有图或表` | 全页只有文字 | 补一块图 / 表；确需纯文字时加 `--no-brief` |
| stderr `警告: … 引用 \`path:行号\`：文件不存在 / 行号越界` | 正文里的代码位置对不上 commit 或工作区 | 改正路径与行号，或把 frontmatter 的 `commit` 改成引用所在提交 |
| stderr `警告: … HTML 片段已去掉：…` | HTML 里有白名单外的标签、事件属性、远程资源 | 改用白名单标签；远程图片先下载成本地 `![]()` 图 |
| `src: 路径必须在项目根 … 内` / `lines: 超出范围` | code 块引用的文件在项目外，或行号超出 | 改成项目内路径（相对内容文件）、按报错给的总行数改 `lines`（路径先按内容文件所在目录、再按项目根查找） |
| `产物 N 字节，超过上限` | 内联图片过大 | 压缩或移除图片 |
| 浏览器没有打开 | 默认不自动打开（配置 `open: true` 可打开） | 直接给用户文件链接 |

## 参考

- Markdown 语法与全部块：[references/markdown.md](references/markdown.md)
- 写内容的规则：[references/writing.md](references/writing.md)
- 代码类产物（type=`code`）：[references/codebase.md](references/codebase.md)
- 内容块清单与图表选择：[references/blocks.md](references/blocks.md)
- 内容 JSON schema（兼容）：[references/content-schema.md](references/content-schema.md)
- 受众写作规则：[references/audiences.md](references/audiences.md)
- 配置（两层、配置项、合并与校验）：[references/config.md](references/config.md)
- 水印与 decode：[references/watermark.md](references/watermark.md)
- 重建渲染器：[references/maintenance.md](references/maintenance.md)
