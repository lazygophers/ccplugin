// flow 块布局库：dagre 打成按需包（dist/lib-dagre.js），页面有 flow 块才内联；flow.tsx 运行时读 window.showmeDagre
import dagre from "@dagrejs/dagre"

;(window as unknown as { showmeDagre: unknown }).showmeDagre = dagre
