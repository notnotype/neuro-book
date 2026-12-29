---
标签: [state:inject]
别名: ["模型行", "Model Row"]
---

# AgentModelRow

[`AgentRoleModelPicker`](AgentRoleModelPicker.md) 全部模型页里的一行，固定 30 高。左边是星，点其余地方选它。

- 从左到右：星、服务商图标、模型名、能力图标（支持推理、不支持图片），右边是窗口与单价；`priceText`（例如“订阅含”）代替单价，窗口不知道时不写。
- `card`：排在“常用与最近”里的那几个，不在服务商的组里，所以在名字后面用次要色写来自哪一家，放不下时先收它。
- 用不了时整行不能点，窗口与单价的位置写原因。原因与组头的相同就不重复，`card` 没有组头，总是写。`locked` 时原因用次要色，不用警示色。
- 星占的是行首的缩进，悬停或聚焦时出现，标过的一直在，出现时不挪动别的东西；不进 Tab 序列，在行上按左键走过去。没有悬停的屏幕上一直显示。`canStar` 为假时没有星。
- 事件 `select`、`star`；钩子 `data-model-row`、`data-model-picker-model`、`data-model-picker-star`。
- `state:inject`：翻译端口，同视图里的其它零件。
