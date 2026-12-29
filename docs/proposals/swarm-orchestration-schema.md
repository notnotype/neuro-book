---
schema: nbook.proposal/v1
status: draft
created: 2026-12-29
decided: null
supersedes: []
superseded-by: null
specs: []
adrs: []
---

# 通用可复用分层蜂群编排 Schema、核心控制面与 4400 实时总控契约

> 2026-12-29 按 GPT-6.3 Astra 深审报告（基线 `9db2ace167`）完成全量修订：吸收 M1–M5、五大架构单选裁定、Should-Fix 1–5 与 Day-1 Cut List；核心引擎与 SQLite 账本已在 `packages/dev-panel/src/swarm/` 实装。

## 1. 问题

长周期、多模块并行改造（例如 `w00076` 全站 UI 1:1 还原与体验大修，覆盖 `comparison-board` 15 份交互 HTML 活原型与 4 组 21 张高清图集）暴露出五类结构性风险：

1. **双轨派发与失控跨度**：若同时允许 L0 代发与 L1 嵌套直派，会出现两套并发计数、级联停止不可控和恢复对账失真。
2. **宿主机重算瓶颈与代理席位耦合**：在 8 核 / 15 GiB 宿主机上（2026-12-29 实测单次 `vue-tsc` 约 2.5 GiB，可用内存 3.6–7.4 GiB、Swap 7.5–9.7 GiB、load1m 14.7–20.1），重型构建/类型检查/无头浏览器若不与代理并发硬解耦，极易触发 OOM 与孤儿进程超配。
3. **动态变更与审批可伪造**：缺乏服务端 reducer、版本/摘要绑定与按 `kind` 互斥约束，会导致非法补丁（如非空 RFC、未审计缺件单、过期审批）绕过门禁。
4. **跨界外部在制文件碰撞**：当历史分支已跨插件改动文件（如 `S1-Writing` 触及 `plot`/`canon`/`roleplay` 30 文件 + `CHANGELOG.md`，`t07-batch1` 触及 `agent`/`workbench`）时，缺统一交接切片账本与三档所有权规则，按节点名放行必然导致新旧负责人并发覆写。
5. **高频状态快照污染主工作区与旧看板耦合**：把每秒/每 5 秒刷新的状态写进 `.agents/works/` 产物树会脏化主工作区、触发 `nbdev` 未发布提醒与 `master` 零碎提交，且旧格式 `nb.swarm-board/v1` 绑定单项目无法复用。

## 2. 目标与非目标

### 目标

- 沉淀**通用核心与本机 Profile 解耦**的四份 Draft 2020-12 JSON Schema（[`.agents/schemas/swarm/`](../../.agents/schemas/swarm/swarm-topology.schema.json)），支持任意非 UI / 非 Orca 项目零适配复用（附最小样例 [`.agents/schemas/swarm/examples/minimal-backend/`](../../.agents/schemas/swarm/examples/minimal-backend/topology.json)）：
  1. **四级授权 + L0 Broker 单一派发**：Owner（终审与随时热插）→ L0 Broker（直管跨度 ≤ 7、唯一账本写者、统一发出所有受管派工）→ L1 领域战队（持有切片规划与验收决策权）→ L2 执行切片，辅以独立只读审计团（身份必须与作者不同、有一票退回权）与串行 Merge Train；
  2. **三层单向防死锁 DAG + 三档文件所有权**：统一 `nodes[].dependsOn` 为单一规范阻塞边（`notifications` 仅作非阻断广播），仅接受仓库相对精确路径或 `dir/**`，按 `exclusive` / `append_serialized` / `tier0_only` 分档校验；
  3. **32 席上限 / 256 有成本工作尝试预算 + 双闸动态调频**：基点（合计 10000）+ 最大余数法精确分池（`179 / 51 / 26`），32 与 256 均是红线上限而非开局目标；闸门 A（RAM/Load/Swap 60s 单次 0.5× 非累乘 + 滞回防抖 + 多桶 Token + 5h/7d 保护 + 陈旧归 0）与闸门 B（首日保守 `1 build + 1 browser`、带 `leaseId/epoch/pid/startTicks/heartbeat` 与 60s `suspect` 容量冻结）彻底解耦；
  4. **4 类中途动态改网硬门禁**：`owner_feature`、`owner_core`、`agent_primitive_request`、`agent_scope_rfc` 按 `kind` 互斥建模，所有决策强制绑定 `requestId + baseTopologyRevision + payloadDigest`；
  5. **4400 原生 `/swarm/:workId` 总控面板 + 本机隔离 SQLite 账本**：账本与只读投影落在隔离总装工作区 `.local/agent/works/<W>/swarm/`，绝不写入主工作区或 `t17/artifacts/`；经 `GET /api/swarm/:workId/state`、`POST /api/swarm/:workId/command` 与 `GET /api/swarm/:workId/capture/:captureId` 同源交互。

### 非目标

- **严格执行 Day-1 Cut List**：不实现嵌套尝试回退、不双写旧新 JSON、不做临时 `.gitignore` 过桥、不实现任意复杂 glob 交集、不解析自然语言权限/配额条件、不常驻 19 个活 iframe、不做分布式锁或自动合入 `master`。
- 本提案与阶段 3A 不改动任何 NeuroBook 产品代码，不重启 4400 服务，不拉起任何 UI 实装 worker；4400 HTTP 路由与 Vue 总控页面由阶段 3B 基于 `packages/dev-panel/src/swarm/` 公开导出接棒实现。

## 3. 当前行为与证据

1. **宿主机实测画像（2026-12-29）**：8 核 CPU、15 GiB RAM（可用 3.6–7.4 GiB 波动）、23 GiB Swap（已用 7.5–9.7 GiB）、load1m 14.7–20.1；每个 `vue-tsc` 约占 2.5 GiB（见 [`docs/testing/README.md`](../testing/README.md)），因此 Gate B 首日默认必须为 `1 build + 1 browser`。
2. **`dev-panel` 安全边界实证**：[`packages/dev-panel/src/server/serve.ts`](../../packages/dev-panel/src/server/serve.ts) 4400（面板认证 + CSRF + SameSite Cookie）与 4401（只读产物来源）严格跨端口隔离；[`packages/dev-panel/src/core/artifact-ops.ts`](../../packages/dev-panel/src/core/artifact-ops.ts) 的答复与确认走主工作区 Git 事务。因此高频状态与随时插嘴命令必须走 4400 原生同源端点与隔离 SQLite 收件箱，不再借 4401 产物树或 `data-nbdev-question` 中转。
3. **`w00076` 真实三方对账现场（2026-12-29 05:38 UTC）**：
   - `S4-Workflow`（`notnotype/w76-swarm-s4-workflow` @ `608243db0b`）：已完工交接为 `delivered`（工作树干净、30 文件 100% 落于范围、20 项还原完成、单测 49+34+13 全绿），列为**第一优先独立只读审计候选**，并登记 1 条 `agent_primitive_request`（`Button` 描边次按钮变体）；
   - `S1-Writing`（`notnotype/w76-swarm-s1-writing` @ `6b38ee7b6d`）：已完工交接为 `delivered` 待独立审计，跨 `plot`(16)/`canon`(6)/`roleplay`(8) 的 30 文件已登记逐文件临时独占冻结并从 `S2/S3/S7` 扣除，`CHANGELOG.md` 归 `append_serialized`，另登记 3 条 `agent_primitive_request`（`Tabs` 细节、`16/18px` 只读状态框原语、`12px` 基线行内文字动作原语）；
   - `S0-Board`（`notnotype/w76-swarm-board` @ `371b047398`）：已完工仅作视觉布局参考、不合入不发布；`w22-nbdev-paste-placeholder` 已由 `b60253a18d` 合入 `master` 消项；
   - `S0-Core` 拆分为 `S0-Core-Primitives`（必需公共原语）与 `S0-Bot-Fidelity`（`t07-batch1` 已收 `revise`、`files-blind-review` 选定 `drawer-inline-edit`，先剥离相交的 `agent`/`workbench` 文件），解除对不相关业务队的假阻塞；
   - `S2-Canon` 记录 `w76-t15-batch2-canon`（`8ce0ec7de7`）的 5 个 `nb-ui` 剥离边界与 `calendar-ux-r1` 已 `redo`（当前 `r2a..f` 进行中）；`S5-Sessions` 修正来源 Work 为 `w00074-external-agent-sessions` 并记录 `r11-star` 收敛为 3 版待决（已发 `r12-star v1`）。

## 4. 方案

### 4.1 四份通用 Schema 与核心/Profile 解耦

| Schema 文件 | 契约标识 | 核心修订（吸收 Astra M1–M5 & Should-Fix） |
|---|---|---|
| [`swarm-topology.schema.json`](../../.agents/schemas/swarm/swarm-topology.schema.json) | `swarm.topology/v1` | `profile`（`generic`/`neurobook-local`）、`extensions`（`x-*` 扩展袋）、`topologyRevision`、固定 `dispatchMode: "l0-broker-only"` 与 `stateSingleWriter: true`、三档 `ownershipPolicy` + `frozenOverlapGrants`、单一规范 `dependsOn` + `notifications`、一等 `handoffSlices`、`deliverableKind`（`product`/`tooling`/`gate`） |
| [`swarm-budget-policy.schema.json`](../../.agents/schemas/swarm/swarm-budget-policy.schema.json) | `swarm.budget-policy/v1` | 基点 `poolsBps`（合计 10000）+ `remainderTieBreakOrder`、删除无标签整池转拨与 `quotaProbeCommand` 任意命令执行（改为封闭 `quotaSource` 枚举）、完整滞回参数与 `staleTelemetryMaxAgeSeconds`、Gate B 首日 `defaultPermits: 1` 与 `lease` 契约 |
| [`swarm-change-request.schema.json`](../../.agents/schemas/swarm/swarm-change-request.schema.json) | `swarm.change-request/v1` | `oneOf` 按 `kind` 严格互斥封死跨分支字段；决策绑定 `requestId + baseTopologyRevision + payloadDigest`；`agent_scope_rfc` 禁止 `applied`、强制 `topologyPatch: null`、执行费用 `0`、批准后封存 `approved_promoted` 并单次衍生新 owner 单 |
| [`swarm-state.schema.json`](../../.agents/schemas/swarm/swarm-state.schema.json) | `swarm.state/v1` | `visualEvidence` 可选（支持非 UI 项目）、通用 `executionRef`、`executionStatus` 与 `integrationStatus` 分离、完整 `canonicalDependsOn` 与全量证据索引、`historicalImport` 单笔历史借记、`auditBudget` 独立列账、绑定完整 SHA/版本的 `mergeQueue` 候选票、含完整 `ownerDecisionCard` 的待决审批卡 |

版本演进约定：不宣称严格 `additionalProperties: false` 自动前向兼容；项目私有扩展统一放 `extensions`（仅允许 `x-*` 键），新增核心字段须先升级读取端校验器再启用，破坏性变更升 `v2`。

### 4.2 核心引擎与 SQLite 账本（`packages/dev-panel/src/swarm/`）

核心控制面已全部在 `packages/dev-panel/src/swarm/` 落地（独立于 `src/core/`，保持 `tsconfig.core.json` Node 兼容边界）：

- [`types.ts`](../../packages/dev-panel/src/swarm/types.ts)：与 4 份 Schema 1:1 对齐的严格 TS 类型。
- [`paths.ts`](../../packages/dev-panel/src/swarm/paths.ts)：三档文件所有权路径解析（仅接受精确路径或 `dir/**`）、按路径段精确判包含/交集、以及 `checkDiffAgainstOwnership` 完整树差异核验。
- [`validator.ts`](../../packages/dev-panel/src/swarm/validator.ts)：唯一准入纯函数 `validateSwarmBundle`（ID 唯一性、组织跨度、模型角色、基点三池守恒、阶梯单调、DFS 精确首条环路、层级单调、终验屏障全覆盖、三档路径防撞、`handoffSlices` 一致性、真相源物理存在性与状态快照守恒校验）及 `validateChangeRequestInvariants`。
- [`change-reducer.ts`](../../packages/dev-panel/src/swarm/change-reducer.ts)：纯状态机 `submitChangeRequest` / `validateChangeRequest` / `decideChangeRequest` / `applyChangeRequest` / `promoteApprovedRfc` 与 `invalidateStaleMergeTickets`。
- [`dual-gate.ts`](../../packages/dev-panel/src/swarm/dual-gate.ts)：基点+最大余数分池 `allocateBudgetPools`、尝试账务归约 `computeLedgerSummary`、闸门 A `evaluateGateA`（滞回防抖、Swap 单次 0.5× 非累乘、多桶隔离、5h `<15%` 30m 边界、陈旧归 0、动态模式到期自动回退）与闸门 B `GateBLeaseManager`（`acquire`/`heartbeat`/`release`/`sweepSuspects`/`reclaimConfirmedDeadSuspect`）。
- [`store.ts`](../../packages/dev-panel/src/swarm/store.ts)：基于 `bun:sqlite`（WAL + FULL）的本机账本与命令收件箱 `SwarmStore`，通过 `resolveIsolatedSwarmPaths` 硬拒绝写入主工作区；提供幂等 `initOrResumeRun`、`reserveAttempt`/`commitAttempt`/`releaseAttempt`、`enqueueCommand`（`(runId, commandId)` 幂等与 `409` 冲突/过期拦截）、`consumePendingCommands`（`pause` 绝对优先且拦截晚到/旧 `resume`）、变更事务落库、以及同目录 `tmp + fsync + rename` 原子投影 `projectStateSnapshot`。
- [`telemetry.ts`](../../packages/dev-panel/src/swarm/telemetry.ts) 与 [`swarm-commands.ts`](../../packages/dev-panel/src/cli/swarm-commands.ts)：只读 `/proc/meminfo` + `/proc/loadavg` + 固定命令 `orca account list --json` 采样，接入 `nbdev swarm validate`、`nbdev swarm init`、`nbdev swarm status`。

### 4.3 五大架构裁定落地摘要

1. **裁定 1（L0 Broker 统一代发）**：唯一活动 Run 下的全部受管 `worker-start` 由 L0 Broker 发出；L1 负责切片规划与验收决策；C-Audit 由 L0 独立指派且身份必须与作者不同；首波最多同时发出 4 个启动请求。
2. **裁定 2（4400 原生 `/swarm/:workId` 与只读投影）**：阶段 3B 在 `dev-panel` 4400 新增通用路由 `/swarm/:workId`（保留旧 `t17/live-board` 路由别名），挂载 `GET /api/swarm/:workId/state`（读隔离区 `.local/agent/works/<W>/swarm/state.json`，5 秒完成一轮再约下一轮，隐藏标签暂停，按 `runId + stateRevision` 拒绝乱序）与 `GET /api/swarm/:workId/capture/:captureId`（按登记 ID 返回受限 WebP，禁止 URL 传任意路径）；原型与定案图继续经 4401 展示，按选中节点单活加载。
3. **裁定 3（三档所有权按实际文件唯一写者）**：`exclusive` 节点独占；`append_serialized`（如 `CHANGELOG.md`、全局 locales）由集成官按条目 ID / 键串行合并；`tier0_only`（`nb-ui`、`nb-agent-ui`、`src/ui`、`manifest.ts`）仅 Tier 0 负责人可改；历史越界文件登记 `frozenOverlapGrants` 临时冻结扣除。
4. **裁定 4（`owner_core` 串行优先队列与候选票失效）**：Merge Train 在专用隔离工作区 `w76-swarm-integration` 执行；候选票绑定 `integrationBaseSha + sourceHeadSha + candidateSha + coreVersion + topologyRevision`，任何 `owner_core` 或总装快进推进后旧票自动标 `stale` 重建；`backwardCompatible: false` 必须带非空迁移计划并先发安全点暂停意图，严禁在脏树强制 rebase/stash/reset。
5. **裁定 5（4400 同源命令收件箱）**：阶段 3B 复用 4400 登录 Cookie + Origin + CSRF 保护新增 `POST /api/swarm/:workId/command`，直接调用 `SwarmStore.enqueueCommand` 持久化到隔离 SQLite 并立刻回 `202`（冲突/过期回 `409`）；L0 消费前必先执行 `consumePendingCommands` 确保 `pause` 永远排在新派发与快进之前；原生 `nbdev` 题表留作正式设计评审，不再用于高频指挥。

### 4.4 `w00076` 对账待命包与首日启动顺序

- 实例文件：[`.agents/works/w00076-ui-fidelity-and-ux-overhaul/swarm/topology.json`](../../.agents/works/w00076-ui-fidelity-and-ux-overhaul/swarm/topology.json)、[`budget-policy.json`](../../.agents/works/w00076-ui-fidelity-and-ux-overhaul/swarm/budget-policy.json)、[`state.json`](../../.agents/works/w00076-ui-fidelity-and-ux-overhaul/swarm/state.json)。
- **12 个节点 + 6 个 L1 战队 + 1 个独立审计团 `C-Audit`**：三池精确闭合 `179 / 51 / 26 = 256`；历史已消费 14 席次以 `historicalImport` 来源快照单笔列账；审计 14 席次独立列账；完整索引 15 份 HTML 原型 + 21 张定案图（零漏图）。
- **首日最短推进路径**：
  1. 优先对 `S4-Workflow`（`608243db0b`，干净 30 文件，100% 落于范围）执行第一张独立只读审计；
  2. 对 `S1-Writing`（`6b38ee7b6d`）执行独立审计并裁定 30 个跨插件冻结文件拆归方案，同时由审计验重 4 条 `agent_primitive_request` 并汇入 `S0-Core-Primitives`；
  3. 推进 `S0-Core-Primitives`（收编 `w76-t15-batch2-canon` 剥离的 5 个 `nb-ui` 文件），解锁全部无冲突 Tier 1 业务战队；
  4. `S0-Bot-Fidelity`、`S2-Canon`（历法 `r2a..f`）、`S5-Sessions`（`w00074/t03 r12-star`）与 `S8-Shell`（`t16` 顶栏）保留显式待决与冻结原因，决断后按序解锁。

## 5. 影响

- **新增控制面模块**：`packages/dev-panel/src/swarm/*` 与 `packages/dev-panel/src/cli/swarm-commands.ts`；未改动 `src/index.ts` 与 `src/core/`，Node 兼容与 `no-parse5-preload` 合同保持零破坏。
- **主工作区安全**：`resolveIsolatedSwarmPaths` 在运行期硬阻断向主工作区写入 SQLite 或 `state.json`，确保主工作区未提交改动与 `master` 提交历史 100% 干净。
- **跨项目复用**：最小非 UI / 非 Orca 样例位于 `.agents/schemas/swarm/examples/minimal-backend/`，已纳入自动化校验测试。

## 6. 对 Spec 的预期改动

- 阶段 3B 接入 4400 原生 `/swarm/:workId` 与三个同源端点后，同步补充 [`packages/dev-panel/docs/panel.md`](../../packages/dev-panel/docs/panel.md) 与 [`packages/dev-panel/docs/cli.md`](../../packages/dev-panel/docs/cli.md) 的 `nbdev swarm` 命令行合同。

## 7. 待定项

无（GPT-6.3 Astra 深审提出的 5 项高风险争议与 M1–M5 均已按单选裁定吸收定稿；阶段 3B 承接 4400 HTTP 路由与可视化总控页实现）。

## 8. 决策记录

- 2026-12-29 · 开发者：拍板通用版「四级分层授权 + 32 席 / 256 预算双闸动态调频 + 三层单向防死锁 DAG + 4 种动态拓扑变更协议」方向，并授权在吸收 GPT-6.3 Astra 顾问深审建议后直接进入实施（阶段 3A 核心引擎与账本 → 阶段 3B 4400 总控面板 → 待命就绪待一句开工）。
