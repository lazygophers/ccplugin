# show-me

> 把给人读的产物（调研报告、技术方案、对比选型、评审结论、原理图解、进度报告、规格说明）排成一页离线 HTML 阅读页。

模型只写一份内容（默认 Markdown，兼容 JSON），`show-me render` 把它注入预编译渲染器，写出单文件 HTML（离线可开；体积上限 1.5MB，不含按需内联的图形库）。排版、配色、图表、页脚与水印由渲染器负责，不在现场构建前端、不手写 HTML/CSS。拼图风（默认）把每样内容排成大圆角色块，目录是页头下方一条随滚动固定的横栏；其余四种风格版式统一：宽屏（≥1024px）左侧固定目录（按节标题生成、点击跳转、高亮当前节）+ 右侧单栏正文，目录可整栏收起（记在 localStorage），有下级的条目可单独收起；窄屏目录收进固定在屏幕顶端的「目录」一行，滚动后显示当前节名，点选后收起。阅读工具栏宽屏固定在左侧目录栏底部、窄屏收进顶部「目录」一行右侧的「工具」按钮（另有「回到开头」）：字号 A− / A+（显示当前百分比，图里的字一起缩放，localStorage 持久化）、「复制源数据」（复制内嵌的完整内容 JSON，可再交给 `show-me render` 重渲染）、界面语言切换，拼图风与阅读风另有动效开关（默认跟随系统的「减少动态效果」设置）；目录、按钮、图表编号等界面文字默认跟随浏览器语言（中文显示中文，其他显示英文），读者切换后记在 localStorage，报告内容不翻译。手机上图先整张显示，点「放大查看」看细节；行数多的表先显示前几行（按列数定为 10 / 5 / 3 行），点按钮展开；宽屏上长表的表头随滚动固定在顶端。带 `#节` 的地址打开后停在该节，附录自动展开；打印（@media print）时工具栏与按钮隐藏、附录全部展开、图不跨页。

项目主页：[lazygophers/ccplugin](https://github.com/lazygophers/ccplugin/blob/master/README.md)

## 安装

```bash
npx skills add lazygophers/ccplugin --skill show-me -g
```

需要 Node.js；渲染器已按风格预编译为 `assets/renderer-tiles.html` / `renderer-paper.html` / `renderer-reader.html` / `renderer-sketch.html` / `renderer-terminal.html`，安装后无需构建。

### 运行方式与包管理

`scripts/show-me.sh` 是统一入口，负责 Node 选路与包管理探测：

- **Node 选路**：`mise exec node@24` → `nvm exec 24`（含 `. "$NVM_DIR/nvm.sh"` 回退）→ PATH 里的 `node` 兜底。
- **包管理**（`sh scripts/show-me.sh pm` 打印）：`pnpm` > `yarn` > `npm`，按 PATH 里存在哪一个。

### 公式、嵌入与逐步播放

公式写 LaTeX（`math` 块、`$$`、行内 `$…$`），生成页面时由 `renderer/node_modules/katex` 转成浏览器自带的 MathML，页面不联网、不带字体。`embed` 块把另一份 Markdown 按当前外观排进来。流程图可逐步播放，折线与面积图可拖动滑块读数（手绘风除外），都由读者点按钮开始。

### 图表依赖（按需内联，不进 git）

`chart` 块支持 26 种 `kind`（柱 / 条形 / 对称条形 / 玉珏、折线 / 曲线 / 面积、饼 / 环 / 玫瑰、桑基、散点 / 气泡、热力 / 日历热力、漏斗、仪表盘、矩阵树、旭日、箱线、K 线、河流、关系图、瀑布、子弹、词云、水波、小提琴、等高线、阶段、韦恩、边捆绑、雷达）及各自变种，选法见 references/blocks.md「图表选择指南」。`chart` 块 `kind` 缺省 / `bar` 在 paper 和 sketch 风格由模板自绘；其余情况走 ECharts 按需包（SVG 渲染，sketch 风另用 svg2roughjs 转手绘）。`mermaid` 块走官方 mermaid 全量包。第三方库按需内联：ECharts 使用 renderer 构建的 `renderer/dist/lib-echarts.js`，其余从 `renderer/node_modules/` 读取官方 dist；缺失时相关块降级显示。图表库与 mermaid 压缩后写进页面，第一屏文字画出来之后才解开执行。安装一次即可（按 `show-me.sh pm` 探测到的包管理器执行）：

```bash
sh <skill目录>/scripts/show-me.sh pm   # 打印 pnpm / yarn / npm
pnpm --dir <skill目录>/renderer install   # 或 yarn --cwd … / npm --prefix …
```

## 用法

在对话里让 Claude 写报告、讲原理或画图时自动触发；也可手动渲染（`show-me.sh` 按 mise > nvm > PATH node 选路）：

```bash
sh scripts/show-me.sh show-me.mjs render .scratch/<topic>/reports/<topic>.md
# stdout: {"path": "<绝对路径>", "style": "sketch", "version": 1}
```

内容默认写 Markdown（`.md`，frontmatter 必填 `title`、`type`、`point`、`summary`，语法见 [references/markdown.md](references/markdown.md)），写到 `.scratch/<topic>/reports/<topic>.md`，与默认产物目录同目录；`render` 按扩展名区分，`.json` 照旧（必填 `topic`、`type`、`title`、`summary`、`blocks`、`references`，字段见 [references/content-schema.md](references/content-schema.md)）。`topic` 使用所属 feature 目录名。同一 topic 再次渲染写成 `<topic>-v2.html`…，旧版保留。

### 五种风格

| 风格 | 取值 | 适合 |
|---|---|---|
| 拼图风 | `tiles` | 大部分场景（内置默认）：图、代码、公式、表格多的报告 |
| 阅读风 | `reader` | 以长段文字为主的方案、对比、讲解 |
| 科研风 | `paper` | 调研、规格、评审 |
| 手绘风 | `sketch` | 原理讲解、复盘 |
| 程序员风 | `terminal` | 技术方案、代码相关进度 |

决定顺序：`--style` 参数 > 内容的 `style` > 配置 `byType[type]` > 配置 `style` > `tiles`（内置默认拼图风）。页面只打包选中的那一种风格，没有风格切换；换风格要重新渲染。

## 配置

| 层 | 位置 |
|---|---|
| 项目级 | `<项目根>/.claude/.show-me/config.json` |
| 系统级 | `~/.claude/.show-me/config.json`（环境变量 `SHOW_ME_HOME` 可覆盖目录） |

项目级优先于系统级，两份都可不存在。`theme` 定页面明暗：`dark`（默认）/ `light` / `auto`（跟随读者系统设置），生成时定死、页面不放切换按钮，例如 `show-me config set theme light`。`author` 是作者数组（也接受旧的单个对象），如 `[{"name":"张三","url":"https://github.com/…"},{"name":"李四","avatar":"wechat"}]`，作者名只在页头作者处出现一次（各自带 `url` 链接、用「、」分隔）；每位可写 `avatar` 头像（内置名如 `github` `gitlab` `qq` `wechat` `飞书` `tg`、http(s) 图片 URL、内联 `<svg>` 或文件路径），省略时按 `url` 域名自动配内置图标，图标下载缓存到系统临时目录 `show-me/icon/` 并内联进页面，生成的 HTML 仍是离线单文件，下载失败只警告、该作者不显示头像；显性水印默认关闭（`show-me config set watermark.visible.enabled true` 开启，开启后 `{author}` 同样用「、」连接），隐水印默认开启。默认配置模板见 [assets/config.template.json](assets/config.template.json)，配置项、合并与校验规则见 [references/config.md](references/config.md)。

## 命令

| 命令 | 作用 |
|---|---|
| `render <content.md \| content.json> [--out <file> \| --replace <file> [--patch '节标题']] [--no-open] [--style tiles\|paper\|reader\|sketch\|terminal] [--audience <受众>] [--no-brief] [--lint off\|warn\|strict]` | 渲染页面；`--replace` 原地覆盖不升版本，`--patch` 配合 `--replace` 只把内容文件里同名一节换进旧页，`--no-brief` 关闭多图少字检查（全页没有图或表才警告，`type: code` 不检查），`--lint` 设文字检查档位（默认 `warn`） |
| `decode <file \| ->` | 从 HTML、粘贴文本（`-` 读 stdin）或 PNG 读出隐水印载荷 |
| `config [show]` | 打印合并后的配置与每个键的来源 |
| `config list` | 人读格式：每个配置项一行（生效值、来源 项目/全局/默认、全部可选值） |
| `config get <key>` | 读取单个键（点路径，如 `watermark.visible.text`） |
| `config set <key> <value> [--project]` | 写入系统级（默认）或项目级配置 |
| `config unset <key> [--project]` | 删除该层的该键 |

退出码：0 成功，2 输入或配置错误，1 内部错误。

## 目录结构

```text
show-me/
├── SKILL.md              # skill 入口（触发条件与主流程）
├── scripts/              # show-me.mjs CLI 与 self-test.mjs 自测
├── assets/               # 预编译渲染器 renderer-<风格>.html、默认配置模板
├── references/           # 内容 schema、块清单、各风格说明、配置、水印、维护说明
├── renderer/             # 渲染器源码（React + Vite），改样式时重建
└── evals/                # 评测用例
```

## 文档

- [SKILL.md](SKILL.md)：触发条件、主流程、写内容的规则
- [references/content-schema.md](references/content-schema.md)：内容 JSON schema 与示例（兼容输入）
- [references/blocks.md](references/blocks.md)：内容块清单（块 → 用途 → 必填字段）
- [references/styles/](references/styles/)：各风格下各块的样子（`tiles.md` / `paper.md` / `reader.md` / `sketch.md` / `terminal.md`）
- [references/config.md](references/config.md)：配置
- [references/watermark.md](references/watermark.md)：水印与 decode
- [references/maintenance.md](references/maintenance.md)：重建渲染器
