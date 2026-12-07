// ECharts 按需入口（echarts/core 官方按需 API）：只注册 renderer 实际用到的图型与组件，SVG 渲染；
// vite lib 打成 IIFE（vite.lib.config.ts）挂 window.echarts，CLI 按块类型内联 dist/lib-echarts.js。
// 扩展包（src/ext/*.ts，按需另包）靠 CustomChart 的 renderItem 注册表工作，核心包注册 CustomChart；
// buildOption（src/chart-option.ts）用到的 kind 全集在此注册，新增 kind / 坐标系时同步补这里；
// 选项构建函数也随本包内联（window.showmeOption），页面模板不含图表选项代码。
import * as echarts from "echarts/core"
import {
  BarChart,
  BoxplotChart,
  CandlestickChart,
  CustomChart,
  FunnelChart,
  GaugeChart,
  GraphChart,
  HeatmapChart,
  LineChart,
  PieChart,
  RadarChart,
  SankeyChart,
  ScatterChart,
  SunburstChart,
  ThemeRiverChart,
  TreemapChart,
} from "echarts/charts"
import { CalendarComponent, GridComponent, LegendComponent, PolarComponent, RadarComponent, SingleAxisComponent, TitleComponent, TooltipComponent, VisualMapComponent } from "echarts/components"
import { SVGRenderer } from "echarts/renderers"
import { buildOption } from "./chart-option"

echarts.use([
  BarChart,
  BoxplotChart,
  CandlestickChart,
  CustomChart,
  FunnelChart,
  GaugeChart,
  GraphChart,
  HeatmapChart,
  LineChart,
  PieChart,
  RadarChart,
  SankeyChart,
  ScatterChart,
  SunburstChart,
  ThemeRiverChart,
  TreemapChart,
  // 日历热力图
  CalendarComponent,
  GridComponent,
  LegendComponent,
  // 玉珏图（极坐标柱）
  PolarComponent,
  RadarComponent,
  // themeRiver 的单值轴
  SingleAxisComponent,
  // 漏斗对比的两侧标题
  TitleComponent,
  TooltipComponent,
  VisualMapComponent,
  SVGRenderer,
])

const w = window as unknown as { echarts: object; showmeOption: typeof buildOption }
w.echarts = echarts
w.showmeOption = buildOption
