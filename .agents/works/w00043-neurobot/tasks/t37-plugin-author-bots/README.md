---
schema: nbook.task/v2
taskId: t37-plugin-author-bots
status: done
updated: 2026-12-13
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
7. 晋升前逐句核对（Sonnet，[核对记录](evidences/promotion-check.txt)）：50 句，42 句通过，2 句与字面不一致，6 句没有测试。bots.md 输出 27 的“一次列全”与输出 28 是 Spec 写多了，按实现改准（`0ce6b3c9f`）；其余补了测试，每条做了变异检查，包括纯空白的效果、问题挂在哪条预设上、二次构建、仓库外用 SDK 包构建、`/bots` 只给服务端。示例场景不测读不懂的返回值：要测得改示例插件的代码，所以只改准了文件头注释。“以后加字段要登记”是约定，测不了，照样保留。plugin-api.md 整份仍是 planned，不在这次晋升里。
8. 第三方冒烟与开发服务走查（Sonnet，[冒烟记录](evidences/third-party-smoke.txt)）都通过，截图在本地 `.local/agent/works/w00043-neurobot/tasks/t37-plugin-author-bots/shots/`。冒烟改了 README 的四处：从模板起步要删掉模板的 `web/`；诊断按事件名搜；补准诊断字段；示例注释注明场景测试只在仓库里。缺头像的原因改成“不存在，或不是插件包里的普通文件”。补测试时发现预设文件直接放在插件包根目录会让构建崩溃，已修并补用例（`b78e6dba4`）。
9. 2026-12-13 第二次合入 master，含补的测试与上面的修正。合入后在 master 上跑改到的测试文件：396 条通过，失败只有 `src/sdk/sdk.test.ts` 的两条组件清单。这两条是原有失败，原因是 nb-ui 新导出的组件没有列进 SDK 的组件子路径。随后 Spec 晋升 implemented：bots.md 输出 27–29、验收 12–14 与相关的公开接口；conversation.md 输出 69 读不懂的效果这一段与验收 18；plugin-sources.md 的 `botPresets` 与验收 13。

## 下一步

无，已完成。留给后续的有三件：README 通用调测一节第 466 行写“按插件 id 搜”，对别的插件记的诊断同样不成立；SDK 组件子路径要补 nb-ui 的新导出；运行时预设不可用的原因进插件页（决定 1 的第 2 项）。
