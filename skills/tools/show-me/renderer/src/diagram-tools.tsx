import { useEffect, useRef, useState } from "react"
import { t } from "@/lang"

const button = "rounded border border-current/40 px-3 py-1 hover:bg-muted focus-visible:outline-2 disabled:opacity-50"

function svgImage(svg: SVGSVGElement) {
  const { width, height } = svg.viewBox.baseVal
  const image = svg.cloneNode(true) as SVGSVGElement
  image.setAttribute("width", String(width))
  image.setAttribute("height", String(height))
  image.style.width = `${width}px`
  image.style.height = `${height}px`
  image.style.maxWidth = "none"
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

// 打开时的位置：宽屏尽量整张放进画布（小图可放大到 2 倍），但不比页面里小，超出的部分从顶部（横图从左侧）看起、拖动查看；手机先看整张图，再由读者放大
function startView(svg: SVGSVGElement, box: HTMLElement) {
  const { width: w, height: h } = svg.viewBox.baseVal, W = box.clientWidth, H = box.clientHeight
  const fit = Math.min(W / w, H / h, 2) * 0.96
  const scale = innerWidth < 640 ? fit : Math.max(fit, svg.getBoundingClientRect().width / w)
  return { x: w > h ? Math.max(0, (w * scale - W) / 2) : 0, y: Math.max(0, (h * scale - H) / 2), scale }
}

// svg：取页内那张图；background 给出时多一个「复制图片」（仅 mermaid：颜色都写在图内，离开页面样式也能显示）
export function DiagramTools({ svg: getSvg, caption, background }: { svg: () => SVGSVGElement | null | undefined; caption: string; background?: string }) {
  const svg = getSvg()
  const close = useRef<HTMLButtonElement>(null), canvas = useRef<HTMLDivElement>(null), start = useRef({ x: 0, y: 0, scale: 1 })
  const dialog = useRef<HTMLDialogElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const [view, setView] = useState(start.current)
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

  const open = () => {
    const src = getSvg()
    if (!src) return
    // 复制一份矢量图放进画布：页面样式照样生效，放大后仍清晰
    const copied = src.cloneNode(true) as SVGSVGElement
    const { width, height } = src.viewBox.baseVal
    Object.assign(copied.style, { width: width + "px", height: height + "px", maxWidth: "none", margin: "0" })
    canvas.current!.replaceChildren(copied)
    dialog.current!.showModal()
    start.current = startView(src, viewport.current!)
    setView(start.current)
    close.current!.focus()
  }

  const copy = async () => {
    const svg = getSvg()
    if (!svg || !background) return
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("no clipboard")
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png(svgImage(svg), background) })])
      setCopyStatus(t("图片已复制", "Image copied"))
    } catch {
      setCopyStatus(t("没复制成，请改用截图", "Not copied: take a screenshot instead"))
    }
  }

  return <>
    <div className="flex flex-wrap items-center justify-end gap-2 text-xs" data-diagram-tools>
      <span role="status">{copyStatus}</span>
      {background && <button className={button} type="button" disabled={!svg} onClick={copy}>{t("复制图片", "Copy image")}</button>}
      <button className={button} type="button" data-zoom-open disabled={!!background && !svg} onClick={open}>{t("放大查看", "Enlarge")}</button>
    </div>
    <dialog ref={dialog} aria-label={t("放大查看：", "Enlarged: ") + caption} onClose={() => { pointers.current.clear(); canvas.current!.replaceChildren() }} className="fixed inset-0 m-auto w-[96vw] max-w-[96vw] border border-current bg-background p-3 text-foreground backdrop:bg-black/60">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <button className={button} type="button" onClick={() => zoom(1 / 1.25)}>{t("缩小", "Zoom out")}</button>
        <output className="min-w-[4ch] tabular-nums">{Math.round(view.scale * 100)}%</output>
        <button className={button} type="button" onClick={() => zoom(1.25)}>{t("放大", "Zoom in")}</button>
        <button className={button} type="button" onClick={() => setView(start.current)}>{t("重置", "Reset")}</button>
        <span className="text-xs text-muted-foreground">{matchMedia("(pointer: coarse)").matches ? t("双指缩放，拖动平移", "Pinch to zoom, drag to move") : t("滚轮缩放，拖动平移", "Scroll to zoom, drag to move")}</span>
        <button className={`${button} ml-auto`} type="button" ref={close} onClick={() => dialog.current?.close()}>{t("关闭", "Close")}</button>
      </div>
      <div ref={viewport} tabIndex={0} role="region" aria-label={t("图形画布，方向键平移，加号和减号缩放", "Diagram canvas: arrow keys to move, plus and minus to zoom")} className="relative h-[min(72vh,70dvh)] touch-none cursor-grab select-none overflow-hidden bg-card active:cursor-grabbing"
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
        <div ref={canvas} data-canvas className="pointer-events-none absolute top-1/2 left-1/2 w-max" style={{ transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} />
      </div>
    </dialog>
  </>
}

// 手机上图会整张缩小、字也变小：给页面自绘的图配「放大查看」；宽屏字号够大，不显示
export function Zoomable({ caption, children }: { caption: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  return (
    <div className="flex w-full flex-col gap-2">
      <div ref={box} className="flex w-full flex-col items-center">{children}</div>
      <div className="sm:hidden print:hidden"><DiagramTools svg={() => box.current?.querySelector("svg")} caption={caption} /></div>
    </div>
  )
}
