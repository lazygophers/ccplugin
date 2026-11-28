# 浏览器验证不可用：先换系统 Chrome，再 node --check + 结构配平 + 用户肉眼，不下载 chromium

playwright 未装（如 darwin `scripts/screenshot.mjs` 报 `playwright/playwright-core 未找到`）时，截图改用本机系统 Chrome：
`"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --screenshot=<png> --window-size=W,H <url>`，
高度按页面内容实际高度给，截完 Read PNG 核对没截断、底部没多余空白。

design_lint / headless Chrome 截图链路跑不了时：不重试下载、不绕路硬装。降级验证链：

1. **页内 JS 语法**：把生成产物里每个 `<script>` 块抽成临时 .js，逐个
   `node --check`；
2. **结构配平**：对生成的 HTML 数起止标签配对（`<script` vs `</script>` 等出现
   次数相等）；
3. **视觉与交互**：明说「渲染未经验证」，交给用户肉眼验收；不把 1+2 说成
   「已验证渲染」。
