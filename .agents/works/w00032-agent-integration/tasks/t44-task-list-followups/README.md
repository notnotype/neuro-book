---
schema: nbook.task/v2
taskId: t44-task-list-followups
status: active
updated: 2026-12-09
---

# 后台任务清单的余项：补断言晋升、内核停止的收口、验收 2 的偶发

## 目标与范围

补齐 t42 晋升核对里缺的断言后去掉剩下的 planned 标记；内核的停止在收口批写不下时按实际提交的记录结算；查清 agent-subagents 验收 2 的原有偶发

合同：[`workbench/background-tasks.md`](../../../../../docs/specs/workbench/background-tasks.md) 输出 18–21、23、24、26–28、验收 8、Smoke 的 planned 部分；[`agent/jobs.md`](../../../../../docs/specs/agent/jobs.md) 输出 4 的 planned 句、输出 20、失败码 `stop-failed`；[`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 输出 30；[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 53 的 planned 句。行为合同不变：只补断言、去标记；内核那一项按 [`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md) 的停止收口修实现。

## 输入

- 逐句核对报告：[t42 `evidences/promotion-check.txt`](../t42-task-list-providers/evidences/promotion-check.txt) 的“缺”一节（中 12 条、低约 20 条）。t42 收口时已补并去掉标记的：撤回函数只第一次起作用、旧 `notify` 不再读行、一次变化只读一次、组内排序、状态栏数后台工作（e2e）、输出 17、22、25、`row-gone`、`not-stoppable`、验收 7、9、10、conversation 输出 33、subagents 输出 21、session 输出 22。
- 还缺、要补的中档：范围开关命令与视图头的开关（`nbook.tasks.toggle-all-projects`）；`background` 只带前 20 件与修剪的第 2 步；真实子代理驱动停不下来得 `stop-failed`、`kill` 工具文案与远程 `killJob` 的码；结束而回执未领的任务仍出行、归属是根会话（子会话里起的任务）、停已结束的得被拒；组头与留话行的开始时刻、起标题的会话不出行、运行已收口时用旧键停得被拒；`focus-session` 按祖先判归属、编辑区页面等它的结果与失败提示；提问作参数时按字节裁短（标题与命令输出上游已截，分辨不出）。
- 内核问题（t42 第 3 片 omp 5，[`evidences/s3-review-omp.txt`](../t42-task-list-providers/evidences/s3-review-omp.txt) 第 5 条）：停止等待者找不到已写的命令记录时用旧 `head` 补 seq、`abortCommand` 无条件交回已中止，收口批写不下时仍报已受理。
- 偶发（[t42 README](../t42-task-list-providers/README.md) 的“待查”）：`agent-subagents.e2e.ts` 验收 2 卡片停在“运行中”，第 3 片之前的提交与分支同样约 2/15；窗口收到了最后一份树推送，卡片与这一轮都没跟着变。

## 当前状态

2026-12-09 开工（开发者：“进入编排模式，继续推进”）。Work 分支快进到 master `eb6a88ba4`。

**内核停止的收口不用修了**：w00043 t17 的 `535060f72`（2026-11-30）让停止等待者按自己的受理记录结算，收口批没写下时 `abort` 交回 `log-broken`，`kernel/run/control.test.ts`“输出 30、33：中止受理后收口批写失败”与 `buffer.test.ts`“句柄损坏”守着。插件一侧并进补断言。

**补断言与晋升（完成）**

- 两份并行，各派一个 Sonnet coder，在各自的 worktree 里只改测试、每条新断言做变异：A1 清单插件 6 个提交，合并 `aadb7eb4f`（[`evidences/a1-tasks.txt`](evidences/a1-tasks.txt)）；A2 Agent 插件 9 个提交，合并 `579901c18`（[`evidences/a2-agent.txt`](evidences/a2-agent.txt)）。A2 的真实子代理停不下来用只读的 `blobs/` 目录造写入失败（内核真实交回 `log-broken`），主会话补了 root 与 Windows 下跳过。两份都没发现产品与 Spec 不一致。
- Opus 逐句核对（[`evidences/promotion-check.txt`](evidences/promotion-check.txt)）：缺 6 条、措辞 6 处。主会话补了两条低档断言（状态栏条目只看自己的任务与提供方的后台在跑行、项目组按名字排与 id 序相反，`399dc09e3`，三处变异各有用例失败），措辞 6 处照改。
- 去掉标记：`background-tasks.md` 全部（Smoke 末句改成实际覆盖：范围开关在仓库测试、打开成功见 `agent-subagents.e2e.ts`）；`jobs.md` 输出 4、18 的 planned 句、输出 20、`stop-failed`；`sessions.md` 输出 30（删掉不可达的“句柄打开时已在跑取打开时刻”）；`conversation.md` 输出 53 的“或远程 `ancestors` 的根带 `owner`”。注册表三行同改。
- **仍标 planned**：`conversation.md` 输出 53 句末的“打开之后读快照的失败仍画在视图里；编辑区页面把有归属的会话转给它时等它的结果”——只有挂上真实的编辑区页面与消息视图才走得到，测试窗口的工作台布局不就绪，要 e2e 才能守。
- 验证：`agent` 与 `tasks` 两个插件目录 950 过、12 跳过、0 失败；typecheck、`governance:check`、`docs:check` 通过。

**验收 2 的偶发（进行中）**：补断言与晋升已合入 master（`b5a470c55`）。在这份代码上 `agent-subagents.e2e.ts:113 --repeat-each=20` 失败 2 次（负载约 5），都停在第 137 行（卡片不是 done、这一轮也不收起），偶发仍在、比例同 t42。诊断派给一个 Opus 子代理，在 `.worktree/w00032-t44-flake`（分支 `w00032-t44/flake`）里加探针、找确定的复现，只报根因与修法，不改产品；失败现场与说明在本地 reports 目录。

## 下一步

拿到根因后由主会话定修法、补在暴露缺口的那条行为的测试里，同条件交替各 15 遍以上对照，再合入、收尾 t44。
