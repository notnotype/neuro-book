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

内置插件 `nbook.workflow` 让别的服务端插件登记一条分步或单步流式的流程，由它受控地持久运行：未启动时不建库；启动时先落盘去重与互斥凭据，每步做完记账并自动投影零猜测的活态拓扑图（Live Graph IR），停在等人看的地方可以跨重启保持，支持实时流式增量与拓扑图帧推送、按明确快照身份抢占选稿（早停）、停下与接着做，并对模型与受控子代理调用次数做统一串行预占保护、对花费做实时记账与可选上限拦截；同时提供统一工作流目录与面向 Agent 的一等发现、启动、查询、停止工具。它完全领域无关，不认识小说；具体业务流程由登记它的插件定义（如 [`writing.pipeline`](../writing/pipeline.md)）。

不承诺：

- 作者自由画连线编程、第三方插件绕过登记或绕过审批直接同进程执行任意脚本，或按时间自动触发。
- 未显式声明能力位（`capabilities.subagent: true`）的流程在步骤内部调用子代理（高频写作管线默认关闭，保持无会话单次调用快路径）；任何 Agent 工具亦不承诺代作者落盘正文、代答人工门或私自调高预算上限。
- 恰好执行一次（Exactly-Once）：进程在一步执行途中被强行结束时，恢复后该步会再执行一次；有外部写入副作用的步骤由宿主提供持久化未决写围栏与稳定幂等键，由登记方按幂等键对账去重。
- 跨机器同步：运行记录位于本机状态根，复制作品目录时不随作品迁移。
- 应用升级改变流程版本号后继续接着跑旧版本在途运行（输出 9）。

## 术语与参与者

- **流程**：登记方给出的一份定义，含流程 id、正整数版本、步骤表、提问表、阶段表（`stages`，支持 `loopKind?: "reflect" | "tick"` 与 `actorTag`）、可选能力声明（`capabilities`）、可选目录元数据（`catalog`）与可选的成功免列任务标记。
- **运行**：一条流程在一部作品名下的一次执行，拥有关联的**并发互斥键**（`concurrencyKey`，缺省等于流程 id）与**持久模式**（`durable` 分步持久或 `ephemeral-stream` 单步流式快路径）。
- **步骤**：`read`（读取）、`model`（无会话单次模型请求，支持流式文本或强制结构化返回）、`write`（写入），以及按流程能力位受控放行的 `subagent`（受控子代理）与 `tool`（工具步骤）。
- **活态拓扑图（Live Graph IR）**：由宿主随执行自动生成并持久化的结构化执行图快照（`WorkflowGraphSnapshot`：节点含真实 `round`、`actorTag`、`batchSummary`、有界 `ioPreview`；边含 `normal / fork / join / loop_back`；`loopStates`）及单节点检视详情（`WorkflowGraphNodeDetail`）。
- **候选快照**：流程在运行边界登记的一份不可变阶段产物（带唯一 `snapshotId`、轮次、`contentHash`、可选多分支锚点 `branchId` / `artifactKind` 与大值引用），供窗口预览或按快照身份显式选定。
- **提问**：流程停下来等待人类回答的门禁点，每个提问有名字、完整回答 schema 与可选的窗口受限回答 schema。
- **工作流目录与 Agent 工具**：经 `catalog`（`agentAccess: "approval" | "allowed"`）向 Agent 开放的只读/受控目录入口，由 `nbook.workflow` 统一向 `nbook.agent` 贡献 `workflow_list`、`workflow_run`、`workflow_status`、`workflow_stop` 四个一等工具。

## 输入与前置条件

- 登记：流程 id 必须以登记方插件 id 加 `.` 开头；版本为正整数；每个提问提供 TypeBox schema。同一流程 id 重复登记同步拒绝。`capabilities.subagent` 与 `capabilities.tool` 缺省均为 `false`；`catalog` 缺省不向 Agent 暴露（等价 `agentAccess: "none"`）。
- 启动：`{flow, project, requestId, concurrencyKey?, durability?, input, origin?, limits?}`。`limits` 为 `{calls?: 正整数, cost?: 正数美元}`；缺省 `calls` 采用流程或宿主技术防死循环上限，`cost` 缺省不设拦截上限（只记账显示）。
- 回答：`{project, run, ask, answer}`，`ask` 为运行当前等待的提问标识。
- 选稿（含抢占早停）：`{project, run, expectedRevision, snapshotId, contentHash, commandId}`。
- 活态图查询：`graph({project, run})` 与 `nodeDetail({project, run, nodeId})`。
- 能登记与按服务端门面操作运行的，仅限拥有该流程前缀的服务端插件；窗口远程合同 `nbook.workflow/runs` 每次调用均须传入 `project` 并核对运行归属；Agent 工具仅能发现、启动、查询、停止声明了 `agentAccess !== "none"` 的目录工作流（且不可覆盖预算上限）。

## 输出与可观察行为

1. **持久受理与幂等去重。** 启动在落盘受理记录后立即返回运行摘要，不等流程跑完。同一 `(project, flow, requestId)` 且输入摘要相同时幂等交回原运行（即使原运行已被保留策略清理，限期瘦回执期内仍识别去重、不重复开跑扣费）；同一 `requestId` 但输入摘要不同时拒绝为 `request-conflict`。同一 `(project, concurrencyKey)` 已有未结束运行时拒绝为 `already-active` 并附带在途运行 id；不同 `concurrencyKey`（如同一本书的不同章节）互不阻塞。
2. **分步记账与流式快路径。** `durable` 运行每做完一步将结果持久化（超过内联阈值的大值外置入内容寻址值库），接着做时已完成步骤直接返回已存结果、不重复计费；`ephemeral-stream` 快路径在持久受理与调用预占后直接流式转发模型输出，流式途中不做多步状态全量重序列化，仅在流完成时一次性登记候选快照与终态。
3. **瞬态流与 UTF-8 帧预算。** 模型步骤产生的文本增量通过非日志化流事件实时推送（不逐增量写 SQLite），携带 `(run, attempt, step, round, channel, streamId, offsetBytes)`（`offsetBytes` 为 UTF-8 字节偏移）。首个可见增量立即发出，后续按时间窗合帧，且编码转义加包络后的单帧严格控制在 `64 KiB` 以内（远低于 `1 MiB` RPC 上限）。慢订阅者或中途接上来的订阅者超出环形缓冲时先收到 `reset`，随后还在写的每条流从字节 `0` 起补发到此刻的全文，与之后的新帧首尾相接、不重不漏；已经写完的流不补发，改按快照分页读取。终稿以服务端完整快照与哈希为准。
4. **等人回答。** 走到提问时运行变为“等回答”，释放一切作品租约且无在途模型请求。等待无期限，应用重启后保持“等回答”。
5. **回答前置校验。** 不符合 schema（窗口调用按 `fromWindow ?? answer` 核对）的回答在写入账本前整批拒绝为 `invalid-answer`，运行状态与修订不变。提问标识已过期或两窗口并发回答中后到的一方得到 `not-waiting`。
6. **按明确快照抢占选稿（早停）。** 当运行已登记至少一份合格候选快照时，调用 `select` 必须指明作者所见的 `snapshotId`、`contentHash`、`expectedRevision` 与幂等 `commandId`（不允许省略版本号盲采服务端最新稿）。核对通过后服务端单事务锁存选定快照、封闭新步骤调度并中止在途后台分支；同一 `commandId` 重发幂等返回原回执，修订不匹配返回 `stale-revision`，迟到的旧分支回调只结算已发生用量、不改写选定快照。
7. **停下、接着做与未决写围栏。** 停下中止在途步骤信号，待步骤结束（或逾越中止宽限期）后变为“停下了”，该步半途产物丢弃。模型步骤可以声明 `salvage`：停下或宿主关停的那一刻，把已经推给订阅者的文字同步交给流程，流程交回的快照照常登记，停下以后可以采用；停下之后才到的字不进来。早停选稿不留半截；应用被强杀时来不及留。`write` 步骤开始前持久化记下未决写键，正常结算后清除；若写步超时未收口或崩溃遗留未决写标记，未决期间拒绝盲目开启下一写，接着做时带原幂等键先与目标服务对账。等回答的运行无需停下。
8. **放弃与重启转中断。** 任何未结束运行均可放弃，永久变为“已放弃”（已写入作品的内容不自动回滚）。上次执行（含快路径已受理在途请求）途中应用退出的运行，重启后一律显示为“中断（上一请求可能已计费）”，绝不后台自动续跑扣费，须显式点接着做或重试。
9. **版本不兼容。** 运行记录的流程版本与当前登记版本不同或登记方未激活时，运行显示为“接不上”，仍可读取已有记录/快照或执行放弃（放弃直接更新宿主结局表，不依赖旧流程定义）。
10. **串行预算预占、花费记账与有界重发。** 所有模型请求（含并行分支）发出前在同一串行记账点原子预占调用次数；触达 `calls` 上限或用户显式设置的 `cost` 上限时在发出前以 `limit-reached` 失败（调高上限后可接着做）。默认不设 `cost` 拦截，实时累加输入、缓存读写、输出与已知金额；单价未知或中途异常的请求计入次数并将花费标为“不完整”。模型步骤仅对 `retryable` 且等待不超过上限的失败有界重发至多 2 次，重发前废弃旧尝试半截流，每次尝试均计入用量；重发时次数用完，失败的原因写上一次请求的（例如没额度），不写 `limit-reached`。声明了 `salvage` 的模型步骤，已经写出文字后失败就不重发，那半截按输出 7 留成快照，运行仍为失败。
11. **读取与作品隔离。** 按作品列出运行摘要（不含草稿正文与模型请求全文），按运行 id 读取详情、已选快照与分页快照切片。运行不属于调用方声明的作品时一律返回 `unknown-run`。
12. **后台任务同步投影与关停提示。** 宿主向 [`workbench.background-tasks`](../workbench/background-tasks.md) 同步零 I/O 交出内存镜像行（活跃运行优先，总行数不超过 `100`、已结束历史不超过 `50`；声明 `hideSucceeded` 的已完成运行不列）；`running` 行 `stoppable` 为真，`waiting` 行状态为“等你处理”且 `stoppable` 为假；失败的行写“失败”与原因，原因的说法同输出 22；关停工作提示只报告 `running` 运行。启动时可以给一句说明（`note`，例如章名；去掉两头空白、换行并成空格，至多 120 个字符，长了截断），接在流程名后面写进这一行，也写在“工作流”列表的流程名旁边；不给就只有流程名。说明不进输入摘要，不影响去重。
13. **保留与清扫。** 未结束运行持久保留；已结束运行缺省每部作品每条流程保留最近 `10` 条，流程也可显式声明按 `concurrencyKey` 保底几条、受保护的运行（`isPinned`）不淘汰，并给保底以外的定一个每部作品的总量上限；保底优先，不因总量超了而淘汰；淘汰旧运行时同步清扫无活跃运行及快照引用的孤儿大值，但保留限期请求去重瘦回执。
14. **未用无痕。** 从未启动过任何运行时，不创建 `<状态根>/workflow/runs.sqlite`，后台任务清单无行。
15. **活态拓扑图谱与节点检视。** 宿主自动捕获每个步骤的真实 `round`、`nodeId`、`stepName`、`label`、`kind`、`stageId`、`branchKey`、`actorTag`、起止时间、耗时、解析模型、缓存命中、用量、关联快照/发现项及有界脱敏 `ioPreview`（绝不向主图塞入超长正文或敏感私密键）。`graph` 返回完整 `WorkflowGraphSnapshot`，`nodeDetail` 返回点击检视器所需的输入/输出/流式预览、用量、快照、发现项与批处理子项列表；流订阅同步推送经 UTF-8 预算压缩的 `kind: "graph"` 帧。`durable` 运行的图谱随执行持久化，重启或缓存重放后不丢节点、不重复节点/边。
16. **通用编排原语（`flow.map` 与 `flow.loop`）。** `flow.map(items, fn, opts)` 在受控并发度下扇出执行：项数 `<= 4` 时在活态图中自然展开为并行分支并生成 `fork` / `join` 边；项数 `> 4` 时自动聚合为单个 `batch` 叠卡节点，实时统计 `total / completed / running / failed / flagged` 并在 `nodeDetail.batchItems` 中保留逐项状态与错误信息。`flow.loop(opts, fn)` 驱动受硬上限保护的有界循环（支持 `loopKind: "reflect" | "tick"`），自动为循环内全部步骤注入真实 `round`（1-based），进入下一轮时生成带简短原因标签的 `loop_back` 回边，收敛、退化回退或达上限时记录 `exitReason` 并生成清晰出口边。
17. **按能力位受控开放 `subagent`（及可选 `tool`）步骤。** 仅当流程显式声明 `capabilities.subagent: true` 时允许调用 `subagent` 步骤或 `flow.subagent(...)`；未声明能力位时直接拒绝为 `capability-denied`，宿主未配置执行器时拒绝为 `subagent-unavailable`。受控 `subagent` 步骤与模型步骤共享同一同步串行调用额度与花费预占、绑定运行 `AbortSignal` 一键停止，并在活态图中投影为 `kind: "subagent"` 节点（支持 `actorTag`）。
18. **统一工作流目录与一等 Agent 工具面。** `nbook.workflow` 向 `nbook.agent` 贡献 `workflow_list`、`workflow_run`、`workflow_status`、`workflow_stop` 四个工具：`workflow_list` 仅返回声明了 `catalog.agentAccess !== "none"` 的流程；`workflow_run` 写入 `origin` 关联调用会话，对 `agentAccess === "approval"` 走写级审批门、对 `"allowed"` 放行直启，复用流程 `prepareStart` 校验并严守并发互斥、预算预占与人工门，禁止覆盖预算上限；`workflow_status` 返回状态、活态图摘要、候选快照引用与等待中的人工门；`workflow_stop` 请求中止在途运行。四个工具均严禁落盘正文、代答人工门、抢选快照或调高预算。
19. **Agent 动态脚本编排（`workflow_orchestrate`）（planned）。** 在 Phase 2.5 复用隔离 Bun 子进程基础设施与白名单 `wf.*` 异步 RPC 代理（`step / tool / model / subagent / all / map / loop / ask / snapshot`），每次调用强制人工审批并受调用硬顶与进程组强杀约束，运行态与确定性复用流共用同一账本、预算水表与活态拓扑图（契约冻结见提案第九节）。

### 窗口里的运行视图

20. **底部面板“工作流”列表与主画布运行大图。** 底部面板（`panel`，默认 `order: 5`、`revealRegion: false`，与“后台任务”“通知”并列组成统一运行中心；老用户已手动拖到别处的持久化位置原样保留）有“工作流”视图（`nbook.workflow.runs`），带待用户处理运行计数 `badge`，列出当前作品的运行，新的在前，写名字、状态与已用时；点任意一行或执行 `nbook.workflow.open`，在中间编辑区主画布打开/聚焦宽屏“工作流运行”标签页（`nbook.workflow.run`，[`ui.workflow-view`](../ui/workflow-view.md)），完整呈现活态拓扑 DAG 与节点检视器；拓扑图可用按钮或在画布上滚轮（含触控板捏合）缩放，滚轮以指针为中心、不带动页面滚动。没有打开作品、没有运行、运行不在当前作品里、没连上，各写一句，没连上的能重试。
21. **跟着走。** 打开着的运行，图、状态与正在写的文字随推送更新；断线重连后重读清单与图，正在写的文字由输出 3 的补发接回；漏掉开头的文字不冒充完整。还在走的每秒更新一次已用时，停下就不走。停下的运行不再占用推送，接着做时重新跟上。
22. **能做什么。** 在跑的能停下；持久运行停下、中断或失败后能接着做，直出的流程没有中间步骤、不给。失败的写一句原因：没选模型、模型没给出能用的回答、用完上限，或有一步没做完，细节在那个节点的检视器里。等人处理而流程主人没给动作时，写去发起它的地方处理。问过模型的运行在顶栏有“查看模型请求”，打开只看这一次运行的“模型请求”页（[`agent/request-trace.md`](../agent/request-trace.md) 输出 32）；没装 Agent 时不画。
23. **流程主人补自己的内容。** 浏览器插件经 `workflowRunsUiKey` 按流程 id 登记组件，放进运行图的三个位置：胶囊旁、图下面的产物、底边的动作。没登记的流程只有图。别的插件也能用它打开一次运行、跟踪一次运行；用完要放开。
24. **对话里的卡片。** `workflow_run` 与 `workflow_status` 在对话里是一张两行的卡片：名字、状态、进度与已用时，随运行更新；启动的那张在这一轮结束、过程收起后仍露出，“查看运行图”在中间编辑区主画布打开输出 20 的完整运行标签页。正在启动、没能启动、属于另一部作品、已经清掉的运行各写一句，不能打开；没连上的写一句，仍能打开重试。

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
| `unknown-node` | 指定的 `nodeId` 在该运行的活态图中不存在 | 重读 `graph` 快照 |
| `capability-denied` | 流程未在 `capabilities` 中声明 `subagent` 或 `tool` 权限 | 保持无会话快路径或由流程作者显式声明能力位 |
| `subagent-unavailable` | 宿主未配置受控子代理执行器或子代理无法启动 | 检查 Agent 服务状态后重试 |
| `busy` | 运行正在执行、正在停下或存在未收口写入 | 等待当前动作结算后再试 |
| `not-resumable` | 当前状态不允许接着做 | 按当前状态展示 |
| `ended` | 运行已处于完成或已放弃终态 | 只读查看 |
| `limit-reached` | 达到请求次数上限或用户设定的花费上限 | 提高上限后接着做，或采用已有合格快照 |
| `unknown-run`、`unknown-flow` | 运行不存在、不属于该作品，或流程未登记 | 重读清单 |
| `project-unavailable` | 作品未登记或项目子进程无法打开 | 修复作品登记后接着做 |
| `store-unavailable` | `runs.sqlite` 版本不兼容或读写损坏 | 查看诊断 |

## 边界与兼容

- 公开接口：服务端按调用方插件前缀隔离的 `workflowHostKey` 服务；面向浏览器窗口的远程合同 `nbook.workflow/runs`（列出、读取、读活态图 `graph`、读节点详情 `nodeDetail`、分片读快照、回答、按版本选稿、停下、接着做、放弃、调高上限及摘要/增量/图谱流事件）；面向 Agent 的四个一等目录工具（`workflow_list`、`workflow_run`、`workflow_status`、`workflow_stop`）；通用零 `node:*` 协议类型位于 `@notnotype/nb-workflow/protocol`（含活态图谱 IR 与 `actorTag` / `loopKind` / `branchId` / `artifactKind` 世界推演锚点）。
- 登记方义务：改变步骤拓扑、提问名或端口语义时递增流程整数 `version`；写入步骤使用宿主传入的确定性幂等键去重；可由业务分支消化的人工冲突（如章节基线已变）作为结构化返回值入账，不抛系统异常。

## 验收与 Smoke

1. Given 模型请求发出后进程被强杀再重启，When 读取运行并用同一 `requestId` 重调 `start`，Then 运行状态为“中断”、返回同一运行且未自动发出第二次模型请求；When 点接着做，Then 已完成的前置步骤不重跑。
2. Given 同一本书的第 1 章运行停在“等回答”，When 启动第 2 章（不同 `concurrencyKey`）与重复启动第 1 章（相同 `concurrencyKey`），Then 第 2 章正常启动、第 1 章重复启动返回 `already-active`。
3. Given 调用次数上限为 `2`、已用 `1` 次且接下来有两路并行模型步骤同时发起，When 执行到并行块，Then 串行预占只放行其中 `1` 路发出 HTTP 请求，另一路在发出前以 `limit-reached` 拦下，总发出请求严格不超过 `2` 次。
4. Given `v0` 快照已登记、后台正在流式生成 `v1`，When 窗口携带 `v0` 的 `snapshotId + contentHash + expectedRevision + commandId` 调用 `select`，Then 服务端原子选定 `v0` 并中止 `v1` 在途请求，迟到回调不覆盖 `selectedSnapshotId`；若传入过期修订则返回 `stale-revision`。
5. Given 模型流连续输出含大量控制字符与多字节中文的长文本，When 窗口订阅流事件，Then 首块立即到达、每帧 JSON 编码后字节数均低于预算上限，终态快照与完整原文逐字节一致。
6. Given 某流程使用 `flow.map`（分别传入 `<= 4` 项与 `> 4` 项含失败项）与 `flow.loop`（跨多轮并经历中断重启重放），When 窗口经 `graph` 与 `nodeDetail` 查询，Then `<= 4` 项呈现 `fork`/`join` 并行支线、`> 4` 项折叠为带失败与待核计数的 `batch` 叠卡节点、`loop` 呈现真实 `round` 与 `loop_back` 回边及 `exitReason`，且重启重放后节点不重复不丢失。
7. Given 两条分别声明 `capabilities.subagent: false` 与 `true` 的流程，When 触发子代理步骤、超出共享调用上限或中止运行，Then 未声明能力位返回 `capability-denied`，声明后共享预算预占并在运行中止时联动取消子代理。
8. Given 目录中同时登记了 `agentAccess: "none"`、`"approval"` 与 `"allowed"` 三类流程，When Agent 调用 `workflow_list` / `workflow_run` / `workflow_status` / `workflow_stop`，Then 仅可见后两类、遵守审批与互斥预算边界，且无法通过工具落盘、代答人工门或调高预算。

9. Given 对话里的 Agent 启动了一条要审批的流程，When 作者放行并点卡片上的“查看运行图”（或从底部面板“工作流”列表点击该次运行），Then 中间主画布打开同一次运行的标签页，看到它的活态拓扑图与流程主人给的产物。

Smoke：插件集成测试在真实服务端与子进程上运行场景 1 到 8；场景 9 在 `e2e/writing-draft.e2e.ts`。

## 实现合同

- **公开入口**：`packages/neuro-book/src/plugins/workflow/shared/contracts.ts`（`workflowHostKey`、`workflowRunsContract`、`WORKFLOW_TOOL_IDS`、`FlowError` 及类型与 schema）与 `@notnotype/nb-workflow/protocol`（零 `node:*`/`bun:*` 跨端通用流式、活态图谱 IR 与快照协议）。
- **owner 与依赖方向**：`nbook.workflow`，单向依赖 `@notnotype/nb-workflow`（`.`、`./protocol`、`./bun-sqlite`）、`@notnotype/nb-runtime`、`nbook.models`、`nbook.tasks`、可选 `nbook.agent`（仅用于工具贡献与受控子代理桥接）与宿主能力（`stateRootKey`、`clockKey`、`projectsKey`、`runningWorkKey`），零小说领域依赖。
- **关键内部不变量**：
  1. 首包前持久受理与 `(project, concurrency_key) WHERE outcome IS NULL` 唯一活跃索引由 SQLite 事务守卫；瘦请求回执表 `flow_request_receipts` 独立于 10 条历史运行清扫周期保留，防止旧 `requestId` 重发重复扣费。
  2. 模型调用与受控子代理调用共享同一同步临界区原子核对并递增 `calls` 与 `open_calls`，杜绝并行分支同拍越过额度上限。
  3. 候选快照正文存于独立于引擎 `workflow_values` 清扫周期的内容寻址表 `flow_snapshot_blobs`，内部步骤推进不改变选稿 CAS `revision`，`select` 单事务锁定快照并立即封闭在途分支。
  4. `write` 步骤执行前持久化写入 `unsettled_write_key`，仅在正常收口后清除，确保超时或崩溃后重入必先按同一幂等键对账。
  5. 活态图谱节点 ID 按作用域路径确定性生成并随 `durable` 执行持久化至 `flow_run_graphs`，确保重启与缓存重放零重复节点/边，主图与 `kind: "graph"` 帧严格受 UTF-8 字节预算裁剪。

## 证据

- 批准依据：[提案：`nb-workflow` 重构与敏捷写作管线实现方案](../../proposals/workflow-ui-and-writing-pipeline.md)（开发者 2026-12-26 接受，2026-12-27 全局拉远修订）。
- 实现入口：[`workflow/backend/plugin.ts`](../../../packages/neuro-book/src/plugins/workflow/backend/plugin.ts)、[`workflow/backend/host.ts`](../../../packages/neuro-book/src/plugins/workflow/backend/host.ts)、[`workflow/backend/graph.ts`](../../../packages/neuro-book/src/plugins/workflow/backend/graph.ts)、[`workflow/backend/agent-tools.ts`](../../../packages/neuro-book/src/plugins/workflow/backend/agent-tools.ts)、[`workflow/backend/store.ts`](../../../packages/neuro-book/src/plugins/workflow/backend/store.ts)、[`workflow/backend/steps.ts`](../../../packages/neuro-book/src/plugins/workflow/backend/steps.ts)、[`workflow/backend/stream-hub.ts`](../../../packages/neuro-book/src/plugins/workflow/backend/stream-hub.ts)、[`protocol.ts`](../../../packages/nb-workflow/src/protocol.ts)、[`workflow/web/plugin.ts`](../../../packages/neuro-book/src/plugins/workflow/web/plugin.ts)
- 合同测试：[`workflow/host.test.ts`](../../../packages/neuro-book/src/plugins/workflow/host.test.ts)（输出 1 到 18、验收场景 1 到 8）、[`protocol-and-loop.test.ts`](../../../packages/nb-workflow/test/protocol-and-loop.test.ts)；窗口里的部分（输出 20 到 24）为 [`workflow/web/runs.test.ts`](../../../packages/neuro-book/src/plugins/workflow/web/runs.test.ts)（真实服务端与远程链路）与 [`workflow.dom.test.ts`](../../../packages/neuro-book/src/plugins/workflow/web/components/workflow.dom.test.ts)
- Smoke：[`workflow/host.test.ts`](../../../packages/neuro-book/src/plugins/workflow/host.test.ts)（含真实子进程强杀恢复验收）、[`e2e/writing-draft.e2e.ts`](../../../packages/neuro-book/e2e/writing-draft.e2e.ts)（场景 9）
