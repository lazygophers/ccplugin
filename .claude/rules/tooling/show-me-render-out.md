# 派单要 show-me 产物落指定目录：render 命令带 `--out <绝对文件路径>`

`show-me.mjs render` 不带 `--out` 时按配置的 outDir 落盘（默认 `.scratch/{topic}/reports/`），派单里写的目标目录不生效。
派单写渲染命令时把目标文件写进 `--out`；验收按 stdout JSON 的 `path` 字段核对落点。
