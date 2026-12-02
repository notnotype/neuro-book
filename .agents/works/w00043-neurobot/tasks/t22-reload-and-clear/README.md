---
schema: nbook.task/v2
taskId: t22-reload-and-clear
status: done
updated: 2026-12-02
---

# /reload 重取开场与 bot 的 /clear

## 目标与范围

开发者 2026-11-30 定：

- `/reload`：所有会话都能用（不只 bot），重新取一次提示词里的开场快照（Profile 提示词、项目说明一类，bot 另加人设与常驻记忆），之后的提示词缓存从头算；
- bot 的 `/clear`（开发者也叫 `/new`）：还是同一条主对话，模型看到的上下文清空，只留新取的开场快照；界面上旧消息还在，画一条“已清空上下文”的分隔线。不新建会话，不改主对话 id 由 bot id 定的规则，不推翻“一条不轮换的主对话”。bot 已有的 `/compact` 不变。

两件都是“重取开场”，放在一起做；要改内核，按高风险后端审查。

合同：改 [`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md)（开场的重取、清空上下文的日志记录）、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 30 与输出 52（bot 档的命令清单）、[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md)（分隔线）；可能牵 [`agent/compaction.md`](../../../../../docs/specs/agent/compaction.md)。

依赖：无硬依赖；bot 的人设快照在 t09 之后才有内容可重取。

来源：开发者 2026-11-30 答“改了人设何时生效”与“bot 的 /new 做成哪种”。

## 当前状态

2026-11-30 经 nbdev 新建。

- 2026-12-01 跑了真实内核的探针（`/tmp/w00043-t22/`，结论记在计划的 Context）：开场在建会话与每次压缩之后各取一次，存成 path 片，重开、fork、回退都用日志里的值；现有的压缩做不出“清空”（`replacement: null` 会留下上一份摘要），所以另立内核指令 `reload`、`clear` 与 path 控制事件 `reloaded`、`contextCleared`。
- planned Spec 写进 master（`4f7d34547`）：`harness/runtime.md` 输出 131–134 与验收 23、`harness/extensions.md` 输出 9、30、`agent/conversation.md` 输出 30、52、65、66、`ui/agent-conversation-view.md` 的分隔线、内置命令与验收 48；`agent/compaction.md` 不改。
- 计划见 [plan.md](plan.md)（五片：内核、远程合同、nb-agent-ui、宿主界面、e2e）。
- 2026-12-01 开发者答计划末尾六条“都按推荐”：(1) 运行中拒绝，得 `running`；(2) `/reload` 也画分隔线；(3) bot 档只有 `/clear`，不加 `/new` 别名；(4) 换 Profile 不取开场另建 Task（t26）；(5) `/clear` 不确认；(6) `contextCleared` 重置 `resultRequested`，runtime 输出 132 已补一句。
- 2026-12-01 t17 第 6、7 条已合入（`5dd0dd4b7`）。S1 派 Opus coder 在 `.worktree/w00043-t22`（分支 `w00043-t22/reload-clear`）实现，说明按计划关键设计 1–4 与验收映射写。
- 2026-12-01 S1 做完（`0062106ca`，Opus coder）：reload.test 17 条、extension.test 2 条，先写先失败；nb-harness 1180 通过，两包 typecheck 通过，11 个变异全拦下；为编译通过先改了 `remote.ts` 的 `commandArgs`（S2 只剩核对旧窗口收到新事件帧会不会挡）。coder 报的 Spec 缺口（清空前停在当中的运行，清空后 `start` 还会“继续”）主 Agent 定为不再接着跑：runtime 输出 132 补一句（`5909322de`），`contextCleared` 置空 `lastChat` 并补用例（`06c936cc9`，先失败后通过）。给 t09 的约束写进 t09 README。快速审查开审：Opus 与 omp `@review`（审查 worktree 固定在 `06c936cc9`）。
- 2026-12-01 S1 Opus 审查 6 条（重要 1、建议 5），[处理表](evidences/s1-review-opus-disposition.txt)：第 1、3、4、6 条修在 `98eb2ad91`（交给放回的路径截到最近一次清空之后；resume 改用中断重开的场景；补反应批写失败、异步提问不结算、记住的审批不变三条用例；字段注释），两个变异都抓到，nb-harness 1185 通过；第 5 条（界面上下文用量）补进计划关键设计 6；第 2 条沿用压缩的写法不改。S2–S4 已派 Opus coder 在 `.worktree/w00043-t22-ui`（分支 `w00043-t22/ui`）并行做。omp `@review` 后台审 `06c936cc9`。
- 2026-12-01 S1 omp `@review` 6 条（重要 3、建议 3），[处理表](evidences/s1-review-omp-disposition.txt)：3 条与 Opus 重复（已修或不改）；清空后压缩照样放回计划文件、重取途中的预览按旧开场，两条写成 runtime 输出 132 的已知限制；清空后仍扫旧切点索引不改（毫秒级）。S2–S4 做完（`48160e147` 远程合同不升版本、`b6a97e7ae` nb-agent-ui、`b1dc467d5` 宿主），并进分支（`cbad988cd`），前端审查派 Sonnet。
- 2026-12-01 S2–S4 前端审查（Sonnet，5 条：重要 2、建议 3），[处理表](evidences/s234-review-disposition.txt)：清空后不再显示“继续”、没有轮次时线单独成行、文案按档（会话“已重新读取规则文件”，bot“已重新读取人设、记忆与规则文件”，Spec 已改）、补用例，修在 `f56507477`（两个变异抓到）；结果未知后复用指令 id 按 Spec 不改。Lab 四个场景在 390 与 900 宽截图看过，没有溢出。S5 e2e 派 Sonnet coder 在 `.worktree/w00043-t22-e2e`。
- 2026-12-01 bot 档的重取文案改为“已重新读取人设与记忆”“重新读取人设与记忆”（`ec814fb98`；t09 起草时发现 bot 的岗位 Profile 没有规则文件的开场），Spec 跟着改。
- 2026-12-01 S5 e2e（Sonnet coder，`d53c61187`）：`agent-conversation` 一条（输出 65）、`bots-chat` 两条（输出 66 与 bot 档的 65）、`lab-agent-ui` 四条（验收 48，中英、空对话、390 宽）；三文件基线 102 条、改后 109 条全过，没有产品缺陷；“不能展开”的断言经变异证明。
- 2026-12-01 收口：并入 master，三包 typecheck、`docs:check`、`governance:check`、`test:affected --since master` 全过（nb-harness 1230、neuro-book 5227、vitest 1437 等，0 失败）。合入 master（`5047d2626`）。真实页面没在开发服务上点过（Lab 截图看过）。
- 2026-12-02 开发者在真实页面上走查过，没有问题；批准晋升 `implemented`。逐句核对已派出（报告在 `/tmp/w00043-promo/`），按报告改 Spec 后补证据。
- 2026-12-02 Spec 晋升 `implemented`（逐句核对见 `evidences/promotion-check*.txt`；补测两组见 [A 组](../t09-bot-memory/evidences/promotion-tests-a.txt) 与 [B 组](../t09-bot-memory/evidences/promotion-tests-b.txt)，合入 master `958ec3d1b`、`5c0751b0b`，没查出产品缺陷）。提交 `c3fe92af5`。

## 下一步

无。
