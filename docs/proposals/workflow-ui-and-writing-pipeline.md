---
schema: nbook.proposal/v1
status: accepted
created: 2026-12-26
decided: 2026-12-26
supersedes: []
superseded-by: null
specs:
  - docs/specs/workflow/host.md
  - docs/specs/writing/pipeline.md
  - docs/specs/ui/workflow-view.md
  - docs/specs/workbench/inline-ai.md
  - docs/specs/workspace/history.md
adrs: []
---

# `nb-workflow` 重构（含独立可视化 UI 包 `@notnotype/nb-workflow-ui`）与敏捷写作管线实现方案

本提案统一规划并定案 NeuroBook 工作流微内核 [`packages/nb-workflow`](../../packages/nb-workflow/package.json) 的轻量化重构、零宿主耦合独立可视化组件包 `@notnotype/nb-workflow-ui` 的分包与交互架构，以及主线敏捷章节写作管线（`nbook.writing`）端到端实现契约。方案全面吸收文风实验室（`neurobook-style-lab`）的 `contract-v1` 实战架构与双顾问（Gemini Carbon + GPT-6.3 Astra）交叉审查结论，并与已定案的 [开书体系、作品元数据、创作便签与文风生态](book-genesis-notes-and-style-ecosystem.md)、[模型角色的后端契约](model-roles-contract.md) 及 [统一后台任务](unified-background-tasks.md) 无缝咬合。

---

## 一、背景、问题诊断与设计铁律

### 1.1 问题诊断

当前主线（`v0.21.4`）已具备世界引擎（`nb-canon`）、写前确定性简报与写后窄问题检查（`nbook.plot`）、行内句段微改（`nbook.inline-ai`），并已定案四层 `style.md` 与双轨创作便签（`notes-ai.json` / `notes-private.json`），但在**工作流执行与流式观测、可视化交互组件与整章正文生产闭环**三层上仍存在核心缺口：

#### （1）现行 `nb-workflow@0.1.2`（及本地分支 `notnotype/w70-t03-workflow`）的 6 项核心缺口

1. **缺零冗余写盘的单节点流式直出快路径**：`WorkflowRunner.start` 每步强制全量序列化 `WorkflowRunState` 写 SQLite，不支持“首包前仅写最小受理凭据、流式过程零重序列化、完稿才固化候选快照”的极速通道。
2. **缺领域无关的结构化阶段拓扑元数据与有界循环组合子**：循环仅藏在黑盒 JS 函数内，无结构化阶段投影（含批处理 `BatchGroup` 叠卡原语）、无内核级有界循环上限守卫；旧静态投影 `extractCfg` 顶层依赖 `node:module` 并懒加载约 9 MB `typescript` 编译器，且动态 `wf.chart` 不落盘、重启即丢。
3. **缺零 `node:*` 跨端协议子入口与边界回答校验门禁**：`packages/nb-workflow` 根入口含 8 处 `node:crypto`、`node:async_hooks`、`node:module` 引用，无法被纯前端或跨端协议安全导入；`resume` 缺少前置回答校验钩子，脏回答入账即卡死后续重放。
4. **缺实时非日志化 Token 流通道与 UTF-8 帧边界保护**：`ActivityExecutionContext` 无瞬态 `emitDelta` 出口（未合入分支 `w70-t03-workflow` 的 `steps.ts` 亦将 `onDelta` 硬编码为 `() => undefined`），且缺少考虑 JSON 控制字符转义膨胀后的 `1 MiB` RPC 单帧硬预算切分与慢订阅者 `reset` 续接协议。
5. **缺不可变候选快照登记与“所见即所认”原子选稿协议**：旧版无 `(snapshotId, contentHash)` 候选版本账本，无法在后台审修途中安全锁存并抢占采用作者屏幕上正在阅读的那一版完整初稿，也不支持基于既有快照发起前向再精修（`refine-from-snapshot`）。
6. **缺跨协议单次 HTTP 尝试硬拦截与作品隔离的固定缓存键**：底层 `omp.ts` 的 `maxHttpAttempts = 1` 仅对 `openai-completions` 生效，`anthropic-messages` 与 `openai-responses` 内层仍会隐式重发 6–11 次并与宿主外层重发相乘击穿调用水表；主线 `nbook.inline-ai` 与 `nbook.plot` 远程合同未携带跨进程 `projectId` 绑定，漏传 `meta.session`（`promptCacheKey`）且未显式锁定 `cacheRetention: "short"`。

#### （2）旧版 Workflow UI 的审美与耦合病根

对 `packages/neuro-book-legacy` 工作流气泡（`AgentWorkflowBubble.vue`、`WorkflowRunVisuals.vue`、`workflow-run-vm.ts`）的源码审计表明：
- 后端硬编码暗色 Hex（`#33200f`、`#14261a`）拼接 4 张 Mermaid 流程图，前端 `v-html` 渲染，直接炸穿亮色宣纸主题并缠绕成 DevOps 监控网；
- 在窄聊天气泡内平铺 6 个同级工程 Tab 与 40–60 字灰色括号图例说明书，堆叠 4 层同半径圆角套娃框、`border-left` 粗色条与整卡刺眼黄底，却把审稿结论截断或塞进原始 `JsonViewer`；
- 终态一帧拍扁造成聊天流剧烈跳动，多处手写 `1.2s` 并发闪烁，`wf.ask` 展示与底部裸输入框上下撕裂；组件直连宿主 Store 与定时轮询，无法进 Component Lab（`/lab`）独立验证，且无任何可视化档位切换界面。

#### （3）主线整章写作闭环与既有入口的冲突缺口

主线尚无 `nbook.writing` 插件：多轮 ReAct 工具型 Agent 写单章曾触发 20 次工具往返烧空上下文；而稿纸现有的三大起稿黄金位置（文末 `foot` 续写/按拍带、斜杠 `/` 未写拍点菜单、空章起稿）目前全部硬编码指向只带前文 3,000 字短窗口的 `nbook.inline-ai`，既未经过 `nbook.plot` 保密关卡（且直接拼 `composeBrief` 会把末尾 `### 自陈的格式` 三栏工程报告吐进小说正文、双重注入便签），又缺乏确定性硬门与完稿后一键局部精修能力。此外，直接套用短选区 `inline-draft.ts` 跑整章会遭遇覆盖区锁死键盘、切标签 `leave()` 毁稿、每帧 `O(N^2)` 重建 DOM 与吞掉标题/方言四大事故。

---

### 1.2 实证基线与四项反过度设计减法

1. **StyleLab（`neurobook-style-lab`）实测基线与口径说明**：
   - 在已跑出实测数据的单轮 EXPAND（Gemma-4-31B LoRA 4096 整章 `10/10` EOS、`0/10` 复读）、单轮专用改文（Item #100 135 章 `rewrite4-flash-brpo` 将 JEVnovel-4 AI 味均分从 `0.1290` 降至 `0.0926`，相对降低约 `28.2%`；Wave 3 96 章 8 并发跑出 `0.1078`）及探针评测中，明确暴露了 **5 条真实硬坑**：① 未经约束的 LLM 工艺裁判在具体人机同题探针中 `23/24`（`95.8%`）偏爱工整 AI 腔胜过真人留白；② 陷入 55 轮死循环的崩溃稿反获 JEVnovel-4 最优分 `0.0462`（确定性硬门必须前置）；③ `1280 token` 整章预算 `48/48` 腰斩（正文可用输出预算必须 `≥ 4096 token`）且激进 `min_p` 压塌词表诱发死循环；④ `STYLE` 超过 2 个矛盾标签或严肃章泄露吐槽条款会毁稿；⑤ 整章自由评语重写极易修一处坏两处、坐实未决悬念。
   - **严谨口径**：多轮 `Writer ↔ Reviewer` 线上自动循环在 StyleLab 尚属分阶段演进设计，未做大规模多轮自动跑分；本方案不对未实测的多轮固定成本倍率作硬承诺，真实收敛率、p50/p95 分阶段耗时与缓存读写量统一在获得授权后的 `*.llm.test.ts` 样章基准（使用《星瑕》既有三章及明确标注来源的扩展长稿夹具）中实测标定。
2. **正式拍板的 4 项架构减法（Cut / Simplify）**：
   - **减法 1（砍自定义图 DSL 与静态子类型证明器）**：不在 `nb-workflow` 内核发明 JSON 布尔谓词求值器（`LoopExitPredicateSpec` / `BranchConditionSpec`）或手写任意 TypeBox `TSchema <: TSchema` 静态定理证明器；直接复用成熟命令式重放账本底座 + TypeScript 原生泛型有界循环组合子 + 纯数据阶段投影元数据 + 边界运行期 `Value.Check`。
   - **减法 2（Phase 1–3 砍 `subagent` 节点与 `Loom + EXPERT_SLOT` 前置环）**：严守 `workflow.host`“不在流程内开 Agent 子会话”边界，Phase 1–3 仅落地纯确定性步骤、无会话受控单次模型调用与人工检查点三类纯粹机制；尚无实测支撑的 `Loom + EXPERT_SLOT` 延后至 Phase 3 样章基准验证确有必要后再议。
   - **减法 3（砍内核分叉 `rerunNode` 与 `elkjs` 布局端口）**：不在追加式账本中间做破坏线性版本链的 `rerunNode` 树状分叉，“换句叮嘱再精修”统一走以选定 `DraftSnapshot` 为输入的独立前向运行（`refine-from-snapshot`）；砍掉零真实消费者的 `LayoutEnginePort`（`elkjs` Worker 桥接），专注零依赖结构化序列/并行/有界循环/`BatchGroup` 叠卡轨道。
   - **减法 4（砍重型连线编排画布与 `nbpipe1:` 第三市场口令）**：砍掉带连线 `+` 锚点与 `Splitter` 侧栏的重型画布编排器 `WorkflowPipelineEditor` 及同质化的 `nbpipe1:` 市场口令；自定义管线收敛为设置页 `≤ 760px` 四阶段结构化开关表单（上方配只读工序轨实时预览），通用协议与 UI 包核心彻底剥离小说专属字段。

---

### 1.3 目标与非目标

#### 目标
- **夯实 `@notnotype/nb-workflow` 与 `nbook.workflow` 宿主底座**：拆出零 `node:*` 且领域无关的 `./protocol` 子入口，提供瞬态流式增量通道与有界循环组合子；实现首包前最小持久去重受理、`(project, concurrencyKey)` 细粒度互斥、串行预算预占、跨协议单次 HTTP 尝试硬拦截、UTF-8 安全帧切分、以及绑定明确 `snapshotId + contentHash` 的“所见即所认”早停选稿。
- **规划零宿主耦合独立包 `@notnotype/nb-workflow-ui`**：对齐 `packages/nb-agent-ui` 六子出口范式，零 `node:*`/`bun:*` 泄漏，采用含 `BatchGroup` 叠卡舱的结构化书案工序轨，经 3 席视觉盲评定调后接入 Component Lab（`/lab`）。
- **打通主线 `nbook.writing` 敏捷写作管线与单一写者安全落稿**：冻结 5 大领域对象，默认 Level 0 单 Writer 流式直出预览，可选 Level 1（默认 1 轮、硬顶 2 轮）前置硬门 + 双尺审稿 + 邻段聚类逆序 Span 补丁 + `keepSpans[]` 存活核验 + 末版增量复审回滚；统一接管稿纸章级起稿入口，严格执行单一写者显式采纳、窄投影物理隔绝 `notes-private.json`，以及文件真实保存后经显式授权才触发的 `Write-After-Verify`。

#### 非目标
- 不做同时承诺“零写盘 + 跨重启去重计费 + 无确认自动落稿写盘”的自相矛盾合同：所有档位（含空章与对话发起）均先出预览、经显式采纳才由唯一写者落盘。
- 不引入 `@vue-flow/*`、`mermaid`、`dagre` 或 `elkjs` 构建自由拖拽连线画布；不在Phase 1–3 开放第三方任意代码步骤或承诺同进程插件物理隔绝 `process.env`（同进程插件遵循 [ADR 0027](../adr/0027-builtin-and-third-party-plugins-are-equal.md) 全信任模型）。

---

### 1.4 不可违背的 6 条设计铁律

1. **铁律一：默认极速敏捷，先拿安全一稿（Speed-First & Preview-First）**
   默认锁定 **Level 0 单 Writer 单次流式生成**（零额外审稿调用、不开重面板，省去多步状态全量重序列化，仅在请求发出前落盘最小去重与预占凭据）；完稿原地提供采用、对照与次级动作 `[精修一遍]`，把“花钱起稿、采纳改字、写后记账”三次授权彻底拆开。
2. **铁律二：直出与精修共过确定性硬门，末版必复核（Hard Gate Everywhere & Final Re-Verify）**
   Level 0 与 Level 1 共用同一 0 Token 确定性硬门（校验真实 `ModelResponse.stopReason === "stop"`、跨 chunk 流式剥离后无思考伪影、`rep12 < 0.10`、无 `12–160` 字连续 `>= 3` 轮周期循环、结尾停顿锚点）；任何硬门未过稿严禁送审或落稿。每轮 Tune 修补后必须重跑硬门并对改动范围做同尺增量复核，审尺不全标“未核全”绝不冒充全绿自动晋级。
3. **铁律三：不可变基稿邻段聚类逆序 Span 补丁 + `keepSpans[]` 程序核验（Clustered Reverse Patching）**
   严禁凭自由长评整章重写。引文在稳定段实例 `paraId` 及邻域归一化核对 `≥ 4` 有效码点且唯一命中（多现歧义或跨结构转人工，缺失负事实绑 `invariantId` 不伪造引文）；同一底稿上同段及间距 `≤ 1` 段病灶合并为单一 `<SELECTION>` 窗口，按原始起点**从后往前倒序拼回**，逐字节保留未选段落与方言格式，并对窗口内不重叠 `keepSpans[]` 做纯代码逐字存活复核。
4. **铁律四：线性快照身份与“所见即所认”抢占选稿（Explicit Snapshot Adoption & Auto-Rollback）**
   以 `snapshotId + contentHash` 标识候选版本（`viewing / best / selected / committed` 四指针分离）；出现硬门退化、新 `blocker` 或硬伤数不降反升（振荡）自动回退推荐指针至上一合规版，2 轮满仍有实锤硬伤转人工（不用 `accept_best` 掩盖错误）。早停按钮明示“采用初稿 / 采用第 1 稿”，必传 `runId + expectedRevision + snapshotId + contentHash + commandId` 原子认领并中止后台分支。
5. **铁律五：单一写者落稿、窄投影零出站与定稿后显式记账（Single-Writer & Strict Isolation）**
   正文文件只有一个提交者（严禁前端编辑器事务与后台服务对同一采纳各写一次）；项目侧仅通过固定资产白名单窄服务产出 `WritingContext`（拒绝任意路径与越界链接），确保 `.nbook/writing/notes-private.json` 在全部出站请求、缓存键、日志、回执与 MCP 中 0 命中；`Write-After-Verify` 严格绑定在文件真实保存成功（`DraftCommitted`）后由作者显式触发，入账走 `nbook.canon` 既有 `preview → 浏览器 authorConfirm → publish`。
6. **铁律六：领域无关书籍器物感 UI 包与 3 席盲评前置（Domain-Neutral Craft UI）**
   `@notnotype/nb-workflow-ui` 保持零 `node:*`/`bun:*`、零小说业务字段耦合（小说卡片经注册表由 `nbook.writing` 注入）、零硬编码色值与 AI Slop；大面积界面实装前先走表单 `free-design` 对照与同一真实样章数据的 3 席可交互活原型盲评。

---

## 二、`packages/nb-workflow` 微内核演进与 `nbook.workflow` 宿主方案

### 2.1 三层职责切分与包子入口物理隔离

遵循 [Monorepo Module 边界](../modules/monorepo-boundaries.md)，严格区分微内核、应用宿主与业务管线职责：
- **层 1：微内核 `@notnotype/nb-workflow`**（`"private": true`，许可证统一对齐仓库 `"AGPL-3.0-only"` 以消除打包异构许可告警）：只管确定性追加式账本重放（`${path}#${seq}`）、`SqliteWorkflowBackend` / `SqliteValueStore`（真实表名 `workflow_runs`、`workflow_values`、`workflow_run_values`、`workflow_schema`）、非日志化流式 `emitDelta` 钩子与原生 TypeScript `runBoundedLoop` 组合子。
- **层 2：服务端宿主 `nbook.workflow`**（常驻 `server` 主进程）：管作品归属校验、`(project, flow, requestId)` 持久受理与限期瘦回执去重、`(project, concurrencyKey)` 细粒度互斥、串行调用预占与花费水表、项目子进程租约（`projectsKey.acquire`）即借即还、持久化待提交写未决围栏、候选快照原子选稿、UTF-8 有界流推送与 `nbook.tasks` 同步内存投影。
- **层 3：业务管线插件 `nbook.writing`**：管小说四区上下文编译、0 Token 确定性硬门、双尺审稿提示词与引文核销、邻段聚类逆序补丁、单一写者采纳协调与写后设定候选提取。

#### 零 `node:*` 协议子入口与 `PACKAGE_SIDES` 精确全等登记
`packages/nb-workflow` 新增单向叶子模块 **`./protocol`（`src/protocol.ts`）**：**零 `node:*` / `bun:*` / DOM 导入、零小说专属字段**，仅承载跨端共享 JSON 基础类型、通用阶段拓扑元数据（`sequence / parallel / bounded_loop / batch / human_gate / action`）、步骤 8 态、通用流帧（`channel: string`、UTF-8 `offsetBytes`）、候选快照引用与选稿回执，以及考虑 JSON 转义膨胀后的 UTF-8 帧切分纯函数。由于 [`packages/neuro-book/src/architecture.test.ts`](../../packages/neuro-book/src/architecture.test.ts) 的 `PACKAGE_SIDES` 采用**完整说明符全等匹配（`===`）**，实施时逐子路径精确登记：
- `@notnotype/nb-workflow/protocol` → `"neutral"`；
- `@notnotype/nb-workflow`、`@notnotype/nb-workflow/bun-sqlite` → `"backend"`；
- 后续独立 UI 包：`@notnotype/nb-workflow-ui`、`@notnotype/nb-workflow-ui/locales` → `"neutral"`；`@notnotype/nb-workflow-ui/vue`、`./lab`、`./lab-sources` → `"web"`。

---

### 2.2 首包前最小持久去重凭据与 Level 0 流式直出快路径

修正原草案“首包前零 SQLite 事务”导致的崩溃重发双扣费盲区，将 Level 0 快路径（`durability: "ephemeral-stream"`）精确定义为**「省去多步重放图状态重序列化与逐增量写盘，保留单次轻量持久受理凭据」**：

1. **未用零痕迹，启动即持久受理**：从未使用过工作流时不创建 `<状态根>/workflow/runs.sqlite`。首次调用 `start` 时，在单次极短本地 SQLite 事务（`< 1ms`）内完成：① 核对 `(project, flow, requestId)` 及输入意图摘要 `inputDigest`（同键同摘要幂等返回原运行；同键异摘要拒绝为 `request-conflict`；独立 `flow_request_receipts` 瘦回执表跨 10 条历史清理周期保留，杜绝淘汰后重送旧请求重复扣费）；② 按 `(project, concurrencyKey)` 原子认领活跃互斥槽（写作管线设 `concurrencyKey = "writing:chapter:" + chapterId`，同章防并发双写，跨章互不阻塞）；③ 写入尝试号与调用额度预占后立即开启模型流。
2. **流式零写库阻塞，完稿单次落候选**：首个可见正文增量直推前端，流式期间 **0 次 SQLite 写入**；流结束通过硬门后一次性将完整 `v0` 存入 `SqliteValueStore` 并登记为可选定快照（同时保留服务端活跃热缓冲，防窗口切标签或刷新丢稿，并供完稿后点 `[精修一遍]` 直接按 `snapshotId` 发起前向审修而不重跑起草）。若在首字前主进程被强杀，重启后该运行忠实显示为“中断（上一请求可能已计费）”，仅允许作者显式重试，绝不后台静默补发。

---

### 2.3 TypeScript 有界循环组合子、持久账本与 UTF-8 安全流协议

1. **命令式账本 + TS 有界循环组合子 + 回答校验门禁**：
   - 采用原生 TypeScript 泛型组合子 `runBoundedLoop` 驱动有界循环（写作审修硬夹取 `1 <= maxRounds <= 2`），配合宿主注册的 `FlowAsk`（使用仓内标准 `typebox` 包的 `Value.Check` 在任何回答编码入账前整批校验，区分 `answer` 与窗口受限 `fromWindow` Schema，非法回答报 `invalid-answer` 且运行保持 `waiting` 不变）。
   - 运行创建时锁存生效的流程整数 `version`、动作语义版本、编译后上下文/文风摘要与模型解析结果，节点参数只传轻量引用与摘要，不把整章大文本每轮塞入 `journal` `params`；`workflow_run_values` 引用追踪完整覆盖全部候选快照分支，防止 `KEPT_ENDED_RUNS = 10` 淘汰清扫误删在用大值。
2. **持久账本与瞬态 UTF-8 有界流分离**：
   - 瞬态流以 `(run, attempt, step, round, channel, streamId, offsetBytes)` 唯一定位（`offsetBytes` 为严格 UTF-8 字节偏移而非 JS UTF-16 `.length`）。
   - **首个可见正文增量立即推送**，后续按 `100ms` 窗口合帧，并按**最终 JSON 编码（含控制字符 `\u00xx` 转义与 RPC 包络）后的 UTF-8 字节数**硬限单帧 `≤ 64 KiB`（远低于 `nb-host` `1 MiB` 断连红线）；订阅采用“先读带高水位游标快照再续接去重”，慢窗口落后超出环形缓冲时收到显式 `reset` 事件并按快照分页重取（单页同样受编码后 UTF-8 预算约束），终稿永远以服务端完整快照及哈希为准。
   - **跨协议作品归属硬校验**：`nbook.workflow/runs` 的列表、读取、分片拉取、订阅、回答、停止与采用均强制核对作品与运行归属，拒绝凭孤立 `runId` 或 `ValueRef` 跨书越权读取草稿。

---

### 2.4 串行预算预占、全协议单次尝试拦截、抢占选稿与写未决围栏

1. **串行记账预占与对齐 `w70-t03` 开发者拍板的花费策略**：
   - 所有模型调用（含 `wf.all` 并行双尺）在发出前经**同一同步串行记账点**原子检查并预占 `usedCalls + openCalls + 1 <= maxCalls`（消除并行分支同时读到 `11/12` 超发第 `13` 次的竞态）；任何已发出请求（含失败、中止、截断或未采纳）均如实结算入账，重发前先废弃旧尝试已流出的半截文字，绝不拼接两次回答。
   - 严格遵循开发者 2026-12-20 拍板决定：**`limits.cost` 默认为 `null`（实时累加显示已知花费与单价未知笔数 `incomplete`，默认不设金额拦截）**，仅当用户显式设置金额上限（且模型单价已知）或触达技术防死循环次数上限 `maxCalls` 时才以 `limit-reached` 停机；宿主仅对 `retryable === true` 且 `retryAfterMs <= 60s` 的错误有界重发至多 2 次。
2. **根治 `omp.ts` 跨协议内层重试相乘与缓存留存污染**：
   - 在 [`packages/nb-harness/src/kernel/model/omp.ts`](../../packages/nb-harness/src/kernel/model/omp.ts) 的 `counted` fetch 拦截层补齐跨协议硬闸门：当 `target.transport?.maxHttpAttempts !== undefined && requests > target.transport.maxHttpAttempts` 时立即触发 `stopOnBlock.abort()` 阻断请求发出，彻底封死 `anthropic-messages` 与 `openai-responses` 无视 `maxHttpAttempts = 1` 在内层暗自重试 6–11 次的漏洞。
   - 在 `ModelRequest.params` 打通可选 `cacheRetention?: "short" | "long"`：工作流脉冲节点、`inline-ai` 与 `plot` 检查统一显式传 `"short"`（锁定 `5m` 默认档，防宿主环境变量 `PI_CACHE_RETENTION=long` 误抬 `2.0×` 写入费）；同时为 `inlineAiContract`（传入窗口绑定 `project`）与 `plotModelContract.ask`（传入 `currentProject.id`，分设 `nb:plot:${project}:ledger` 与 `nb:plot:${project}:blind-reader`）补齐可信作品分区 `meta.session`（无作品绑定时不共用全局 `none` 键）。
3. **“所见即所认”原子选稿（`selectSnapshot`）与持久化写未决围栏**：
   - 在途流式未产出合格快照前仅允许「停下」；已有合格快照且后台正在审修时，界面按钮明写「采用初稿」或「采用第 1 稿」，调用 `select({ project, run, expectedRevision, snapshotId, contentHash, commandId })`——服务端单事务核对修订与哈希、锁存 `selectedSnapshotId`、封闭后续节点调度并 `abort()` 在途分支（同 `commandId` 幂等重放，修订过期返回最新可选列表绝不替作者偷换新稿）。
   - `withBook` 仅在毫秒级读写步内 `projects.acquire(project)` 并在 `finally` 释放；`write` 步骤执行前将待提交幂等键持久化记入 `flow_runs.unsettled_write_key`（不仅靠内存 `Set`），仅在写步正常结算后清除；超时或崩溃留下的未决写运行禁止盲目重发下一写，恢复时先按幂等键与目标服务对账。
   - `TaskProvider.rows()` 纯同步读内存摘要镜像（活跃运行优先，总数 `≤ 100` 行、已结束历史全局限 `≤ 50` 行），`waiting` 行固定 `stoppable: false`；`runningWorkKey` 仅报告真正在跑（`state === "running"`）的运行。

---

### 2.5 旧分支三张独立处置单与 `writing.book-start` 正式归档

严格按三张独立清单收口本地历史分支（`notnotype/w70-t03-workflow` 与 `notnotype/w70-t07-book-start-ui`），不整支变基合入，也不静默反转已拍板决定：

1. **`nb-canon` 还原依赖修复链独立单列**：旧分支上 `packages/nb-canon` 含 `7a273a5fbd` 至 `8fbaac37ca` 共 5 条相互依赖的补偿与列表初值还原提交（非孤立单补丁），保持独立审计与专项回归测试，不在本工作流底座提交中盲目单挑 `8fbaac37ca`。
2. **`nbook.workflow` 宿主吸收精华并补强契约**：保留其 `RunStore`（`runs.sqlite` `user_version` 与引擎表共库）、按消费者插件前缀隔离的 `WorkflowHost` 门面、`PushThrottle` 节流与 `projectHarness` 重启测试法；补齐上述持久受理瘦回执、`concurrencyKey`、串行预占、持久化 `unsettled_write_key`、UTF-8 有界流与原子选稿。
3. **旧开书 `writing.book-start` 能力去向交代与归档清理**：建书、世界与人物初创已由已实现的 [`writing.book-opening`](../specs/writing/book-opening.md) 及已定案的 [book-genesis-notes-and-style-ecosystem.md](book-genesis-notes-and-style-ecosystem.md)（`nbook.projects` v8 原子建书 + L2 回填）承接，第一章及后续章节起草精修统一归入本提案 `nbook.writing`（不覆盖已有正文）；将 `docs/specs/writing/book-start.md` 移入 `docs/archived/specs/writing/book-start.md`，同步清理 `docs/specs/README.md`、`docs/specs/workflow/host.md` 与 `docs/specs/writing/book-opening.md` 中的全部引用，旧分支 `w70-t03` / `w70-t07` 上的 `nbook.book-start` 代码不再合入主线。

---

## 三、全新独立可视化 UI 包 `@notnotype/nb-workflow-ui` 架构设计（对齐 `nb-agent-ui`）

### 3.1 分包范式、领域解耦与零 `node:*` 机器门禁

复刻 [`packages/nb-agent-ui`](../../packages/nb-agent-ui/package.json) 范式新建 **`packages/nb-workflow-ui`（`@notnotype/nb-workflow-ui`，`"private": true`，`"license": "AGPL-3.0-only"`）**：
- **六大标准导出面**：`.`（纯 TS 受控视图模型与轨道几何求解器，仅允许依赖 `@notnotype/nb-ui/text`）、`./vue`（基于 `vue`、`@notnotype/nb-ui` 与 `@notnotype/nb-layout` 的顶层受管组件，纳入 `scripts/ci/check-documentation.ts` `COMPONENT_BARRELS`）、`./lab`、`./lab-sources`（接入 `/lab`）、`./locales`（中英词条，在 `scripts/ci/component-inject-tags.ts` 同步登记 `provideWorkflowText`）、`./tailwind.css`。
- **彻底剥离小说语义与零 `node:*` 污染**：包核心只认识通用的分组、阶段、批次进度（`BatchGroup`）、循环轮次、候选结果引用、可用动作与禁用原因；`@notnotype/nb-workflow` 仅放 `devDependencies` 由契约单测（含宿主投影编译期对账、无 DOM 类型检查与浏览器构建产物导入检查）核验；小说专属的“知情承重墙病灶卡、`keepSpans` 留白印记、写作档位芯片”全部留在 `nbook.writing/web/` 经 `WorkflowCardRegistry` 注入，使 `packages/cosmos` 扫榜研报、全书体检与拆书可零伪造字段直接复用。

---

### 3.2 结构化书案工序轨与 `BatchGroup` 叠卡舱（零图库依赖）

1. **视觉母题与第一屏三问**：摒弃一切 Mermaid 字符串拼图、点阵电路板与自由拉线节点；第一屏只清晰回答**「正在做什么、需要我决定什么、我能保住哪份草稿」**。静止项用温润墨色阶，并行分支各自如实展示独立运行态，唯一高优先级操作强调留给当前需作者拍板的动作；严禁 `border-left` 粗色条、Tab 彩色顶边、中文斜体、多层同半径套娃卡片与工程黑话图例。
2. **六种结构化图元（新增 `BatchGroup` 书签叠卡舱）**：
   - 支持 `Sequence`、`ParallelGroup`（`≤ 4` 路并行，如双尺审稿）、`BoundedLoop`（微凹圆角循环胶囊舱，标明当前轮次、实锤修复数与**未核全/残余待审项**，绝不只报喜隐藏未查项）、`BranchGroup`、`HumanGate`（原位内嵌应答区，不再画假气泡）与 **`BatchGroup`（大扇出叠卡舱）**；
   - 当遇到全书 200+ 章增量体检、整书拆书或 `cosmos` 50 源扫榜（扇出 `> 4`）时，自动渲染为紧凑双层书签叠卡舱（如 `已巡检 142 / 208 章 · 3 章待核 [仅看异常]`），点击以虚拟列表懒加载明细，彻底杜绝万像素监控墙；
   - 宽容器下采用 `nb-layout` `Splitter` 左右对照，窄容器（`< 640px` 及 `390×844`）不用不会自动堆叠的 `Splitter`，自动切为“阶段列表 → 点入详情（返回保留选中与滚动位置）”。

---

### 3.3 写作景真实 DOM 承载、单一入口路由与「本次 vs 默认」配置分离

针对源码核实的写作景硬约束（`focusEditor: true` 无面包屑无底栏；`scroller` 内的 `head` 随长章滚出视口；顶栏 `SCENE_ACTIONS_MAX = 2` 已被硫酸纸与本章剧情占满；`onDemandAuxViews` 受白名单管控），制定精确交互合同：

1. **平时零常驻顶栏，运行中 `scroller` 外层顶缘挂载不占流轻浮胶囊**：
   - 空闲写作时保持沉浸稿纸 **0 常驻顶栏横条**（不挤压 `scroller` 高度、不截断两侧通顶场景画）；本次起稿的档位快切（`直接写 | 写完再校一遍`）与 [book-genesis-notes-and-style-ecosystem.md](book-genesis-notes-and-style-ecosystem.md) 的文风/透明生效摘要印章整合进同一处克制入口（同屏明示本次将使用的模型、发送材料范围与已知/未知费用边界）。
   - 仅在管线**运行中或有待采纳候选稿**时，于编辑器宿主 `scroller` 外层顶缘浮现单行轻浮动作条：未成稿前仅显示章名、短状态与 `[停下]`；已有合格成稿后优先给出 **`[采用初稿 / 采用第 1 稿]`、`[对照]`、`[放弃]`**，次级给出 **`[精修一遍]`**（窄屏自动折叠计时与模型名，保核心按钮在长章末尾与软键盘弹出时始终一步可达；切到别章仅解绑当前视图显示，不误杀后台运行）。
2. **审校详情并入写作景既有右缘互斥组，对话卡只做持久瘦回执**：
   - 点开病灶批注与前后校样对照时，复用右岛「本章剧情」（`nbook.plot.chapter-cheat`）子页签或登记进写作景 `onDemandAuxViews` 的 `nbook.writing` 专属按需右视图（自动与搭子、硫酸纸、批注边栏四选一互斥，`< 640px` 走轻浮窗，关闭精准归还焦点，不破 `SCENE_ACTIONS_MAX = 2`，不开第五个总谱浮窗）。
   - 写作搭子（星璃）在 `< 500` 字造句/台词即兴试笔时直接对话文字回复；正式写章或大节扩写调用 `writing_pipeline` 工具，在 `310–340px` 窄聊天气泡内经 `agent.toolCards`（`presentation: "node"`）仅渲染两行紧凑回执卡（并在 `ToolResult.details` 固化 `< 2 KiB` 终态摘要防 `runs.sqlite` 10 条轮转后变空壳），提供 `[去看稿]` 跳转；通知经 `agentKey.session(origin).notice` 发送无正文、`wake: false` 去重提醒；遵循 `w70-t03` 开发者决定，`manual` 纯手搓模式隐藏稿纸一切新生成入口并撤除临时预览，但允许在后台任务中心查看/停止历史未决运行（命令面板保留显式触发能力且未调用零建库）。
3. **与 `nbook.inline-ai` 按创作尺度单一入口无感路由（拒绝双套按钮）**：
   - **选区改写、批注转改写、段中短续（`Mod+J`）**：保持走 `nbook.inline-ai` 短选区行内草稿；审校 `warn` 级建议仅在对应现行已保存正文且锚点唯一时可一键转行内微调。
   - **空章起稿、稿纸文末 `foot` 续写/按拍起稿带、斜杠 `/` 选未写拍点成稿**：`nbook.writing` 启用时统一经单一章节起稿端口路由至写作管线（先明示插入或替换范围，同一文档同一时刻仅允许一个预览占位者；未启用时平滑回退 `nbook.inline-ai`）。
4. **严格分离「本次怎么写」与「以后默认怎么写」**：
   - 稿上切换只改变**当前这一次**起稿，不偷改全局或作品默认配置；
   - 设置窗口（沿用 `SettingsWindow` `760px` 列宽封顶，显式指定 `user` / `project` 层，不靠 `auto` 误写）承载四阶段结构化表单；**项目层（`.nbook/`）仅允许保存逻辑角色 ID（如 `main`、`fast`）**，具体 `providerId/modelId`、端点、凭据与预算调整严格限制在本机 `user` 层，防止跨机同步与模板分享报 `unknown-model`。

---

## 四、敏捷写作管线端到端设计（`nbook.writing` 集成 × StyleLab 对齐）

### 4.1 冻结 5 大核心领域对象

在 `packages/neuro-book/src/plugins/writing/shared/contracts.ts` 中使用仓内标准 `typebox`（`^1.3.6`）冻结 5 个核心合同：

1. **`ChapterContract`（章节控制契约）**：
   - `slots`：`mode`（`"EXPAND" | "REWRITE" | "DETECT_AI"`）、`genre`（显式映射作品 10 主类至 `contract-v1` 9 大正交题材 + 非虚构/未知安全通用模板 `"GENERAL"`，存量旧书零配置即用，绝不强填玄幻）、`style`（合并临时覆盖后去重校验，**硬限 `1..2` 个互容标签**）、`pace`（`"SLOW" | "MEDIUM" | "FAST" | "BLITZ"`）、`dialogue`（`"SPARSE" | "BALANCED" | "DENSE"`）、`humor`（`0 | 1 | 2 | 3`）、`adherence`（`"STRICT" | "BALANCED" | "LOOSE"`，Tune 强制 `"STRICT"`）；
   - `beatRole?`：`"action" | "dialogue" | "atmosphere" | "reveal" | "setup"`；
   - `invariants`：由 `nbook.plot` 公开合同新增的 `pipelineBrief` 在同一已过 `gate.ts` 遮挡的读取视图内确定性产出的 `ChapterInvariant[]`（含稳定 `id`、`kind: "must_keep_fact" | "secrecy_gate" | "address_rule" | "ending_anchor" | "forbid_topic"`、已遮挡可见陈述与禁止点破项，绝不拷贝未揭晓底牌绕过遮挡，也不从自然语言反解 ID）。
2. **`StyleSpec`（四层结构化文风规格）**：
   - 对接 `.nbook/writing/style-snapshot.md` 与 `@notnotype/nb-style-distiller`（含叙事立场、10 条 S 级白话轴与手法、激活的临时切风 `scenePatch`、`≤ 6` 条忌讳红线与正向替代阀、以及支持通用模型 `excerpts` 精选范文与专精 Cadenza LoRA / `?view=tagger-lab` `micro_sentences` 极短锚句的双渲染形态）；整个起草与审修链锁存同一份 `StyleSpec` 快照（防止首请求后临时切风自动复原导致审稿拿旧尺误判）。
3. **`DraftSnapshot`（不可变候选快照、段落实例映射与确定性硬门）**：
   - 唯一身份 `snapshotId`（绑定 `runId + attempt + round`，显示名 `v0 / v1 / v2` 仅作界面展示，另存 `parentSnapshotId`、`contentHash`、投影版本与稳定段实例表 `paragraphs: Array<{ paraId, index, startOffset, endOffset, hash, lockedBy?: "human" }>`）；
   - `gate: DeterministicGateResult`（**Level 0 与 Level 1 强制共用的 0 Token 硬门**）：
     - `stopReasonOk`: 严格取 `ModelResponse.stopReason === "stop"`（`length / tool / error / aborted` 及空文本一律为 `false`）；
     - `thinkLeak`: 服务端流接收器前置跨 chunk 状态机实时剥离 `<think>...</think>`，剥离后仍残留未闭合思考伪影则判 `true`；
     - `rep12`: 剔除代码块与 Markdown 表格后，对 `charCount >= 400` 的正文按 Unicode 码点计算 `1 - unique_12grams / total_12grams`，**`rep12 < 0.10` 方为通过（`= 0.10` 判失败）**；
     - `periodicLoop`: 去标点与空白折叠后，检测长度 `[12, 160]`（含两端点）的连续或紧邻子串重复 `>= 3` 次；
     - `endingAnchorOk`: 核对题设章末停顿锚点（留白悬念不得强补）；
     - `hardPassed`: 上述结构硬指标全过才为 `true`（未过者严禁送审或落稿；截断或复读仅提供显式计费的至多 1 次受限重采样/续接且整稿重验）；`charCount` 与 `charRangeStatus: "ok" | "needs_author_decision"` 单列交作者裁决，不混同于崩溃硬败。
4. **`ReviewVerdict`（双尺审稿结构化裁决与宿主权威核销）**：
   - 剧情尺（只查承重墙、冲突推进与降智逻辑）与文风尺（`[MODE:DETECT_AI]`，只查句段病灶与 `keepSpans` 高光留白，严禁输出总分）各自返回状态 `complete | invalid | unavailable | skipped`；任一启用尺非 `complete` 时标记 `coverage: "incomplete"`（可供作者查看，禁止自动晋级）；
   - **宿主权威计算 `quoteVerified` 与 `pass`（绝不采信模型自填布尔值）**：正事实病灶在目标 `paraId`（及 `± 2` 邻段，支持中西文弯直引号/破折号/空白折叠归一化索引回映）内核对连续有效码点 `≥ 4` 且**段内唯一命中**（同句多现无法消歧或跨 Markdown 块结构者标 `ambiguous` 转人工；“漏写必备道具”等负事实绑定 `invariantId + 缺失范围`，禁伪造引文；无匹配幻觉批注直接作废）。
5. **`WriteAfterVerify`（文件真实落盘后的显式检查与入账候选契约）**：
   - 持久凭据绑定 `commitId + project + chapterId + savedBytesHash + snapshotId`；仅当编辑器/文件服务确认落盘成功后才生成，一旦后续文件哈希改变或被撤回即刻标 `stale` 过期，绝不自动重跑扣费；
   - **严禁定稿后静默后台跑 27 次 `plot.checks` 调用**：跨章深度体检（复用 `plotChecksContract.run` 既有按章排他入口、独立展示预算与取消，全程持项目租约至结算）与单次轻量设定候选提取均须作者显式触发；提取出的候选仅作带原句出处的差异预览，经 `nbook.canon` 既有 `preview → 浏览器 authorConfirm → publish` 作为一条署名 `{ kind: "task", name: "nbook.writing" }` 的修订发布（入账失败绝不回写或重跑正文）。

---

### 4.2 四区缓存安全编译、自适应推理预算与窄服务私密隔离

1. **双模式四区提示词装配与去重防污染**：
   - `nbook.plot` 公开 `pipelineBrief` 剥离 `selfReport`（根绝小说末尾吐出三栏自陈报告）、`instruction` 与 `target`（消除与 `.nbook/writing/notes-ai.json` 的新旧双注入；启动前核对 `instructionVersion`）；
   - **通用模型档**：Zone 0（`system`）放极简系统规约 + 四层 `StableBase`（预算不足时先保输出 `≥ 4096 tok` 与保密承重墙，优先裁剪例文，必要约束放不下时明示拒绝绝不静默丢弃）；Zone 1（`user` 首段）放 7 槽位控制串 + 无自陈 `pipelineBrief`；Zone 2 放 `VolatileTail`（防漂移短锚 + 锁存的临时切风 Delta + 本章 `notes-ai.json` + **仅当 `mode === "EXPAND" && (humor >= 2 || 轻快标签)` 时才注入的幽默条款**）；Zone 3 放本轮字数与口令；
   - **专精微调（Cadenza / LoRA）档**：严格按训练分布将 ~120 tok 系统词 + 连续 7 槽位控制串 + `≤ 3` 句极短语感锚句置顶（Zero Few-Shot）；
   - **Reviewer 与 Tune 独立瘦身请求**：文风 Reviewer 只吃 `≤ 400 tok` 的 `StyleAuditRubric`（不含 2400 字范文，同步携带临时切风豁免）；盲读试读者走独立白名单请求（零简报、零便签、零底牌）；Tune 只吃聚类后的 `<BEFORE>/<SELECTION>/<AFTER>` 窗口 + 已核销病灶 + `keepSpans` + 最小必要保密禁令（给“不得点名”而非真名）+ `ADHERENCE=STRICT`。
2. **自适应 `reasoning.off` 输出预算与新手单模型友好回退**：
   - 按 `ModelInfo.reasoning.off` 动态调整 Writer 参数：`off === "disable"` 传 `disableReasoning: true, maxTokens: 6144`；`off === "lowest"` 传最低 `effort` 并抬升 `maxTokens` 至 `Math.min(12288, maxOutput)`；`off === "none"`（强制思考模型）不强传 `disableReasoning` 并抬升 `maxTokens` 至 `Math.min(16384, maxOutput)`，无法留足 `4096` 正文空间时前置拦截提示换模或分段。
   - **开箱单模型零撞墙**：对齐首次引导只绑 `role:main` 的事实，内置 Level 1 预设 Reviewer 默认按 `["fast", "main"]` 顺序解析（未绑 `fast` 时透明回退 `main` 并在界面如实显示实际模型名；仅当用户在设置中显式指定某个未绑定角色时才报 `role-unbound`）。
3. **窄投影物理隔绝 `.nbook/writing/notes-private.json`**：
   - 资料读取器仅按固定枚举槽位读取 `charter.md`、`style-snapshot.md`、`style-overrides/` 与 `notes-ai.json`，对真实路径做目录包含校验拒绝符号链接越界，代码通路物理零接触 `notes-private.json`（“已屏蔽私密备忘条数”仅由浏览器作者本地视图统计展示，不随运行上下文传给后端模型层）。

---

### 4.3 邻段聚类逆序 Span 补丁、末版增量复核与单一写者落稿

1. **同一底稿邻段聚类 + 倒序拼回 + `keepSpans[]` 存活核验**：
   - 在不可变底稿上将同段及间距 `≤ 1` 段的已核销 `blocker` 聚类为单一 `<SELECTION>` 窗口（上限 `≤ 4` 段）；若病灶与 `lockedBy: "human"` 或已核销 `keepSpan` 区间相交，锁优先并向作者展示冲突，绝不擅自放宽为整段改写；
   - 整批窗口拿到替换文本后，先对窗口内所有不重叠 `keepSpans` 做**纯代码逐字存在性校验**（丢失则附缺失原句重试至多 1 次，仍丢失则放弃该窗口补丁保留原段并标待人工处理），再按原始 `[startOffset, endOffset)` **从后往前倒序拼接**，未命中段落、前置 YAML 头、批注标签与换行符 100% 逐字节保真。
2. **末轮增量复审与防退化回滚**：
   - Tune 产出 `v1`（或 `v2`）后，先过 `DeterministicGateResult`，再由双尺对改动窗口及受影响 `invariants` 做增量复核；按稳定问题键比较集合，只要硬门失败、引入任何新 `blocker` / 新泄底、或 `blocker` 总数未严格下降（振荡），立即将推荐快照回退至上一合规版并终止循环。
3. **整章预览扩展 `chapter-draft.ts`、单一写者落稿与四级找回体系**：
   - 在 `@notnotype/nb-markdown/editor` 独立建设 `chapter-draft.ts`（不混用短选区 `inline-draft.ts`）：已封口段落按稳定段键固定 DOM（流式每帧 `O(1)` 仅更新末段）、使用完整 `MarkdownCodec` 保留标题/分割线/方言、不吞非覆盖区按键与 IME（作者编辑原稿即解除预览绑定并标“原稿已变，请先对照”）；
   - **单一写者落稿**：① 在开着的绑定编辑器窗口点击采纳（Level 0/1 主路径）：等 IME 组字结束、结算视图后，由编辑器以单次 `closeHistory` 事务写入并经编辑器同一保存队列落盘（`Ctrl+Z` 一步退回）；② 跨页/后台受控提交路径：先经 `DocumentCoordinator.save` + `begin` 结算并冻结编辑器保存、核对磁盘基线（基线已变则转入三方对照预览逐处选择，绝不盲写），再由服务端带 `ChangeGroup` 单点调用 `projectFilesContract.write` 落盘，并扩展 `nbook.history` `Reverter.latest` 识别 `actor = { kind: "system", source: "nbook.writing" }` 的分组修改，自动点亮纸顶「助手改过 · 撤回这一轮」；两条路径严格二选一，绝不双写。
   - **定稿即交棒**：`v0 / v1 / v2` 仅用于采纳前的候选比较；采纳落盘后候选切换即封存只读，后续找回文字按职责清晰分归编辑器 `Ctrl+Z`、纸顶「撤回这一轮」（`nbook.history` 三方合并撤回）与「版本历史」（整版恢复）。

---

## 五、全生态衔接边界与系统影响

### 5.1 全生态模块协同矩阵

| 模块 / 规范 | 协同契约 | 隔离红线 |
|---|---|---|
| [`nbook.inline-ai`](../specs/workbench/inline-ai.md) | 保留选区微改、批注改写与段中短续；共享窗口绑定 `project` 固定缓存键修复；空章、文末 `foot` 与 `/` 拍点成章无感路由至 `nbook.writing`。 | 同文档同时只允许一个预览占位者；不按输出字数中途静默跳档。 |
| [`nbook.plot`](../specs/plot/brief.md) / `nb-canon` | `plotWorldContract.pipelineBrief` 输出无自陈简报与已遮挡 `ChapterInvariant[]`；`plotModelContract` 补 `project` 分离 `ledger` 与 `blind-reader` 缓存键；入账走 `canon` `preview → authorConfirm → publish`。 | 起草审修期零世界写入；盲读者零简报零底牌；定稿后绝不静默自跑 27 次 `plot.checks`。 |
| [book-genesis-notes-and-style-ecosystem.md](book-genesis-notes-and-style-ecosystem.md) | 窄服务只读 `.nbook/writing/` 白名单资产与 `@notnotype/nb-style-distiller`（旧书缺目录时平滑走零配置通用契约）；顶缘档位入口与文风印章合流。 | `notes-private.json` 全链路物理 0 出站；不造 `nbpipe1:` 第三市场口令。 |
| [`nbook.models`](../specs/models/service.md) | 内置预设默认走 `main` 与 `["fast", "main"]` 顺序解析保单模型新用户开箱即用；项目层配置仅存逻辑角色 ID。 | 显式锁定的角色未绑时严格报 `role-unbound`；`user` 层私有 `providerId/modelId` 禁写 `.nbook/`。 |
| [`nbook.tasks`](../specs/workbench/background-tasks.md) & `nbook.bots` | 宿主同步内存投影 `≤ 100` 行任务，`waiting` 行 `stoppable: false`，贡献 `nbook.workflow.open` 路由回绑定作品现场；星璃 `< 500` 字试笔直接回复，写整章调工具并渲染两行持久回执卡。 | 无本人新消息游标核验或窗口点击，任何工具/MCP/模型不得代答人工门或调高预算。 |
| `packages/cosmos` | 现有 `registerWorkflowJob`、`SqliteWorkflowBackend` / `Timers` / `Signals` 100% 零破坏兼容，后续可直接复用 `@notnotype/nb-workflow-ui` 含 `BatchGroup` 的通用运行视图。 | 不向 `cosmos` 强套小说 10 条历史清理或写作角色策略。 |

### 5.2 系统影响与工程接线门禁清单

- **存储与隐私**：运行库位于 `<状态根>/workflow/runs.sqlite`（未启动不创建），诊断与遥测只记流程 ID、状态、错误码与计数，绝不含草稿文本。
- **工程必改机检清单**：
  1. `packages/nb-workflow/package.json` & `LICENSE`：许可对齐 `AGPL-3.0-only`，导出 `./protocol`；
  2. `packages/neuro-book/package.json` & `src/server/dev/watch.test.ts`：后端 `dependencies` 加入 `@notnotype/nb-workflow` 并同步 `backendWatchRoots`（Phase 2 前端 `@notnotype/nb-workflow-ui` 放 `devDependencies`）；
  3. `packages/neuro-book/src/architecture.test.ts`：`PACKAGE_SIDES` 逐子路径精确全等登记；跨插件严禁深引对方 `core/` 或 `backend/`；
  4. `packages/neuro-book/src/manifest.ts`、`src/server/plugins.ts`、`src/server/server.test.ts`、`src/plugins/plugins/shared/builtin-names.ts`（含测试与中英目录）：登记 `nbook.workflow` 与 `nbook.writing`；
  5. `packages/nb-site-telemetry-contract/src/manifest/usage.ts`：因 `USAGE_V3` 已随 `v0.21.4` 发布冻结，按“只加取值”新建 **`USAGE_V4`** 纳入 `nbook.workflow` 与 `nbook.writing`（与 `telemetry/owners.test.ts` 对齐）；
  6. Phase 2 UI 落地时同步接入 `src/plugins/lab/web/component-index.ts`、`src/web/tailwind.css`、`scripts/ci/check-documentation.ts`（`COMPONENT_BARRELS`）、`scripts/ci/component-inject-tags.ts` 与 `plugins/commands/shared/registry.ts` 命令域。

---

## 六、分期实施路线图、验收门禁与对 Spec 的预期改动

### 6.1 分期实施路线图

1. **Phase 1（本轮落地：正式 Spec + 微内核协议与缓存/重试止血 + `nbook.workflow` 宿主 + `nbook.writing` 引擎底座与 P0 回归单测）**：
   - 完成 `nb-workflow/protocol` 零 `node:*` 抽离、流式 `emitDelta`、`runBoundedLoop` 与 UTF-8 帧切分；修复 `omp.ts` 跨协议 `maxHttpAttempts` 硬拦截与 `cacheRetention` 透传；补齐 `inline-ai`、`plotModelContract` 作品隔离缓存键、`plotWorldContract.pipelineBrief`（去自陈 + 导出已遮挡 `ChapterInvariant[]`）及 `nbook.history` `Reverter.latest` 识别；
   - 落地 `nbook.workflow` 宿主（持久受理瘦回执、`concurrencyKey`、串行预占、持久写未决围栏、原子选稿）与 `nbook.writing` 后端核心（5 大领域合同、0 Token 硬门、邻段聚类逆序 Span 补丁 + `keepSpans` 核验、窄投影物理零出站 `notes-private.json`、Level 0/1 闭环与末版增量复核），全套 P0 边界硬回归单测全绿，归档 `writing.book-start`。
2. **Phase 2（`@notnotype/nb-workflow-ui` 3 席同题视觉盲评 → 独立包 + `/lab` 落地）**：
   - 先做设置表单仓库外 `free-design` 自由设计对照；再以《星瑕》既有章节及已标注来源的扩展长稿真实样本制作 3 席可交互活原型（重点验证：能否一步停对所见版本、找回草稿、看懂病灶校样、分清本次与默认作用域及费用边界），经 `nbdev` 评审板拍板后实装 `@notnotype/nb-workflow-ui`（含 `BatchGroup` 叠卡舱与至少 1 个非写作通用夹具）并通过 `/lab` 12 项门禁。
3. **Phase 3（稿纸 `chapter-draft.ts` 接线、单一入口路由、真实模型样章标定与实机 E2E）**：
   - 对齐 `@notnotype/nb-style-distiller` 排期，实装 `nb-markdown` `chapter-draft.ts` 整章装饰层、`scroller` 外层顶缘运行轻胶囊、右岛审校子页签、文末 `foot` / `/` 单一入口路由与星璃两行持久回执卡；经授权运行 `*.llm.test.ts` 配对标定 0/1/2 轮实锤修复率、误改锁区率、p50/p95 分阶段延迟与真实缓存读写账单，完成亮暗双态实机 E2E。
4. **Phase 4（四阶段结构化自定义设置表单与跨场景复用）**：
   - 落地设置页 `≤ 760px` 四阶段工序开关表单（配只读工序轨预览），并将宿主与 `@notnotype/nb-workflow-ui` 横向复用到全书增量体检、拆书流水线与 `packages/cosmos` 情报研报检视。

### 6.2 对 Spec 的改动清单

1. **修订并晋升 [`docs/specs/workflow/host.md`](../specs/workflow/host.md)（`workflow.host`）**：纳入首包前持久受理与瘦回执去重、`(project, concurrencyKey)` 互斥、串行调用预占与默认花费只记不拦、流式 UTF-8 有界帧与 `reset` 续接、候选快照原子选稿、持久化写未决围栏及 `TaskProvider` 同步上限规则。
2. **归档 `docs/archived/specs/writing/book-start.md`**：从 `docs/specs/README.md` 摘除登记，同步更新 [`docs/specs/writing/book-opening.md`](../specs/writing/book-opening.md) 引用指向 `writing.pipeline`。
3. **新建 [`docs/specs/writing/pipeline.md`](../specs/writing/pipeline.md)（`writing.pipeline`）**：定义 `nbook.writing` 的输入、5 大领域合同、共同硬门、双尺审稿与邻段聚类逆序补丁、末版复核回滚、单一写者采纳、窄投影私密零出站及定稿后显式 `Write-After-Verify` 行为。
4. **新建 [`docs/specs/ui/workflow-view.md`](../specs/ui/workflow-view.md)（`ui.workflow-view`）**：定义 `@notnotype/nb-workflow-ui` 领域无关受控视图、含 `BatchGroup` 的结构化轨道、窄屏列表-详情切换、无障碍与令牌门禁合同。
5. **联动更新 [`docs/specs/workbench/inline-ai.md`](../specs/workbench/inline-ai.md) 与 [`docs/specs/workspace/history.md`](../specs/workspace/history.md)**：补充章级起稿按尺度路由衔接与 `latest` 对 `nbook.writing` 分组写入的撤回认领。

---

## 七、关键取舍定案汇总（原待定项，已由开发者拍板关闭）

无未决待定项；原 5 项关键取舍已结合双顾问审查意见全部拍板定案，详见第八节决策记录。

---

## 八、决策记录

- **2026-12-26 · 开发者决定（Item #160）**：正式批准本提案，全量吸收双顾问（Gemini Carbon + GPT-6.3 Astra）全部 P0 安全护栏、4 项反过度设计减法，并按以下 5 项修正推荐组合定案冻结：
  1. **写作景承载与单一入口路由**：平时保持沉浸稿纸零常驻顶栏；运行中与待采纳态在 `scroller` 外层顶缘挂载不占文档流高度的轻浮动作胶囊（早停明写“采用初稿 / 采用第 N 稿”并锁死所见 `snapshotId`），审校详情并入写作景既有右缘互斥体系（右岛「本章剧情」子页签/按需右视图，不开第五浮窗），并按创作尺度统一接管空章、文末 `foot` 与斜杠 `/` 章级起稿入口。
  2. **精修轮次、粒度与末版复核**：Level 1 默认最多 `1 轮`、硬顶 `2 轮`；强制采用同一底稿邻段聚类、逆序拼回的 `Tune` Span 级局部外科补丁 + `keepSpans[]` 程序逐字存活核验 + 修补后硬门与同尺增量复核（退化或振荡自动回退，2 轮未清转人工，所有档位均先出预览、由单一写者显式采纳落稿）。
  3. **独立 UI 包命名与边界**：命名为 `@notnotype/nb-workflow-ui`（`private: true`, `AGPL-3.0-only`），剥离一切小说专属字段回 `nbook.writing` 注册表注入，采用含 `BatchGroup` 叠卡舱的零依赖结构化书案工序轨；砍掉 `LayoutEnginePort`（`elkjs`）、重型连线编排画布与 `nbpipe1:` 第三市场口令。
  4. **旧分支处置与既有拍板继承**：不整支合入 `w70-t03-workflow` / `w70-t07-book-start-ui`；`nb-canon` 5 条还原依赖修复链独立审计；干净移植 `nbook.workflow` 宿主租约与持久化写未决围栏精华并继承 2026-12-20 已拍板规则（花费默认只记不拦、`manual` 隐藏稿纸新生成入口但保留后台任务处置与显式命令且未用不建库、严禁无作者新消息/点击擅自代答人工门）；正式归档废止 `writing.book-start`。
  5. **推进顺序**：先行冻结 P0 安全回执与正式 Spec、落地 Phase 1 后端引擎底座与硬回归单测，同时独立派发 `@notnotype/nb-workflow-ui` 的 3 席同题视觉盲评，待盲评定调与 `@notnotype/nb-style-distiller` 对齐后依次推进 UI 实装与稿纸端到端接线。

- **2026-12-27 · 开发者决定（Item #160 全局拉远修订）**：基于全仓拉远架构审计，对 4 项顶层架构取舍全选推荐方案 A（详见第九节），保留 `master` Phase 1 扎实底座并新增 **Phase 1.5 通用化收口**，同步修订并解除旧版“永久禁止受控 `subagent` 步骤”与“仅限竖向工序列表”的局部过窄约束，冻结 Phase 2.5 `workflow_orchestrate` 动态编排契约。

---

## 九、2026-12-27 全局拉远修订（Phase 1.5 通用化与双入口统一）

### 9.1 四项顶层架构拍板结论

1. **保留 Phase 1 底座 + 补齐轻量 Phase 1.5 通用化收口**：不回滚 Phase 1 底座（SQLite 持久受理与瘦回执、`concurrencyKey` 细粒度互斥、串行预算预占、持久化未决写围栏、UTF-8 帧切分、`omp.ts` 跨协议单次尝试拦截、`nbook.writing` 硬门与逆序补丁），直接在之上补齐通用活态图谱数据面、`flow.map` / `flow.loop`、统一目录与 Agent 一等工具面、受控 `subagent` 能力位与 4 个轻量世界推演锚点。
2. **双触发入口 + 动态编排两步走**：
   - **Phase 1.5（立即落地）**：打通「统一工作流目录（`FlowDefinition.catalog`）+ 4 个 Agent 一等工具（`workflow_list`、`workflow_run`、`workflow_status`、`workflow_stop`）」，实现确定性复用流（含写作管线 `nbook.writing.*`）的 App UI 与 Agent 双入口触发，并严守 Agent 工具不得代落盘正文、不得代答人工门、不得擅自提预算的铁律；
   - **Phase 2.5（本节冻结契约，紧跟 UI 盲评与写作闭环落地）**：补齐 Agent 临时脚本动态编排 `workflow_orchestrate`（Code-as-Workflow），与轻量本地数据处理工具 `nbook.agent.eval` 形成清晰分层。
3. **按工作流策略开放受控 `subagent` 能力**：高频单章写作管线（`nbook.writing`）继续坚守 `capabilities: { subagent: false, tool: false }` 的无会话单次模型调用快路径与缓存命中优势；`nbook.workflow` 宿主层不再永久自阉，改为按 `FlowDefinition.capabilities.subagent` 显式声明放行受控 `subagent` 步骤，并与模型步共享同一同步预算预占、运行 `AbortSignal` 一键停止、审批透传与活态图谱遥测。
4. **全面对齐通用活态拓扑图数据面与世界推演锚点**：
   - `@notnotype/nb-workflow/protocol` 导出零 `node:*` 的通用活态图谱 IR（`WorkflowGraphNode`、`WorkflowGraphEdge` 含 `normal / fork / join / loop_back`、`WorkflowGraphSnapshot`、`WorkflowGraphNodeDetail`、`kind: "graph"` 有界流帧）；
   - `nbook.workflow` 宿主暴露 `graph({ project, run })` 与 `nodeDetail({ project, run, nodeId })` RPC，持久化 `durable` 运行图谱确保重启/重放零丢失，修复 `round` 真实注入并补齐 `flow.map`（`<= 4` 展开并行 + `fork/join`、`> 4` 折叠 `batch` 叠卡节点）与 `flow.loop`（真实 `round`、`loop_back` 回边与退出原因）；
   - 预留 4 个轻量世界推演与多域锚点：`WorkflowGraphNode.actorTag?`、`WorkflowStageUnit(bounded_loop).loopKind?: "reflect" | "tick"`、`WorkflowCandidateSnapshotRef.branchId?` / `artifactKind?`、受控 `subagent` 能力位。后续 `@notnotype/nb-workflow-ui` 盲评转向「纸墨风原生 SVG 活态拓扑图 + 点击节点检视器 + 轻量领域插槽」，强制用写作管线、头脑风暴/Agent 编排、世界推演/批量巡检三类异构夹具同场验收。

### 9.2 正式冻结：Phase 2.5 `workflow_orchestrate` 动态编排契约与安全红线

为避免 Agent 临时多步编排继续割裂在瞬态 `eval` 与对话手搓 `agent_spawn` 之间，同时根绝旧版同进程 `new Function` 的安全与崩溃风险，正式冻结 Phase 2.5 `workflow_orchestrate` 的执行契约如下：

1. **工具入口与参数边界**：
   - 工具 ID：`nbook.workflow.orchestrate`（`providerName: "workflow_orchestrate"`，`effect: "exec"`，与 `nbook.agent.eval` / `nbook.agent.shell` 一致，确保在 `approvalMode: "allow-writes"` 下仍强制进入用户审批门；`book: true`，不开放无审批自动放行）。
   - 输入形状：
     ```ts
     interface WorkflowOrchestrateInput {
       readonly project?: string;
       readonly requestId?: string;
       /** 给人看的本次编排标题（进后台任务清单与活态图标题）。 */
       readonly title: string;
       /** 编排目标与结构摘要（展示在强制审批卡首屏，供作者一眼看懂将执行什么）。 */
       readonly summary: string;
       /** 受控 ESM 异步编排脚本体：接收白名单 `wf` 与只读 `input`，返回最终结构化摘要。 */
       readonly script: string;
       /** 传给脚本的只读 JSON 输入。 */
       readonly input?: JsonValue;
       /** 建议调用次数上限（宿主按全局硬顶向下夹取，不可突破安全上限）。 */
       readonly maxCalls?: number;
       /** 声明拟调用的白名单工具名与子代理 Profile 名（用于审批卡预检与运行期白名单锁定）。 */
       readonly declaredTools?: readonly string[];
       readonly declaredProfiles?: readonly string[];
     }
     ```
2. **强制进程级隔离沙箱（复用 `eval/kernels.ts` 基础设施）**：
   - 编排脚本**严禁**在服务端主进程以 `new Function` / `eval` 同进程执行；必须复用 [`packages/neuro-book/src/plugins/agent/backend/eval/kernels.ts`](../../packages/neuro-book/src/plugins/agent/backend/eval/kernels.ts) 已验证的独立 Bun 子进程进程组隔离基础设施（`detached: true`、`--no-env-file`、进程组 `SIGKILL` 整组回收、看门狗自收、双向 IPC + 双管道排空与严格握手超时）。
   - 隔离进程仅注入只读 `input` 与白名单异步 RPC 代理对象 `wf`（不注入宿主机凭据、不开放直连模型 SDK、不提供 `process.env` 敏感密钥）：
     - `wf.step(label, fn)`：确定性编排记录点（自动落盘重放账本并生成 `action` 节点）；
     - `wf.tool(name, args)`：经宿主 IPC 转发至 `nb-harness` 既有工具执行链，受 `declaredTools` 锁定与会话原审批规则约束；
     - `wf.model(label, req)`：经宿主 `nbook.workflow` 同步串行预占预算、固定作品缓存键与跨 chunk 剥离器发起单次模型调用；
     - `wf.subagent(label, { profile, prompt, input?, outputSchema? })`：仅允许调用 `declaredProfiles` 白名单内的 Profile，共享同一运行预算、取消信号与审批透传；
     - `wf.all(branches)`、`wf.map(items, fn, { concurrency?, label?, actorTag? })`、`wf.loop({ id, label, maxRounds, hardCap?, loopKind? }, fn)`、`wf.ask(spec)`、`wf.snapshot(artifact)`。
   - **零手工埋点成图**：脚本无需任何手写绘图指令，上述 `wf.*` 调用自动由 `nbook.workflow` 宿主实时投影为标准 `WorkflowGraphSnapshot`（含 `fork / join / loop_back` 边、`BatchGroup` 叠卡节点、真实 `round` 与节点 I/O 检视详情），与确定性复用流共用 100% 同一套活态图视图。
3. **不可逾越的安全与信任红线**：
   - **每次强制审批**：`workflow_orchestrate` 声明为 `effect: "exec"`，在 `ask` 与 `allow-writes` 审批模式下均强制进入用户审批门（绝不支持 `agentAccess: "allowed"` 免审，仅 `yolo` 或显式用户权限规则遵循统一权限体系，或叠加专门审批闸门），审批卡固定展示 `title`、`summary`、`declaredTools` / `declaredProfiles`、有效调用次数上限与脚本文本预览。
   - **硬顶护栏**：运行默认 `durability: "durable"`，写入 `origin: sessionId`；调用总次数受宿主硬顶夹取（即使脚本请求更大 `maxCalls` 亦强制截断），单次运行受总时长看门狗与 `AbortSignal` 整组进程强杀保护。
   - **严禁越权落盘与代答**：脚本与 `wf.*` 代理永远不提供绕过作者确认的静默正文写盘、代答 `wf.ask` 人工门或自我调高预算上限的接口；需要修改作品文件时必须走 `wf.tool` 正常写审批链或产出候选快照供作者在界面采纳。
