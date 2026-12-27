---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: workflow.host
owners:
  - nbook.workflow
---

# 工作流宿主

## 目标与非目标

内置插件 `nbook.workflow` 让别的服务端插件登记一条分步或单步流式的流程，由它受控地持久运行：未启动时不建库；启动时先落盘去重与互斥凭据，每步做完记账，停在等人看的地方可以跨重启保持，支持实时流式增量推送、按明确快照身份抢占选稿（早停）、停下与接着做，并对模型请求次数做串行预占保护、对花费做实时记账与可选上限拦截。它完全领域无关，不认识小说；具体业务流程由登记它的插件定义（如 [`writing.pipeline`](../writing/pipeline.md)）。

不承诺：

- 作者自由画连线编程、第三方插件绕过登记直接执行任意动态脚本，或按时间自动触发。
- 流程步骤内部嵌套开启 Agent 会话，或在流程内等待会话工具审批。
- 恰好执行一次（Exactly-Once）：进程在一步执行途中被强行结束时，恢复后该步会再执行一次；有外部写入副作用的步骤由宿主提供持久化未决写围栏与稳定幂等键，由登记方按幂等键对账去重。
- 跨机器同步：运行记录位于本机状态根，复制作品目录时不随作品迁移。
- 应用升级改变流程版本号后继续接着跑旧版本在途运行（输出 9）。

## 术语与参与者

- **流程**：登记方给出的一份定义，含流程 id、正整数版本、步骤表、提问表、阶段表与可选的成功免列任务标记。
- **运行**：一条流程在一部作品名下的一次执行，拥有关联的**并发互斥键**（`concurrencyKey`，缺省等于流程 id）与**持久模式**（`durable` 分步持久或 `ephemeral-stream` 单步流式快路径）。
- **步骤**：`read`（读取）、`model`（无会话单次模型请求，支持流式文本或强制结构化返回）、`write`（写入）三类。
- **候选快照**：流程在运行边界登记的一份不可变阶段产物（带唯一 `snapshotId`、轮次、`contentHash` 与大值引用），供窗口预览或按快照身份显式选定。
- **提问**：流程停下来等待人类回答的门禁点，每个提问有名字、完整回答 schema 与可选的窗口受限回答 schema。

## 输入与前置条件

- 登记：流程 id 必须以登记方插件 id 加 `.` 开头；版本为正整数；每个提问提供 TypeBox schema。同一流程 id 重复登记同步拒绝。
- 启动：`{flow, project, requestId, concurrencyKey?, durability?, input, origin?, limits?}`。`limits` 为 `{calls?: 正整数, cost?: 正数美元}`；缺省 `calls` 采用流程或宿主技术防死循环上限，`cost` 缺省不设拦截上限（只记账显示）。
- 回答：`{project, run, ask, answer}`，`ask` 为运行当前等待的提问标识。
- 选稿（含抢占早停）：`{project, run, expectedRevision, snapshotId, contentHash, commandId}`。
- 能登记与按服务端门面操作运行的，仅限拥有该流程前缀的服务端插件；窗口远程合同 `nbook.workflow/runs` 每次调用均须传入 `project` 并核对运行归属。

## 输出与可观察行为

1. **持久受理与幂等去重。** 启动在落盘受理记录后立即返回运行摘要，不等流程跑完。同一 `(project, flow, requestId)` 且输入摘要相同时幂等交回原运行（即使原运行已被保留策略清理，限期瘦回执期内仍识别去重、不重复开跑扣费）；同一 `requestId` 但输入摘要不同时拒绝为 `request-conflict`。同一 `(project, concurrencyKey)` 已有未结束运行时拒绝为 `already-active` 并附带在途运行 id；不同 `concurrencyKey`（如同一本书的不同章节）互不阻塞。
2. **分步记账与流式快路径。** `durable` 运行每做完一步将结果持久化（超过内联阈值的大值外置入内容寻址值库），接着做时已完成步骤直接返回已存结果、不重复计费；`ephemeral-stream` 快路径在持久受理与调用预占后直接流式转发模型输出，流式途中不做多步状态全量重序列化，仅在流完成时一次性登记候选快照与终态。
3. **瞬态流与 UTF-8 帧预算。** 模型步骤产生的文本增量通过非日志化流事件实时推送（不逐增量写 SQLite），携带 `(run, attempt, step, round, channel, streamId, offsetBytes)`（`offsetBytes` 为 UTF-8 字节偏移）。首个可见增量立即发出，后续按时间窗合帧，且编码转义加包络后的单帧严格控制在 `64 KiB` 以内（远低于 `1 MiB` RPC 上限）。慢订阅者超出环形缓冲时收到 `reset` 事件，改按快照分页读取；终稿以服务端完整快照与哈希为准。
4. **等人回答。** 走到提问时运行变为“等回答”，释放一切作品租约且无在途模型请求。等待无期限，应用重启后保持“等回答”。
5. **回答前置校验。** 不符合 schema（窗口调用按 `fromWindow ?? answer` 核对）的回答在写入账本前整批拒绝为 `invalid-answer`，运行状态与修订不变。提问标识已过期或两窗口并发回答中后到的一方得到 `not-waiting`。
6. **按明确快照抢占选稿（早停）。** 当运行已登记至少一份合格候选快照时，调用 `select` 必须指明作者所见的 `snapshotId`、`contentHash`、`expectedRevision` 与幂等 `commandId`（不允许省略版本号盲采服务端最新稿）。核对通过后服务端单事务锁存选定快照、封闭新步骤调度并中止在途后台分支；同一 `commandId` 重发幂等返回原回执，修订不匹配返回 `stale-revision`，迟到的旧分支回调只结算已发生用量、不改写选定快照。
7. **停下、接着做与未决写围栏。** 停下中止在途步骤信号，待步骤结束（或逾越中止宽限期）后变为“停下了”，该步半途产物丢弃。`write` 步骤开始前持久化记下未决写键，正常结算后清除；若写步超时未收口或崩溃遗留未决写标记，未决期间拒绝盲目开启下一写，接着做时带原幂等键先与目标服务对账。等回答的运行无需停下。
8. **放弃与重启转中断。** 任何未结束运行均可放弃，永久变为“已放弃”（已写入作品的内容不自动回滚）。上次执行（含快路径已受理在途请求）途中应用退出的运行，重启后一律显示为“中断（上一请求可能已计费）”，绝不后台自动续跑扣费，须显式点接着做或重试。
9. **版本不兼容。** 运行记录的流程版本与当前登记版本不同或登记方未激活时，运行显示为“接不上”，仍可读取已有记录/快照或执行放弃（放弃直接更新宿主结局表，不依赖旧流程定义）。
10. **串行预算预占、花费记账与有界重发。** 所有模型请求（含并行分支）发出前在同一串行记账点原子预占调用次数；触达 `calls` 上限或用户显式设置的 `cost` 上限时在发出前以 `limit-reached` 失败（调高上限后可接着做）。默认不设 `cost` 拦截，实时累加输入、缓存读写、输出与已知金额；单价未知或中途异常的请求计入次数并将花费标为“不完整”。模型步骤仅对 `retryable` 且等待不超过上限的失败有界重发至多 2 次，重发前废弃旧尝试半截流，每次尝试均计入用量。
11. **读取与作品隔离。** 按作品列出运行摘要（不含草稿正文与模型请求全文），按运行 id 读取详情、已选快照与分页快照切片。运行不属于调用方声明的作品时一律返回 `unknown-run`。
12. **后台任务同步投影与关停提示。** 宿主向 [`workbench.background-tasks`](../workbench/background-tasks.md) 同步零 I/O 交出内存镜像行（活跃运行优先，总行数不超过 `100`、已结束历史不超过 `50`；声明 `hideSucceeded` 的已完成运行不列）；`running` 行 `stoppable` 为真，`waiting` 行状态为“等你处理”且 `stoppable` 为假；关停工作提示只报告 `running` 运行。
13. **保留与清扫。** 未结束运行持久保留；已结束运行每部作品每条流程保留最近 `10` 条，淘汰旧运行时同步清扫无活跃运行及快照引用的孤儿大值，但保留限期请求去重瘦回执。
14. **未用无痕。** 从未启动过任何运行时，不创建 `<状态根>/workflow/runs.sqlite`，后台任务清单无行。

## 状态与转换

| 状态 | 怎样进入 | 允许的操作 |
|---|---|---|
| 在跑（`running`） | 启动、回答、接着做 | 停下、放弃、已有合格快照时按版本选稿早停 |
| 等回答（`waiting`） | 走到提问 | 回答、按版本选稿、放弃 |
| 停下了（`paused`） | 停下完成 | 接着做、按已有快照选稿、放弃 |
| 中断（`interrupted`） | 在跑途中应用退出再启动，或登记方停止 | 接着做、按已有快照选稿、放弃 |
| 失败（`failed`） | 步骤失败或 `limit-reached` | 接着做（限额失败需先提上限）、按已有快照选稿、放弃 |
| 接不上（`incompatible`） | 流程版本变更或登记方不在 | 读取已有快照/记录、放弃 |
| 完成（`completed`）、已放弃（`abandoned`） | 走完或早停选稿收口；放弃 | 读取快照与回执 |

时序与寿命：

- `start` 返回成功时，受理记录与 `(project, concurrencyKey)` 占位已落盘；此后进程立即退出，下次启动必以“中断”可见且同 `requestId` 不重复扣费。
- `answer` 与 `select` 返回成功时，状态与选稿回执已落盘；`select`、`answer`、`stop`、`abandon` 竞争同一运行控制锁，先到者生效。
- 作品租约仅在 `withBook` 回调（`read` / `write` 步骤内）期间持有，进入模型调用或等待前必已释放。
- 作品被移出书架后运行记录保留，接着做返回 `project-unavailable`，重新登记同一作品后恢复。

## 副作用与数据

- 存储位于 `<状态根>/workflow/runs.sqlite`，宿主表与引擎表同库分管版本号；遇到更新版本不认识的库文件不改写、不删除，返回 `store-unavailable` 并记诊断。
- 库内含作者未落盘草稿快照，因此诊断与遥测仅记录流程 id、状态、错误码与计数，绝不含草稿与提示词正文。

## 失败与恢复

| 码 | 含义 | 调用方处置 |
|---|---|---|
| `already-active` | 同一作品同一 `concurrencyKey` 已有未结束运行 | 打开该在途运行，或先停止/放弃它 |
| `request-conflict` | 复用了已有 `requestId`，但输入摘要与原请求不一致 | 更换新 `requestId` 后重发 |
| `invalid-input`、`invalid-limits` | 启动参数、快照参数或上限调整违反约束 | 修正参数 |
| `invalid-answer` | 回答不符合提问 schema | 修正回答后重交 |
| `not-waiting` | 当前未处在该提问等待态（已答过或状态已变） | 重读运行最新状态 |
| `stale-revision` | 选稿携带的 `expectedRevision` 或快照哈希与当前不符 | 重读最新可选快照集由作者重新确认 |
| `unknown-snapshot` | 指定的 `snapshotId` 在该运行中不存在或未通过门槛 | 重读可选快照列表 |
| `busy` | 运行正在执行、正在停下或存在未收口写入 | 等待当前动作结算后再试 |
| `not-resumable` | 当前状态不允许接着做 | 按当前状态展示 |
| `ended` | 运行已处于完成或已放弃终态 | 只读查看 |
| `limit-reached` | 达到请求次数上限或用户设定的花费上限 | 提高上限后接着做，或采用已有合格快照 |
| `unknown-run`、`unknown-flow` | 运行不存在、不属于该作品，或流程未登记 | 重读清单 |
| `project-unavailable` | 作品未登记或项目子进程无法打开 | 修复作品登记后接着做 |
| `store-unavailable` | `runs.sqlite` 版本不兼容或读写损坏 | 查看诊断 |

## 边界与兼容

- 公开接口：服务端按调用方插件前缀隔离的 `workflowHostKey` 服务；面向浏览器窗口的远程合同 `nbook.workflow/runs`（列出、读取、分片读快照、回答、按版本选稿、停下、接着做、放弃、调高上限及摘要/增量流事件）；通用零 `node:*` 协议类型位于 `@notnotype/nb-workflow/protocol`。
- 登记方义务：改变步骤拓扑、提问名或端口语义时递增流程整数 `version`；写入步骤使用宿主传入的确定性幂等键去重；可由业务分支消化的人工冲突（如章节基线已变）作为结构化返回值入账，不抛系统异常。

## 验收与 Smoke

1. Given 模型请求发出后进程被强杀再重启，When 读取运行并用同一 `requestId` 重调 `start`，Then 运行状态为“中断”、返回同一运行且未自动发出第二次模型请求；When 点接着做，Then 已完成的前置步骤不重跑。
2. Given 同一本书的第 1 章运行停在“等回答”，When 启动第 2 章（不同 `concurrencyKey`）与重复启动第 1 章（相同 `concurrencyKey`），Then 第 2 章正常启动、第 1 章重复启动返回 `already-active`。
3. Given 调用次数上限为 `2`、已用 `1` 次且接下来有两路并行模型步骤同时发起，When 执行到并行块，Then 串行预占只放行其中 `1` 路发出 HTTP 请求，另一路在发出前以 `limit-reached` 拦下，总发出请求严格不超过 `2` 次。
4. Given `v0` 快照已登记、后台正在流式生成 `v1`，When 窗口携带 `v0` 的 `snapshotId + contentHash + expectedRevision + commandId` 调用 `select`，Then 服务端原子选定 `v0` 并中止 `v1` 在途请求，迟到回调不覆盖 `selectedSnapshotId`；若传入过期修订则返回 `stale-revision`。
5. Given 模型流连续输出含大量控制字符与多字节中文的长文本，When 窗口订阅流事件，Then 首块立即到达、每帧 JSON 编码后字节数均低于预算上限，终态快照与完整原文逐字节一致。

Smoke：插件集成测试在真实服务端与子进程上运行场景 1 到 5。

## 实现合同

- **公开入口**：`packages/neuro-book/src/plugins/workflow/shared/contracts.ts`（`workflowHostKey`、`workflowRunsContract`、`FlowError` 及类型与 schema）与 `@notnotype/nb-workflow/protocol`（零 `node:*`/`bun:*` 跨端通用流式与快照协议）。
- **owner 与依赖方向**：`nbook.workflow`（只有服务端入口），单向依赖 `@notnotype/nb-workflow`（`.`、`./protocol`、`./bun-sqlite`）、`@notnotype/nb-runtime`、`nbook.models`、`nbook.tasks` 与宿主能力（`stateRootKey`、`clockKey`、`projectsKey`、`runningWorkKey`），零小说领域依赖。
- **关键内部不变量**：
  1. 首包前持久受理与 `(project, concurrency_key) WHERE outcome IS NULL` 唯一活跃索引由 SQLite 事务守卫；瘦请求回执表 `flow_request_receipts` 独立于 10 条历史运行清扫周期保留，防止旧 `requestId` 重发重复扣费。
  2. 模型调用预占在同一同步临界区内原子核对并递增 `calls` 与 `open_calls`，杜绝并行分支同拍越过额度上限。
  3. 候选快照正文存于独立于引擎 `workflow_values` 清扫周期的内容寻址表 `flow_snapshot_blobs`，内部步骤推进不改变选稿 CAS `revision`，`select` 单事务锁定快照并立即封闭在途分支。
  4. `write` 步骤执行前持久化写入 `unsettled_write_key`，仅在正常收口后清除，确保超时或崩溃后重入必先按同一幂等键对账。

## 证据

- 批准依据：[提案：`nb-workflow` 重构与敏捷写作管线实现方案](../../proposals/workflow-ui-and-writing-pipeline.md)（开发者 2026-12-26 接受）。
- 实现入口：[`workflow/backend/plugin.ts`](../../../packages/neuro-book/src/plugins/workflow/backend/plugin.ts)、[`workflow/backend/host.ts`](../../../packages/neuro-book/src/plugins/workflow/backend/host.ts)、[`workflow/backend/store.ts`](../../../packages/neuro-book/src/plugins/workflow/backend/store.ts)、[`workflow/backend/steps.ts`](../../../packages/neuro-book/src/plugins/workflow/backend/steps.ts)、[`workflow/backend/stream-hub.ts`](../../../packages/neuro-book/src/plugins/workflow/backend/stream-hub.ts)、[`protocol.ts`](../../../packages/nb-workflow/src/protocol.ts)
- 合同测试：[`workflow/host.test.ts`](../../../packages/neuro-book/src/plugins/workflow/host.test.ts)（输出 1 到 14、验收场景 1 到 5）、[`protocol-and-loop.test.ts`](../../../packages/nb-workflow/test/protocol-and-loop.test.ts)
- Smoke：[`workflow/host.test.ts`](../../../packages/neuro-book/src/plugins/workflow/host.test.ts)（含真实子进程强杀恢复验收）
