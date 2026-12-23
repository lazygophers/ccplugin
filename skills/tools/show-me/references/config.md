# 配置

## 两层与优先级

| 优先级 | 来源 | 位置 |
|---|---|---|
| 1（最高） | `render --style` 参数、内容 JSON 的 `style` | 用户点名风格时由模型写入内容的 `style`（Markdown frontmatter 或 JSON） |
| 2 | 项目级配置 | `<项目根>/.claude/.show-me/config.json` |
| 3 | 系统级配置 | `~/.claude/.show-me/config.json` |
| 4（最低） | 内置默认 | `scripts/show-me.mjs` 的 `DEFAULTS` |

- 项目根 = `git rev-parse --show-toplevel`；不在 git 仓库内时取当前工作目录。
- 环境变量 `SHOW_ME_HOME` 覆盖系统级配置目录（其下的 `config.json`），用于测试与隔离环境。
- 两份配置文件都可不存在。
- 模板：[../assets/config.template.json](../assets/config.template.json) 列出全部可配置键，值为内置默认（自测断言与 `DEFAULTS` 一致）。复制到系统级或项目级配置路径后按需删改；只保留要改的键即可，其余沿用下一层。

## 合并规则

- 对象按键逐层合并（`author`、`watermark.*`、`byType` 逐键）。
- 字符串、布尔、数字、数组整体替换。
- `author` 可写数组（内置默认）或单个对象：数组整体替换；两层都是对象时按键合并；对象与数组混合时上层整体替换下层（盖在数组上的对象须写 `name`，否则报 `author: 下层是作者数组…须写 name`）。
- 任意键写 `null` 表示「用下一层的值」；全部为 `null` 时取内置默认。
- `theme` 只有配置来源：项目级 > 系统级 > 内置默认 `dark`。
- 风格决定顺序：`--style` > 内容 `style` > `byType[type]` > `style` > `tiles`（内置默认拼图风）。

## 配置项

| 键 | 类型 | 默认 | 作用 |
|---|---|---|---|
| `style` | `tiles` \| `paper` \| `reader` \| `sketch` \| `terminal` | `tiles` | 默认风格（拼图风） |
| `theme` | `dark` \| `light` \| `auto` | `dark` | 明暗。生成时写进页面根元素 `<html data-theme>`，页面上不放切换按钮：`dark` 深色配色、`light` 浅色配色、`auto` 跟随读者系统设置（`prefers-color-scheme`）。五种风格各有深浅两套配色，正文对比度均 ≥ 4.5:1；页面 CSS 总带两套，体积与 `auto` 无关。内容 JSON 没有对应字段 |
| `byType` | 对象：产物类型 → 风格 | `{}` | 按 `type` 指定风格，键限 `research plan compare review explain report spec code` |
| `outDir` | 路径模板 | `.scratch/{topic}/reports` | 输出目录，相对项目根；`{topic}` 替换为内容 `topic` |
| `open` | boolean | `false` | 设为 `true` 时生成后用 `open`（macOS）/ `xdg-open` 打开；`--no-open` 优先 |
| `author` | 非空数组 `[{name, url?, avatar?}]` 或对象 `{name, url?, avatar?}` | `[{"name": "lazygophers/ccplugin", "url": "https://github.com/lazygophers/ccplugin/blob/master/skills/tools/show-me/README.md"}]` | 作者。作者名全页只出现一次，在页头作者处（paper：页头「作者」栏；sketch：标题区「作者 · 日期」；terminal：页头元信息行）；有 `url` 的带链接，多位作者用「、」分隔；数组里每位必填 `name`，`url`、`avatar` 可省。内容 JSON 写了 `meta.author` 时页头作者显示其文字、不带链接与头像。旧的单对象写法继续可用；默认是数组，因此只写 `{"url": …}` 不写 `name` 的对象会报 `须写 name` |
| `author[i].name` / `author.name` | string | `lazygophers/ccplugin` | 作者名；多位作者时全部 `name` 用「、」连接，作为显性水印 `{author}` 与隐水印载荷的 `author` |
| `author[i].url` / `author.url` | http(s) URL | 见 `author` 默认 | 作者链接（挂在页头作者名上）；未写 `avatar` 时按其域名配内置图标 |
| `author[i].avatar` / `author.avatar` | string | 省略 | 作者头像：内置名、http(s) URL、内联 `<svg`、文件路径四种写法，见下文「作者头像」 |
| `logo` | 文件路径或 `null` | `null` | 页头 logo，`.png` / `.svg`，渲染时内联为 data URI。项目级相对项目根解析，系统级相对系统级配置目录解析 |
| `watermark.visible.enabled` | boolean | `false` | 显性水印开关；默认关，开启用 `show-me config set watermark.visible.enabled true`。隐水印（`watermark.hidden.*`）不受影响 |
| `watermark.visible.text` | 模板字符串 | `{author} · {date}` | 显性水印文字，`{author}` = 全部作者 `name` 用「、」连接，`{date}` = 生成日期 |
| `watermark.visible.opacity` | number 0–1 | `0.06` | 显性水印透明度 |
| `watermark.hidden.zeroWidth` | boolean | `true` | 正文段落零宽字符 |
| `watermark.hidden.meta` | boolean | `true` | `<meta name="show-me:*">` 与 HTML 注释 |
| `watermark.hidden.pattern` | boolean | `true` | 约 1% 不透明度背景编码图案 |
| `watermark.hidden.images` | boolean | `true` | 位图最低位、SVG `<metadata>` |

不可配置：页脚左段的 skill 名与版本（取 SKILL.md `version`）、项目地址。配置中出现 `footer` 等键按未知键报错。

## 作者头像 `author[i].avatar`

每位作者可选 `avatar`（string），显示在页头作者名左侧，约 20px 圆形、白底（深色单色图标在暗色主题下也看得清）。头像只在页头作者处出现一次；内容 JSON 写了 `meta.author` 时不显示头像。最终页面里头像一律内联为 `data:` URI，页面不引用任何外部地址，断网可看。

按以下顺序判断写法：

| 顺序 | 写法 | 示例 | 处理 |
|---|---|---|---|
| 1 | 内置名 | `github`、`GitHub`、`飞书`、`tg` | 精确匹配下表的名字或别名（ASCII 不区分大小写），取对应公开 SVG |
| 2 | http(s) URL | `https://github.com/github.png` | 下载后内联 |
| 3 | 内联 SVG | `<svg xmlns="http://www.w3.org/2000/svg">…</svg>` | 最小清洗后内联：去 `<script>`、`on*` 事件属性、指向 http(s) / `//` / `javascript:` 的 `href` / `xlink:href` |
| 4 | 文件路径 | `avatar.png` | `.png` `.jpg` `.jpeg` `.svg` `.webp`；系统级相对系统级配置目录解析，项目级相对项目根解析，且解析后（含符号链接）须在项目根内，越界报错、退出码 2 |

省略 `avatar` 但写了 `url` 时按链接域名配内置图标（如 `github.com` → `github`，子域名同样匹配），配不到不显示头像、不警告。内置默认作者 `lazygophers/ccplugin` 链到 github.com，因此默认显示 github 图标。

### 下载与缓存

- 内置图标与 URL 头像下载到 `<系统临时目录>/show-me/icon/`（Node `os.tmpdir()`）；内置图标文件名 `<内置名>.svg`，URL 头像文件名为 URL 的 sha256 前 16 位 + 扩展名（按内容魔数定 `.png` / `.jpg` / `.webp` / `.svg`）。
- 文件已存在直接用、不更新；不存在才下载。要强制刷新，删掉对应文件。
- 下载限制：单次超时 10 秒，大小上限 200 KB，内容须是 PNG / JPEG / WebP / SVG（按魔数判断）。写入先写临时文件再 rename。
- 环境变量 `SHOW_ME_ICON_DIR` 覆盖缓存目录（自测用它重定向，不写真实临时目录、不联网）。

### 失败行为

- 下载失败（HTTP 非 2xx、超时、网络错误）、超过 200 KB、内容不是支持的图片、文件不存在或扩展名不支持：stderr 一行 `show-me: 警告: author[<i>] <作者名>: 头像 "<写法>" <原因>，该作者不显示头像`，页面照常生成，退出码不受影响。
- `avatar` 不是字符串：按配置校验报错（`author[<i>].avatar: 期望 string，实际 …`），退出码 2。

### 内置图标

| 名字 | 域名自动匹配（及别名） | 来源 | 地址 |
|---|---|---|---|
| `github` | github.com、github.io | Simple Icons | `https://cdn.simpleicons.org/github` |
| `gitlab` | gitlab.com | Simple Icons | `https://cdn.simpleicons.org/gitlab` |
| `gitee` | gitee.com | Simple Icons | `https://cdn.simpleicons.org/gitee` |
| `qq` | qq.com | Simple Icons | `https://cdn.simpleicons.org/qq` |
| `wechat` | weixin.qq.com、wx.qq.com（别名 微信、weixin） | Simple Icons | `https://cdn.simpleicons.org/wechat` |
| `x` | x.com、twitter.com（别名 twitter） | Simple Icons | `https://cdn.simpleicons.org/x` |
| `weibo` | weibo.com、weibo.cn（别名 微博） | Simple Icons（slug sinaweibo） | `https://cdn.simpleicons.org/sinaweibo` |
| `bilibili` | bilibili.com、b23.tv（别名 b站） | Simple Icons | `https://cdn.simpleicons.org/bilibili` |
| `discord` | discord.com、discord.gg | Simple Icons | `https://cdn.simpleicons.org/discord` |
| `telegram` | t.me、telegram.org、telegram.me（别名 tg） | Simple Icons | `https://cdn.simpleicons.org/telegram` |
| `facebook` | facebook.com、fb.com（别名 fb） | Simple Icons | `https://cdn.simpleicons.org/facebook` |
| `whatsapp` | whatsapp.com、wa.me（别名 wa） | Simple Icons | `https://cdn.simpleicons.org/whatsapp` |
| `youtube` | youtube.com、youtu.be | Simple Icons | `https://cdn.simpleicons.org/youtube` |
| `zhihu` | zhihu.com（别名 知乎） | Simple Icons | `https://cdn.simpleicons.org/zhihu` |
| `juejin` | juejin.cn（别名 掘金） | Simple Icons | `https://cdn.simpleicons.org/juejin` |
| `npm` | npmjs.com | Simple Icons | `https://cdn.simpleicons.org/npm` |
| `slack` | slack.com | Iconify logos（Simple Icons 已下架） | `https://api.iconify.design/logos/slack-icon.svg` |
| `linkedin` | linkedin.com | Iconify logos（Simple Icons 已下架） | `https://api.iconify.design/logos/linkedin-icon.svg` |
| `feishu` | feishu.cn（别名 飞书） | Iconify icon-park（字节跳动 IconPark 的 lark 图标） | `https://api.iconify.design/icon-park/lark.svg` |
| `lark` | larksuite.com（别名 larksuite） | Iconify icon-park（同 feishu） | `https://api.iconify.design/icon-park/lark.svg` |
| `email` | —（别名 mail、邮箱） | Iconify mdi 通用图标 | `https://api.iconify.design/mdi/email.svg` |
| `website` | —（别名 web、site、homepage、主页） | Iconify mdi 通用图标 | `https://api.iconify.design/mdi/web.svg` |

来源许可：Simple Icons 图标以 CC0 发布（https://github.com/simple-icons/simple-icons/blob/develop/LICENSE.md），品牌商标归各自所有者；Iconify `logos` 集 CC0（https://raw.githubusercontent.com/gilbarbara/logos/master/LICENSE.txt）；`icon-park` 集 Apache-2.0（https://github.com/bytedance/IconPark/blob/master/LICENSE）；`mdi` 集 Apache-2.0（https://github.com/Templarian/MaterialDesign/blob/master/LICENSE）。许可信息取自 Iconify collections API（https://api.iconify.design/collections?prefixes=logos,mdi,icon-park）。

## 校验

- 未知键、类型不符：渲染失败，退出码 2，stderr 每行一条：`<文件路径>: <键名>: 未知键（可用：…）` 或 `<文件路径>: <键名>: 期望 <类型>，实际 <类型>`。
- 已移除的 `switcher`（旧版风格切换开关）：配置文件里仍写着时忽略，stderr 提示 `<文件路径>: switcher 已移除…，已忽略`，不报错；`config set/get switcher` 按未知键报错。
- 项目级配置按不可信输入处理：`logo` 必须存在且解析后（含符号链接）位于项目根内；`author[i].avatar` 文件路径同样不得越出项目根；`outDir` 不得指向项目根之外。
- JSON 语法错误：`<文件路径>: JSON 解析失败：…`。

## config 命令

```bash
show-me config [show]                              # 合并结果 + sources（每个键来自 default / system / project）+ 两份文件路径与 exists
show-me config list                                # 人读格式：每个配置项一行 = 生效值 + 来源（项目/全局/默认）+ 全部可选值
show-me config get <key>                           # {"key","value","source"}；对象键的 source 为其下各叶子键的来源
show-me config set <key> <value> [--project]       # 默认写系统级，--project 写项目级
show-me config unset <key> [--project]             # 删除该层的该键
```

- `config list` 输出（人读，不 JSON）：首两行标来源优先级与项目/全局配置文件路径（含是否存在）；之后每个配置项一行，格式 `<键> = <生效值>  [来源]  可选: <可选值>`。可选值从配置 schema 生成：枚举键列全部取值，布尔列 `true | false`，数值列范围，`byType.<类型>` 列七个类型各自的生效值或「未设置」，`author` 列结构说明（单对象或非空数组）。不接受 `--project`（总是展示两层合并结果）。

- `<key>` 为点路径：`style`、`byType.explain`、`author.url`、`watermark.visible.text` 等；不在配置项表内的键报 `<key>: 未知键（可用：…）`，退出码 2。
- `author` 是数组（多位作者）时，`author.name` / `author.url` 点路径的 `get` / `set` / `unset` 报错（`author.name: author 当前是数组（多位作者），不支持点路径…`，退出码 2，文件不变）；用 `config get author` 读、`config set author '<JSON 数组>'` 整体写。
- `<value>` 按键的类型解析：布尔只接受 `true` / `false`；数字按十进制解析；对象键（`author`、`byType`、`watermark` 等）接受 JSON，`author` 另接受 JSON 数组；其余按原样字符串；字面量 `null` 写入 null（表示沿用下一层）。
- `set` 写入前用与渲染相同的校验规则检查整份文件（未知键、类型、取值范围；项目级 `logo` 必须在项目根内且存在，`outDir` 不得越出项目根），不通过则不写、退出码 2，报错含键名与期望类型。
- 写入方式：目录不存在时创建；先写同目录临时文件再 rename，保留文件中其他键。
- `unset` 删除叶子后自下而上清理变空的对象；键不存在时 `removed: false`，文件不改。

示例（`SHOW_ME_HOME` 指向临时目录时的实跑输出）：

```text
$ show-me config set author '{"name":"落心","url":"https://example.com/me"}'
{"action":"set","layer":"system","file":"<系统级目录>/config.json","key":"author","value":{"name":"落心","url":"https://example.com/me"}}
$ show-me config set author.avatar github
{"action":"set","layer":"system","file":"<系统级目录>/config.json","key":"author.avatar","value":"github"}
$ show-me config set author '[{"name":"甲","url":"https://example.com/a"},{"name":"乙"}]'
{"action":"set","layer":"system","file":"<系统级目录>/config.json","key":"author","value":[{"name":"甲","url":"https://example.com/a"},{"name":"乙"}]}
$ show-me config set byType.explain sketch --project
{"action":"set","layer":"project","file":"<项目根>/.claude/.show-me/config.json","key":"byType.explain","value":"sketch"}
$ show-me config get byType
{"key":"byType","value":{"explain":"sketch"},"source":{"byType.explain":"project"}}
$ show-me config set theme light
{"action":"set","layer":"system","file":"<系统级目录>/config.json","key":"theme","value":"light"}
$ show-me config set theme blue
show-me: <系统级目录>/config.json: theme: 期望 dark | light | auto，实际 string "blue"        # 退出码 2，文件不变
$ show-me config set open yes
show-me: open: 期望 boolean，实际 "yes"        # 退出码 2，文件不变
$ show-me config unset byType.explain --project
{"action":"unset","layer":"project","file":"<项目根>/.claude/.show-me/config.json","key":"byType.explain","removed":true}
```

## 示例

系统级 `~/.claude/.show-me/config.json`：

```json
{ "style": "paper", "theme": "auto", "author": { "name": "落心", "url": "https://github.com/<user>" } }
```

项目级 `<项目根>/.claude/.show-me/config.json`：

```json
{ "byType": { "explain": "sketch" }, "watermark": { "visible": { "enabled": true, "text": "内部资料 · {date}" } } }
```

合并结果：`style=paper`；页面明暗跟随读者系统（`theme=auto`）；`explain` 类用 `sketch`；页头作者「落心」链到个人主页；显性水印「内部资料 · 2026-11-28」。用 `show-me config show` 查看合并结果与每个键的来源：

```json
{ "sources": { "style": "system", "theme": "system", "byType.explain": "project", "author.name": "system", "watermark.visible.enabled": "project", "watermark.visible.text": "project", "open": "default" } }
```

多位作者（系统级或项目级）：

```json
{ "author": [{ "name": "张三", "url": "https://github.com/<user>" }, { "name": "李四", "avatar": "https://example.com/li.png" }, { "name": "王五", "avatar": "wechat" }] }
```

页头作者处显示「张三、李四、王五」（张三带链接、按 github.com 配 github 图标，李四用下载的图片，王五用内置 wechat 图标；全页只此一处），开启显性水印时 `{author}` 为「张三、李四」，隐水印载荷 `author` 为字符串 `"张三、李四"`。
