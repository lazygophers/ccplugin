import { useEffect, useRef, useState } from "react"

const button = "rounded border border-current/40 px-3 py-1 hover:bg-muted focus-visible:outline-2 disabled:opacity-50"
const home = { x: 0, y: 0, scale: 1 }

function svgImage(svg: SVGSVGElement) {
  const { width, height } = svg.viewBox.baseVal
  const image = svg.cloneNode(true) as SVGSVGElement
  image.setAttribute("width", String(width))
  image.setAttribute("height", String(height))
  image.style.width = `${width}px`
  image.style.height = `${height}px`
  return { width, height, src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(image)) }
}

async function png({ src, width, height }: ReturnType<typeof svgImage>, background: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  const scale = Math.min(2, 4096 / Math.max(width, height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext("2d")!
  ctx.fillStyle = background
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("无法生成 PNG")), "image/png"))
}

export function DiagramTools({ svg, caption, background }: { svg: SVGSVGElement | null; caption: string; background: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const [view, setView] = useState(home)
  const [image, setImage] = useState<ReturnType<typeof svgImage>>()
  const [copyStatus, setCopyStatus] = useState("")
  const zoom = (factor: number) => setView(v => ({ ...v, scale: Math.max(0.25, Math.min(8, v.scale * factor)) }))

  useEffect(() => {
    const el = viewport.current!
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      zoom(event.deltaY < 0 ? 1.15 : 1 / 1.15)
    }
    el.addEventListener("wheel", wheel, { passive: false })
    return () => el.removeEventListener("wheel", wheel)
  }, [])

  const copy = async () => {
    if (!svg) return
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("浏览器不支持复制图片")
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png(svgImage(svg), background) })])
      setCopyStatus("图片已复制")
    } catch {
      setCopyStatus("复制失败")
    }
  }

  return <>
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs" data-diagram-tools>
      <span data-diagram-type className="font-mono text-muted-foreground">Mermaid</span>
      <div className="flex flex-wrap items-center gap-2">
        <button className={button} type="button" disabled={!svg} onClick={copy}>复制图片</button>
        <span role="status">{copyStatus}</span>
        <button className={button} type="button" disabled={!svg} onClick={() => {
          if (!svg) return
          setImage(svgImage(svg))
          setView(home)
          dialog.current?.showModal()
        }}>放大查看</button>
      </div>
    </div>
    <dialog ref={dialog} aria-label={`${caption}放大预览`} onClose={() => { pointers.current.clear(); setImage(undefined) }} className="fixed inset-0 m-auto w-[96vw] max-w-[96vw] border border-current bg-background p-3 text-foreground backdrop:bg-black/60">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <button className={button} type="button" onClick={() => zoom(1 / 1.25)}>缩小</button>
        <output className="min-w-[4ch] tabular-nums">{Math.round(view.scale * 100)}%</output>
        <button className={button} type="button" onClick={() => zoom(1.25)}>放大</button>
        <button className={button} type="button" onClick={() => setView(home)}>重置</button>
        <span className="text-xs text-muted-foreground">滚轮缩放，拖动平移</span>
        <button className={`${button} ml-auto`} type="button" autoFocus onClick={() => dialog.current?.close()}>关闭</button>
      </div>
      <div ref={viewport} tabIndex={0} role="region" aria-label="图形画布，方向键平移，加号和减号缩放" className="grid h-[min(72vh,70dvh)] touch-none cursor-grab select-none place-items-center overflow-hidden bg-card active:cursor-grabbing"
        onKeyDown={event => {
          if (event.key === "+" || event.key === "=" || event.key === "-") zoom(event.key === "-" ? 1 / 1.25 : 1.25)
          else {
            const delta = { ArrowLeft: [-40, 0], ArrowRight: [40, 0], ArrowUp: [0, -40], ArrowDown: [0, 40] }[event.key]
            if (!delta) return
            setView(v => ({ ...v, x: v.x + delta[0], y: v.y + delta[1] }))
          }
          event.preventDefault()
        }}
        onPointerDown={event => {
          if (event.button !== 0 || pointers.current.size >= 2) return
          pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={event => {
          const from = pointers.current.get(event.pointerId)
          if (!from) return
          const to = { x: event.clientX, y: event.clientY }
          pointers.current.set(event.pointerId, to)
          const other = [...pointers.current.entries()].find(([id]) => id !== event.pointerId)?.[1]
          if (other) {
            const previous = Math.hypot(from.x - other.x, from.y - other.y)
            if (previous > 0) zoom(Math.hypot(to.x - other.x, to.y - other.y) / previous)
          } else setView(v => ({ ...v, x: v.x + to.x - from.x, y: v.y + to.y - from.y }))
        }}
        onLostPointerCapture={event => { pointers.current.delete(event.pointerId) }}>
        {image && <img src={image.src} width={image.width} height={image.height} alt={caption} draggable={false} className="pointer-events-none h-auto max-h-full w-auto max-w-full object-contain" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} />}
      </div>
    </dialog>
  </>
}
