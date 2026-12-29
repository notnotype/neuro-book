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

# 通用可复用分层蜂群编排 Schema、运行时契约与实时视觉总控面板

## 1. 问题

随着长周期、多模块并行改造任务（例如 `w00076` 全站 UI 1:1 还原与体验大修，覆盖 `comparison-board` 15 份交互 HTML 活原型与 4 组 21 张高清图集）规模扩大，早期平铺式多 Agent 编排暴露出五类结构性瓶颈：

1. **协调跨度过宽与职责失焦**：总主管直接管理 9–15 个甚至 32 个平铺执行节点，既做编排又跟进细节，极易成为通信瓶颈与单点过载。
2. **宿主机硬件瓶颈与 API 席位耦合**：在 8 核 / 15 GiB 内存宿主机上（2026-12-29 实测可用内存 3.6 GiB、Swap 已用 7.5 GiB、1 分钟负载 14.7–18.0），真正打爆内存与 CPU 的不是轻量 Agent 会话，而是并发跑 `vue-tsc`、`bun run build` 与无头 Chrome 截图。将代理席位与重算资源绑死会导致要么过度保守、要么瞬间 OOM 抖动。
3. **中途改需求易致死锁或预算失控**：主人中途临时加功能或改底层，或者 Agent 发现缺公共组件、自发提出计划外重构时，缺乏标准化的检环、路径防撞与审批硬闸，容易演变成循环等待（Tier 1 反向卡死 Tier 0）或私自烧干调用预算。
4. **多会话并跑与接管容易重复开槽**：当不同聊天窗口或前置批次已经拉起部分业务分支（如 `w76-swarm-s1-writing`、`w76-swarm-s4-workflow`、`w76-t07-batch1` 等）并交接给单一总编排时，缺少「外部移交在跑且禁止重复派发」的一等契约，重启或接管极易撞工作区。
5. **编排配置与看板数据耦合单项目**：早期看板快照（`nb.swarm-board/v1`）针对单次任务硬编码，无法原样复用到 `cosmos`、`neurobook-style-lab` 或其他仓库，且缺少 JSON Schema 校验保证机器可读与演进安全。

## 2. 目标与非目标

### 目标

- 沉淀一套**项目无关、跨仓库可复用**的 JSON Schema（Draft 2020-12）套件，完整表达：
  1. **四级分层组织授权**：Owner（终审与随时热插）→ L0 总主管（直管跨度上限 ≤ 7，不写业务代码）→ L1 领域战队（4–6 个物理正交战队，持有子预算与路径白名单）→ L2 执行小组（3–9 席弹性），配合横向只读质量审计团（有一票退回权）与单通道串行 Merge Train；
  2. **三层单向防死锁 DAG**：Tier 0（公共底座独占层）→ Tier 1（物理正交业务层，静态零路径重叠）→ Tier 2（壳层合龙与总验层），强制 `tier(from) <= tier(to)` 且全局严格无环；
  3. **32 席 / 256 预算三池 + 双闸动态调频**：闸门 A（总并发席位 `min(hardCap, ramTier, loadTier, tokenTier)`）与闸门 B（`buildTypecheckPermits`、`browserPreviewPermits` 重算通行证信号量池）彻底解耦，并联动 `~/.agents/MODELS.md` 动态配额与 5 小时窗口保护；
  4. **4 种中途动态改网协议**：`owner_feature`、`owner_core`、`agent_primitive_request`、`agent_scope_rfc` 统一状态机、检环报告与硬闸边界；
  5. **通用实时运行状态快照协议**：任何项目按 `swarm-state.schema.json` 写出 `state.json`，均可零改代码驱动同一套实时视觉总控面板。
- 明确 Orca 真实 CLI、Merge Train 隔离总装与 `nbdev` 4400 实时看板的工程落地机制（拒绝纸上谈兵）。
- 为 `w00076` 产出可直接供 GPT-6.3 Astra 顾问深审、修订后即可一键开工的实体编排待命草案，无缝接管 `w00076/t17-swarm-command-center/artifacts/live-board/` 与 `integration/w76-swarm-overhaul`。

### 非目标

- **本草案阶段不编写业务产品代码、不修改 `packages/dev-panel` 源码、不合入 `master`、不推送远端、不启动任何大修实装 worker**。
- 不替代产品运行时的 `packages/nb-workflow`（用户写作工作流）或 `packages/nb-harness`（产品内 Agent 内核）；本 Schema 属于开发期多 Agent 工程编排治理资产。

## 3. 当前行为与证据

以下结论均来自当前仓库与宿主机实测核查：

1. **宿主机资源实测（2026-12-29）**：8 核 CPU、15 GiB 物理内存（可用 3.6 GiB）、23 GiB Swap（已用 7.5 GiB）、1m/5m/15m LoadAvg 为 `14.70 / 29.47 / 29.48`。在高负载期必须严格将重算进程（`vue-tsc`、构建、无头 Chrome）限制在低并发信号量内，同时允许轻量 IO 型 Agent 会话按水位弹性伸缩。
2. **`nbdev` 双端口伺服架构实证**：核查 [`packages/dev-panel/src/server/serve.ts`](../../packages/dev-panel/src/server/serve.ts) 与 [`packages/dev-panel/src/core/paths.ts`](../../packages/dev-panel/src/core/paths.ts) 确认：
   - 面板服务 4400 负责认证、`/api/*`、`/ws` 推送与前端壳层；产物服务 4401（`/a/<随机前缀>/<checkoutKey>/...`）只读伺服对应 checkout 下 `.agents/works/` 目录内的普通文件（由 `guardedFile` 校验，拦截 `.git`、`node_modules`、`.env*`、`.local` 及路径穿越，**但不以 `.gitignore` 阻断读取**）。
   - 4401 端口每次请求均直接从磁盘读取 `Bun.file(file)`，响应头带 `Cache-Control: no-store` 与 `Access-Control-Allow-Origin: *`，且 `artifactCsp` 允许 `sandbox allow-scripts allow-same-origin allow-forms allow-popups` 以及 `connect-src 'self' http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*`。
   - 4401 端口对 HTML 自动注入 `answer-bridge.js`，暴露 `window.nbdev` SDK（`draft`、`embed`、`embedLab`、`stage.openFullscreen` 与页内结构化标注，见 [`packages/dev-panel/src/web/bridge/protocol.ts`](../../packages/dev-panel/src/web/bridge/protocol.ts)）。
   - **关键限制**：`nbdev` 现有 `data-nbdev-question` 在单次作答后页面内变为只读 `answered`（改答需走右侧栏），且提交答复会触发主工作区 `master` 的 Git 提交（`nbdev` 写事务只提交本次路径，但高频「随时插嘴」会持续在 `master` 产生零碎提交）。
3. **主工作区与 `w00076` 真实接管现场**：
   - 主工作区 `/home/notnotype/CodeRepository/neuro-book` 存在 66 项未提交改动（含未跟踪的 `swarm-orchestration-plan.md` 与 `w00066` 评审图片清理），绝对不可被编排进程误触或混入提交。
   - 主工作区已新建唯一权威看板载体 `w00076/t17-swarm-command-center/artifacts/live-board/state.json`（旧格式 `schema: "nb.swarm-board/v1"`）以及隔离总装分支 `integration/w76-swarm-overhaul`（对应专用 worktree `w76-swarm-integration`，HEAD `36c824ee55`）。
   - 已有外部移交在跑分支：`notnotype/w76-swarm-board`、`notnotype/w22-nbdev-paste-placeholder`、`notnotype/w76-t07-batch1`、`notnotype/w76-t07-files-r2a`、`notnotype/w76-swarm-s1-writing`、`notnotype/w76-swarm-s4-workflow`、`notnotype/w76-t15-batch2-canon`、`notnotype/w76-cal-ux-r1a/b/c`、`notnotype/w74-t03-star`（思考控件 R11）。
   - [`comparison-board/index.html`](../../.agents/works/w00066-workbench-redesign/tasks/t21-design-fidelity-audit/artifacts/comparison-board/index.html) 包含精确的 15 份交互 HTML 活原型与 4 组共 21 张 `.webp` 定案图。
4. **Orca 编排 CLI 真实能力**：通过 `orca orchestration --help` 与 `worker-start --help` 确认，Orca 原生提供 `run-create`、`task-create`、`worker-start`（支持 `--worktree new-child|new-top-level|current`、`--deps`、`--parent`、`--agent`、`--model`、`--effort`）、`worker-stop`、`send`、`reply`、`ask`、`gate-create` / `gate-resolve`，以及 worker 嵌套深度限制（`Nesting is capped; your helpers may not be able to start helpers of their own`）。

## 4. 方案

### 4.1 Schema 套件拆解、落盘位置取舍与演进规则

#### 为什么拆成 4 份独立 Schema

按**变更频率与职责边界**垂直切分，避免单一大 JSON 每次心跳刷新都重写静态契约：

| Schema 文件 | 契约标识 | 变更频率 | 核心职责 |
|---|---|---|---|
| [`.agents/schemas/swarm/swarm-topology.schema.json`](../../.agents/schemas/swarm/swarm-topology.schema.json) | `swarm.topology/v1` | 低（仅开盘或热插补丁时改） | 四级组织、L1 路径白名单、三层 DAG、外部移交 `handoff`、Merge Train 与 Gate 1/2 合同 |
| [`.agents/schemas/swarm/swarm-budget-policy.schema.json`](../../.agents/schemas/swarm/swarm-budget-policy.schema.json) | `swarm.budget-policy/v1` | 低（按宿主机/配额策略调整） | 32 席 / 256 预算三池、闸门 A 动态席位阶梯、闸门 B 重算信号量、MODELS.md 路由与 5h 保护 |
| [`.agents/schemas/swarm/swarm-change-request.schema.json`](../../.agents/schemas/swarm/swarm-change-request.schema.json) | `swarm.change-request/v1` | 中（每次动态改网 1 份不可变审计件） | 4 类动态改网请求（`owner_feature`/`owner_core`/`agent_primitive_request`/`agent_scope_rfc`）、检环报告与 `topologyPatch` |
| [`.agents/schemas/swarm/swarm-state.schema.json`](../../.agents/schemas/swarm/swarm-state.schema.json) | `swarm.state/v1` | 高（每 5–15 秒或节点状态跃迁原子替换） | 驾驶舱实时遥测、节点运行态与并排视觉对比证据、RFC 候选池、主人插嘴队列；驱动通用总控看板 |

#### 落盘位置备选方案与取舍

| 候选位置 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| **方案 A（推荐）：`.agents/schemas/swarm/`** | 与 `.agents/skills/`、`.agents/works/` 同属仓库无关的开发 Agent 治理层；`neuro-book`、`cosmos`、`neurobook-style-lab` 乃至无 `dev-panel` 的独立仓库均可原样复用；不污染产品依赖图与 `docs/` 根规则 | 需在 `.gitignore` 新增 `!/.agents/schemas/` 两行白名单 | **采纳** |
| 方案 B：`packages/dev-panel/schemas/swarm/` | 与 `nbdev` 同包，面板消费路径短 | 将跨仓库通用编排契约绑死在 NeuroBook 专有开发面板包内，外部项目难以直接引用 | 放弃（`dev-panel` 改为消费 `.agents/schemas/swarm/`） |
| 方案 C：`docs/schemas/swarm/` | 无需改 `.gitignore` | `docs/` 在本仓专供人类规范/提案/ADR，混入机读开发治理 Schema 破坏文档职责边界 | 放弃 |

#### 版本演进与静态校验器 CLI 规划

- **版本演进**：`schemaVersion` 采用 `<domain>/v<major>` 不可变主版本。向后兼容的字段新增（可选字段、新增枚举仅在消费端可降级处）保持 `v1`；破坏性字段删除或语义反转升 `v2` 并列保留旧 Schema 文件。
- **校验器与检环器 CLI（实施期落盘为 `scripts/swarm/validate.ts` 或独立包命令）**：
  1. JSON Schema Draft 2020-12 语法与实例校验（支持离线 `$ref` 注册表）；
  2. DAG 拓扑排序检环（合并 `nodes[].dependsOn` 与 `edges[kind="depends"]`）及 `tier(from) <= tier(to)` 单调性断言；
  3. 路径防撞检测：解析所有 Tier 1 节点的 `ownedPaths` 目录前缀与 glob 交集，输出精确冲突三元组；同时验证每个节点的 `ownedPaths` 为其 `parentTeamId.ownedPaths` 的子集；
  4. 预算闭合检查：验证 `mainlineRatio + reworkRatio + dynamicReserveRatio == 1.0`、各 L1 `allocatedCalls` 总和不超出 `mainline` 池、且单战队 `softCapCalls <= totalCallBudget * perTeamSoftCapRatio`；
  5. 真相源路径存在性检查：校验所有 `readOnlyRefs[].path` 在仓库中物理存在。

### 4.2 四级分层组织与三层单向防死锁 DAG

```mermaid
flowchart TD
  Owner["Owner（终审与随时热插）"] --> L0["L0 Chief（直管跨度 <= 7，单写者，不写产品代码）"]
  L0 --> T0["T0-foundation（Tier 0：公共原语 & 唯一总控看板）"]
  L0 --> T1["T1-writing-world（Tier 1：写作/设定/剧情）"]
  L0 --> T2["T2-agent-workflow（Tier 1：工作流/会话/设置）"]
  L0 --> T3["T3-discovery-tools（Tier 1：查找/扫榜/导出）"]
  L0 --> T4["T4-experience-tracks（Tier 1：RP/行内AI/开书）"]
  L0 --> T5["T5-shell-integration（Tier 2：壳层合龙 & Gate 2 总验）"]
  L0 -.-> Audit["C-Audit（横向独立只读政委，一票退回权）"]

  T0 --> T1
  T0 --> T2
  T0 --> T3
  T0 --> T4
  T1 --> T5
  T2 --> T5
  T3 --> T5
  T4 --> T5
  T5 --> MT["Merge Train（integration/w76-swarm-overhaul 串行总装）"]
  MT -->|"仅主人终审后"| Master["master（零无人值守直写）"]
```

- **单向防死锁铁律**：依赖边严格满足 `tier(from) <= tier(to)`；Tier 1 业务战队禁止修改 `packages/nb-ui/**` 与 `packages/neuro-book/src/plugins/workbench/**`；缺公共原语时局部用 CSS token fallback 先行推进，异步发 `agent_primitive_request` 交由 Tier 0 补件并单向向下游广播同步，**彻底消除跨层互等环路**。
- **外部移交防重派契约（`handoff.doNotRespawn`）**：任何外部已启动的分支在 `topology.json` 与 `state.json` 中显式标记 `status: "external_running"` 与 `handoff.doNotRespawn: true`。调度循环只读取其最新提交/心跳与验收产物，待其通过 `C-Audit` 与 Gate 1 后并入 Merge Train，严禁再次 `worker-start`。

### 4.3 32 席 / 256 预算三池与双闸动态调频

1. **三池预算切分（默认 256 席次）**：
   - `mainline`（70% = 179）：分配给 6 个 L1 战队与 `C-Audit` 主线交付；
   - `rework`（20% = 51）：专供政委退回后的 Reflection R2/R3 与 Merge Train 冲突返工；
   - `dynamicReserve`（10% = 26）：专供主人中途 `owner_feature` / `owner_core` 热插拨款，L0 不得挪用于常规超支。
2. **闸门 A（总并发席位动态计算）**：
   - `effectiveSlots = min(hardCap, ramTier, loadTier, tokenTier)`，每 15 秒采样一次 `/proc/meminfo`、`/proc/loadavg`、Swap 净增速与 `orca account list --json`。
   - **滞回防抖（Hysteresis）**：水位下降立即收缩 `effectiveSlots`（停止新派发，不强杀已跑会话）；水位恢复须连续稳定 60 秒才按每次最多 +4 席阶梯扩容。Swap 1 分钟增速超过 `256 MiB/min` 时乘以 `0.5` 惩罚系数，Swap 使用率超 `80%` 时冻结新派发。
3. **闸门 B（重算通行证信号量池，与 32 席彻底解耦）**：
   - `buildTypecheckPermits`（常态 2 席，可用内存 `< 3.0 GiB` 缩为 1 席）：覆盖 `vue-tsc`、`typecheck:web`、`build`、`check:dist`、`vitest`/`bun test`；
   - `browserPreviewPermits`（常态 3 席，可用内存 `< 3.0 GiB` 缩为 1 席）：覆盖 `dev:lab-embed`、`nbdev shot`、`playwright`；
   - 可用内存跌破 `2.0 GiB` 时两类重算通行证强互斥，全局同一时刻只放行 1 个重算进程，确保 32 席并发期间绝不触发 OOM。
4. **MODELS.md 路由联动与 5h 窗口保护**：
   - 实时读取 `~/.agents/MODELS.md` 的「当前生效的动态策略」（当前为 Antigravity 7d 优先消耗期，交叉审查与设计发散放开 6–9 席并启用 `gemini-4-carbon`；UI 1:1 复原主攻位用 `claude-opus-5-6`）。
   - **5h 保护铁律**：任一主力渠道 5h 剩余 `< 15%` 且距重置 `> 30` 分钟 → 在安全点休眠保护（保 1h 提示词缓存不因撞限作废）；若距重置 `<= 30` 分钟 → 冲刺放行吃满余量；在跑会话绝不中途切模。

### 4.4 四种中途动态改网协议

| 变更类型 | 发起方 | 审批要求 | 资金来源 | 校验与执行流 |
|---|---|---|---|---|
| `owner_feature` | 主人 | 免审批 | `dynamicReserve`（10% 预留池） | L0 定级划界 → 检环 + 路径防撞 → 热插 `dyn-<slug>` 节点并分配槽位 |
| `owner_core` | 主人 | 免审批 | `dynamicReserve` | 落 Tier 0 增量版本节点 → 向后兼容检查 → Merge Train `urgent` 优先入站 → 广播在跑队同步基准 |
| `agent_primitive_request` | L1/L2/Audit | `C-Audit` 验重 + L0 批准 | `mainline` / `rework` | 零阻塞回环：业务队先提交 `localFallbackStrategy` 局部兜底先行 → 审计验重合并多队共性需求 → L0 热插 Tier 0 `dyn-` 补件 |
| `agent_scope_rfc` | 任意 Agent | **必须主人拍板** | `none`（严禁烧预算） | **硬闸拦截**：`topologyPatch` 强制 `null`，不准建节点不准派 worker → 打包 `ownerDecisionCard` 进看板候选池，等主人同意后才升格生成新 `owner_feature` / `owner_core` |

### 4.5 Orca 真实运行时落地机制（核心防坑设计）

1. **L0 → L1 → L2 在 Orca CLI 中的真实调度拓扑**：
   - Orca `worker-start` 的 `Nesting is capped` 明确提示二级 helper 可能无法再拉起三级 helper（见 `SUB-DISPATCH` 契约）。因此落地采用**「逻辑四级授权，物理两层派发（Broker 模式）」**：
     - **L0 Chief** 持有当前 Orca Run，直接通过 `orca orchestration worker-start --worktree new-child --base-branch integration/w76-swarm-overhaul` 启动各 **L1 总监** 与 **C-Audit 审计员**；
     - 当 L1 总监需要拉起 2–6 席 L2 执行子代理（如 3 席补盲设计或实装+截图自检）时，L1 先通过 `orca orchestration worker-start` 尝试本级子派发（1 层嵌套，Orca 原生支持且回执直达 L1 `check`）；若触及嵌套上限或需跨 worktree 调度，L1 向 L0 发结构化 `spawn_request` 邮件，由 L0 按闸门 A/B 审批后代发并在 `--parent` 标明归属 L1。这样既保持 L0 跨度 ≤ 7 的信息聚合优势，又绕过 Orca 嵌套深度限制。
   - **空闲自动休眠**：全部 worker 跑在 Orca 原生托管会话中，等待依赖或闸门 B 通行证时自然进入事件驱动休眠，零轮询空耗 token。
2. **`state.json` 单写者模型与并发防覆盖**：
   - 严禁任何 L1/L2/Audit worker 直接编辑 `state.json`！
   - **唯一合法写者是 L0 Chief**（或 L0 托管的轻量单进程状态归约器）：所有 worker 通过 Orca `task-update --note` / `send` 上报结构化 JSON 载荷（或各自只写专属节点目录 `reports/<nodeId>.json`），L0 汇总后递增 `stateRevision`，先写同目录临时文件 `state.json.tmp.<pid>` 再执行 POSIX `rename()` 原子替换，从根源消灭多进程覆写与半截 JSON 读脏。
3. **Merge Train 隔离总装与主工作区零触碰保障**：
   - 全部合入操作仅在专用隔离 worktree `w76-swarm-integration`（分支 `integration/w76-swarm-overhaul`）内串行执行，严禁在主工作区 `/home/notnotype/CodeRepository/neuro-book` 运行任何 `git checkout` / `git merge` / `git rebase` / `git add`，确保主工作区 66 项未提交改动 100% 零触碰。
   - **串行合入流**：节点过 `C-Audit` `pass` → 申请闸门 B `buildTypecheckPermits` 跑单包 `typecheck:web` + `ownedPaths` diff 白名单核验（Gate 1）→ 排入 `mergeQueue`（`owner_core` 享有 `urgent` 优先权）→ 在 `w76-swarm-integration` 执行 `rebase-onto-integration` 并快进合入 → 刷新 `headSha` 与 `state.json`。
   - **冲突退回机制**：若 `rebase` 发生冲突，Merge Train 立即 `git rebase --abort` 保持总装分支 100% 干净，将冲突文件清单退回对应 L1 总监在自己 worktree 内解冲突并重跑 Gate 1。
   - **终审合入**：Wave C 的 `S9-Sweep` 通过唯一一次 Gate 2 全量验证后，`lifecyclePhase` 转为 `awaiting_owner_merge`；**仅在主人明确点头后**才执行合并入 `master`（且由主人决定是否推送）。

### 4.6 `nbdev` 4400 全局唯一实时视觉总控看板与 `nb.swarm-board/v1` 兼容升级

全局只保留一块权威总控看板，统一落位并覆盖升级在：
`w00076/t17-swarm-command-center/artifacts/live-board/`（对应地址 `http://127.0.0.1:4400/artifact/w00076-ui-fidelity-and-ux-overhaul/t17-swarm-command-center/live-board`）。

#### 技术方案分两阶段演进（最小侵入优先）

- **Phase 1（零修改 `packages/dev-panel` 后端，立即可用）**：
  - **实时刷新机制**：利用实证的 `nbdev` 4401 端口 `Bun.file()` 实时读盘 + `Cache-Control: no-store` 特性，看板 `index.html` 通过 `setInterval`（每 5 秒，支持暂停/手动刷新与 `stateRevision` 变更检测）请求 `./state.json?t=<ts>`。
  - **真机直嵌与并排对比墙**：每节点卡片左侧通过 `window.nbdev.embed` 嵌入 `comparison-board` 原定案 HTML 或展示 2× 定案图，右侧展示最新 2× 实装截图并带 `data-nbdev-compare` 同屏放大，若节点有 `labEmbed` 则一键挂载 `[data-nbdev-lab]` 真机交互预览。
  - **主人「随时插嘴」通道**：页面内为每个节点卡片和全局驾驶舱挂接 `data-nbdev-question` 与原生页内标注（原生支持 `Ctrl+V` 贴图，待 `w22-nbdev-paste-placeholder` 合入后自动带 `[图 1][图 2]` 占位符）；L0 通过 `nbdev answers w00076 t17 live-board --wait --since <cursor>` 监听答复，将主人留言解析为 `ownerCommands` 写入 `state.json` 并精准路由给目标 L1，随后执行 `nbdev answers ack`。
  - **跨项目零依赖降级**：看板 HTML 顶部检测 `window.nbdev` 是否存在；在 `cosmos` 或 `neurobook-style-lab` 等无 `nbdev` 的仓库，可用任意本地静态服务打开同份 HTML 并传 `?state=./state.json`，自动隐藏 `embedLab` 并将插嘴框降级为复制 CLI 指令片段。
- **Phase 2（按需最小扩展 `packages/dev-panel` 后端，解决高频写脏与多次插嘴摩擦）**：
  - 在 [`packages/dev-panel/src/server/serve.ts`](../../packages/dev-panel/src/server/serve.ts) 增加仅两个轻量端点：
    1. `GET /api/swarm/:workId/state`：直接读取主工作区 `.local/agent/works/<W>/swarm/state.json`（运行态高频刷新彻底离开 Git 跟踪目录，主工作区 `git status` 永远干净），并通过现有 `/ws` 推送 `part: "swarm"` 实现毫秒级无轮询刷新；
    2. `POST /api/swarm/:workId/command`（复用面板现有登录 Cookie + SameSite + CSRF 校验）：将主人「随时插嘴」追加写入 `.local/agent/works/<W>/swarm/owner-commands.ndjson`，不触发 `master` Git 提交、支持对同一节点无限次随时插嘴！

#### 与存量 `nb.swarm-board/v1` 的兼容升级映射

主工作区已存在初始快照 `t17-swarm-command-center/artifacts/live-board/state.json`（`schema: "nb.swarm-board/v1"`）。新版看板内置轻量适配函数 `normalizeSwarmState(raw)`，同时识别 `nb.swarm-board/v1` 与 `swarm.state/v1`，并由 L0 在首次接管刷新时原地升级写入 `swarm.state/v1`：

| 旧字段（`nb.swarm-board/v1`） | 新字段（`swarm.state/v1`） | 迁移说明 |
|---|---|---|
| `schema: "nb.swarm-board/v1"` | `schemaVersion: "swarm.state/v1"` | 升版并补齐 `stateRevision`、`lifecyclePhase` |
| `budget.{activeNow, usedTotal, limitTotal}` | `cockpit.agents.active` + `cockpit.budget.{spentCalls, totalCalls, pools}` | 总预算从 128 扩至 256 并拆为三池（179/51/26），保留已消耗 `spentCalls: 14` |
| `host.{memAvailableGiB, load1m, throttleState}` | `cockpit.hostTelemetry` + `cockpit.permits` + `cockpit.quotas` | 补齐 Swap 增速、限流闸门归因、Gate B 通行证与四渠道额度 |
| `commissar.{status, headline, alerts}` | `cockpit.auditSummary` + 节点级 `visualEvidence.auditVerdict` | 全局红黄绿汇总 + 每节点政委评语 |
| `squads[]`（`working`/`queued`/`blocked`） | `teams[]` + `nodes[]`（含 `external_running`/`standby` 与 `handoff`） | 合并 `S0-BotCore` → `S0-Core`，`S0-NbdevPaste` 收编进 `S0-Board`，显式登记 `doNotRespawn: true` |

### 4.7 `w00076` 实体编排映射全景（已接管最新现场）

对应实体草案已落盘于：
- 拓扑：[`.agents/works/w00076-ui-fidelity-and-ux-overhaul/swarm/topology.json`](../../.agents/works/w00076-ui-fidelity-and-ux-overhaul/swarm/topology.json)
- 预算与双闸：[`.agents/works/w00076-ui-fidelity-and-ux-overhaul/swarm/budget-policy.json`](../../.agents/works/w00076-ui-fidelity-and-ux-overhaul/swarm/budget-policy.json)
- 初始运行态快照：[`.agents/works/w00076-ui-fidelity-and-ux-overhaul/swarm/state.json`](../../.agents/works/w00076-ui-fidelity-and-ux-overhaul/swarm/state.json)

| L1 战队 | Tier | 主线预算 / 软上限 | 下辖节点 | 当前态（是否外部移交） | 绑定 `comparison-board` 真相源（全覆盖 19 项） | 独占写路径白名单（Tier 1 零重叠） |
|---|---|---|---|---|---|---|
| `T0-foundation` | 0 | 28 / 40 | `S0-Board`、`S0-Core` | **均 `external_running`（勿重派）**；收编 `w76-swarm-board`、`w22-nbdev-paste-placeholder`、`w76-t07-batch1`、`t07-files` | `ui-kit-plot`、`bot-delegates`、`scenes-agent` | `packages/nb-ui/**`, `packages/nb-agent-ui/**`, `packages/neuro-book/src/ui/**`, `packages/neuro-book/src/plugins/bots/**`, `packages/dev-panel/**`, `t17/**` |
| `T1-writing-world` | 1 | 42 / 56 | `S1-Writing`（在跑）、`S2-Canon`（待命）、`S3-Plot`（待命） | `S1-Writing` **`external_running`（`w76-swarm-s1-writing`）**；`S2-Canon` 收编在跑 `t15-batch2-canon` + 历法 UX R1 | `scenes-writing`、`scenes-canon`、`canon-entry`、`track1-canon-rpg`、`scenes-causal`、`scenes-arrange`、`ui-kit-plot`（伏笔轴） | `S1`: `writing/**`, `editor/**`；`S2`: `canon/**`, `nb-canon/**`, `nb-time/**`；`S3`: `plot/**` |
| `T2-agent-workflow` | 1 | 30 / 42 | `S4-Workflow`（在跑）、`S5-Sessions`（待命） | `S4-Workflow` **`external_running`（`w76-swarm-s4-workflow`）**；`S5-Sessions` 收编在跑 `w74/t03` R11 思考控件 | `wf-r2`（6 图）、`ide-bots`、`ide-settings`、`ide-nomodel` | `S4`: `nb-workflow-ui/**`, `workflow/**`；`S5`: `agent/**`, `settings/**`, `models/**`, `nb-models/**` |
| `T3-discovery-tools` | 1 | 20 / 32 | `S6-SearchRadar` | **`standby`** | `search-r1`（5 图）、`radar-r1`（5 图）、`export-c-01/03`（2 图） | `search/**`, `radar/**`, `nb-radar/**`, `export/**` |
| `T4-experience-tracks` | 1 | 20 / 32 | `S7-Tracks` | **`standby`** | `track2-rp-v1`、`track3-inline-ai`、`track4-book-start` | `roleplay/**`, `inline-ai/**`, `book-opening/**`, `onboarding/**` |
| `T5-shell-integration` | 2 | 25 / 34 | `S8-Shell`、`S9-Sweep` | **`standby`**（依赖 Tier 0 + Tier 1 合龙） | `diag-r4-d1/d3/m1`（3 图）+ `comparison-board/index.html` 全量 19 项总验 | `S8`: `workbench/**`, `tasks/**`, `nb-workbench-layout/**`；`S9`: `[]`（只读 Gate 2） |
| `C-Audit`（横向审计） | 只读 | 14 / 24 | 常驻 2–6 席审计 | **`standby`**（随时上线巡检） | 全量对照板与 2× 截图 | 无（严格只读，一票退回权） |

> 注：Wave 1 的 `t02`、`t03`、`t04` 与 `t14` 模型页主体已 `done`，作为既成基线不重复派发；主线分配合计 `28 + 42 + 30 + 20 + 20 + 25 + 14 = 179`（精准等于 `256 × 70%`），加 `rework 51` 与 `dynamicReserve 26` 严丝合缝闭合 `256`。

## 5. 影响

- **仓库忽略与治理文件**：`.gitignore` 放行 `.agents/schemas/**`，[`.agents/README.md`](../../.agents/README.md) 增补 `schemas/` 说明；不修改任何产品源码与测试夹具。
- **跨仓库复用**：任意外部仓库只需拷贝 `.agents/schemas/swarm/*.schema.json` 与配套看板壳层，即可复用同一套校验器、状态机与可视化总控面板。
- **主工作区安全**：强制 Merge Train 隔离在 `w76-swarm-integration`，且在 Phase 2 将高频运行态快照迁至 `.local/`，彻底杜绝污染主工作区未提交改动与 `master` 提交历史。
- **回滚**：本草案仅含独立 Schema、提案与 `w00076/swarm/` 待命 JSON，若方案调整或弃用，直接移除对应目录并还原 `.gitignore` 两行即可，零副作用。

## 6. 对 Spec 的预期改动

本提案目前处于 `draft`（待 GPT-6.3 Astra 深审与主人确认）。接受后预计推进两项可选契约落盘：

1. 若 Phase 2 采纳 `dev-panel` 最小后端扩展（`/api/swarm/:workId/state` 与 `/api/swarm/:workId/command`），同步更新 [`packages/dev-panel/docs/panel.md`](../../packages/dev-panel/docs/panel.md) 与 `dev-panel` 合同测试；
2. 在仓库治理脚本层新增可选命令 `swarm:validate`（校验 `.agents/schemas/swarm/` 与任意 Work 下的 `swarm/*.json`），保证所有蜂群实例在开工前必过检环、路径零重叠与真相源存在性门禁。

## 7. 待定项（提请 GPT-6.3 Astra 顾问重点深审的 5 个架构高风险点）

以下 5 个争议点存在明显的运行时权衡与潜在坑点，请 GPT-6.3 Astra 顾问在开工前逐条把关并给出明确修改建议：

1. **Orca 真实嵌套派发边界：L1 直接子派发 L2 vs L0 Broker 代发**
   - **现状与风险**：Orca `worker-start` 文档提示嵌套层数有上限（`Nesting is capped`），且 `worker-stop` 会级联停止其 helpers。如果让 L1 真正嵌套派发 L2，虽然减轻 L0 邮箱流量，但 L1 一旦触及嵌套上限、超时熔断或需要借用闸门 B 全局信号量时，全局 32 席与重算通行证计数会瞬间失真；反之若所有 L2 都由 L0 物理代发（Broker 模式），L0 可能重新面临高并发邮件回流压力。
   - **推荐选项**：**逻辑四级、物理两层 + 统一闸门租赁（Broker 模式）**——L1 拥有领域决策权和任务拆解权，但所有 `worker-start` 与 Gate B 通行证统一经 L0 轻量调度器发放与回收，结果邮件带 `teamId` 路由回 L1 消化。请 Astra 评估该模式在 32 席峰值下的邮箱吞吐与延迟风险。
2. **`state.json` 单写者实时刷新与 `nbdev` 4401 端口的 Git 脏工作区矛盾**
   - **现状与风险**：Phase 1 为做到零改 `dev-panel` 后端，看板通过 4401 端口轮询 `t17-swarm-command-center/artifacts/live-board/state.json`。但该路径位于主工作区 `.agents/works/` 下：若该文件被 Git 跟踪，每 15 秒刷新一次就会让主工作区持续处于 dirty 状态，干扰主工作区 66 项未提交改动，还会触发 `nbdev` `unpublishedChanges` 警告与 `git` 提交冲突风险；若把 `state.live.json` 放进 `.gitignore`，`guardedFile` 虽然放行，但不同步到其他 checkout。
   - **推荐选项**：**主工作区 `.gitignore` 忽略 `**/artifacts/live-board/state.live.json` 作为 Phase 1 过渡，同时尽早落地 Phase 2 的 `GET /api/swarm/:workId/state`（读 `.local/agent/works/<W>/swarm/state.json` + `/ws` 推送）**。请 Astra 审查 Phase 1 忽略文件方案是否存在被 `nbdev artifact publish` 或 `governance:check` 误伤的盲区。
3. **Tier 1 `ownedPaths` Glob 静态防撞粒度与「必然共享胶水文件」的现实冲突**
   - **现状与风险**：当前 `w00076` 8 个业务节点在插件目录层面实现了 100% 物理正交，但真实 Vue/TS 改造中往往会触碰少量共享胶水文件，例如 `packages/neuro-book/src/web/locales/**`（国际化词条）、`packages/neuro-book/src/manifest.ts`、或 `packages/nb-ui/src/components/index.ts`。如果严格按白名单一刀切拦截，是否会导致大量小改动频繁升级为 `agent_primitive_request` 卡在 Tier 0？
   - **推荐选项**：在 `swarm-topology.schema.json` 中评估是否新增 `appendOnlySharedPaths`（仅允许按插件命名空间新增子文件如 `plugins/<name>/locales/*.json`，禁止修改全局汇总文件），而将必须修改公共 barrel 的操作保留在 Tier 0 或 Merge Train 自动生成钩子中。请 Astra 评判这是必要弹性还是防撞破口。
4. **`owner_core` 紧急热插 Tier 0 与 Merge Train 串行合入的竞态及在跑队列同步策略**
   - **现状与风险**：当 `S1..S7` 正在各自 worktree 并行实装时，主人发起 `owner_core`（例如全局调整某 token 或弹窗圆角）并优先入站 `integration/w76-swarm-overhaul`。此时在跑战队若立刻中断 rebase，可能打断正在进行的 Reflection 轮次或丢失未提交上下文；若放任它们基于旧基准跑完再合入，可能连续引发多团视觉失真与合并冲突。
   - **推荐选项**：按 `ownerCoreDetail.backwardCompatible` 分流——**向后兼容变更**不打断在跑团，仅广播通知在下一轮 Reflection 或 Merge Train 入站前 rebase；**破坏性变更（`backwardCompatible: false`）**才由 L0 发送安全点暂停信号，等当前工具调用落盘后统一 rebase 再续跑。请 Astra 检查是否存在漏网竞态（如 Gate 1 刚过但尚未入队瞬间总装分支前进）。
5. **`nbdev` 看板「随时插嘴」交互摩擦：原生 `data-nbdev-question` vs 轻量 `POST /api/swarm/:workId/command`**
   - **现状与风险**：核查 `packages/dev-panel/src/web/bridge/protocol.ts` 发现，`nbdev` 原生题目回答一次后在页内会进入只读 `answered` 态，且每次提交都在主工作区 `master` 落一次 `git commit`；这对一次性设计评审极好，但对长周期无人值守蜂群的「高频随时插嘴、随时暂停/继续单团」显得偏重。
   - **推荐选项**：Phase 1 先复用 `nbdev` 整份答复的自由备注框 + 页内标注（可反复追加提交，无需改后端），Phase 2 在 `dev-panel` 增加约 80 行代码的 `POST /api/swarm/:workId/command`（复用登录 Cookie + CSRF，写 `.local/agent/works/<W>/swarm/owner-commands.ndjson`，零 `master` commit）。请 Astra 把关是否值得在第一天就一并上 Phase 2，避免中途迁移通道。

## 8. 决策记录

- 2026-12-29 · 开发者：拍板通用版「四级分层授权 + 32 席 / 256 预算双闸动态调频 + 三层单向防死锁 DAG + 4 种动态拓扑变更协议」方向，要求先沉淀跨项目可复用 Schema 与 `w00076` 实例草案，经 GPT-6.3 Astra 顾问前置深审并修订后再开工实现代码与看板。
