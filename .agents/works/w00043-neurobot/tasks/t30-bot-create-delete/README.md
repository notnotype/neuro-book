---
schema: nbook.task/v2
taskId: t30-bot-create-delete
status: done
updated: 2026-12-03
---

# 设置里新建与删除 bot

## 目标与范围

用户在设置的“Bot”页从预设新建 bot、删除 bot；消息视图里多个 bot 能置顶、其余按最近消息排。起因：开发者 2026-12-02 问“用户现在不能自己再设置界面新建 bot 吗？”，听了现状（第一版只有一个 bot，多 bot 原列在第一版之后，[提案](../../../../../docs/proposals/neurobot.md)第 41、114 行）后答“可以，要做”。

合同：改 [`bots/bots.md`](../../../../../docs/specs/bots/bots.md)（远程服务升版、建与删、“Bot”页的入口）、[`bots/view.md`](../../../../../docs/specs/bots/view.md) 与 [`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 53–55（联系人次序、置顶、联系人被删时）；先写成 planned，再实现。

## 决定

开发者 2026-12-02 在会话里答[待定问题](questions.txt)：

1. 新建和删除都做。
2. 删除时移出、保留：bot 从列表消失，目录改名藏起，主对话日志原样留在磁盘；界面上不能撤销。不给 `nbook.agent` 加删除会话。
3. 最后一个 bot 不能删。
4. 只能从现有预设建（现在只有星璃一个预设，建出来是又一个星璃；不加“空白”预设）。
5. 次序“和聊天软件一样，能指定，能按最近消息排”，追问后定为：能置顶，置顶的在前，其余按最近消息排。书房看板娘不加“设为看板娘”，仍按现有规则。
6. 删除时这个 bot 正在跑或在等批准：确认后先停下这一轮再删，确认框写明。
7. 界面不出静态稿，照 Profile 页的新建与删除做法，做完截图给开发者看。
8. 名字与 id 按计划初稿的推荐（开发者没另说）：对话框预填预设名、可改、允许重名；id 由服务端按预设短名加序号生成（`lyra-2`），取记录、目录、会话库三处都没有的号，不复用。

9. 开发者 2026-12-02 确认计划第 3 稿（“可以”），含规划者自判的四处：“Bot”页左列右键只有删除、置顶只在消息视图；删除不停已派出的 async 子代理与后台命令（已知限制）；侧轨“+N”不带未读与等你处理的标记（已知限制）；确认框总写“会先停下”。

10. 开发者 2026-12-03 批准 planned Spec 晋升 implemented（“批准”），照 t21 的做法逐句核对后去标记。

## 当前状态

- 2026-12-02 经 nbdev 新建；[计划](plan.md)初稿与[待定问题](questions.txt)（Opus 规划）已写，问题已答（见决定），计划改第 2 稿。
- 2026-12-02 设计审查：后端 Opus 10 条（阻断 1、重要 5）、前端 Sonnet 13 条（重要 5），全部成立，[处理表](evidences/design-review-disposition.txt)；计划第 3 稿 `a9d07d664`，开发者确认。omp `@review` 后端审查 12 条（阻断 3、重要 7、建议 2），取舍写在计划“omp 设计审查的取舍”。

- 2026-12-02 S1、S2（Opus coder，`e0fb3d29f` 建、`7f756fb1f` 删）、S4（Opus，`c7767ec9c` nb-agent-ui 置顶入口）、S3（Opus，`fb8532daf`、`fe1745039` 置顶服务端与显示次序）、S5（Opus，`d434630c8`、`d35e286c2` “Bot”页新建与删除）都并进 Work 分支 `w00043-t30/bots-create`；主会话合并后自跑类型检查、bots 281 条、bots 与 agent web 的 vitest 155 条全过。S5 的 `lab-scenes` e2e 在负载 13–19 下三次卡在 agent 场景冷启动（环境），bots 新场景还没轮到，收口时低负载重跑。截图（S4、S5）要开发服务，收口时补。
- 2026-12-02 S1、S2 实现审查（Opus，8 条：重要 1），[处理表](evidences/s12-review-disposition.txt)：要改 4 条（启动恢复一个目录查不清标记就让全部 bot 消失、停止时先看信号、收口中 `aborted:false` 误判、等审批时删除的真实用例），修正在派；Spec 随实现补了几处（`953234254`、`7b5141de4`、`359a53e64`）。S6（被删 bot 的对话）同时在派。
- 2026-12-02 审查修正 `d0652fcc1`、S6（Opus，`b548e7c7e`）并进 Work 分支；Spec 按 S6 补联系人消失的范围与两个诊断（`ab4fd1049`）。S7（Sonnet，`da2ccad0b`）写 e2e：bots 验收 6、7，view 验收 7，conversation 验收 17，Lab 里置顶的那一行滚进视野；变异六处各有用例失败，[报告](evidences/s7-e2e-report.txt)。
- 2026-12-02 收口：master 并进 Work 分支（`84ab331a5`），[收口验证](evidences/closeout-verify.txt)：类型检查、docs、governance、触及的 e2e 全过；`test:affected` 只挂 models 的一条（低负载单独重跑过，负载偶发）；`lab-scenes` 只剩原有失败，t30 的场景没有问题。整个 Task 的实现审查在跑：服务端 Opus 与 omp `@review`，界面 Sonnet，审查 worktree `.worktree/w00043-t30-final-review`（固定在 `84ab331a5`）。

- 2026-12-02 整个 Task 的实现审查：服务端 Opus 2 条（重要 1）、omp `@review` 8 条（重要 5）、界面 Sonnet 9 条（建议），[处理表](evidences/impl-review-disposition.txt)。界面修正 `882209469`、`5927b61c1`（Opus coder），服务端修正 `92eccaab3`（目录已不在的 bot 也删得掉、删除时重读到的置顶变化再推一次）；omp 的 1–4、6–8 条判不改，理由在处理表。Spec 随改 `efb95d709`、`5ad6acb1a`。开发服务上的主路径走查（开发构建、不减弱动效）新建、置顶、删除全通，没有页面错误与卡住的过渡；[截图](artifacts/shots/index.html)。
- 2026-12-02 合入前最终验证（`92eccaab3`）：`bot-settings`、`bots-chat` e2e 24 条全过，构建通过；`test:affected` 只挂 models 的 `ProvidersPage.dom.test.ts`“协议检测（输出 21）”一条，单独连跑三遍都过（见下面后续）。再并 master（canon 的改动）后类型检查、bots 与 agent 的 bun 559 条、vitest 158 条全过，快进合入 master `d775e428f`。

## 已知与后续

- 不属于本 Task、本 Task 收口时撞到的：`models/web/components/ProvidersPage.dom.test.ts` 的“协议检测”在整包并行、负载高时偶发失败：点检测后只等一轮 `flushPromises` 就断言“取消协议检测”，检测先做完时落空；单独跑总过。`lab-scenes.e2e.ts` 的版面基线 `lab-layout-baseline.ts` 是空表，原有的越界全部报“新出现”，这道门禁在 master 上过不了、看不出新旧。
- 已知限制（决定 9）：删除不停已派出的 async 子代理与后台命令；侧轨“+N”不带未读与等你处理的标记。

- 2026-12-03 晋升：逐句核对（后端、前端各一位 Opus，[后端](evidences/promotion-check-back.txt)、[前端](evidences/promotion-check-front.txt)）没实现 1 句（新建等列表期间用户换选中）、字面不符 5 句、实现了没测试约 30 句。补实现与测试 `02dd2d0e2`–`e3f16fb09`（[报告](evidences/promotion-tests.txt)），停止时远程调用的码 `6f998ebb0`（[报告](evidences/promotion-tests-stop.txt)）；字面不符改 Spec（`8d43889e9`），去标记 `f86af0a20`，没有断言的外观句挪进组件文档，停止期间与停完之后的码按补测改写。

## 下一步

无。
