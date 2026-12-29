---
标签: [state:inject]
别名: ["模型行", "Model Row"]
---

# AgentModelRow

[`AgentRoleModelPicker`](AgentRoleModelPicker.md) 全部模型页里的一行。左边是星，点其余地方选它。

- 第一行是模型名与能力图标（支持推理、不支持图片），右边是窗口与单价；写过评语的多一行评语，没写过的只有一行，不补话。
- `card`：排在“常用与最近”里的那几个，不在服务商的组里，自己带服务商图标；没有评语时第二行写服务商名。
- 用不了时整行不能点，窗口与单价的位置写原因。原因与组头的相同就不重复，`card` 没有组头，总是写。
- 星占的是行首的缩进，悬停或聚焦时出现，标过的一直在，出现时不挪动别的东西；不进 Tab 序列，在行上按左键走过去。没有悬停的屏幕上一直显示。`canStar` 为假时没有星。
- 事件 `select`、`star`；钩子 `data-model-row`、`data-model-picker-model`、`data-model-picker-star`。
- `state:inject`：翻译端口，同视图里的其它零件。
