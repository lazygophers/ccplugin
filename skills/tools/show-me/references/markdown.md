# show-me Markdown 输入语法

`show-me render page.md` 按扩展名读取本文语法（解析器 scripts/markdown.mts，测试 scripts/test-markdown.mts 逐条覆盖本文示例）；`.json` 照旧。模型写 Markdown，不写 JSON；标准 Markdown 照常写，图表用下面的扩展写法。
渲染器把 Markdown 解析成现有内容结构（scripts/show-me.mts::BLOCKS），排版和画图代码不变。

## 1. 页头：frontmatter

```markdown
---
title: 渠道在途请求自动冷却实现说明
type: code            # research | plan | compare | review | explain | report | spec | code
audience: backend     # 缺省按请求推断，见 SKILL.md
style: terminal       # 可选
commit: 0b2e841d9     # 可选，页头显示（工作区有改动时加 +dirty）；`path:行号` 引用按它校验（进 meta.commit）
topic: task-0512      # 可选，缺省取文件名（不含扩展名），须符合文件名规则
point: 开启后，单实例发现渠道在途数达到阈值，就让该渠道暂时退出选路。
summary: 在途请求指已交给渠道、尚未结束的请求。默认关闭，阈值默认 300。
points:
  - 控制台「通用设置」调整开关和阈值。
  - 自动冷却与手动强制冷却共用写入入口。
kpis:                 # 可选，2–4 个关键数字：名称 | 数值 | 单位 | 说明 | ok 或 bad
  - 默认阈值 | 300 | 个 | 单实例在途请求
  - 失败率 | 14 | % | 高于目标 5% | bad
  - 设置项 | 2 | 项
---
```

`point` 是一句话结论，`summary` 是摘要段（二者必填），`points` 最多 3 条，排查类可加 `rootCause`。`kpis` 每条写「名称 | 数值 | 单位 | 说明 | 好坏」，后三段可省。第五段只写 `ok`（好）或 `bad`（不好），中性就不写；要写好坏而没有单位或说明时，中间留空：`失败率 | 14% | | | bad`。拼图风按好坏给数字块上底色，其余外观不显示好坏。拼图风在页头旁画成大数字块（正文里写到同一个数和单位时可以点开逐处查看），阅读风、科研风画成一排数字，手绘风与程序员风不显示。`author` / `date` / `status` / `commit` 进 `meta`；`status` 写着「待…」（或 pending / review）、又有一节标题写明要读者决定（如「需要你决定」「待确认事项」）时，页头的状态可以点，直接跳到那一节；`conclusion`、`changes`（列表）同 JSON 顶层字段。frontmatter 只支持「键: 值」「- 列表项」「# 注释」和引号，不支持嵌套；未知键报错。`title` 缺省取正文第一个 `# 标题`；正文里其余 `# 标题` 是分部标题（level 1）。

## 2. 标准 Markdown（原样写）

| 写法 | 变成 |
|---|---|
| `## 标题`、`### 小节` | heading（`##` 开新面板，`###` 为下一级） |
| 普通段落 | paragraph |
| `- ` / `1. ` 列表 | list |
| 管道表格 | table；单元格以 `✓ ` `✗ ` `! ` 开头显示状态徽标 |
| `\`\`\`go` 代码块 | code |
| `![说明](相对路径.png)` | image（必须本地文件） |
| `> [!note] 标题` / `[!warn]` / `[!danger]` / `[!ok]` | callout |
| 行内 `代码`、**粗体**、[链接](url) | 原样 |
| 行内公式 `$T_0$`、独立公式 `$$ … $$` | 数学公式，见第 3 节 math |
| `[^1]` 脚注 | 进文末「出处」列表；定义写 `[^1]: 出处文字 | 来源`（来源是 URL、`file::symbol` 或命令），或 `[^1]: [文字](url)`；段落、列表、表格单元格、提示块、步骤、时间线里的 `[^1]` 显示成上标数字，点了跳到那条出处；标题、图名和图里的标记会去掉 |
| 以 `<标签` 开头的行 | html（安全 HTML 片段，见第 4 节） |
| 段首 `{代码事实}` / `{官方契约}` / `{未证实}` | 段落的证据徽标，见下 |

表格的 caption 必填，写在表格上一行的 `<!-- caption="…" point="…" -->`，可选 `note`、`mono="0,1"`（等宽列下标）。普通代码块可加 `mark=3,5-7` 突出几行，并须带 `caption` 或 `filename` 属性（render 要求每个 code 块有标题）。`## 标题 {appendix}` 标成附录节。出现 `#` 分部标题或 `###` 小节时，解析器给所有标题写显式 `num`（1、1.1 …），避免渲染器自动节号错位。

证据状态：段落开头写 `{代码事实}`、`{官方契约}` 或 `{未证实}`，渲染成段首小徽标，标记本身不进正文文字；表格行的第一格开头写同样的标记，该行首格前出现徽标。JSON 写法：段落 `"evidence": "代码事实"`，表格 `"evidence": ["代码事实", ""]`（与 `rows` 等长，空字符串表示无）。其它花括号开头的段落（如 `{条件?}`）不受影响。

示例：

````markdown
## 取证结论
{代码事实} 冷却开关默认关闭（`config/default.go` 里写死 false）。

{未证实} 线上是否被手动打开，还没有查到数据。
````

示例：

````markdown
## 结论先行
正文段落，带脚注[^1]。

### 小节

- 第一条
- 第二条

1. 步骤一
2. 步骤二

<!-- caption="三种方案对比" point="方案 B 最省" -->
| 方案 | 成本 | 风险 |
|---|---|---|
| A | 高 | ✗ 不可回滚 |
| B | 低 | ✓ 可回滚 |

```go caption="扫描入口" filename=scan.go
func Scan() {}
```

![架构图](arch.png)

> [!warn] 注意
> 默认关闭。

## 原始日志 {appendix}

[^1]: 项目来源 · PR #407 | https://example.com/pull/407
````

## 3. 扩展块：围栏代码块 + 块名

通用属性写在块名后：`caption="…"`（图题）、`point="…"`（读者该得出的结论，表和图建议都写）。
表格的 caption / point 写在表格上一行：`<!-- caption="…" point="…" -->`。

### flow：顺序流程，可带判断分支

````markdown
```flow caption="自动冷却流程" point="只有扫描采到的峰值会触发冷却"
(请求开始) -> 计数加 1
计数加 1 -> 定期扫描
定期扫描 -> {达到阈值且未标记?}
{达到阈值且未标记?} -> 写入冷却: 是
{达到阈值且未标记?} -> (等下一轮): 否
写入冷却 -> [失败] 记录告警
```
````

`(…)` 起止，`{…?}` 判断，`[失败]` 前缀标已证实的失败点，`: 文字` 是连线标签。同名节点合并；一行可连写 `A -> B -> C`（标签属最后一段）；单独一行 `名称 | 说明` 给节点补说明（flow 节点必须有 detail，缺省空串）。起止与判断写进节点 `shape` 字段（terminal / decision）；标题以 `?` / `？` 结尾的节点也按判断画。

画法：只画源里写出的边，不按节点顺序补边；互不相连的分量自动分开摆。形状：`(…)` 胶囊，判断六边形，`[失败]` 红框。线型：实线为主线；标签是「否 / 失败」类（否、否则、不是、不通过、失败、no、false、fail）的边画虚线；回边（指回更靠前层级的边）画点线；标签带底色小签，放在连线中段。

三个节点以上的流程图下方有「播放 / 上一步 / 下一步」，按节点在源里第一次出现的顺序走，所以按讲解顺序写节点。

### graph：分叉与合并（调用树、依赖、git 分支）

````markdown
```graph caption="模块依赖" direction=LR
relay -> inflight
relay -> model
inflight -> model: 读冷却池
```
````

不得成环。`direction`：LR（默认）或 TB。

### sequence：角色之间的消息往来

````markdown
```sequence caption="一次请求"
客户端 -> 网关: POST /v1/chat/completions
网关 -> 上游: 转发
上游 --> 网关: 流式返回
```
````

`->` 请求，`-->` 返回；每行必须有「: 消息」。输出为 mermaid sequenceDiagram 代码块。

### state：状态流转

````markdown
```state caption="路由状态"
Closed -> OpenCooldown: 达到阈值
OpenCooldown -> Closed: 到期 / 人工恢复
```
````

输出为 mermaid stateDiagram-v2 代码块；起止状态写 `[*]`。

### chart：数值图

````markdown
```chart kind=bar caption="各渠道在途数" unit="个" point="渠道 A 超阈值"
渠道, 在途数
A, 320
B, 120
```
````

数据写 CSV，首行表头，首列为类目，其余列为系列。首列的列名会显示在横轴与「数据」页，写成读者看得懂的名字（如「在线人数」）。`kind` 缺省 `bar`，选法与变种清单见 references/blocks.md「图表选择指南」。`variant` 写逗号分隔的变种（如 `variant=horizontal,stacked`）；`ma=5,20` 给 K 线均线周期；其余属性原样进块。纯数值图的数据列写了非数字时报错，变种与数据形状由 `render` 的校验再查一遍（报错带块序号和数据行号）。

`项, 值` 两列的 pie / donut / funnel / treemap / gauge 转成每项一个系列、`data` 一行；`sankey` / `graph` 每行 `A -> B: 值`（值可省）；`bundle` 每行 `组/名 -> 组/名`；韦恩图 `venn` 每行 `A: 30`、`A & B: 12`；无逗号且每行 `名称: 数值` 的数据（韦恩图等）原样保留名称、数值和缩进深度（`depth`）。

条形图与堆叠、对称条形、玉珏：

````markdown
```chart kind=bar variant=horizontal,stacked caption="各区季度销售" unit="万元" point="华东始终领先"
季度, 华东, 华北
Q1, 120, 80
Q2, 150, 95
```

```chart kind=bar variant=butterfly caption="年龄分布" unit="万人" point="女性在 60 岁以上更多"
年龄段, 男, 女
0-17, 12, 11
18-35, 30, 29
60+, 10, 14
```

```chart kind=bar variant=polar caption="渠道销量" unit="件" point="甲渠道最高"
渠道, 销量
甲, 30
乙, 22
丙, 15
```
````

折线、曲线、面积（四个点以上时图下方有滑块与播放按钮，逐点读数；手绘风除外）：

````markdown
```chart kind=line variant=smooth caption="周活跃" unit="人" point="持续上升"
周, 活跃
W1, 120
W2, 150
W3, 170
```

```chart kind=area variant=percent caption="流量构成" unit="%" point="移动端占比上升"
月份, 移动端, 桌面端
1月, 40, 60
2月, 55, 45
```
````

饼图变种、多层环（缩进树：`名称: 值`，子项多缩进两格；有子项的节点不写值）：

````markdown
```chart kind=pie variant=rose-area caption="告警来源" unit="条" point="接口层最多"
来源, 条数
接口, 30
存储, 12
缓存, 8
```

```chart kind=donut variant=nested caption="成本构成" unit="万元" point="人力占大头"
人力:
  研发: 40
  运维: 15
云资源:
  计算: 20
  存储: 8
```
````

瀑布图（`total` / `总计` / `合计` 行画合计柱，值留空；累计值始终 ≥ 0）与子弹图（6 列：项, 实际, 目标, 差, 良, 优）：

````markdown
```chart kind=waterfall caption="本月存量变化" unit="万元" point="扩容抵不住流失"
项, 增减
期初, 100
新增, 40
流失, -25
合计,
```

```chart kind=bullet caption="季度指标" unit="万元" point="收入接近目标，利润落后"
指标, 实际, 目标, 差, 良, 优
收入, 270, 250, 150, 225, 300
利润, 22, 26, 15, 22, 30
```
````

散点、气泡、分组（首列是 x；气泡第 3 列为大小，分组最后一列为组名）与日历热力图（`日期, 值`）：

````markdown
```chart kind=scatter variant=bubble,group caption="用户画像" unit="单" point="乙组客单价更高"
x, y, 大小, 组
1, 3, 10, 甲
2, 1, 40, 甲
3, 4, 25, 乙
```

```chart kind=heatmap variant=calendar caption="每日告警数" unit="条" point="月初集中"
日期, 次数
2026-01-01, 3
2026-01-02, 7
2026-01-03, 2
```
````

雷达、漏斗对比、进度环、横向箱线：

````markdown
```chart kind=radar variant=circle,filled caption="能力评分" unit="分" point="技巧最强"
对象, 速度, 力量, 耐力
甲, 80, 60, 70
```

```chart kind=funnel variant=compare caption="转化对比" unit="人" point="本期下单环节更好"
步骤, 本期, 上期
访问, 100, 90
注册, 60, 50
下单, 30, 28
```

```chart kind=gauge variant=progress caption="完成率" unit="%" point="已过七成"
指标, 值
完成率, 72
```

```chart kind=boxplot variant=horizontal caption="接口耗时" unit="ms" point="乙版本更稳"
序号, 甲版本, 乙版本
1, 12, 10
2, 15, 11
3, 14, 13
4, 30, 12
```
````

扩展图表（词云、区间柱、分段环、韦恩图、边捆绑；各自数据形状见 references/blocks.md「图表选择指南」）：

````markdown
```chart kind=wordcloud caption="高频词" unit="次" point="增长与留存最常被提到"
词, 权重
增长, 96
留存, 80
转化, 72
```

```chart kind=bar variant=range caption="月温度范围" unit="℃" point="温差随月份拉开"
月, 最低, 最高
一月, 3, 11
二月, 5, 13
```

```chart kind=donut variant=segmented caption="阶段进度" unit="段" point="开发过半"
阶段, 完成, 总数
开发, 5, 10
```

```chart kind=venn caption="人群重叠" unit="人" point="A 与 B 重叠 8 人"
A: 30
B: 20
A & B: 8
```

```chart kind=bundle caption="模块调用" point="后端 Go 是枢纽"
前端/React -> 后端/Go
后端/Go -> 数据/Kafka
数据/Kafka -> 后端/Go
```
````

水波、小提琴、等高线、阶段、河流、旭日（数据形状见选图指南）：

[→L3]
```chart kind=liquid caption="完成率" unit="%" point="迁移完成七成"
项, 值
迁移, 72
```

```chart kind=violin caption="接口耗时分布" unit="ms" point="乙组更集中"
序号, 甲组, 乙组
1, 12, 20
2, 15, 22
3, 14, 21
4, 30, 23
5, 18, 22
6, 16, 24
```

```chart kind=contour caption="请求体大小与耗时" unit="ms" point="密集区在小请求"
大小, 耗时
1, 2
2, 3
2, 2
3, 4
3, 3
4, 5
8, 9
9, 8
10, 10
```

```chart kind=stage caption="睡眠分期" unit="小时" point="深睡集中在前半夜"
阶段, 开始, 结束
浅睡, 0, 1
深睡, 1, 3
浅睡, 3, 5
```

```chart kind=themeRiver caption="流量构成" unit="万" point="移动端逐月扩大"
月份, 移动, 桌面
2026-01, 10, 20
2026-02, 15, 18
2026-03, 22, 15
```

```chart kind=sunburst caption="成本层级" unit="万元" point="研发占比最高"
研发:
  前端: 10
  后端: 20
运维:
  监控: 5
```

缺省变种可省略：`bar` 的 `grouped`、`line` 的 `straight` 与不写相同；饼图 `half`（半环）、`rose-radius`（半径玫瑰），漏斗 `pyramid`（金字塔）：

```chart kind=pie variant=half caption="告警来源" unit="条" point="接口层最多"
来源, 条数
接口, 30
存储, 12
```

```chart kind=pie variant=rose-radius caption="告警来源" unit="条" point="接口层最多"
来源, 条数
接口, 30
存储, 12
```

```chart kind=funnel variant=pyramid caption="转化" unit="人" point="下单环节流失最多"
步骤, 值
访问, 100
注册, 60
下单, 30
```

K 线（成交量、均线；`日期, 开, 收, 低, 高[, 量]`）、竖向桑基、环形关系图、多层矩阵树：

````markdown
```chart kind=candlestick variant=volume,ma ma=3,5 caption="股价" unit="元" point="均线上穿后走强"
日期, 开, 收, 低, 高, 量
D1, 10, 11, 9, 12, 100
D2, 11, 12, 10, 13, 120
D3, 12, 11, 10, 13, 90
D4, 11, 13, 10, 14, 150
```

```chart kind=sankey variant=vertical caption="流向" unit="个" point="多数走到 D"
A -> B: 30
A -> C: 10
B -> D: 25
```

```chart kind=graph variant=circular caption="依赖" unit="" point="C 被两处依赖"
A -> C: 3
B -> C: 2
```

```chart kind=treemap caption="代码量" unit="行" point="后端接口最多"
后端:
  接口: 30
  存储: 12
前端:
  页面: 18
  组件: 9
```
````

### math：数学公式

写 LaTeX。单独一行 `---` 之后每行「符号 | 说明」：指到哪个符号，公式里同一个符号就亮起来；拼图风里两处同色。

````markdown
```math caption="任意时刻的温度"
T(t) = T_\text{室} + (T_0 - T_\text{室})\,e^{-kt}
---
T_0 | 起始温度，90 ℃
T_\text{室} | 室温，25 ℃
k | 降温快慢
```

不需要标题和说明时写在两行 `$$` 之间：

$$
E = mc^2
$$

行内写 $T_0$ 就行。
````

行内公式：开头的 `$` 后面、结尾的 `$` 前面不能是空白，结尾的 `$` 后面不能是字母或数字，所以「$5 和 $6」不会当成公式；不是公式却成对出现的 `$` 放进反引号。流程图节点、图表标签里不解析公式。生成页面时就转成浏览器自带的数学排版（MathML），不联网、不带字体。

### embed：把另一份 Markdown 排进来

````markdown
```embed src=notes/冲煮记录.md caption="当天的笔记"
```
````

标题、列表、表格、代码、图、公式都按当前外观排版，图表编号接着外面往下排，里面的标题不进目录。那份文件不用改：页头整段跳过，表格与代码不要求 caption，图片按那份文件所在目录找，远程图片换成文字链接。`src` 先按内容文件所在目录、再按项目根查找，须在项目内。没有文件时也可以把正文直接写在围栏里，外层围栏用四个反引号。不能再套一层。想展示 Markdown 源码本身时用普通 `md` 代码块。

### timeline：时间顺序事件

````markdown
```timeline
2026-12-01 | 提交 PR #407
2026-12-03 | 补告警
```
````

### steps：操作步骤、待拍板事项

````markdown
```steps
打开通用设置 | 勾选「在途冷却」
填阈值 | 建议从 300 开始
```
````

每行 `标题 | 说明`，两段都要有（steps / stack / wireframe 同；子项字段是 detail）。

### kv：键值、配置、术语

````markdown
```kv caption="设置项"
inflight_cooldown_enabled | false | 总开关
inflight_cooldown_threshold | 300 | 单实例阈值
```
````

kv 每行 2 或 3 段时表头缺省为「键 \| 值」「键 \| 值 \| 说明」，其他列数写 `columns="列1,列2,…"`。时间线每行可加第三段 `ok` / `warn` / `bad`。

### diff：前后差异

````markdown
```diff caption="改动" file=controller/relay.go
-  callDuration := doRelay(c)
+  callDuration := trackedAttempt(c, info, ch.Id, doRelay)
```
````

无 `@@` 行时按行首 `-` / `+` / 空格拆成 before / after；有 `@@` 行则整段当 unified diff。`view=split` 可选。

### stack：分层结构

````markdown
```stack caption="分层"
接口层 | router、controller
服务层 | service/inflight
存储层 | options、cooling_channels
```
````

### wireframe：界面草图

````markdown
```wireframe caption="设置页"
顶栏 | 标题、保存按钮
表单 | 开关、阈值输入框
```
````

### codes：多个代码标签页

````markdown
```codes caption="两种写法"
--- go | 后端
func Scan() {}
--- jsx | 前端
<Form.InputNumber />
```
````

### 引用项目代码

````markdown
```code src=../src/metrics.go lines=32-65
```
````

`src` 先按内容文件所在目录解析，找不到再按项目（git 仓库）根目录解析：内容放在 `.scratch/<topic>/reports/` 时直接写仓库根相对路径（`skills/tools/show-me/scripts/markdown.mts`），不必写 `../../../`；两处都没有时报错并列出两个候选路径，文件须在项目根内。CLI 读出这几行填进去；`caption` 缺省取 `src:lines`，`lang` 缺省取扩展名，正文必须为空。正文、表格、出处里形如 `path:行号` / `path:起-止` 的行内代码（扩展名限常见源码与文档，`host:port` 不算）会被校验：frontmatter 写了 `commit` 时按 `git show <commit>:<path>` 核对，没写时读工作区文件；文件不存在或行号越界时在 stderr 警告并给出内容文件行号（JSON 输入给块路径），不阻断渲染。`commit` 显示在页头，`git status --porcelain` 非空时写成 `<commit>+dirty`。

围栏首词不是块名时按代码语言处理（` ```go `）；首词像块名却不在表内（如 gantt、pie、venn），或带 caption / point 属性而首词不是常见语言名，报「未知块名」。

### mermaid：其余图（甘特图等）

````markdown
```mermaid caption="排期"
gantt
  ...
```
````

只在上面的块都表达不了时用；页面会因图形库增大约 2.2MB。

## 4. 安全 HTML 片段

允许安全 HTML 片段：以 `<标签` 开头的行（到空行结束；`<details>` 这类标签没配平时空行不结束）成 `html` 块，渲染器原样插入。清理在 CLI 侧按白名单做，JSON 里直写的 `{"type":"html","html":"…"}` 同样清理。

- 允许的标签：`details`、`summary`、`kbd`、`sup`、`sub`、`br`、`hr`、`mark`、`abbr`、`table` / `thead` / `tbody` / `tfoot` / `tr` / `th` / `td` / `caption`、`ul` / `ol` / `li`、`dl` / `dt` / `dd`、`p`、`strong` / `b` / `em` / `i` / `u` / `s` / `del` / `ins`、`small`、`q`、`cite`、`code`、`pre`、`blockquote`、`span`、`a`、`img`。
- 允许的属性：`title`、`lang`、`dir`；`details` 的 `open`；`th` / `td` 的 `colspan` / `rowspan` / `align`；`ol` 的 `start`；`a` 的 `href`（只放行 `http(s)://`、`mailto:`、`#锚点`）；`img` 的 `src` / `alt` / `width` / `height`。
- 去除：`script`、`style`、`iframe`、`object`、`embed` 等不在白名单的标签（前几个连内容一起去掉），所有 `on*` 属性与 `style` / `class` / `id` 属性，`javascript:` / `data:` 链接，远程图片（`img` 只留 `data:image/…` 本地内联图，其余整个去掉），HTML 注释。被去掉的内容在 stderr 警告。外链 `<a href="https://…">` 保留。
- 只有行首的 HTML 被识别；行内混写的 `<kbd>` 等标签（句子中间）按普通文字显示。HTML 片段里不再解析 Markdown 语法，要加粗写 `<strong>`。

示例：

````markdown
## 操作说明
<details><summary>展开快捷键</summary>
<p><kbd>Ctrl</kbd> + <kbd>K</kbd> 打开命令面板。</p>
</details>
````


## 5. 不变的部分

- 风格、受众、水印、体积上限、版本号与 --replace 规则不变。
- 只改一节：`show-me render page.md --patch "节标题" --replace <旧页.html>`。CLI 读出旧页内嵌的源数据，只把 `page.md`（或 `.json`）里同名一节换进去，其余各节、页头与摘要保持旧页原样，再原地重渲染（版本号不变）。「节」指一个 heading 块到下一个 heading 之前的内容；旧页或新文件里找不到该节时退出码 2，内容文件与旧页都不改动。必须与 `--replace` 同用。
- 原 JSON 输入保留兼容，`render` 按扩展名区分 .md / .json。
