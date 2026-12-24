import { useEffect, useState } from "react"

/* 图表库与 Mermaid 随页面带着压缩后的文本（<script type="text/plain" data-lib>），第一屏画出来之后才解开执行，不挡住文字。
   dagre 与 diff 在渲染时就要用，仍是普通 <script>。 */

const tags = [...document.querySelectorAll<HTMLScriptElement>("script[data-lib]")]

const add = (props: { src: string }) => new Promise((onload, onerror) => document.head.appendChild(Object.assign(document.createElement("script"), props, { onload, onerror })))

async function run(list: HTMLScriptElement[]) {
  for (const tag of list) try {
    const packed = (await fetch("data:application/gzip;base64," + tag.textContent)).body! // 比 atob 逐字节转换快，不卡页面
    const code = await new Response(packed.pipeThrough(new DecompressionStream("gzip"))).text()
    tag.textContent = ""
    // 走 blob 地址时浏览器在后台编译（Mermaid 约 5.5MB，直接写进标签会卡住页面）；不允许 blob 脚本的环境退回直接写入
    const src = URL.createObjectURL(new Blob([code], { type: "text/javascript" }))
    await add({ src }).catch(() => { document.head.appendChild(Object.assign(document.createElement("script"), { textContent: code })) })
    URL.revokeObjectURL(src)
  } catch (e) { console.error(tag.dataset.lib, e) } // 解不开时按没装这个库处理，图降级成表格或文字
}
// 后台标签页里没有下一帧，直接开始
const painted = new Promise<void>(ok => { if (document.hidden) ok(); else requestAnimationFrame(() => setTimeout(ok)) })
// 图表先画；扩展包依赖 ECharts，按页面里的先后执行
const charts = painted.then(() => run(tags.filter(x => x.dataset.lib !== "mermaid")))
const mermaid = charts.then(() => run(tags.filter(x => x.dataset.lib === "mermaid")))

// 无头截图工具常用虚拟时钟：队列一空就跳到下一个定时器，解压还没完就拍了。解压期间让队列不空，只在无头浏览器里做
if (tags.length && /Headless/.test(navigator.userAgent)) {
  const { port1, port2 } = new MessageChannel()
  let busy = true
  port1.onmessage = () => { if (busy) port2.postMessage(0) }
  port2.postMessage(0)
  void mermaid.then(() => { busy = false })
}

// 库是否已经就位（页面没带这个库时立刻为真，由调用处按缺库降级）
export function useLib(name: "echarts" | "mermaid"): boolean {
  const [ok, set] = useState(!tags.some(x => x.dataset.lib === name))
  useEffect(() => { void (name === "mermaid" ? mermaid : charts).then(() => set(true)) }, [name])
  return ok
}
