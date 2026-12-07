---
schema: nbook.task/v2
taskId: t48-slash-command-model-calls
status: planned
updated: 2026-12-07
---

# 斜杠命令调模型并记进会话费用

## 目标与范围

命令（及别的会话外请求）调模型时费用记进会话，不写进请求、不干扰运行；t47 决定 8 推迟到这里

来源：[t47](../t47-agent-slash-commands/README.md) 的决定 8（开发者 2026-12-07）。起因见 t47 的 `evidences/design-review-backend.txt` 第 1 条：内核里没有带会话、费用记进会话的单次请求；会话的模型端口会写 `modelStarted`、`modelEnded`，运行中会夹进回复与工具结果之间、清掉暂停的运行，收口时还会重复结算。要另设计一种只记费用、不进请求的记账方式（日志格式变化）。

合同：待定，开工时写。

## 当前状态

2026-12-07 经 nbdev 新建，未开工；等 t47 合入后再开。

## 下一步

待补充。
