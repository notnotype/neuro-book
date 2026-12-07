---
schema: nbook.task/v2
taskId: t49-slash-command-result-display
status: planned
updated: 2026-12-07
---

# 命令写进会话的内容在对话里显示

## 目标与范围

扩展事件按声明画进消息流：位置、整轮收起时怎么放、渲染器匹配；t47 决定 9 推迟到这里，先按 design-review 出稿

来源：[t47](../t47-agent-slash-commands/README.md) 的决定 9（开发者 2026-12-07）。起因见 t47 的 `evidences/design-review-frontend.txt` 第 4、5 条：用真实 `buildTurns` 跑出，运行中写进对话的这一行会被整轮收起折进“过程”，空对话里只有它时整轮折成 0 次操作；系统消息没有按事件类型匹配条目渲染器的途径，`label` 取什么也没定。插件卸载后这些行会消失（不改日志格式时）也要定。

合同：待定，开工时写。

## 当前状态

2026-12-07 经 nbdev 新建，未开工；等 t47 合入后再开。

## 下一步

待补充。
