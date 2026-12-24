// 图表逐张画：每画一张就让出一次，页面不会整段卡住；离屏幕近的先画
type Job = { el: Element; run: () => void }
let jobs: Job[] = [], busy = false, sorted = true

function step() {
  if (!sorted) {
    const far = new Map(jobs.map(j => { const r = j.el.getBoundingClientRect(); return [j, Math.max(0, r.top - innerHeight, -r.bottom)] }))
    jobs.sort((a, b) => far.get(a)! - far.get(b)!)
    sorted = true
  }
  jobs.shift()?.run()
  busy = jobs.length > 0
  if (busy) setTimeout(step)
}
export function drawSoon(el: Element, run: () => void) {
  const job = { el, run }
  jobs.push(job)
  sorted = false
  if (!busy) { busy = true; setTimeout(step) }
  return () => { jobs = jobs.filter(j => j !== job) }
}
// 打印前要立刻画完
export const drawNow = () => { while (jobs.length) jobs.shift()!.run() }
