# headless 验证断言必须查 DOM 状态，不 grep 页面源码

用 headless Chrome `--dump-dom` 验证 JS 渲染结果时，grep 的对象必须是被 JS 写过的
DOM 属性或元素（如 `data-r="..."`），不能 grep 'RENDERED' 这类也出现在脚本原文里的字符串。

向单文件 HTML 注入探针时，用 `lastIndexOf("</body>")` 定位最终闭合标签，并检查索引非负；内联脚本可能包含相同字符串，首处替换会把探针插进脚本而非页面。
