# 内容 JSON schema

内容 JSON 只写内容，不写样式。也可以写 Markdown（`.md`，`render` 按扩展名区分），语法见 [markdown.md](markdown.md)。CLI 校验顶层键与每个块的 `type`、必填字段；未知顶层键、未知块类型、缺必填字段都会报错（退出码 2）。

## 顶层字段

| 键 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `topic` | string | 是 | 主题短名，决定输出文件 `<topic>-v<N>.html` 与 `outDir` 的 `{topic}`。只允许字母（含中文）、数字、`. _ -`，首字符为字母或数字，≤80 字符，不含 `..` |
| `type` | `research` \| `plan` \| `compare` \| `review` \| `explain` \| `report` \| `spec` \| `code` | 是 | 产物类型，参与风格决定（`byType`），显示在页头 |
| `style` | `tiles` \| `paper` \| `reader` \| `sketch` \| `terminal` | 否 | 仅在用户点名风格时写；优先于配置 |
| `audience` | `architect` \| `backend` \| `bigdata` \| `frontend` \| `fullstack` \| `general` \| `investor` \| `kid-5` \| `manager` \| `ops` \| `product` \| `qa` \| `researcher` \| `student` | 否 | 目标读者，enum 14 值；用户当轮明确指定读者时按其说法写；未指定时按请求对象推断（问代码、分支、PR、架构、实现 → `backend`，涉及前后端两层 → `fullstack`，其余 `general`）并写入本字段；写作规则见 [audiences.md](audiences.md)；不进 config；渲染参数 `--audience` 优先于本字段 |
| `title` | string | 是 | 标题 |
| `subtitle` | string | 否 | 副标题 |
| `meta` | object | 否 | `author`（页头作者文字：string 或 string 数组，数组用「、」连接，不带链接；缺省取配置全部作者 `name`，各带 `url` 链接与 `avatar` 头像；写了 `meta.author` 时不显示头像；作者名全页只在页头作者处出现一次）、`date`（YYYY-MM-DD，缺省当天）、`status`（如 `草稿` / `定稿`）、`commit`（代码引用基准提交；页头显示，工作区有改动时 CLI 追加 `+dirty`，`path:行号` 引用按它校验） |
| `summary` | object | 是 | `point`：一句话结论；`text`：摘要段落；`points`：至多 3 条要点；`rootCause`（string，可选）：根因一句话，排查 / 复盘类内容建议写，渲染为结论区醒目「根因」行 |
| `kpis` | Kpi[] | 否 | 指标卡（2–4 个），拼图风、阅读风与科研风显示；缺省或 `[]` 不显示 |
| `blocks` | Block[] | 是 | 正文块，至少 1 个 |
| `conclusion` | string | 否 | 文末一句话结论；不写「一句话：」前缀，手绘风渲染器会加 |
| `changes` | string[] | 否 | 与上一版的变更；仅在 v≥2 时显示于正文前 |
| `references` | {text, source}[] | 是 | 出处，只列本轮实际读过的来源（读过的网页、文件、命令输出），一条 `source` 只写一种：URL、`file::symbol`（代码写到符号，不只写文件）或命令原文；凭记忆的知识不列为出处，确需提及时在 `text` 末尾标「未核对」；可为空数组。`link` 可选，值为已核实存在的目标路径或 URL；http(s) `source` 渲染成 `text` 文字链接，带 `link` 的本地 `source` 渲染成相对链接，均不显示裸 URL |

CLI 写入、内容不得提供的字段：`meta.generated`、`meta.version`、`meta.kind`、`meta.byline`、`meta.logo`、`watermark`、`showme`。

Kpi：`{ label: string, value: string, unit?: string, note: string, spark?: number[], sparkLabel?: string }`。`spark` 为迷你柱数据，须同时写 `sparkLabel` 说明画的是什么（如「最近 7 天」）；缺 `sparkLabel` 时不画并警告。

## 块

通用约定：`caption` 为图 / 表 / 清单标题，自动编号（图 n、表 n、清单 n）；`point` 写读者看完本块该得出的结论（不复述 `caption`），作这块的小标题：拼图风与阅读风放在图框标题下方，其余风格放在块上方。每节只给最关键的一块写 `point`，最多 1 个；本节有 `table` / `kv` / `chart` / `flow` / `graph` 却没有 `point` 时 CLI 在 stderr 打印警告（不失败）。每个 `heading` 后第一块写 `paragraph`，先给本节结论再补支撑细节。

行内 Markdown：纯文字字段支持五种行内语法——`**粗体**`（含 `__粗体__`）、`*斜体*`（含 `_斜体_`）、`` `行内码` ``、`[文字](地址)` 链接、`$公式$`（LaTeX）。支持范围：`summary`（point / text / points）、`paragraph.text`、`list` / `steps` 的 `text` 与 `detail`、`point`、`note`（table / kv / chart / code / diff / mermaid；stack 的 note 标在 SVG 箭头旁，按原文显示）、`kpi.note`、`conclusion`、`changes`、`caption`、wireframe `regions[].detail`、表格单元格与表头、`kv` 键值、节标题（`heading.text`，正文标题与目录同步生效）。不支持（按原文显示）：SVG 文本（flow / graph 节点标签与 detail、stack 图层 label / detail 与 stack.note）、`code` / `codes` / `diff` 的代码与补丁本体、`wireframe regions[].label`、`list` / `steps` 的 `title`、`mermaid.code`。链接安全口径：只放行 http(s) 与相对路径；其余协议（javascript: 等）、`//` 开头的协议相对地址与不成对语法一律按普通文字原样显示，宁可保持原文不可渲染错。行内码内部不嵌套解析其他语法。

| type | 必填 | 可选 | 字段说明 |
|---|---|---|---|
| `heading` | `text` | `num`、`level`、`appendix`、`wide` | 开一个新面板。`text` 不写 Markdown 井号前缀；支持下述行内 Markdown。`num` 覆盖自动节号（如 `"3.1"`，点数决定层级：目录缩进、标题字号逐级减小）；`level: 1` 为分部标题（不带正文，字号最大）；`appendix: true` 为附录节（只放正文引用的原始材料：规则原文、脚本、命令输出原文），默认折叠、点标题展开；`wide` 已无效果（正文单栏），保留以兼容旧内容；带标题的 `heading` 各占一条左侧目录 |
| `html` | `html` | | 安全 HTML 片段（白名单见 [markdown.md](markdown.md) 第 4 节）；CLI 渲染时清理，去掉的内容在 stderr 警告 |
| `paragraph` | `text` | `evidence`（`代码事实` / `官方契约` / `未证实`，渲染成段首徽标） | 正文段落，行长约 44 字；句数按事实需要定，含数据 / 代码位置 / 来源等可核查细节 |
| `list` | `items` | `ordered` | `items: {title?, text}[]` |
| `flow` | `caption`、`nodes` | `point`、`edges` | 纯顺序步骤。`nodes: {id, label, detail, fail?}[]`，节点可选 `fail: true`（失败节点高亮）；可选 `edges: {from, to, label?, fail?}[]`，`from` / `to` 引用节点 `id`，`label` 为边标注、`fail: true` 为警示色边（把根因标注在边上）。页内自绘 SVG（不加载 mermaid 库），横排为主，长链自动换行 |
| `graph` | `caption`、`nodes`、`edges` | `point`、`direction` | 有向图，用于有分叉或合并的结构（git 分叉、调用树、架构依赖）。`nodes: {id, label, detail?}[]`；`edges: {from, to, label?}[]`，`from` / `to` 引用节点 `id`，不得成环；`direction`：`LR`（缺省，左→右）或 `TB`（上→下），`LR` 横排放不下（缩放后说明字号低于 12px）时自动改为 `TB`。自动分层：层号为最长前驱链长度，节点优先沿用前驱所在的行（车道），分叉出的节点另起一行 |
| `table` | `caption`、`columns`、`rows` | `point`、`note`、`mono`、`evidence` | `evidence`：与 `rows` 等长的数组，每项为空字符串或 `代码事实` / `官方契约` / `未证实`，渲染成该行首格前的徽标；`columns: string[]`，`rows: string[][]`；单元格字符串以 `✓ ` / `✗ ` / `! ` 开头时渲染为 ok / bad / warn 状态徽标（前缀不显示，JSON 仍是纯字符串）；`mono` 指定等宽显示的列下标；`note` 为表后解读（≤80 字，写跨行比较得出的结论），各风格都显示在表后 |
| `kv` | `caption`、`columns`、`rows` | `point`、`note`、`mono` | 与 `table` 同形（含 `✓ ` / `✗ ` / `! ` 徽标单元格），用于配置项 / 术语表；缺省第 0 列等宽 |
| `chart` | `caption`、`unit`、`series`、`data` | `point`、`note`、`total`、`kind`、`nodes`、`links` | `kind` 缺省 / `bar`：paper / sketch 为模板内风格自绘柱状图（Tufte / xkcd，行为不变），tiles / reader / terminal 走 ECharts；其余 kind 全风格走 ECharts（SVG 渲染）：`line`、`area`、`pie`、`donut`、`radar`、`sankey`、`scatter`、`heatmap`、`funnel`、`gauge`、`treemap`、`sunburst`、`boxplot`、`candlestick`、`themeRiver`、`graph`。`series: {key, label}[]`；`data` 每行 `stage` 为分类名，其余键与 `series[].key` 对应、值为数字；`kind` 为 `sankey` / `graph` 时改用 `nodes`（`{name}[]`）+ `links`（`{source, target, value?}[]`），不进 `series` / `data`；`note` 为数据说明；`total` 给出时科研风附合计公式 T<sub>total</sub> = Σ 最后一个系列（仅自绘柱状图）。ECharts 未安装（缺 `renderer/node_modules/echarts/dist/echarts.min.js`，安装见 README）时该块降级为数据表、页面照常生成 |
| `code` | `caption`、`lang`、`filename`、`code`；或 `caption`、`lang`、`src` | `point`、`mark`；用 `src` 时可选 `lines`、`filename` | 高亮语言：`typescript`、`bash`、`json`、`text`，其余自动识别。引用项目里已有的代码用 `src`（先按内容 JSON 所在目录找，找不到再按项目根目录找，必须在项目根内）+ `lines`（`"18-30"` 或 `"22"`，缺省整个文件），CLI 读出这几行填进 `code`，`filename` 缺省为 `src:lines`；`code` 与 `src` 只给其一；`mark` 突出几行（`"3,5-7"`，用 `src` 时写文件里的行号） |
| `math` | `tex` | `caption`、`point`、`note`、`vars` | 公式：`tex` 为 LaTeX，生成时转成 MathML；`vars: {tex, text}[]` 为符号说明 |
| `embed` | `src` 或 `markdown` | `caption`、`note` | 把另一份 Markdown 排进来：`src` 为 `.md` 路径（查找规则同 `code.src`），`markdown` 为正文，只给其一；规则见 [markdown.md](markdown.md) 第 3 节 embed |
| `diff` | `caption`、`patch` 或 `before`+`after` | `point`、`note`、`view` | 前后差异，行级增删高亮。`patch` 为 unified diff 文本（如 `git diff` 输出）或 `before` / `after` 两段文本，二选一、都写报错；`view`：`unified`（缺省，单栏）或 `split`（左旧右新两栏，连着的删除行与新增行按顺序配对）；`note` 为差异解读；patch 头声明的行数与实际不符时整块退回逐行原文显示 |
| `mermaid` | `caption`、`code` | `point`、`note` | mermaid 语法图（flowchart、sequenceDiagram、stateDiagram、classDiagram、erDiagram、gantt…）。`code` 为 mermaid 图源文本，页面打开时由官方 mermaid 全量包渲染（theme base + 实际色值随各风格深浅；sketch 风 `look: "handDrawn"`）；mermaid 未安装（缺 `renderer/node_modules/mermaid/dist/mermaid.min.js`）时降级显示图源、页面照常生成 |
| `codes` | `caption`、`panes` | `point` | 多栏并排代码，`panes: {title, lang, code}[]` |
| `steps` | `items` | `point` | 编号步骤，`items: {title, detail}[]`（字段是 `detail`；误写 `text` 时自动改名为 `detail` 并警告，两者都缺则报错。`flow.nodes`、`stack.layers`、`wireframe.regions` 同样必须写 `detail`）；也用于「需要你决定的事」（靠前）与「需要你做的事」（靠后） |
| `timeline` | `events` | `title` | 时间线排版组件（纵向轴线 + 时间点圆点 + 事件条目，不走画图库），用于时间经过 / 排查 / 复盘事件序列；`events: {time, text, tone?}[]`，`tone` 取 `ok` / `warn` / `bad` 给事件语义色、缺省主题强调色。阅读页时间线优先用本块，mermaid 的 `timeline` 语法不再用于阅读页；示例见 [blocks.md](blocks.md) timeline 块节 |
| `stack` | `caption`、`layers` | `point`、`note` | 叠放图，`layers[0]` 为最上层（优先级最高），`layers: {label, detail}[]`；`note` 标在箭头旁 |
| `wireframe` | `caption`、`regions` | `point` | 整页线框 ①–⑧，`regions` 依次对应页头、结论区、指标卡、正文面板、需要你做的事、出处、页脚、水印 |
| `image` | `caption`、`src` | `point`、`alt` | `src` 为本地文件路径（相对内容 JSON 所在目录；png/jpg/gif/webp/svg）或 `data:` URI，CLI 内联；远程 URL 拒绝 |
| `callout` | `tone`、`title`、`body` | | 提示框：`tone` 取 `warn`（警示 / 风险）、`info`（补充说明）、`ok`（已确认 / 正常）；`title` 提示标题、`body` 提示正文。整页 2–3 个以内，用法见 [blocks.md](blocks.md) callout 节 |

## 布局规则

- 按 `heading` 切面板，面板单栏纵排，阅读顺序即 `blocks` 顺序。
- 窗口 ≥1024px：左侧固定目录（每个带标题的 `heading` 一条，有 `conclusion` 时末尾加「结论」），点击跳到对应面板，滚动时高亮当前节；右侧正文。
- 窗口 <1024px：目录收进正文顶部可展开的「目录」，正文全宽。

## 示例

最小合法示例；块字段按上表增补。

```json
{
  "topic": "cache-choice",
  "type": "compare",
  "title": "会话缓存选型",
  "summary": { "point": "选 Redis", "rootCause": "多实例部署下进程内缓存无法共享会话", "text": "多实例部署要求共享会话，进程内 LRU 做不到。", "points": ["多实例共享是硬约束"] },
  "blocks": [
    { "type": "heading", "text": "对比" },
    { "type": "table", "caption": "两种方案", "columns": ["维度", "Redis", "LRU"], "rows": [["多实例共享", "支持", "不支持"]] }
  ],
  "references": [{ "text": "压测记录", "source": ".scratch/cache-choice/bench.log" }]
}
```
