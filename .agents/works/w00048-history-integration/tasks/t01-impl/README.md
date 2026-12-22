---
schema: nbook.task/v2
taskId: t01-impl
status: active
updated: 2026-12-22
---

# nb-history 接入的计划与实施

## 目标与范围

按 [w00032 t13](../../../w00032-agent-integration/tasks/t13-history/README.md) 的定稿把 nb-history 接进 NeuroBook：归属插件 `nbook.history`；Agent、人与外部程序的写入都记账，插件写入也记来源；收件箱的接受（立即、下一条消息时、手动）与还原；每轮改动文件条由 nb-history 提供，告诉 Agent 文件变化；会话回退与文件回退分开；保留、合并保存、大文件不存快照。决定的原文以 w00032 t13 的“定稿”一节为准。

来源：w00032 t13（讨论 2026-10-28 至 10-30，开发者 2026-11-16 定移出 w00032、单独成 Work）。

合同：设计讨论时行为合同未变；开工写计划时定改哪些 Spec。

## 当前状态

2026-11-16 从 w00032 t13 移来。

2026-12-22 协调者派第一片：AI 的一次改动能整个还原、几种情形不丢字；分支 `notnotype/w48-history`（worktree `w48-history`），合入要开发者点头。[计划](plan.md)第二稿已按设计审查（Sonnet 主审查 17 条、拉远看 8 条）改完，决定与现状的出入列在计划“决定与现状的出入”一表；四项待开发者确认见计划末尾，实施先按推荐做。

进度（2026-12-22）：
- 切片 0：新 Spec `docs/specs/workspace/history.md`（planned）与 resources、agent 资源、host-kit、提案决策记录，已在 master。
- 切片 1（分支 `dd76b9070`）：nb-history 换 bun:sqlite、格式版本与旧库只加列升级、zstd、`record`/`changes`/`linkRevert`/`planRevert`（node-diff3）。包内 64 条测试过。实施中发现并修了“选中条目之间夹着别人的改动时走了整份换回的快捷路径、会抹掉中间的改动”。
- 切片 2（分支）：Files 的还原标记（只认 `nbook.history`）、`group` 交出分组 id、记账槽收单个文件删除，项目与 user 合同升到 9；`ToolCall` 与 nb-harness 套件改认 `invocation`；CHANGELOG 记 SDK 不兼容改动。files、agent 资源、SDK、示例 430 条与 nb-harness 套件 449 条过。
- 切片 3（分支 `6173a8289`）：`nbook.history` 项目入口；`history.test.ts`（真实项目子进程）5 条、`revert.test.ts`（进程内提交阶段）4 条过；架构、清单、项目宿主回归过。
- 切片 4（分支 `9f12c2144`）：浏览器入口提供 `historyRevertKey`：列出条目 → 保存开着的 dirty 文档 → 取编辑器租约 → 复查保存后又打的字（至多 3 遍）→ 撤回 → 放开租约。`window.test.ts`（真实 Files 场地、项目实例的真实账本、窗口的真实文档模型）4 条过。变异：去掉“先保存”挂 2 条、去掉复查挂 1 条；去掉租约的变异存活（项目端写入带读到的哈希，租约在本片里没有可观察效果，保留它是为了撤回期间不夹进保存），未补测试。
- 收口（分支 `aee6c2f57`）：typecheck 三段过；`test:affected` 挂的两条是内置插件名单（名称表、遥测拥有者）缺 `nbook.history`，已补（遥测补进还没发过的使用档第 2 版），dev-panel 的 `panel-terminal` 一条单独连跑 3 遍都过、本分支没碰 dev-panel，按负载偶发。实现审查（Sonnet，报告在 `.local/agent/works/w00048/tasks/t01-impl/review-impl-1/`）无阻断、应修 3 条与建议 9 条：修了应修 1（部分重做后按文件判已撤回）、2（删除前读改前内容时文件被换掉仍照删 → 交回 `source-changed`，读完再核对身份；竞态，没有确定性用例）、3（最晚是删除且夹着别人的改动时按删除前内容重建），建议 5（撤回组标题截到 200 字）、8（先查版本再切 WAL，并补上原用例漏的 await）、10（prune 失败先关连接再放锁）、11（撤回后保存照常，变异“不放租约”被抓到）、12（示例注释）；4、6、7 写进 Spec 已知限制；9（快照不核对哈希）不改：Files 交来的哈希与字节同源，窗口只在放到位与读回之间、外部工具就地改写时才有，代价是锁里多算一遍 32 MB 的哈希。
- 切片 5（e2e）不做：本片没有撤回按钮，真实浏览器的验收 6 留到收件箱或新手教学接上按钮时补；窗口测试已用真实文档模型覆盖开着、dirty、保存后又打字、磁盘冲突四种情形。

## 下一步

交回协调者，等开发者决定合入。合入后做 Spec 晋升核对（验收 6 真实浏览器未验，留 planned 标记）。收件箱对话框之后按 design-review 出稿。
