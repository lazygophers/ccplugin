#!/bin/sh
# 让不加载任何本机配置的 claude 读一份 command / skill / agent 文件并回答问题，检查它能否被正确理解。
# 用法：sh scripts/ask-bare.sh <文件> "<问触发场景与主流程的问题>"；回答为空时退出码非 0，重跑即可。
claude -p --bare "$2" --output-format stream-json --verbose <"$1" 2>/dev/null \
  | jq -r 'select(.type == "result" and .subtype == "success") | .result' | grep .
