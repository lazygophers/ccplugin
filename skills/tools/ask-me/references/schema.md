# Ask Me JSON 协议

字段清单、类型、必填与否**看 schema，不看本文**：

- [questionset.schema.json](questionset.schema.json) —— 传给 UI 的问题集（你要写的那个文件）
- [answerset.schema.json](answerset.schema.json) —— 用户提交回来的答案
- [example-question-set.json](example-question-set.json) —— 可直接复制改字段的起手模板（单选 / 多选 / 自由文本各一题）

两份 schema 是 JSON Schema 2020-12，每个字段带中文 `description`，直接读就是字段说明。本文只讲 schema 表达不了的部分：**为什么这样写**、跨字段的硬规则、页面上的实际行为。

`scripts/self-test.mjs` 会拿同一批样例同时喂给 schema 和运行时校验，比对判定是否一致——照 schema 写出来的 JSON 不会在运行时被拒。

## 两层校验的分工

结构错误（漏字段、类型不对、选项不足两个、`reason` 没配 `recommended`）schema 拦得住。下面这些是**跨字段规则**，schema 表达不了，由 `ask-me.mjs` 在建提问时校验，报中文错误、一次列全：

- `showWhen.questionId` 只能指向**排在它前面**的题。
- `showWhen` 的匹配方式要配得上被指向那道题的类型。
- `showWhen.optionIds` 里的选项 id 必须真实存在于被指向的题里。
- `showWhen.matches` 必须是合法 JS 正则。
- 单选题最多认一个推荐项，多写的会被静默丢掉徽标（不报错）。
- 旧版字段（`sessionId` / `roundNumber` / `basedOnRound` / `sessionTitle` / `sessionSummary` / `sessionBackground`）已移除，写了直接报错指路。

运行时还会对缺省值做归一：`title` 省略时取 `text` 首个非空行，多选题的 `minSelections` 省略时为 `required ? 1 : 0`，`maxSelections` 省略时为选项总数，文本题 `maxLength` 省略时为 4000。

## 一次提问（Ask）：单层结构

没有 Session 和轮次，每次 `ask` 就是一次独立提问，id 由 CLI 自动生成。

```json
{"schemaVersion":"1.0","projectName":"personal-workbench","title":"个人工作台需求确认收集","summary":"收集个人工作台的目标、模块和交互需求","background":"已有一版命令行工具，这次要把它做成可视化工作台，先定首页与首期模块。","purpose":"确认工作台的核心目标","wake":{"mode":"manual","provider":null,"sessionRef":null,"cwd":null},"questions":[]}
```

上下文字段的作用是让用户**不看对话就知道这是在问什么项目、为什么问**。`background` 尤其要写：它是左栏「本次背景」，用户全程都能看到，右上角有独立按钮可放大预览。但也别把整份方案倒进去——左栏太长会把答题区挤走，用户要滚动才能对照，写三五句能定位问题的就够，细节放到对应那道题的 `background` 里。

同一任务的后续追问、更正、补充，都是**再发起一次新的 ask**（新的 JSON、新的 id），已提交的答案不会被覆盖。

## Question：三件事

每道题三件事：**问什么**（`text`）、**给哪些选项**（`options`）、**怎么答**（`type`）。

```json
{"id":"primary_goal","type":"single","title":"首版目标","text":"## 首版最重要的目标是什么？\n\n请选择一个**最优先验证**的方向。","background":"用户反馈最集中的一条是「打开之后不知道今天该做什么」。","required":true,"options":[{"id":"daily_goal","text":"每日聚焦","description":"集中展示今天最该处理的事项。","recommended":true,"reason":"首版先解决高频、明确的每日决策问题。"},{"id":"knowledge_hub","text":"知识聚合","description":"统一查找笔记、文档与上下文。"}]}
```

`text` 一个字段装下问题本身和它的描述，不要拆。`title` 只是左栏导航用的短标题——正文以 Markdown 标题或表格开头时必须显式写，否则左栏会显示 `## 首版最重要的目标是什么？` 这种带井号的原文。

### 必填与选填

`required` 省略即 `true`。允许留空的题**必须显式写 `false`**，页面据此把「必填」徽标换成「选填」。

**不要在 `text` 里写「（可留空）」代替它**——那行字不影响校验，徽标还是「必填」，留空照样挡提交，用户只能被迫编一句。「还有别的补充吗」「其他备注」「可选参数」这类问题一律 `type: "text"` + `"required": false`。选择题同样吃 `required: false`：不选任何选项也能提交。

### 选项

选择题至少要 2 个选项，只有一个候选的确认题改成 `type: "text"`，或者干脆在对话里问。

**选择题没有「其他」选项。** 预设之外的答案由每题的补充说明承载，所以选项只列真正互斥的几种，不要凑「其他」。

推荐标记（`recommended` + `reason`）只做视觉提示：加徽标、附一条推荐原因。**它们不会预选任何答案**——一道题只有在用户真的点过、选过或输入过之后才算已答，未作答的必填题会挡住提交。

### 单选

```json
{"id":"q1","type":"single","text":"首页结构\n\n选择一种主要组织方式。","options":[{"id":"dashboard","text":"仪表盘","description":"集中展示核心状态","recommended":true,"reason":"更适合快速查看整体状态"},{"id":"list","text":"列表","description":"按时间排下来"}]}
```

单选可以反悔：再点一次已选中的选项就清空，回到未作答状态。

### 多选

```json
{"id":"q2","type":"multiple","text":"首期模块\n\n选择首期必须具备的模块。","required":true,"minSelections":1,"maxSelections":3,"options":[{"id":"tasks","text":"任务","description":"待办与进度","recommended":true,"reason":"任务是工作台的主入口"},{"id":"notes","text":"笔记","description":"知识沉淀"}]}
```

### 自由文本

```json
{"id":"q3","type":"text","text":"成功标准\n\n描述上线后的成功标准。","required":true,"recommendedDraft":"每天可以在一个页面完成工作安排和回顾。","recommendationReason":"可直接观察和验证","multiline":true,"maxLength":2000}
```

`recommendedDraft` 填成输入框的 placeholder，`recommendationReason` 显示为一条推荐理由横幅。两者同样不会预填答案。

## 条件题（分支）

`showWhen` 让一道题只在前面某题答成指定样子时才出现。用户在页面上选完，后续题**当场增量出现或消失**——只增删这几张卡，页面不重建，其余题的输入、滚动位置、已渲染的图表都不受影响。

```json
{"id":"q2","type":"text","text":"迁移窗口","showWhen":{"questionId":"q1","optionIds":["migrate"]}}
```

一个 `showWhen` 只盯**一道**题，命中任一条件即显示。分支树靠链式依赖搭：`q3` 依赖 `q2`、`q2` 依赖 `q1`；父题不可见时子题一并不可见。顺序即依赖序，所以不存在环。

| 触发源题型 | 可用的匹配方式 | 写法 |
|---|---|---|
| `single` / `multiple` | `optionIds` | `{"questionId":"q1","optionIds":["a","b"]}`——多选题取交集，勾中任一即命中 |
| `text` | `answered` | `{"questionId":"q1","answered":true}`——输入框非空 |
| `text` | `contains` | `{"questionId":"q1","contains":["超时","timeout"]}`——命中任一关键词，忽略大小写 |
| `text` | `matches` | `{"questionId":"q1","matches":"^ERR-\\d+$"}`——JS 正则，无 flags，要忽略大小写就写 `[Tt]` 或改用 `contains` |

四种匹配方式**只能写一种**，多写会被拒收。

匹配只看主回答：选择题看选中的选项，文本题看输入框。**补充说明不触发分支**——否则用户写完一句备注会突然冒出新题。

隐藏题的语义：

- 不校验 `required` / `minSelections`，隐藏的必填题挡不住提交。
- 不进 `answers.json`；它们的 id 集中列在 `hiddenQuestionIds` 里。
- 用户来回切分支时，已填的内容留在页面上，切回来不用重答，但只要提交时是隐藏的就不会提交。

## 页面的答题动线

- 打开页面后，视口停在**第一道未答题**上。
- 答完一道**单选**题，页面自动移到下一道未答题；多选和文本题不自动前进，用户还要继续选、继续写。
- 触发分支的单选题选完后，新出现的条件题就是下一道未答题，用户被直接送到它上面。

## 富文本：Markdown 与 Mermaid

顶层的 `background`、问题的 `text` 和 `background` 同时支持 Markdown 和 Mermaid；选项的 `description` 只支持 Markdown（不渲染 Mermaid：一选项一张图会挤得没法比较）。

Markdown 按 GFM 渲染：标题、粗体、斜体、行内代码、代码块、有序/无序列表、链接、引用、分隔线、表格。换行按原样换行（`breaks: true`），不用为了断行补两个空格。渲染结果经 DOMPurify 净化，脚本和事件属性会被剥掉。

### 本地文件链接

**提到文件就把它写成链接**，别只写一个光秃秃的路径。写法就是普通 Markdown 链接，路径相对工作区根目录，也可以写绝对路径或 `file:///…`：

```json
{"id":"q-scope","type":"single","text":"按[审计报告](.scratch/model-audit.html)的结论，先修哪一类\n\n背景见 [设计说明](docs/adr/0007-routing.md)。","options":[{"id":"opt-a","text":"先修路由"},{"id":"opt-b","text":"先修缓存"}]}
```

点开在表单页里弹层预览，不离开表单：`.md` 按 Markdown 渲染（mermaid 图表照常），`.html` / `.pdf` 在内嵌 iframe 里打开（`.html` 完整跑脚本），图片直出，`.json` / `.yaml` / `.csv` / `.txt` / `.log` 显示原文代码块。弹层带缩放和「新标签打开」——按钮走默认浏览器那套，地址是真 `file://`。链接尾部有 `↗` 标记，鼠标悬停显示完整绝对路径，右键「复制链接」拿到的是 `file:///…`。

写 `notes.md#2-节点体系` 这种带锚点的链接也可以，`#` 之后那截不会被当成文件名。锚点会拼到 `.html` / `.pdf` 预览的 iframe 地址上，网页里的锚点照常跳。

「新标签打开」在 macOS 上多绕了一步：`open` 会按文件类型挑程序，`.md` 落到编辑器；它打开 `file://` 时还会把 `#锚点` 剥掉（`open`、`open -u`、`open -a <浏览器>` 三种写法实测都一样）。所以固定先问 LaunchServices 默认浏览器是谁，再用 AppleScript 把整条 URL 投给它。查不到默认浏览器才退回 `open`，那时 `.md` 会回到编辑器、锚点会丢，但文件照常打开。

不设扩展名白名单：任何存在的文件都能点——`.sql`、`.sh` 这类不在上面渲染清单里的扩展名，弹层按纯文本直出原文，「新标签打开」交给系统按扩展名挑程序。注意兜底路径上的 `open` 在 macOS 上对 `.app` / `.command` 这类会真的启动程序——正文里的链接别指向这类文件。

原理：浏览器禁止 `http://` 页面跳 `file://`（实测 `window.open('file://…')` 返回 `null`，不开标签），所以链接的 `href` 只负责显示和复制。点击被拦下来改成请求本服务的 `/preview` 路由取内容，在页内弹层渲染；弹层里的「新标签打开」才走 `/local`，由服务端把 `file://` URL 投给默认浏览器（macOS 走 AppleScript，Windows `cmd /c start`、Linux `xdg-open` 兜底）。服务只绑 `127.0.0.1`，能连上的就是本机。`.html` / `.svg` 的预览响应不挂 CSP 和 `X-Frame-Options`——否则 iframe 拒嵌、内联脚本被掐死；其余响应照挂全套安全头。文件不存在时页面弹提示条显示完整路径，不会静默；服务端同时把这些 4xx 和页面端报错记进运行日志（`/tmp/ask-me.log`）。系统打开器起不来时 `/local` 回 500 而不是 200。

调试或换打开方式时设 `ASK_ME_OPENER=<命令>` 覆盖上面那三个默认值。

代码块按围栏上标注的语言高亮（` ```ts `、` ```python `、` ```sql ` 等，highlight.js 的语言名）。不标语言、或标了它不认识的名字，就保持素色。配色跟随所在底板，不会在黄色左栏里蹦出一块深色代码。

图表写成 ` ```mermaid ` 代码块嵌在文本里，其余文字照常显示：

```json
{"id":"q-flow","type":"single","text":"选哪条链路\n\n两条路线的差异：\n\n```mermaid\nflowchart TD\n  S[启动] --> D{有缓存?}\n  D -->|有| H[直接渲染]\n  D -->|无| N[下载后渲染]\n```\n\n右边那条首次会慢。","options":[{"id":"opt-a","text":"方案甲"},{"id":"opt-b","text":"方案乙"}]}
```

图表配色跟随界面的明暗主题。**表格和代码块可以点击放大**，左栏「本次背景」用右上角的独立按钮放大，进的是**阅读模式**：文字保持原尺寸、可选中复制，舞台直接滚动，里面嵌的表格和代码块还能再点开各自的缩放预览（滚轮缩放、拖拽平移）。`Esc` 或点击空白处关闭。

渲染组件（Mermaid、marked、DOMPurify、highlight.js）由 `package.json` 管理，在 skill 目录安装（包管理器按 pnpm > yarn > npm 探测，如 `npm install --prefix <skill目录>`）；页面需要时从本地包加载，安装后可离线使用。依赖缺失时 CLI 与页面按探测到的包管理器提示安装命令，正文退回纯文本显示，图表显示错误原因和源码，不影响答题和提交。

## AnswerSet（答案集）

结构见 [answerset.schema.json](answerset.schema.json)。

```json
{"schemaVersion":"1.0","submissionId":"submit-generated-id","askId":"a1b2c3d4e5f6","submittedAt":"2026-08-10T15:30:00.000Z","hiddenQuestionIds":[],"answers":[{"questionId":"q1","selectedOptionIds":["dashboard"],"customText":"","supplementaryText":"希望首页优先展示今天的任务。"},{"questionId":"q3","selectedOptionIds":[],"customText":"每天使用至少两次。","supplementaryText":""}]}
```

读答案时要知道的三件事：

- `answers` 只包含提交时可见的题。少了几条是分支没走到，不是用户漏答——被跳过的题的 id 在 `hiddenQuestionIds` 里。
- `customText` 只对文本题有效，是该题的主回答。选择题的 `customText` 恒为空。
- `supplementaryText` 每道题都可能有，上限 2000 字符。它既是补充上下文，也是「预设选项都不合适」时的自由答案——所以别只看 `selectedOptionIds` 就下结论。

`answers.json` 提交后即不可变。需要更正或补充时再发起一次新的 ask。

## 状态

一次提问：`waiting_for_user` → `submitted` → `completed` / `cancelled`；`waiting_for_user` 满 24 小时无人提交则转为 `expired`（按 `createdAt` 判定，重启、换浏览器后仍准确），过期的表单拒绝提交。

## 服务生命周期

常驻服务由 `ask` 和 `create` 自动拉起，也自动退出，不需要手动管理进程：

- 只要还有任何 `waiting_for_user` 的提问，服务一直运行；待答表单过期后视同没有待答，服务按空闲规则退出。
- 全部答完后，再有 24 小时无 HTTP 请求即退出。`ASK_ME_IDLE_TIMEOUT_MINUTES` 或 `serve --idle-timeout <分钟>` 可改这个时长。
- 数据目录被删除时立即退出。
- idle 退出（或收尾清空所有提问）时会把数据目录一并删掉。
- `complete` 和 `cancel` 会在没有任何提问等待作答时当场停掉服务，返回值里的 `serverStopped` 表示是否真的停了。
