// ECharts 按需入口（echarts/core 官方按需 API）：只注册 renderer 实际用到的图型与组件，SVG 渲染；
// vite lib 打成 IIFE（vite.lib.config.ts）挂 window.echarts，CLI 按块类型内联 dist/lib-echarts.js。
// buildOption（src/echarts.tsx）用到的 kind 全集在此注册，新增 kind 时同步补这里
import * as echarts from "echarts/core"
import {
  BarChart,
  BoxplotChart,
  CandlestickChart,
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
import { GridComponent, LegendComponent, RadarComponent, SingleAxisComponent, TooltipComponent, VisualMapComponent } from "echarts/components"
import { SVGRenderer } from "echarts/renderers"

echarts.use([
  BarChart,
  BoxplotChart,
  CandlestickChart,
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
  GridComponent,
  LegendComponent,
  RadarComponent,
  // themeRiver 的单值轴
  SingleAxisComponent,
  TooltipComponent,
  VisualMapComponent,
  SVGRenderer,
])

;(window as unknown as { echarts: object }).echarts = echarts
