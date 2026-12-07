# show-me renderer：内容派生的动态值用内联 style，不用 tailwind 任意值 class

renderer 产物有体积断言：`skills/tools/show-me/scripts/self-test.mts:286` 要求渲染
HTML ≤500 KiB。给内容派生的动态值（hex 颜色、任意尺寸等）写样式时用内联
`style={{...}}`，写 tailwind 任意值 class（如 `bg-[#9EB9E5]`）的代价：

- 每个新 class 名在产物 CSS 里多一条规则；动态值取值空间无界，类名跟着无界增长。
- 先例（e2e616e hex 色块，本会话实测）：任意值 class 方案 HTML 涨约 14KB，
  改内联 style 后涨约 550 字节。
