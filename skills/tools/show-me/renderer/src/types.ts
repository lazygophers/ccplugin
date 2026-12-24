export type Style = "tiles" | "paper" | "reader" | "sketch" | "terminal"
// 构建期常量：每种风格单独打包一份模板（VITE_STYLE=tiles|paper|reader|sketch|terminal），常量分支让其余风格被 tree-shake 掉
export const STYLE = (import.meta.env.VITE_STYLE ?? "paper") as Style
export const TILES = STYLE === "tiles"
// 阅读风与拼图风共用圆角图形、动效与动效开关
export const SOFT = TILES || STYLE === "reader"
// shape：terminal = 起止（胶囊），decision = 判断（六边形）；缺省按普通步骤，标题以 ? / ？ 结尾也按判断
export type FlowNode = { id: string; label: string; detail: string; fail?: boolean; shape?: "terminal" | "decision" }
// flow 可选边标注：from / to 须引用 nodes 的 id；label 渲染在连接线上，fail 边用警示色
export type FlowEdge = { from: string; to: string; label?: string; fail?: boolean }
// 有向图：支持分叉与合并，自动分层；direction 缺省 LR（左→右），TB 为上→下
export type GraphBlock = {
  type: "graph"; point?: string; caption: string; direction?: "LR" | "TB"
  nodes: { id: string; label: string; detail?: string }[]
  edges: { from: string; to: string; label?: string }[]
}
// data 每行：stage 为分类名，其余键与 series[].key 对应；total 给出时科研风附合计公式 T_total = Σ
// paper / sketch 的 bar 走模板内风格自绘图（Tufte / xkcd），其余 kind 与程序员风、阅读风全 kind 走 ECharts（运行时 window.echarts，未装时降级数据表）
// kind 为 sankey / graph 时数据在 nodes + links，不进 series / data
// 树形（treemap / sunburst / 多层 donut）：tree 为 {name, value?, children?}[]，叶子给 value，有子项的节点值由子项累加
export type TreeNode = { name: string; value?: number; children?: TreeNode[] }
// variant：逗号分隔的变种名（如 "horizontal,stacked"），合法值按 kind 见 scripts/show-me.mts::CHART_VARIANTS；ma：candlestick 均线周期（如 "5,20"）
export type ChartBlock = {
  type: "chart"; point?: string; caption: string; unit: string; note?: string; total?: string; kind?: string; variant?: string; ma?: string; tree?: TreeNode[]
  axis?: string                              // 类目列的列名：横轴名称与「数据」页首列表头
  series: { key: string; label: string }[]
  data: Record<string, string | number>[]
  nodes?: { name: string }[]
  links?: { source: string; target: string; value?: number }[]
}
// diff 块：patch 为 unified diff 文本（如 git diff 输出），或 before + after 两段文本现算差异；两者只给其一
export type DiffBlock = {
  type: "diff"; point?: string; caption: string; note?: string
  patch?: string; before?: string; after?: string; view?: "unified" | "split"
}
// mermaid 块：code 为 mermaid 图源（flowchart / sequenceDiagram…），页面打开时由 window.mermaid 渲染
export type MermaidBlock = { type: "mermaid"; point?: string; caption: string; note?: string; code: string }
// timeline 块：时间线排版组件（纵向轴线 + 时间点圆点 + 事件条目），主题色绘制、不走画图库；tone 给事件语义色
export type TimelineBlock = { type: "timeline"; title?: string; events: { time: string; text: string; tone?: "ok" | "warn" | "bad" }[] }
// 表格与键值配置表同形；kv 默认第 0 列等宽显示，mono 指定等宽列
// note：表后解读（读者该从表里看出什么），与 chart.note 同名同义
// evidence：与 rows 等长，每行的证据状态（空字符串表示无），渲染成首格前的徽标
export type TableBlock = { type: "table" | "kv"; point?: string; caption: string; note?: string; columns: string[]; rows: string[][]; mono?: number[]; evidence?: string[] }
export type CodePane = { title: string; lang: string; code: string }
export type Block =
  // level 1 为分部标题（不带正文）；num 覆盖自动节号，如 "3.1"；appendix 为附录节，默认折叠；wide 已无效果（正文改为单栏），保留以兼容旧内容
  | { type: "heading"; text: string; num?: string; level?: 1 | 2; appendix?: boolean; wide?: boolean }
  | { type: "paragraph"; text: string; evidence?: "代码事实" | "官方契约" | "未证实" }
  // 已清理的 HTML 片段（CLI 白名单清理，渲染器原样插入）
  | { type: "html"; html: string }
  | { type: "list"; ordered?: boolean; items: { title?: string; text: string }[] }
  | { type: "flow"; point?: string; caption: string; nodes: FlowNode[]; edges?: FlowEdge[] }
  // 提示块：warn 警示 / info 中性 / ok 肯定，各风格按自己的视觉语言着色
  | { type: "callout"; point?: string; tone: "warn" | "info" | "ok"; title: string; body: string }
  | GraphBlock
  | TableBlock
  | ChartBlock
  | DiffBlock
  | MermaidBlock
  | TimelineBlock
  | { type: "code"; point?: string; caption: string; lang: string; filename: string; code: string; mark?: number[] }  // mark：要突出的行号，从 1 起
  // 公式：html 是 CLI 转好的 MathML；vars 为符号说明，n 是公式里对应的 data-v
  | { type: "math"; point?: string; note?: string; caption?: string; tex: string; html: string; vars?: { tex: string; text: string; html: string; n: number }[] }
  // 嵌入的 Markdown：blocks 由 CLI 解析好
  | { type: "embed"; point?: string; note?: string; caption?: string; filename?: string; blocks: Block[] }
  // 多栏并排代码块
  | { type: "codes"; point?: string; caption: string; panes: CodePane[] }
  // text 仅作兜底：CLI 校验要求 detail，渲染时 detail 缺失才退回 text
  | { type: "steps"; point?: string; items: { title: string; detail: string; text?: string }[] }
  // 叠放图：layers[0] 为最上层（优先级最高）
  | { type: "stack"; point?: string; caption: string; note?: string; layers: { label: string; detail: string }[] }
  // 整页线框示意：regions 依次对应 页头、结论区、指标卡、正文面板、需要你做的事、出处、页脚、显性水印
  | { type: "wireframe"; point?: string; caption: string; regions: { label: string; detail: string }[] }
  // 图片：src 由 CLI 内联为 data: URI；位图在渲染时写入最低位水印
  | { type: "image"; point?: string; caption: string; src: string; alt?: string }
export type Kpi = { label: string; value: string; unit?: string; note: string; spark?: number[]; sparkLabel?: string; tone?: "ok" | "bad" }  // 迷你柱有 sparkLabel（说明画的是什么）才画
export type Page = {
  title: string; subtitle: string
  meta: {
    author: string; date: string
    byline?: { name: string; url?: string; avatar?: string }[] | { name: string; url?: string; avatar?: string }   // 配置作者（可多位）；内容写了 meta.author 时 CLI 不写，页头作者显示 meta.author 文字
    logo?: string                            // 已内联的 data: URI
    generated?: string; version?: number; kind?: string; status?: string; commit?: string
  }
  // rootCause 可选：结论不前置的对策字段，渲染为页头 point 之后的醒目「根因」行
  summary: { point: string; text: string; points: string[]; rootCause?: string }
  kpis?: Kpi[]                               // 缺省时由内容推导；[] 表示不显示
  watermark?: string | null                  // 缺省「署名 · 日期」；null 关闭
  blocks: Block[]; conclusion?: string
  math?: Record<string, string>              // 行内公式：LaTeX → MathML，由 CLI 写入
  changes?: string[]                         // 与上一版的变更，v≥2 时显示在正文前
  references: { text: string; source: string; link?: string }[]
  topic?: string; type?: string; style?: Style
  showme?: ShowMe                            // 由 CLI 写入，内容 JSON 不提供
}
export type ShowMe = {
  version: string                            // SKILL.md 的 version，页脚左段
  style: Style
  prev?: string                              // 上一版文件名
  watermarkOpacity: number
  payload?: string                           // 隐水印载荷 JSON；缺省表示四种隐水印均不在渲染期写入
  pattern: boolean; images: boolean
}
