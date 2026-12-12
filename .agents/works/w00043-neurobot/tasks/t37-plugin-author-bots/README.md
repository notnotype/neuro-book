---
schema: nbook.task/v2
taskId: t37-plugin-author-bots
status: planned
updated: 2026-12-12
---

# 插件作者能做 bot：SDK 文档与示例、构建带上预设文件、预设无效的提示、斜杠命令返回值诊断、测试工具

## 目标与范围

第三方只靠公开文档能做出带预设、岗位与专用工具的 bot；见 research/2026-12-12-bot-experience 的 author.txt

合同：[`bots/bots.md`](../../../../../docs/specs/bots/bots.md)（预设的构建与摘要）、插件 SDK 文档；计划 [plan.md](plan.md)。

## 当前状态

2026-12-12 经 nbdev 新建。依据：[作者体验报告](../../research/2026-12-12-bot-experience/author.txt)。计划草稿 1（Sonnet 写，[plan.md](plan.md)）。

决定：

1. 计划第 11 节六项，开发者 2026-12-12 答“按推荐”：(1) 不导出 `agentKey`、`botsContract`；(2) 运行时预设不可用的原因进插件页拆成后续 Task，本 Task 只做构建期核对与安装摘要；(3) 第三方测试工具只改文档、用 `buildPlugin` 自检（方案 A），开放 `pluginWorld` 作后续候选；(4) 不加 `nbooke create --kind bot`；(5) 作者文档的最低版本写“含本改动的版本，见变更记录”；(6) 构建不核对 `profile` 指向的 Profile。
2. npm 发版（`latest` 仍是 0.19.2）交开发者，S7 只做调查。

## 下一步

设计审查（Sonnet），处理后按切片 S0–S7 实施。
