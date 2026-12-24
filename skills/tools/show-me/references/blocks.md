# 内容块清单

风格无关；各风格下的样子见 `references/styles/<风格>.md`，只读所选风格那一份。

页面结构：① 页头 ② 结论区 ③ 指标卡 ④ 左侧目录 + 单栏正文面板 ⑤ 需要你决定的事（靠前）/ 需要你做的事（靠后）⑥ 出处 ⑦ 页脚 ⑧ 显性水印（默认关闭）。必有：页头、结论区、正文面板（≥1）、出处、页脚。

| 块 | 用途 | 必填字段 |
|---|---|---|
| 页头 | 标题与元信息（作者、生成时间、版本、类型、状态、上一版链接）；作者名全页只出现一次，在页头作者处（paper：页头「作者」栏；sketch：标题区「作者 · 日期」；terminal：页头元信息行） | `title`（可选 `subtitle`、`meta`，配置 `logo` / `author`） |
| 结论区 | 一句话结论 + 根因行（可选）+ 至多 3 条要点 | `summary.point`、`summary.text`、`summary.points`，可选 `summary.rootCause`（渲染为醒目「根因」行） |
| 指标卡 | 2–4 个关键数字 | `kpis[]`：`label`、`value`、`note`，可选 `unit`、`tone`（`ok` 好 / `bad` 不好，中性不写） |
| 目录 | 宽屏左栏固定、窄屏顶部可展开，按面板标题生成 | 自动（取带标题的 `heading` 与 `conclusion`） |
| 正文面板 | 每个面板回答一个子问题 | `heading`：`text` 是纯文本，不写 Markdown 井号前缀 |
| 段落 | 正文 | `paragraph`：`text` |
| 列表 | 要点、风险与限制 | `list`：`items` |
| 流程图 | 纯顺序步骤或数据流；页内自绘 SVG，不加载 mermaid 库；布局用 dagre 按需包（页面有 flow 块才内联）。可选 `edges`（`from` / `to` / `label` / `fail`）：只画 `edges` 里写出的边，边多个分量自动分开摆；`edges` 缺省时按 `nodes` 顺序连成一条链。节点形状看 `nodes[].shape`：`decision` 六边形判断、`terminal` 胶囊起止，标题以 `?` / `？` 结尾也按判断；`nodes[].fail` / `edges[].fail` 标失败。线型：实线为主线，标签为「否 / 失败」类的边虚线，回边点线，`fail` 边警示色。ASCII 箭头图不要放 code 块（lint 警告），改用本块 | `flow`：`caption`、`nodes` |
| 有向图 | 分叉与合并：git 分支、调用树、架构依赖 | `graph`：`caption`、`nodes`、`edges` |
| 对比表 | 方案对比；单元格支持 `✓ ` / `✗ ` / `! ` 状态徽标（见下文） | `table`：`caption`、`columns`、`rows`，可选 `point`（结论）、`note`（表后解读） |
| 术语表 / 配置表 | 键值、配置项、术语 | `kv`：`caption`、`columns`、`rows`，可选 `point`、`note` |
| 统计图 | 数值对比 | `chart`：`caption`、`unit`、`series`、`data`，可选 `axis`（类目列的列名，显示在横轴与「数据」页；Markdown 取首列表头）、`point`、`kind`（paper / sketch 的缺省 / `bar` 为风格自绘柱状图（Tufte / xkcd），terminal、带 `variant` 的 `bar` 与其余 kind 走 ECharts：`line`、`area`、`pie`、`donut`、`radar`、`sankey`、`scatter`、`heatmap`、`funnel`、`gauge`、`treemap`、`sunburst`、`boxplot`、`candlestick`、`themeRiver`、`graph`、`waterfall`、`bullet`、`wordcloud`、`liquid`、`violin`、`contour`、`stage`、`venn`、`bundle`），可选 `variant`（逗号分隔的变种，合法值见「图表选择指南」）；`kind` 为 `sankey` / `graph` / `bundle` 时数据用 `nodes`（`{name}[]`）+ `links`（`{source, target, value?}[]`）；`treemap` / `sunburst` / `donut`（`nested`）可用 `tree`（`{name, value?, children?}[]`）代替 `series` / `data` |
| diff | 代码 / 配置前后差异，行级增删高亮 | `diff`：`caption` + `patch`（unified diff 文本）或 `before` + `after` 两段文本（二选一）；可选 `point`、`note`、`view`（`unified` 缺省 / `split` 并排） |
| gantt、class、ER 等其余图 | mermaid 语法图（流程、时序、状态已有专用块，不走这里） | `mermaid`：`caption` + `code`（mermaid 图源文本）；可选 `point`、`note`。页面打开时由官方 mermaid 渲染，sketch 风自动手绘 |
| 代码块 | 关键实现 | `code`：`caption`、`lang`、`filename`、`code`；引用项目里已有的代码写 `src` + `lines` 代替 `filename` + `code`，CLI 读真实文件行，不手抄；`mark` 突出关键几行 |
| 公式 | 数学式与符号说明 | `math`：`tex`，可选 `caption`、`vars`（`{tex, text}[]`） |
| 嵌入的 Markdown | 把另一份笔记、README 原样排进来 | `embed`：`src`（`.md` 路径）或 `markdown`，可选 `caption` |
| 并排代码 | 多文件 / 前后对照 | `codes`：`caption`、`panes` |
| 编号步骤 | 操作步骤、需要你决定 / 做的事 | `steps`：`items`（每项 `title` + `detail`） |
| 时间线 | 时间经过、排查 / 复盘事件序列（页面排版组件，纵向轴线 + 时间点） | `timeline`：`events`（每项 `time` + `text`，可选 `tone`），可选 `title`；写作规则见下文 timeline 块节 |
| 叠放图 | 优先级 / 层次 | `stack`：`caption`、`layers` |
| 整页线框 | 页面结构示意 | `wireframe`：`caption`、`regions` |
| 图片 | 截图、示意图 | `image`：`caption`、`src` |
| 提示框 | 关键提醒、结论性判断的醒目框（详见下文 callout 节） | `callout`：`tone`、`title`、`body` |
| 旁注 | 块要点：读者该得出的结论；每节只给最关键的一块，最多 1 个（本节有表 / 图却没有时 CLI 警告） | 各块 `point` |
| 需要你决定的事 | 待读者拍板的事（方案、评审、选型） | 靠前 `heading` + `steps` / `list`，每项写事实、影响与推荐方案，注明「决定经 ask-me 提出」，不列「请选择」式选项；不设固定章节位置 |
| 需要你做的事 | 读者照做、不用拍板的操作步骤 | 靠后 `heading` + `steps`（通常在末尾） |
| 与上一版的变更 | 版本差异（v≥2 显示） | `changes` |
| 结论 | 文末一句话 | `conclusion` |
| 出处 | 编号参考 | `references`：`text`、`source` |
| 页脚 | 左：show-me v<版本> · github.com/lazygophers/ccplugin（锁定）；右：文档 v<N> · 生成时间；不含作者名 | CLI 填写 |
| 显性水印 | 版权标识（默认关闭） | 配置 `watermark.visible.enabled` |

其余按需块的对应：时间线用 `timeline` 块；附录用 `heading` 写 `appendix: true`（默认折叠）+ 任意块；风险与限制用 `list`。

## 图表选择指南（chart 的 kind）

先问读者要从数字里看出什么，再按下表选 `kind`。速记：比大小用柱 / 条形，类目名长或看排名用条形，两组左右对照用对称条形，增减累积成总数用瀑布，离目标差多少用子弹 / 仪表盘 / 水波，随时间变化用折线 / 曲线 / 面积，占比用饼 / 环（≤6 份）、玫瑰（强调差距）、矩阵树（份数多或有层级），两变量关系用散点 / 气泡，两维交叉强弱用热力，分布用箱线 / 小提琴，流向用桑基，转化用漏斗，多维打分用雷达，价格用 K 线，重叠关系用韦恩，高频词用词云，类目少又想醒目用玉珏。数字只有 1–3 个时不画图，写进正文或页头 `kpis`；读者要查精确值时用 `table`。数据来自材料，缺数据不补画。

| 读者要看出什么 | kind + variant | 数据怎么写 |
|---|---|---|
| 几项之间谁大谁小 | `bar`（缺省；paper / sketch 无 variant 时风格自绘） | 每行 `data` 一项（`stage` 为项名），每个 `series` 一个指标 |
| 类目名很长或要看排名 | `bar` + `horizontal` | 同 `bar`；可叠加 `stacked` / `percent` |
| 各部分叠起来的总量；各部分占总量的比例 | `bar` + `stacked` / `percent` | 同 `bar`；`percent` 每个类目内归一到 100% |
| 两组左右对照（如人口金字塔） | `bar` + `butterfly` | 恰好 2 个 `series`：第 1 个画左侧，第 2 个画右侧，值都写正数 |
| 类目少又想醒目地比大小 | `bar` + `polar`（玉珏图） | 只取第 1 个 `series` |
| 一个量随时间怎么变（≥3 个时间点） | `line`；平滑曲线 `smooth`，只在变化点跳变 `step`，累加 `stacked` | `stage` 写时间点（带年月或日期），每个 `series` 一条线 |
| 随时间变化，且要看累计量或总量 | `area`；`stacked` 累加、`percent` 占比随时间变、`smooth` 平滑 | 同 `line` |
| 几类构成随时间此消彼长 | `themeRiver` | `stage` 写时间点，每个 `series` 一类 |
| 一个整体分成几份，各占多少（≤6 份） | `pie`；`half` 半环、`rose-radius` / `rose-area` 玫瑰（强调差距）；中间留白放总数用 `donut` | 每行一份，只取第一个 `series` 的值；Markdown 写 `项, 值` 两列 |
| 整体分三四个大类，每类再细分 | `donut` + `nested`（多层环） | `tree`（`{name, value?, children?}[]`），不写 `series` / `data`；Markdown 写缩进树 |
| 份数多于 6 份，或占比带层级 | `treemap`；层级多时 `sunburst` | 单层：只取 `data` 第一行，每个 `series` 一块；多层：`tree`（叶子写 `value`，父节点由子项累加） |
| 增减怎么累积成总数（收支、存量变化） | `waterfall` | 每行一项，`stage` 写项名，唯一的 `series` 写增减值（负数为减少）；`stage` 写 `total` / `总计` / `合计` 的行画合计柱（值留空），累计值必须始终 ≥ 0 |
| 实际值离目标差多少（多个指标并排） | `bullet`；纵向用 `vertical` | 5 个 `series` 依次为实际、目标、差、良、优（Markdown 共 6 列：项, 实际, 目标, 差, 良, 优；差 ≤ 良 ≤ 优） |
| 两个数值之间有没有关系 | `scatter` | 每行一个点：`stage` 写 x（数字），唯一的 `series` 写 y；旧写法（两个 `series` 分别是 x、y）仍可用 |
| 关系里再带一个量的大小 | `scatter` + `bubble` | `stage` 为 x，`series` 依次为 y、大小 |
| 散点按组着色 | `scatter` + `group` | `stage` 为 x，`series` 依次为 y、（大小，bubble 时）、组名 |
| 两个维度交叉处的强弱（如星期 × 小时） | `heatmap` | 行（`stage`）是横轴，`series` 是纵轴，格子值取 `data[i][series.key]` |
| 按日期看每天强弱（如提交、告警次数） | `heatmap` + `calendar` | `stage` 写 `YYYY-MM-DD`，唯一的 `series` 写值 |
| 2–3 个对象在 3–8 个维度上的得分 | `radar`；`circle` 圆形网格、`filled` 填充 | 每行一个对象，每个 `series` 一个维度 |
| 一步步往下走、每步剩多少（转化、筛选） | `funnel`；`pyramid` 倒置成金字塔 | 只取 `data` 第一行，每个 `series` 一步，按顺序写；Markdown 写 `步骤, 值` |
| 两组转化率逐步对比 | `funnel` + `compare` | 2 个 `series`（本期、上期），每行一步（Markdown：`步骤, 值, 对比值`），至少 2 行 |
| 一个指标离目标还差多少 | `gauge`；`progress` 进度环 | 只取 `data` 第一行第一个 `series`；单个数字更适合 `kpis` |
| 多组数值的分布、中位数和离群值（如各版本耗时） | `boxplot`；类名长时 `horizontal` | 每个 `series` 一组，页面按该组全部行的值算五数概括 |
| 价格的开、收、低、高 | `candlestick`；`volume` 下方加成交量，`ma` 加均线 | `series` 按开、收、低、高（、量）顺序写；均线周期写块属性 `ma`（如 `"5,20"`，缺省 5,20），只用 `ma` 需要前 4 列，`volume` 需要 5 列 |
| 量从哪里流到哪里、每段流失多少 | `sankey`；`vertical` 纵向 | `nodes`（`{name}[]`）+ `links`（`{source, target, value}[]`），不写 `series` / `data` |
| 带权重的关系网络（谁和谁关系多） | `graph`；`circular` 环形布局 | 同 `sankey`；有明确方向和步骤的流程改用 `graph` 块或 `flow` 块 |
| 分组的节点之间谁和谁有联系（模块依赖、跨组调用） | `bundle`（层次边捆绑，环形排布） | `nodes` 名字写 `组/名`（用 `/` 分层），`links` 不要 `value`；Markdown 每行 `组/名 -> 组/名`。按需内联 d3-hierarchy 与 d3-shape |
| 2–4 个集合的重叠（人群、标签交集） | `venn`（韦恩图，圆面积与集合大小成比例） | 1 个 `series`；每行 `stage` 为 `A` 或 `A & B`（交集），值为集合大小（单集含重叠部分）；Markdown 每行 `A: 30`、`A & B: 12`；交集不能大于所含任一单集，交集里的集合必须有单集行 |
| 词出现多少、哪些词重要 | `wordcloud`（词云） | 1 个 `series`（权重 > 0），每行一个词；Markdown `词, 权重` |
| 完成率 / 水位（1–3 项 0–100%） | `liquid`（水波图） | 同 `gauge`：只取 `data` 第一行，每个 `series` 一项，值 0–100；Markdown `项, 值` |
| 多组样本的分布形状（比 boxplot 多出峰形） | `violin`（小提琴图） | 每个 `series` 一组样本（至少 5 行）；Markdown 首行写组名 |
| 二维点的密集区在哪里 | `contour`（核密度等高线，叠加原始点） | 1 个 `series` 为 y，`stage` 为 x，至少 8 个点；Markdown `x, y` |
| 状态随时间切换（睡眠分期、服务状态） | `stage`（阶段图） | 2 个 `series` 依次为开始、结束（数值，开始 ≤ 结束），`stage` 为阶段名，同名阶段多段共用一行；Markdown `阶段, 开始, 结束` |
| 每个类目一个取值区间（温度范围、预估区间） | `bar` + `range`（区间柱）；`line` + `range`（区间带） | 恰好 2 个 `series` 依次为下界、上界（下界 ≤ 上界）；Markdown `类目, 下界, 上界`；`range` 与同 kind 其余变种互斥 |
| 离散进度（第几段 / 共几段） | `donut` + `segmented`（分段环） | 恰好 2 个 `series` 依次为已完成段数、总段数（整数，总段数 ≤ 60），每行一圈，最多 4 圈；Markdown `项, 完成, 总数`；与 `nested` 互斥 |

`variant` 是逗号分隔的字符串（如 `"horizontal,stacked"`），不在上表该 kind 名下的值会被拒绝，错误里列出该 kind 的可选值；`grouped`（bar）、`straight`（line）写不写效果相同。同组互斥：`rose-radius` 与 `rose-area`，`butterfly` 与 `polar`，`grouped` 与 `stacked` / `percent`，`nested` 与 `segmented`，`range` 与同 kind 其余变种。paper / sketch 风格的 `bar` 无 `variant` 时由风格自绘，带 `variant` 或其余 kind 走 ECharts；变种选项的构建代码只随 ECharts 按需包内联，没有图表的页面体积不变。官方扩展系列（`wordcloud`、`liquid`、`violin`、`contour`、`stage`，`bar` / `line` 的 `range`，`donut` 的 `segmented`）、`venn`、`bundle` 各是独立的按需包，页面用到哪个才内联哪个，包缺失时该图显示缺包提示、页面照常生成。

## Mermaid 图的选择

渲染后的 Mermaid 图可复制为 PNG。点「放大查看」打开单张图，可用按钮、滚轮或双指缩放，拖动平移。键盘聚焦图形画布后，用方向键平移，按 `+` 或 `-` 缩放，按 `Esc` 关闭。

时间经过与排查经过优先用 `timeline` 块（阅读页排版组件，见下文）；状态流转用 `state` 块，角色间消息用 `sequence` 块，带分支的机制用 `flow` 块；`mermaid` 只留给 `gantt`（阶段耗时）、class、ER 等其余图。图中的事件、关系、时间和数值必须来自材料；缺证据时不补画。纯顺序数据流需要高亮失败点时用 `flow` 的 `nodes[].fail` 与 `edges[].fail` / `label`。Mermaid 是表达机制 / 时序的手段，只有图能独立回答读者的问题才加；图与文字讲同一件事时，保留能解释因果的一份。机制 / 故障问题优先一张真实系统、表、查询为节点的有向图（`graph` / `flow` 块），箭头写动作 / 条件 / 失败，标已知与待证。

反例：材料只记录副本未更新，就画出未经核实的消息队列与消费者；正文已把因果讲清，再放一张重复的时序图。正例：材料记录 10:00 主库写入成功、10:02 副本仍未更新，画出主库 → 仓外同步程序 → 副本表的有向图（节点写真实表名与查询），同步程序 → 副本的箭头标「待证：未观测到写入」。下面是可直接使用的块示例；数据为示例，使用时替换为材料中核实过的事实。

```json
{
  "type": "mermaid",
  "caption": "副本未更新的排查经过",
  "code": "sequenceDiagram\n    participant E as 排查人员\n    participant DB as 主库\n    participant CK as 副本\n    E->>DB: 10:00 查询，写入成功\n    E->>CK: 10:02 查询，记录未更新",
  "point": "主库已写入，副本在两分钟后仍未更新"
}
```

## timeline 块

时间经过、排查 / 复盘事件序列用 `timeline` 块（页面排版组件：纵向轴线 + 时间点圆点 + 事件条目，各风格按自己的视觉语言着色；`tone` 取 `ok` / `warn` / `bad` 给事件语义色，缺省为主题强调色）。阅读页时间线优先用本块，mermaid 的 `timeline` 语法不再用于阅读页；`mermaid` 留给 gantt 等其余图（时序用 `sequence` 块，状态用 `state` 块，流程用 `flow` 块）。事件的 `time` 与 `text` 必须来自材料，缺证据时不编造。

```json
{
  "type": "timeline",
  "title": "排查经过（原报告记载）",
  "events": [
    { "time": "2026-01-29", "text": "订单创建，写入 status=1" },
    { "time": "2026-01-29 +2.7s", "text": "结算更新 status=2，副本未同步", "tone": "warn" },
    { "time": "2026-12-01", "text": "只读核查：抽样 FINAL 后仅剩本单 1 行", "tone": "bad" }
  ]
}
```

## 表格单元格状态徽标

`table` / `kv` 单元格支持状态徽标：单元格字符串以固定前缀开头时渲染为徽标，前缀本身不显示；JSON 里仍是纯字符串，无独立字段。

| 前缀 | 徽标 | 语义 |
|---|---|---|
| `✓ ` | ok（绿） | 正常 / 已完成 / 通过 / 支持 |
| `✗ ` | bad（红） | 失败 / 缺失 / 不支持 |
| `! ` | warn（黄） | 部分支持 / 需注意 / 有条件 |

前缀后紧跟一个空格，徽标文字写状态本身（写 `"✓ 已入账"`，徽标显示「已入账」，不重复符号）。示例行：`["写路径", "✓ 主库写入", "✗ 副本未同步", "! 冻结中"]`——同一行状态对不上时一眼可见，不靠读者逐字读文字。两库 / 两方案逐项对照的表（配置对照、状态排查）优先用徽标；纯描述性单元格不加。

## callout 块

```json
{ "type": "callout", "tone": "warn", "title": "冻结中的订单不要再发起重试", "body": "重试会重复扣款；先解冻再重放，2026-11 共 3 笔因此重复。" }
```

页内醒目提示框，用于关键提醒与结论性判断，不替代正文里的证据展开。`tone` 三档语义：

| tone | 语义 | 适用场景 |
|---|---|---|
| `warn` | 警示 / 风险 | 别再这么做、有资损或数据风险的操作提醒 |
| `info` | 补充说明 | 背景知识、跨节都要读者记住的约束、术语解释 |
| `ok` | 已确认 / 正常 | 验证通过的判定、修数后回读结果 |

必填 `tone`、`title`、`body`。整页 2–3 个以内，放结论节（根因提示）或各节关键判断处；多用会稀释醒目效果。
