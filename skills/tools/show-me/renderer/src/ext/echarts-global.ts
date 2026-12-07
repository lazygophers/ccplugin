// 扩展包里的 import ... from "echarts" 的落点：读 window.echarts（lib-echarts 已先内联），不重复打包 ECharts
const e = (window as unknown as { echarts: Record<string, unknown> }).echarts
export const number = e.number as Record<string, (...a: never[]) => unknown>
export const zrUtil = e.zrUtil as Record<string, (...a: never[]) => unknown>
export const format = e.format as Record<string, (...a: never[]) => unknown>
export const use = e.use
export default e
