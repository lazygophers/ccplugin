# ask-me 题目 `type` 只有三个合法值：`single` / `multiple` / `text`

写 QuestionSet 时 `type` 从这三个里选，没有 `select`、`choice`、`bool`、
`radio`、`checkbox` 这类同义词（先例：写成 `"select"` 表单发起失败一次，
重发才成）。合法值与硬拒收行为见
`skills/tools/ask-me/SKILL.md`「必写字段」节；单个确认题一律
`type: "text"` 或给「做 / 不做」两个 `single` 选项。

生成问题 JSON 后、发起表单前加一步自查：`grep -c '"type":'` 对上题数，且
每个 type 值 ∈ {single, multiple, text}（`grep -vE` 校验）。
