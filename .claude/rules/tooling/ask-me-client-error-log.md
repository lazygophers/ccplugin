# ask-me 表单异常先查 /tmp/ask-me.log 的 `event=error` 行

排查 ask-me 碎图、资源 404 或弹层异常时，先查运行日志 `/tmp/ask-me.log` 的 JSON 行：
`grep '"event":"error"' /tmp/ask-me.log`。结合 `where`、`message` 和请求路径定位；
预览请求的错误日志可能包含 `requested`。图片预览双层改写曾由该字段直接暴露。
日志保留最近 3 小时；测试可通过 `ASK_ME_LOG` 重定向。日志没有相关记录时继续查其他证据。
