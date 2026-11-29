---
schema: nbook.task/v2
taskId: t03-agent-file-links
status: active
updated: 2026-11-29
---

# Agent 在回复里用链接引用文件

## 目标与范围

Agent 在回复里提到的文件，用户点了就在编辑器里打开。

来源：w00058 Work 目标“Agent 回复里用链接引用文件”；t01 计划把它划给另开的 Task，开发者 2026-11-29 同意先开。

合同：会改 [agent/builtin-profiles.md](../../../../../docs/specs/agent/builtin-profiles.md)（主创与临时帮手的提示词），可能改 [agent/conversation.md](../../../../../docs/specs/agent/conversation.md) 输出 58（消息里能打开的写法）；打开沿用输出 58 的改写规则。

## 当前状态

2026-11-29 查清现状：

- 主创的提示词只说“文件工具按地址读写”“做完说改了哪些文件”，没说回复里怎样写文件；临时帮手同样。
- 真实模型探针（deepseek-flash，写新文件、改已有文件、读后回答三件事各两次，[原文](evidences/probe-before.txt)）：6 次回复提到文件全写成行内代码 `` `session://设定/人物.md` ``、加粗或裸文件名，没有一次写成 `[名字](地址)`。
- 消息里能点开的只有链接与引用（输出 58）；行内代码与裸的 `session://…` 不是链接（方言的自动链接只认网址与邮箱），所以现在回复里的文件都点不了。工具卡片的改动标签已经能点，但只列写过的文件。

## 下一步

等开发者定做法（提示词、显示兜底，或两者），再写计划。
