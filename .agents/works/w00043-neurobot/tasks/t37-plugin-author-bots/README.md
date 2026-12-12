---
schema: nbook.task/v2
taskId: t37-plugin-author-bots
status: in-progress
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
3. 设计审查（前后端各一位 Sonnet，[前端](evidences/design-review-frontend.txt)、[后端](evidences/design-review-backend.txt)）18 条，[处理](evidences/design-review-disposition.txt)：17 条改进计划，F6 不改。计划草稿 2 `5428c0d69`。主会话接受草稿 2 偏离处理结果的三处：提示文字仍收语言映射（`isText` 的三种，去掉是行为回退）；内核与效果读不懂共用一个“已执行、结果没有显示”的文案键（不改合同就分不开）；README 不写最低版本数字、写自查 `exports` 里有没有 `./bots`，数字由发版提交补。市场行英文 390 宽若被截断，截图后交开发者定。
4. 市场行在英文 390 宽下单行省略号截掉“preset”（原有的 Reader 行同样被截）：开发者 2026-12-12 同意维持现状，与现有行一致。
5. 实现审查（前后端各一位 Sonnet，[前端](evidences/impl-review-frontend.txt)、[后端](evidences/impl-review-backend.txt)），[处理](evidences/impl-review-disposition.txt)：B1–B8、F1–F5 全改，新断言做了变异检查。F1 推翻第 3 条里“已执行、结果没有显示”的文案：内核拦下时整批写入被丢弃，命令不一定生效，改成中性句“/名字 的结果没有显示：插件交回的内容有问题，可以检查或更新这个插件”，Spec 同步（`897d8bea3`）。
6. 2026-12-12 合入 master（`89d8fa56f`）。合入前把 master 并进分支（`fc5d35a75`），解了插件页 Lab 场景点击表的一处冲突（w00065 t05 重做插件页），合并后类型检查三段、插件页与 bots 单测、e2e `plugin-authoring`、`plugins`、`plugin-marketplace` 11 条都过。

## 下一步

Spec 晋升（逐句核对中）；计划第 7 节第 3、4 条的第三方冒烟与开发服务走查（进行中）；之后删 worktree 与分支、Task 收口。
