---
schema: nbook.proposal/v1
status: draft
created: 2026-12-26
decided: null
supersedes: []
superseded-by: null
specs: []
adrs: []
---

# `nb-workflow` 重构（含独立可视化 UI 包 `@notnotype/nb-workflow-ui`）与敏捷写作管线实现方案

本提案统一规划 NeuroBook 工作流微内核 [`packages/nb-workflow`](../../packages/nb-workflow/package.json) 的架构演进、零宿主耦合独立可视化组件包 `@notnotype/nb-workflow-ui` 的分包与交互设计，以及面向长篇小说创作的主线敏捷写作管线（`nbook.writing`）端到端契约。方案全面吸收文风实验室（`neurobook-style-lab`）的 `contract-v1` 实战架构与实测经验，并与已定案的 [开书体系、作品元数据、创作便签与文风生态](book-genesis-notes-and-style-ecosystem.md)、[模型角色的后端契约](model-roles-contract.md) 及 [统一后台任务](unified-background-tasks.md) 无缝闭环。

---

## 一、背景、问题诊断与设计铁律

### 1.1 问题诊断

当前主线（`v0.21.4`）已具备世界引擎（`nb-canon`）、写前确定性简报与写后窄问题体检（`nbook.plot`）、行内微尺度改写（`nbook.inline-ai`），并已定案四层 `style.md` 与双轨创作便签（`notes-ai.json` / `notes-private.json`），但在**通用工作流引擎、可视化交互层与整章级正文生产闭环**三个层面上仍存在结构性缺口：

#### （1）现行 `nb-workflow@0.1.2`（及未合入分支 `notnotype/w70-t03-workflow`）缺少 6 大核心能力

1. **缺零开销单节点直出快路径**：`WorkflowRunner.start` 强制走 `createRun`、每步全量序列化 `WorkflowRunState` 写 SQLite、终态再写 SQLite（至少 3 次阻塞写事务），不支持首包前零落盘阻塞的单 Writer 极速直出通道。
2. **缺可序列化声明式有界循环图（Bounded-Cycle Graph）与持久化图状态**：现行工作流仅认黑盒 JS `async (wf, input)` 函数，循环只是函数体内的原生 `for/while`；无图节点与有界回边声明、无内核级最大轮次硬熔断；静态投影 `skeletonMermaid` / `extractCfg` 画不出循环回边（且 `extractCfg` 动态拉入约 9 MB `typescript` 编译器，曾触发打包 OOM）；动态 `wf.chart` 事件未持久化进 `WorkflowRunState`，进程重启后图状态即刻清零。
3. **缺节点端口与 `resume` 回答的 TypeBox 强类型契约**：内核仅认递归 `JsonValue`（在跨进程 DTO 与 Vue `ref<T>` 中易触发 `TS2589` 类型深度溢出），`runner.resume(runId, answers)` 对外部传入载荷零 Schema 校验，脏回答一旦写入 `journal` 会导致后续重放永久卡死（未合入分支只在宿主外层补了提问校验，内核端口仍无类型边界）。
4. **缺实时非日志化 Token 流透传**：`ActivityExecutionContext` 与 `WorkflowEvent` 只有活动开始与活动结束落盘后的粗粒度事件，无瞬态 `delta` 流通道；本地未合入分支 `notnotype/w70-t03-workflow` 的 `steps.ts` 也直接将 `resolution.call` 的 `onDelta` 硬编码为 `() => undefined`，导致长章生成期间界面只能盲等数十秒。
5. **缺局部单节点重跑与不可变轮次草稿回滚**：`runner.rerun(runId)` 仅支持用完全相同的输入从第 0 步重放（对 `completed` 运行 100% 命中缓存空跑，对 `waiting` 直接抛错）；不支持“保留初稿仅换指令重跑 Reviewer/Tune”，也缺少按轮次归档的不可变草稿账本供随时切回初稿。
6. **缺语义化配置与创作上下文快照版本化**：`definitionManifestHash` 直接对 `def.run.toString()` 计算 SHA-256，编译产物改一行注释或优化两个提示词标点就会令停在跨天等待中的在途运行全部报 `WorkflowDefinitionNotFoundError`；同时缺少对模型角色解析结果、`style-snapshot.md` 指纹、`notes-ai.json` 摘要与 `worldVersion` 的结构化快照锁存。

#### （2）旧版 Workflow UI 为何丑、重度耦合且不可演进

对 `packages/neuro-book-legacy` 第二代工作流气泡（`AgentWorkflowBubble.vue`、`WorkflowRunVisuals.vue`、`workflow-run-vm.ts`）与 `packages/nb-workflow/demo` 的源码复盘表明，旧 UI “丑”在骨相而非表皮配色：

1. **服务端硬编码暗色 Hex 拼接 4 张 Mermaid 工程监控图**：后端用字符串硬拼 `graph LR` / `sequenceDiagram` 并写死 `fill:#33200f,stroke:#d97706`、`fill:#14261a,stroke:#2ea043` 等暗色字面量，前端直接 `v-html` 渲染 Mermaid `neutral` 工业流程图。在亮色暖宣纸主题下出现刺眼的焦黑/深绿断层，节点与连线随轮次增长缠绕成低配 DevOps 监控网，毫无文学软件器物感。
2. **窄气泡内平铺 6 个同级工程 Tab + 大段括号图例说明书**：在聊天气泡内塞入 `状态机 / 对话流 / 时间线 / 直播卡片 / 关系图 / 执行图` 6 个同级 Tab，每个 Tab 顶部附带 40–60 字灰色括号图例（如“体育场=用户参与点，橙=有执行线停留”），直接违背 [`design-language.md`](../../packages/nb-ui/docs/design-language.md)“界面不靠说明文字解释自己”的原则，却把真正的审稿意见截断为 40 字或丢进末尾原始 `JsonViewer`。
3. **四层套娃圆角框与典型 AI Slop 噪音**：单个气泡纵向堆叠 6 个 `rounded-lg border` 方框、内部再套 2–3 层同半径子框（违背同心圆角递减与表面双轴规范），顶栏铺满 `job xxx`、`run xxx`、`wait:true` 等 `10px` 工程胶囊，审批面板滥用 `border-left` 彩色粗条与整卡刺眼警示黄底。
4. **终态拍扁跳动、多处高频狂闪与展示操作上下撕裂**：运行一完成立刻把 360px 图区设为 `false` 拍扁，造成聊天流剧烈跳动；并发节点各自手写 `1.2s infinite` 透明度闪烁；`wf.ask` 在气泡内画只读黄卡、又在输入框上方另起黄底裸 `<input>` 面板，视线与焦点上下割裂。
5. **绑死宿主 Store 与轮询，零可视化管线配置界面**：组件内部直接导入 Nuxt Store、`$fetch` 定时轮询与服务端私有类型，无法在 Component Lab（`/lab`）独立挂载；且完全没有面向作者的速度/质量切换与管线配置界面。

#### （3）主线整章写作尚未闭环的缺口

当前主线上不存在 `nbook.writing` 插件：[`nbook.inline-ai`](../specs/workbench/inline-ai.md) 只负责选区 `≤ 4000` 字、单次产出 `150–400` 字的句段微改；`nbook.bots`（写作搭子星璃）的系统提示词仍教模型在多轮会话 `eval` 里手跑 `canon.brief` → 写文 → `canon.writeChanges` → `canon.runCheck`。此前实测已证明，让多轮 ReAct 工具型 Agent 写单章并记账会触发多达 **20 次工具往返**（19 次在读程序本可一次性备齐的固定上下文），既烧空上下文又极慢。主线亟需一条遵循**「程序确定性备料、模型单次流式生成、程序前置硬门校验、按需局部外科精修」**的正式写作管线。

---

### 1.2 当前行为与实证基线

1. **主线底座与半合入分支核查**：
   - `@notnotype/nb-workflow@0.1.2` 的 `./bun-sqlite` 存储层、`AskSpec.ref`、`runner.release()` 与 `planned` 草案 [`docs/specs/workflow/host.md`](../specs/workflow/host.md)、[`docs/specs/writing/book-start.md`](../specs/writing/book-start.md) 已合入 `master`，但主线仅 `packages/cosmos` 在后端用它跑单步情报作业。
   - 本地未合入分支 `notnotype/w70-t03-workflow`（`787761e75e`）实现了初版 `nbook.workflow` 服务端宿主（含租约按步借还、`#unsettledWrite` 写超时未决围栏、`nbook.tasks` 桥接）、四阶段 `nbook.book-start` 以及 `nb-canon` 依赖还原修复（`8fbaac37ca`）。与此同时，`master` 已合入无状态四幕开书 [`docs/specs/writing/book-opening.md`](../specs/writing/book-opening.md) 并于 `2026-12-25` 接受了统一开书提案 [book-genesis-notes-and-style-ecosystem.md](book-genesis-notes-and-style-ecosystem.md)，使 `nbook.book-start` 的开书职责被正式取代。
   - 主线 [`packages/nb-harness/src/kernel/model/omp.ts`](../../packages/nb-harness/src/kernel/model/omp.ts) 已支持将 `meta?.session` 映射为 `promptCacheKey`（实测固定键前缀命中率 `99.9%`，缺省随机 UUID 为 `0%`），但当前 `nbook.inline-ai`、`nbook.plot` 与未合入的 `nbook.workflow` 调用模型时均漏传了 `meta.session`。
2. **StyleLab（`neurobook-style-lab`）实测数据与 5 条真实硬坑**：
   - **收益与轮次边界**：在 135 章全协议改文实测（Item #100）中，对初稿追加 **1 轮** 定向改文即可将 JEVnovel-4 AI 味均分从 `0.1290` 显著压至 `0.0926`（Wave 3 96 章实测 `0.1078`，A100 8 并发约 10 秒/章）；在 Gemma-4-31B 黄金 LoRA 单轮 4096 整章实测（Item #102）中，单轮直出关闭思考即可达 `10/10` 正常停章（EOS）、`0/10` 复读。实测证明：**1 轮定点修稿即可拿走 80% 以上质量收益（约 `1.15×–1.5×` 成本）；超过 2 轮边际收益骤降，且显著抬高过拟合与文风改僵风险**。
   - **5 条必须正面规避的实测硬坑**：
     1. **坑 1（AI Reviewer 严重偏心 AI 腔）**：人机同题盲测中，未经约束的大模型工艺裁判在 **95.8%（23/24）** 样本上判 AI 胜过真人作家（偏爱工整四平八稳句式，惩罚真人口语断裂与留白）。严禁拿模糊总分逼写手改稿。
     2. **坑 2（死循环烂稿骗过神经打分器）**：实测中陷入 55 轮死循环的崩溃稿反而拿到了 JEVnovel-4 全场最优分 `0.0462`。任何神经网络审稿前必须先过确定性硬门。
     3. **坑 3（输出截断与激进采样退化）**：中文整章 `1280 token` 预算实测 `48/48` 全被腰斩（单章输出预算必须 `≥ 4096 token`）；激进 `min_p`（如 `0.06`）会将候选词压塌至 1–3 个诱发死循环。
     4. **坑 4（指令打架与幽默条件泄露）**：`STYLE` 槽位塞入超过 2 个矛盾标签、或把吐槽规则无条件注入严肃正剧章会直接毁稿。
     5. **坑 5（整章笼统批注导致修一处坏两处）**：让写手看自由长评重写全章，极易把刻意留白的悬念（“不知谁离开”）改写坐实（“看见甲离开”），冲垮伏笔与保密边界。

---

### 1.3 目标与非目标

#### 目标
- **重构 `@notnotype/nb-workflow` 为轻量双模持久微内核**：同时支持零阻塞单节点流式直出快路径（Level 0）与可序列化声明式有界循环图（Bounded-Cycle Graph），实现持久账本与瞬态 Token 流分离、TypeBox 端口校验、三维预算硬熔断与局部单节点重跑，并修复主线 `ompCall` 的 `promptCacheKey` 透传漏点。
- **新建零宿主耦合独立可视化包 `@notnotype/nb-workflow-ui`**：完全复刻 [`packages/nb-agent-ui`](../../packages/nb-agent-ui/package.json) 独立分包范式，零 `node:*`/`bun:*` 污染，以「书案工序轨 + 有界循环胶囊环 + 展开式详情抽屉」取代 Mermaid 与自由连线网格，并在 Component Lab（`/lab`）独立运行与受机检守卫。
- **打通主线 `nbook.writing` 敏捷写作管线**：冻结与 StyleLab `contract-v1` 及四层 `style.md` 完全兼容的 5 大领域对象，落地 Level 0（默认单 Writer 极速直出）至 Level 3（纯声明式工序编排）四档体系，与编辑器原子撤销栈、`nbook.plot` 简报/体检及 `.nbook/writing/notes-{ai,private}.json` 严密咬合。

#### 非目标
- 不把 `nb-workflow` 膨胀为带 Cron 调度、分布式多机队列、BPMN XML 或任意 JS 动态沙箱（`vm` / `new Function`）的重型工作流平台。
- 不在写作软件中引入 `@vue-flow/*`、`mermaid` 或 `dagre` 去做 Dify / n8n 式的自由拖拽电线接线板。
- 不在中间草稿或未经用户确认前自动改写磁盘章节正文或静默写入 `nb-canon` 世界设定/伏笔账本。
- 不在任何工作流节点、审稿器或外部 MCP 工具中读取 `.nbook/writing/notes-private.json`。

---

### 1.4 不可违背的 6 条设计铁律

1. **铁律一：默认极速敏捷（Speed-First by Default）**
   开箱默认锁定 **Level 0 单 Writer 流式直出**（关闭思考、零额外审稿往返、首包前零阻塞写库，TTFT `< 2.5s`），让日常 90% 的连载写作保持零打扰伴读心流；追求精修质量时，由作者在现场轻浮层或设置页显式切入有界循环（或对单章完稿后点一键「精修一遍」）。
2. **铁律二：先确定性硬门、再神经审稿（Deterministic Gate Before Neural Critic）**
   任何草稿进入神经网络 Reviewer 或呈交定稿前，必须先通过 **0 Token 纯代码确定性硬门**（EOS 正常停章、`12-gram` 复读率 `rep12 < 0.10`、无 `12–160` 字 `>= 3` 轮周期循环、思考标签零泄漏、字数区间核对）；且 Reviewer 产出的每条病灶引文必须经程序 **`≥ 4` 码点精确原文子串核销**，严禁模糊总分评判，彻底封死 95.8% AI 裁判偏心坑与死循环骗高分坑。
3. **铁律三：Span 级局部修稿 + `keepSpans[]` 护体（Surgical Span Patching Only）**
   严禁将自由长文读后感丢给 Writer 重刷整章。审稿拆为「剧情/承重墙尺」与「`[MODE:DETECT_AI]` 文风/去 AI 味尺」两把结构化窄尺，显式标出精彩高光句 `keepSpans[]`；修稿节点（Tune）默认仅接收病灶段落 `<BEFORE>/<SELECTION>/<AFTER>` 窗口做外科手术替换，未命中病灶的正文段落由宿主程序字节级原样锁定，只修病灶、不毁文气与悬念。
4. **铁律四：不可变版本链与退化自动回滚（Immutable `v0/v1/v2` & Auto-Rollback）**
   每轮完整保留 `v0 / v1 / v2` 不可变内容寻址快照与对应 `DeterministicGateResult`。若修订稿在任一确定性硬门发生退化、或硬伤数不降反升（振荡熔断），内核自动将活跃指针回滚至最优合规快照；运行全程顶栏常驻一步可达的 **「够好了，直接采用当前稿」（`Accept-Early`）** 早停按钮，随时截断后续调用落袋收口。
5. **铁律五：`Write-After-Verify` 隔离写库与私密零接触（Strict State & Privacy Isolation）**
   起草与多轮审修全过程在内存流、编辑器 `DecorationSet` 预览装饰层与 `<stateRoot>/workflow/runs.sqlite` 暂存库内闭环，**确认定稿前绝不写作品章节文件、绝不触发 `nb-canon` / `nbook.plot` 记账写入**；定稿落盘后才按需异步触发 `Write-After-Verify` 生成待确认入账提议卡。`.nbook/writing/notes-private.json` 在代码导入与读取白名单层彻底物理隔绝（0 Token、0 剧透泄漏）。
6. **铁律六：书籍器物感独立 UI 包与视觉盲评前置（Craft UI & 3-Seat Blind Review First）**
   `@notnotype/nb-workflow-ui` 严格保持零 `node:*`/`bun:*` 泄漏、零硬编码色值/时长、零 AI Slop（严禁左边框粗色条、Tab 彩色顶边、中文斜体、多层套娃白卡片、工程黑话说明书），并在编码前严格执行仓库 `design-review` 铁律（表单 `free-design` 自由设计对照 + 《星瑕》真实样本 3 席可交互活原型盲评定调）。

---

## 二、`packages/nb-workflow` 通用轻量化引擎重构方案

### 2.1 架构定位：三层解耦的通用轻量持久微内核

`packages/nb-workflow` 定位为**领域无关的嵌入式持久工作流微内核**——既不退化成只能跑死固定三步的“小说专用脚本”，也绝不膨胀成 BPMN / Airflow / Dify 式的重型图平台。整体划分为职责正交的三层：

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ 层 3：领域管线插件（认识业务契约，不碰底层持久化与调度细节）                 │
│  • nbook.writing（L0–L3 敏捷章节写作管线） • nbook.plot（全书 200+ 章增量体检）│
│  • 拆书与文风提取流水线 / RP 幕后多步推演   • cosmos（情报采集与扫榜研报管线） │
├──────────────────────────────────────────────────────────────────────────────┤
│ 层 2：应用工作流宿主 nbook.workflow（常驻 server 主进程）                    │
│  • <stateRoot>/workflow/runs.sqlite 生命周期 • Preflight 角色预检与三维预算水表│
│  • 瞬态 Token 流 FrameMerger (100ms/64KiB)   • project 子进程租约按步即借即还 │
│  • Ask 回答 TypeBox 门禁与写未决围栏         • nbook.tasks TaskProvider 投影  │
├──────────────────────────────────────────────────────────────────────────────┤
│ 层 1：微内核 @notnotype/nb-workflow（确定性账本重放 + 声明式有界循环图调度） │
│  • ./protocol（纯 TS 零 node:*：图 IR、快照 DTO、六类流事件、TypeBox 端口契约）│
│  • .（微内核调度器：ephemeral 快路径 + Bounded-Cycle 图解释器 + 重放账本）    │
│  • ./bun-sqlite（单文件 CAS 事务后端 + >64KiB 内容寻址 SqliteValueStore）     │
└──────────────────────────────────────────────────────────────────────────────┘
```

**微内核「六不」边界红线**：`@notnotype/nb-workflow` 内核永远不内置 Cron 定时触发器、分布式多机 Worker 队列、任何模型 Provider SDK、任意动态 JS 表达式求值沙箱（`vm`/`eval`）、浏览器 DOM/UI 坐标字段，且在运行时彻底移除对 `typescript` 编译器的依赖（废弃 `extractCfg` AST 解析路径）。

#### 包子入口拆分与 Monorepo 边界对齐
为根除现行根入口因 `node:crypto`、`node:async_hooks`、`node:module` 无法被共享合同层安全引用的隐患，将 `packages/nb-workflow` 明确划分为三个导出面，并在 [`packages/neuro-book/src/architecture.test.ts`](../../packages/neuro-book/src/architecture.test.ts) 的 `PACKAGE_SIDES` 中显式登记：

| 子入口 | `PACKAGE_SIDES` 侧别 | 允许依赖与职责 |
|---|---|---|
| `@notnotype/nb-workflow/protocol` | `"neutral"` | **零 `node:*` / `bun:*` 纯 TypeScript + TypeBox**：导出 `WorkflowGraphDefinition`、`NodePortSchema`、`WorkflowRunSummary`、`WorkflowStreamEvent`、`RoundArtifactEntry` 等跨端共享协议契约。 |
| `@notnotype/nb-workflow`（`.`） | `"backend"` | 仅用 `node:crypto`、`node:async_hooks` 与 `./protocol`：包含 `WorkflowRunner`、声明式有界循环图解释器、快路径执行器与内存测试端口（`cosmos` 既有命令式 `WorkflowDefinition` 零破坏兼容）。 |
| `@notnotype/nb-workflow/bun-sqlite` | `"backend"` | 仅在 Bun 服务端使用：`SqliteWorkflowBackend`、`SqliteValueStore`、`SqliteTimerStore`、`SqliteSignalStore`。 |

---

### 2.2 零开销单节点直出快路径（`ephemeral-stream`）

针对 Level 0 默认单 Writer 直出场景（占日常创作动作 90%），内核与宿主新增 **`durability: "ephemeral-stream"`** 快路径执行模式，消除多步持久图的一切调度与前置 I/O 税：

1. **首包前零阻塞 SQLite 事务**：调用启动接口后，宿主在内存中同步完成 `ModelsService.port().resolve()` 角色预检与确定性上下文拼装，直接开启底层 HTTP 流式请求；首个 Token 到达编辑器前 **0 次 SQLite 写盘、0 次图节点全量 JSON 重序列化**，端到端首字延迟（TTFT）与裸调单次流式接口完全一致（前缀缓存命中时 `~1.0–2.2s`）。
2. **统一实时观测与可中断控制**：快路径运行在内存中分配同等格式的 UUID `runId`，同样向 `nbook.tasks` `TaskProvider` 投影实时进度行、同样发出标准 `WorkflowStreamEvent` 流（`run` / `node` / `token` / `artifact`）、同样支持随时 `Pause / Cancel` 中止 `AbortController` 并计入预算水表。
3. **惰性落盘与无痕守则**：严格遵守 [`workflow.host`](../specs/workflow/host.md) 输出 14（“没用过就没有痕迹”）。`manual` 纯手搓模式下绝不创建 `runs.sqlite`；Level 0 直出流正常完成并落入编辑器撤销栈后，仅按需异步记入单条轻量运行摘要（或仅通过 `ChangeGroup` 落入 `nbook.history`），不在 `SqliteValueStore` 囤积冗余中间快照。

---

### 2.3 可序列化声明式有界循环图（Bounded-Cycle Graph）与四类节点契约

在底层 `${path}#${seq}` 确定性重放账本之上，引入一等公民的**结构化有界循环图定义（`WorkflowGraphDefinition`）**。用结构化复合图元（而非任意自由 `GOTO` 连线）表达 99% 的创作与研报管线，天然可 JSON 序列化、可静态校验、可零 AST 解析直接投影为高颜值 UI：

#### （1）结构化图拓扑原语与 TypeBox 强类型端口

```ts
import type { TSchema } from "@sinclair/typebox";

export type WorkflowNodeKind =
    | "deterministic"   // 纯确定性 TS 函数（0 Token：备料简报、确定性硬门、原文引文核销、幂等落盘）
    | "llm_call"        // 无会话受控单次 LLM 调用（90% 主力：Writer、双尺 Reviewer、Tune 局部补丁）
    | "subagent"        // 受限只读带工具 Subagent（ephemeral: true, readOnly: true：跨百章查证、扫榜下钻）
    | "human_gate";     // 人工检查点 Gate（持久化挂起释放全部线程与作品租约，仅限 UI 人类应答）

export interface WorkflowActionNodeDef {
    readonly type: "action";
    readonly id: string;
    readonly kind: Exclude<WorkflowNodeKind, "human_gate">;
    readonly actionRef: `${string}@${number}`;   // 语义化宿主动作注册名，如 "writing.draft@1"
    readonly roleSlot?: string;                  // 模型角色槽位，如 "main" | "fast" | "writer" | "reviewer"
    readonly inputSchema: TSchema;
    readonly outputSchema: TSchema;
}

export interface WorkflowHumanGateNodeDef {
    readonly type: "human_gate";
    readonly id: string;
    readonly askRef: string;                     // 关联 AskSpec.ref
    readonly promptSchema: TSchema;
    readonly answerSchema: TSchema;              // resume() 落盘前强制 Value.Check 校验
}

export interface WorkflowBoundedLoopDef {
    readonly type: "bounded_loop";
    readonly id: string;
    readonly maxRounds: 1 | 2;                   // 写作管线内核硬夹取上限 ≤ 2（通用研报可扩展至配置上限）
    readonly body: readonly WorkflowGraphUnit[]; // 循环体内有序单元（如 HardGate → ParallelReview → QuoteVerify → Tune）
    readonly exitWhen: LoopExitPredicateSpec;    // 声明式早停谓词（如 pass === true || verifiedBlockers === 0）
    readonly rollbackOnRegression: boolean;      // 硬门退化或振荡时自动回退至上一最优合规快照
    readonly onLimitReached: "accept_best" | "human_gate" | "fail";
}

export type WorkflowGraphUnit =
    | WorkflowActionNodeDef
    | WorkflowHumanGateNodeDef
    | WorkflowBoundedLoopDef
    | { readonly type: "sequence"; readonly id: string; readonly steps: readonly WorkflowGraphUnit[] }
    | { readonly type: "parallel"; readonly id: string; readonly branches: readonly WorkflowGraphUnit[]; readonly maxConcurrency?: number }
    | { readonly type: "branch"; readonly id: string; readonly condition: BranchConditionSpec; readonly whenTrue: WorkflowGraphUnit; readonly whenFalse?: WorkflowGraphUnit };
```

#### （2）彻底解决历史脆弱性的三大机制
1. **语义化拓扑版本与 Prompt 数据分离**：废除 `def.run.toString()` 函数源码哈希。每个图定义显式携带整数 `schemaVersion` 与基于节点拓扑结构的确定性 `topologyDigest`；节点内部的系统提示词措辞、四层 `style.md` 快照与角色绑定作为纯数据收敛在执行器与启动快照 `PipelineConfigSnapshot` 中——**日常优化 Prompt 措辞不改变 `topologyDigest`，所有跨天停在 `waiting` 的在途运行 100% 平滑兼容续跑**；同时在 CI 用拓扑序列快照测试锁死步骤变更必须升 `version`。
2. **双端 TypeBox 边界门禁**：图注册时静态校验相邻节点 `outputSchema → inputSchema` 兼容性；运行期在每个节点出入口及 `runner.resume(runId, ask, answer)` 写库前执行 `Value.Check`——非法回答直接以 `invalid-answer` 拒绝并保持原 `waiting` 状态不变，绝不写入 `journal` 毒化账本。
3. **持久化图快照（零重启丢失）**：图拓扑与各节点/各轮次的实时执行状态（8 态：`pending / preparing / streaming / verifying / awaiting_human / succeeded / skipped / failed`）随节点边界原子持久化在 `WorkflowRunState` 中，重启后无需任何 `wf.chart` 重演即可完整还原图形。

---

### 2.4 持久账本（SQLite / Event Log）与瞬态 Token 流读写分离

为严守 [`packages/nb-host/src/shared/socket.ts`](../../packages/nb-host/src/shared/socket.ts) 的 **`RPC_MAX_MESSAGE_BYTES = 1 MiB` WebSocket 单帧硬上限**（超限即整窗断连、在途写调用跌入 `unknown-outcome`）并防止高频 SQLite 写锁争用，建立严格的**双通道读写分离架构**：

| 数据类别 | 传输与存储通道 | 帧频与大小护栏 |
|---|---|---|
| **瞬态流式增量**（`token` delta） | 仅走服务端内存事件总线 + 环形重连缓冲（**绝不进 SQLite `journal`**） | 复用 [`nbook.agent` `FrameMerger`](../../packages/neuro-book/src/plugins/agent/backend/frames.ts) 同款 **`100ms` 时间窗 / `64 KiB` 阈值** 批量合并推送；携带单调字节偏移游标 `at` 支持窗口重连平滑续接；仅向显式订阅该 `runId` 的窗口定向投递。 |
| **工序边界账本与运行摘要**（`run` / `node` / `review_finding` / `human_gate`） | 节点完成或挂起时，`BEGIN IMMEDIATE` + `revision` CAS 写入 `<stateRoot>/workflow/runs.sqlite` `nb_workflow_runs` | `listRunSummaries` 使用 SQLite `json_extract` 投影摘要（单行 `< 2 KiB`，不含草稿正文与 `journal` 明细），无缝喂给 `nbook.tasks` 清单。 |
| **大文本草稿与简报快照**（`artifact`：`v0 / v1 / v2`、`brief`、`canon_offer`） | `≤ 64 KiB` 内联或统一按 SHA-256 内容寻址外置入 `nb_workflow_values`（`SqliteValueStore`，单值上限 `16 MiB`） | 事件流只推轻量 `ValueRef` 与字数/Hunk 统计摘要；前端按当前选中轮次**单轮按需拉取**（单次 RPC 分片载荷严控在 `≤ 256 KiB`），严禁将多轮 `960 KiB` 长章并装进同一条 RPC 响应帧。 |

统一流事件协议 `WorkflowStreamEvent` 固定为 6 种判别联合：`run`（生命周期与实时 Token/费用水表）、`node`（工序 8 态跃迁与实际解析模型归因）、`token`（分 `"prose" | "patch_hunk"` 通道，**服务端强制剥离隐藏思考流**）、`artifact`（不可变快照 `ValueRef`）、`review_finding`（带 `quoteVerified` 标记的结构化病灶）、`human_gate`（绑定 `askRef` 与快捷动作集）。

---

### 2.5 有界循环控制、三维预算熔断、局部重跑与跨进程租约安全

1. **有界循环与三维硬熔断水表（Rounds × Calls × Cost/Tokens）**：
   - **最大轮次硬顶**：写作审修循环在引擎与 Schema 层硬封顶 **`maxRounds ≤ 2`**（初稿 `v0` + 最多 `v1`、`v2` 两轮定点精修），默认 `1` 轮。
   - **三维预算守卫**：针对用户接入中转站或本地开源模型常出现 `price: null`（仅设美元上限会记 `$0` 导致死循环漏拦）以及底层 SDK 隐式多层重试相乘（OMP 内层默认 HTTP 重试可达 6–11 次）两大隐患：
     - 每次运行同时强制检查 **`maxRounds`（轮次）× `maxModelCalls`（请求总次数，如默认 12 次）× `maxCostUsd / maxTotalTokens`（已知单价美元上限与总 Token 硬顶）**；
     - 宿主显式接管传输层设 `maxHttpAttempts = 1` 并关闭内层首包超时重发，仅由宿主执行器对明确 `retryable` 的网络/限流错误至多重发 **2 次**（遵守 `retryAfterMs`）；
     - **先记账铁律**：任何已发出的请求（包括中途被用户点停下、断网或返回残损 JSON 的请求）一律计入累计次数与 Token/花费；触线前立即以 `limit-reached` 熔断挂起，调高上限后可原地 `rerun` 续跑。
2. **早停 `Accept-Early`、退化自动回滚与业务值入账法则**：
   - **业务未过返结构化值，系统故障才抛 Error**：Reviewer 检出硬伤或落盘发现 `baselineHash` 变更，均作为正常结构化返回值写入 `journal` 驱动图分支；仅网络失败或连续重发后仍残损才抛带码 Error 进入 `failed`。
   - **抢占式早停 `Accept-Early`**：只要 `v0` 已生成完成，后台跑第 1/2 轮审稿或 Tune 期间，作者点「采用当前稿」即刻发出 `adoptCurrent(runId, snapshotVersion?)`——宿主立即 `abort()` 在途 LLM 流止损，将最新完整合规快照（如 `v0` 或已过硬门的 `v1`）标记为选定终稿并正常收口运行。
   - **退化与振荡自动回滚（区分 `v0` 初稿硬门拦截与 `v1/v2` 修订退化回滚）**：
     - **初稿 `v0` 硬门失败（尚无可回退前版）**：立即阻断后续神经 Reviewer 调用（0 审稿 Token 浪费），按故障类别确定性处置——① `eosOk === false`（半句腰斩）：允许基于末尾锚点执行至多 1 次受控续接补完或重采样；② `periodicLoop === true` 或 `rep12 >= 0.10`（复读死循环）：截断循环后缀重采样 1 次（计入 `maxModelCalls`），仍失败则以明确采样退化码停机提示换模/调参；③ 仅 `charRangeOk === false`（文本闭合完整但字数超容差）：仅出非阻塞提示交作者裁决。
     - **修订稿 `v_{k}`（`k ≥ 1`）硬门退化或振荡**：每产出一版修订稿立即重跑 `DeterministicGateResult` 并对比上一版硬伤集合；若任一确定性硬门劣于上一合规版、或硬伤数量 `>=` 上一轮（振荡未收敛），引擎自动将 `bestSnapshotRef` 回退至上一合规版（`v_{k}` 仍留档标注“未采纳：硬门退化已自动回退”供排错）并立即终止循环。
   - **细粒度并发互斥键（`concurrencyKey`）**：将宿主运行互斥粒度从粗放的 `(project, flow)` 升级为 `(project, concurrencyKey)`（缺省回退为 `flow`）。章节写作管线绑定 `concurrencyKey = "writing:chapter:" + chapterId`，保证**同一章节绝不并发双写冲突，同时某章停在人工门禁等待时绝不阻塞作者去写下一章或跑后台只读体检**。
3. **不可变轮次账本（`RoundArtifacts`）与局部单节点重跑**：
   - 新增 `RoundArtifacts` 索引表，按 `(round, nodeId)` 永久保留该次运行周期内每一轮的 `DraftSnapshot` 与 `ReviewVerdict` 引用。
   - 新增 `runner.rerunNode(runId, { nodeId, round, patchInput? })`：支持“保留 `v0` 初稿不变，仅追加一句审稿叮嘱重跑第 1 轮 Reviewer + Tune”或“保留第 1 轮 `ReviewVerdict`，仅重跑 Tune 局部补丁”，重跑分叉点之前的节点 100% 零成本读账本跳过，分叉前已产出的历史草稿快照仍保留可随时切回。
4. **重启零静默扣费、跨进程租约即借即还与写未决围栏**：
   - **重启转 `interrupted`**：应用崩溃或退出重启后，扫描到遗留的 `running` 记录一律置为 `interrupted`（中断），**绝不后台自动续跑扣费**，必须由作者显式点「接着做」才从最后一个已完成节点恢复。
   - **`server` 常驻 + `project` 子进程租约即借即还**：`nbook.models` 与 `nbook.tasks` 只活在 `server` 主进程，而 `nbook.canon`、`nbook.plot`、`nbook.files/project`、`nbook.history` 活在闲置 5 分钟自动回收的 `project` 作品子进程。工作流宿主必须常驻 `server` 主进程，**仅在毫秒级的读简报（`PrepareContext`）与写落盘（`CommitDraft`）步骤内短暂 `acquire` 作品租约，进入耗时数十秒的 LLM 流式推理与跨天 `human_gate` 等待前立即 `release` 作品租约**，彻底杜绝死锁与阻塞关书回收。
   - **端到端幂等键与 `#unsettledWrite` 围栏**：所有写入步强制携带确定性幂等键 `${runId}:${stepKey}`（对齐 `nb-canon` `requestId` 与文件 `baselineHash`）；若写入步发生通信超时（结果处于 `unknown-outcome`），触发 `#unsettledWrite` 围栏先向子进程查证 `outcome` / 文件哈希对账，严禁盲目重发造成双写。

---

### 2.6 Prompt Cache 基础设施修复（激活 `ompCall` 缓存命中与双周期分治）

源码核查确认：[`packages/nb-harness/src/kernel/model/omp.ts`](../../packages/nb-harness/src/kernel/model/omp.ts)（第 489–493 行）仅当调用方传入 `meta?.session` 时才向底层注入固定 `promptCacheKey`（刻意不传 `sessionId` 以免干扰 Codex 等传输状态）；不传时底层每次生成随机 UUID，导致服务端粘性分片失配、前缀缓存命中率归零。当前主线 `nbook.inline-ai`、`nbook.plot` 及 `nb-harness` `complete()` 全部漏传了该字段。

**基础设施统一修复方案**：
1. **废止管线内使用 `complete()`，统一走 `ModelsService.port().resolve().call(req, signal, onDelta, meta)`**：所有工作流模型节点、行内 AI 与剧情体检统一显式传入按作品与角色隔离的确定性 `meta.session`：
   - 写作管线节点：`nb:wf:${projectId}:${roleSlot}`（细分为 `:writer`、`:reviewer:plot`、`:reviewer:style`、`:tune`）；
   - 行内 AI（同步顺手修复）：`nb:inline:${projectId ?? "none"}:${role}`；
   - 剧情盲读试读者（防剧透污染独立键）：`nb:plot:${projectId}:blind-reader`。
2. **主创长会话 `1h` 缓存 vs 工作流脉冲节点 `5m` 默认缓存的经济学分治**：
   - 主聊天窗（星璃陪伴会话）人类思考与切屏手改停顿常达 `8–45 分钟`，维持 `1h` 扩展缓存 TTL 具有明确正收益；
   - 工作流管线内部（`v0` 起草 → `15s` 后双尺审稿 → 立即 `Tune` 局部修稿，或作者沉浸连写下一章）属于 `10s–3m` 的高频脉冲流量，采用服务商默认的 **`5m` ephemeral 缓存**（写入仅 `1.25×` 而非 `1h` 档昂贵的 `2.00×`，每次命中自动续期 `5m` 并享受 `0.10×` 缓存读），使同一章第 2 轮调用与跨章连续写作稳定吃满 `85%–95%` 前缀缓存折扣。

---

### 2.7 本地未合入分支 `notnotype/w70-t03-workflow` 的处置策略

针对本地分支 `notnotype/w70-t03-workflow`（`787761e75e`）的半合入遗产，采取**「挑拣硬核底座、干净重写流式图执行层、正式废止旧开书流」**的三分法，杜绝硬合脏代码与双套开书撞车：

| 资产模块 | 处置裁决 | 具体工程动作 |
|---|---|---|
| `nb-canon` 依赖还原修复（`8fbaac37ca`） | **直接挑拣吸纳** | Cherry-pick 独立修复提交并保留完整单测，补强世界引擎修订按依赖撤销能力。 |
| `nbook.workflow` 服务端薄宿主骨架 | **吸纳存储与租约围栏，重写执行与事件层** | 保留其 `<stateRoot>/workflow/runs.sqlite` 管理、阶段差异化超时、`#unsettledWrite` 写未决围栏及 `nbook.tasks` `TaskProvider` 对接；按本提案第 2.2–2.6 节干净重写支持 `ephemeral-stream`、`WorkflowGraphDefinition`、`FrameMerger` 流式透传与 `meta.session` 缓存键的执行器，并同步修订 [`docs/specs/workflow/host.md`](../specs/workflow/host.md)。 |
| `nbook.book-start` 插件与 [`docs/specs/writing/book-start.md`](../specs/writing/book-start.md) | **正式废止归档** | 开书能力已由 `master` 上的无状态四幕 `nbook.book-opening` 与已定案提案 [book-genesis-notes-and-style-ecosystem.md](book-genesis-notes-and-style-ecosystem.md)（`nbook.projects` v8 统一原子建书 + 单页效率书笺）完整取代；不合入 `nbook.book-start` 代码，将 `docs/specs/writing/book-start.md` 按文档规范移入归档，把工作流的首个旗舰业务落点聚焦于 **`nbook.writing` 敏捷章节写作管线**。 |

---

## 三、全新独立可视化 UI 包 `@notnotype/nb-workflow-ui` 架构设计（对齐 `nb-agent-ui`）

### 3.1 分包范式、六大公开子入口与零 `node:*` 物理依赖红线

完全复刻 [`packages/nb-agent-ui`](../../packages/nb-agent-ui/package.json) 在 `neuro-book`、`cosmos`、`nb-story` 与 Component Lab 四端复用的成功范式，新建独立前端工作区包 **`packages/nb-workflow-ui`（`@notnotype/nb-workflow-ui`，`"private": true`，`"license": "AGPL-3.0-only"`）**。

#### （1）物理依赖红线与机器守门

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ 宿主层：packages/neuro-book (nbook.writing / nbook.workflow / nbook.agent) │
│        packages/cosmos  |  packages/docs-site  |  Component Lab (/lab)     │
│ 职责：持有 RPC eventSource 订阅、配置读写、模型列表、按需注入 md/diff/elk  │
└────────────────────┬────────────────────────────────────┬──────────────────┘
                     │ props (shallowRef ctx, ports)      │ @action (WorkflowUiAction)
                     ▼                                    ▲
┌────────────────────────────────────────────────────────────────────────────┐
│ @notnotype/nb-workflow-ui/vue （Vue 渲染层：src/vue/**）                   │
│ 运行时仅允许导入：vue, @notnotype/nb-ui (L1 令牌/磨砂 + L2 原语),          │
│                   @notnotype/nb-layout (Splitter), 本包核心                │
│ 严禁导入：node:*, bun:*, @notnotype/nb-workflow, @notnotype/neuro-book,    │
│           elkjs, mermaid, @vue-flow/*                                      │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ @notnotype/nb-workflow-ui （纯 TS 核心层：src/*.ts）                       │
│ 运行时仅允许导入：@notnotype/nb-ui/text （及 import type 自 vue）          │
│ 职责：流事件折叠与轮次状态机、零依赖轨道/循环舱几何布局器、三档预设归一化  │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │ 仅 devDependencies 单测编译期+运行期对账
                                     ▼
              [ devDependencies: @notnotype/nb-workflow ]
              (src/workflow-projection.contract.test.ts)
```

- **彻底杜绝 `node:*` 泄漏**：`@notnotype/nb-workflow-ui` 在 `dependencies` 中**绝不依赖 `@notnotype/nb-workflow`**，核心层按结构声明纯前端视图契约，仅将 `@notnotype/nb-workflow` 列入 `devDependencies`，由 `workflow-projection.contract.test.ts` 实例化真实 `WorkflowRunner` 对账事件归约与协议形状；`src/boundary.test.ts` 调用 `@notnotype/neuro-book-test-support/import-boundary` 静态锁死全包零 `node:*`/`bun:*`、核心层零 Vue/DOM、零跨包相对路径或宿主别名。
- **彻底受控与可选端口优雅降级**：所有组件遵循纯受控单向数据流（`ctx` 输入含外部注入时钟 `ctx.now` → `@action` 发出判别联合 `WorkflowUiAction`，组件内 **零 HTTP/RPC 请求、零 `setTimeout` 轮询、零 Pinia Store 读取**）；富文本 Markdown、校样 Diff、Schema 表单与通用 DAG 布局经 `src/ports.ts` 按 `$props` 结构注入，并在 `src/vue/fallback/` 内置轻量无依赖回退件。
- **六大标准公开子入口与 Lab / 治理接线**：
  - `.`（纯 TS 核心）、`./vue`（受管顶层组件，纳入 `scripts/ci/check-documentation.ts` 的 `COMPONENT_BARRELS` 强制同名 `.md` 契约与耦合度标签检查）、`./lab`（内部零件与《星瑕》真实题材 fixture 构造器）、`./lab-sources`（`import.meta.glob` 三行接入新应用 `/lab` 左栏导航树）、`./locales`（`zh-CN` / `en-US` 消息目录，接入 `@notnotype/nb-ui/text-port`）、`./tailwind.css`（`@source` 图标扫描，配 `icon-registration.test.ts` 与 `style-tokens.dom.test.ts` 拦截一切硬编码色值、字面量动画时长与私写 `backdrop-filter`）。
  - 在 `packages/neuro-book/package.json` 中放入 `devDependencies`（并在 `PACKAGE_SIDES` 标记 `"web"`），避免触发服务端 `watch.test.ts` 的 `backendWatchRoots` 监听负担。

---

### 3.2 可视化画布母题与结构化混合布局引擎

彻底废除服务端拼接 Mermaid SVG 与重型自由连线库 `@vue-flow/*`，确立符合长篇文学创作软件气质的 **「手稿工序谱（Editorial Score & Colophon）」** 视觉母题：

1. **「书案工序轨 + 局部有界循环胶囊环 + 展开式节点详情抽屉」**：
   - **画布承载层「不给面」**：遵循 [nb-ui 表面模型](nb-ui-surface-model.md) 与 [`design-language.md`](../../packages/nb-ui/docs/design-language.md)，画布底面不铺工业深灰框、不画电路板点阵网格、不挂节点两侧凸出的圆形接线桩（Handles），直接透出窗体温润底纹；工序卡采用 `--panel-surface` 层级面色与 `1px` 软边，审稿引文采用 `--font-emphasis` 楷体，改前改后校样消费 `--diff-del-*` / `--diff-add-*` 语义令牌，数字指标一律 `font-variant-numeric: tabular-nums`。
   - **有界循环胶囊环（`WorkflowLoopEnclosure`）消灭回头乱线**：将 `确定性硬门 → 双尺审稿 → Tune 局部精修` 包裹在一枚温润微凹圆角容器（校书循环舱）内，舱顶角标直接呈现 `↻ 第 1/2 轮`（收敛后静默化为 `✓ 1 轮消去 2 处硬伤`），舱内始终维持从左到右（或窄屏从上到下）的清爽单向阅读流，多路并行审稿呈现为对称等高分轨（Parallel Stack），从几何根源上消灭横跨屏幕的反向交叉贝塞尔蜘蛛网。
   - **单点视觉焦点与零 AI 味戒律**：静止与已完成工序退为低饱和墨色阶，**同屏只有当前正在执笔/审校的那一道工序亮起细腻进度细环**（消费 `--motion-*` / `--ease-*` 令牌，在 `prefers-reduced-motion` 下自动降级为静态高亮，严禁多处并发 `opacity` 呼吸闪烁）；**严禁 `border-left` 装饰粗色条、严禁 Tab 彩色顶边、严禁中文斜体、严禁多层同半径套娃白卡片、严禁大面积刺眼黄底漫铺、严禁暴露“工作流/运行/子代理/append-only”等工程术语与括号图例说明书**。
2. **零依赖确定性轨道布局内核 + 可选 ELK 布局端口**：
   - **主力内核（`src/track-layout.ts`，~200 行纯 TS，0 外部依赖）**：针对结构化管线 AST（`Sequence / LoopGroup / ParallelGroup / BranchGroup / AskGate`）递归求解包络盒与单层 `<svg>` 圆角平滑路径，`< 0.5ms` 同步算出整数像素坐标（单测可直接断言几何不重叠）；支持基于 `@container` 容器宽度的**桌面横向轨道（`direction="right"`）与 `390×844` 窄屏/窄侧栏纵向折页（`direction="down"`）自动无损转置**；平移缩放交互严格执行 DPR 像素取整与“仅拖拽期挂 `will-change: transform`、停手 150ms 后归还 `auto`”防字糊铁律。
   - **通用 DAG 扩展逃生舱（`LayoutEnginePort`）**：当未来复杂研报或脚本工作流传入非串并联自由有向图时，若宿主经 `ports.layoutDag` 注入既有 `elkjs@0.12.2` Worker（复用因果网已验证的 `layered` + `NETWORK_SIMPLEX` 独立端口防重线策略）则异步调用 ELK 排版，未注入时走内置轻量拓扑分层兜底，上层统一由同一套 `WorkflowStageCanvas.vue` 渲染，无需将 `1.4 MB` 的 `elkjs` 塞入 UI 包必选依赖。

---

### 3.3 三层渐进式交互形态

围绕**「默认极速直出保心流，按需升档追质量，专家按槽位编排」**，运行态与配置态按实际激活的复杂度降维呈现：

#### （1）日常运行态（Level 0 默认单 Writer 直出 —— `WorkflowDirectStamp`）
- **近乎隐形，正文直落稿纸**：只有单 Writer 一道工序时，绝不弹出任何流程图或大折叠框。触发起稿后，正文直接在章节稿纸装饰层流式浮现。
- **28px 恒高单行轻胶囊**：仅在稿纸顶缘状态位保留一枚固定盒模型、零布局跳动的极简器物印记：
  ```text
  [● 执笔中 · 第 38 章  1,420 字 · 08.4s]  [停下]     ──流结束后原地平滑过渡──▶
  [✓ 第 38 章直出完成 · 3,180 字 · 16.2s]  [精修一遍]
  ```
- **事后按需单章升档**：日常保持直出极速体验；写到关键高潮章若想打磨，无需进设置改默认模式，直接点尾部的次级动作 **`[精修一遍]`** 即可将刚产出的 `v0` 原地送入 Level 1 双尺审修循环。

#### （2）精修审阅态（Level 1 / Level 2 有界循环 —— `WorkflowLoopInspector` + `WorkflowAskDock`）
当开启 `Writer ↔ Reviewer` 循环时，核心界面聚焦于**「轮次进度、挑出了哪处实锤病灶、保护了哪句高光、改前改后对比、以及随时喊停采用」**：

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│ 第 38 章 · 精修校书   v0 初稿 ✓ ── 硬门 ✓ ── 第 1/1 轮审修 ● ── 定稿 ○  [采用当前稿] │
├──────────────────────────────────────────────────────────────────────────────────┤
│ 版本检视：[ v0 初稿 (3,180字) ]  [ ● v1 定点精修中 (仅改 2 处段落) ]              │
│                                                                                  │
│ ▸ 必改 · 知情边界   林渊在第三卷尚未获知“霜钟裂痕”，此处内心独白提前泄底         │
│   「…他望着钟身上的暗纹，想起师尊临终所言的裂痕之劫…」           [看改前改后 ▾]  │
│   ↳ 已定点替换第 14 段：删去师尊遗言联想，改为对钟声异响的直觉警觉               │
│                                                                                  │
│ ✦ 留白护体 (keepSpans)  已锁定章末“雪落空阶，无人应门”等 3 处高光原句不被改平     │
└──────────────────────────────────────────────────────────────────────────────────┘
```

- **显眼的一键早停按钮 `「采用当前稿」`**：只要 `v0` 初稿已落成，在后续审稿或精修途中顶部始终常驻一步可达的 `采用当前稿` 按钮（无需二次确认弹窗）；点击即刻中止在途请求，采用最新完整合规快照收口（若 `v1` 尚在半途未完，自动采用完整 `v0` 并清晰提示）。
- **任意历史版本无损回退与就地签章**：`v0 / v1 / v2` 分段胶囊秒切全文与局部校样 Diff；遇到人工门禁（`human_gate`）时在卡片底部同宽无缝展开 `.nb-ui-popover-surface` 材质的 `WorkflowAskDock` 就地勾选应答，彻底消灭旧版上下两处黄框的割裂感。

#### （3）配置与编排态（`WorkflowModeSwitchPopover` + `WorkflowPipelineSettings` + `WorkflowPipelineEditor`）
- **现场快切轻浮层 + 双作用域完整设置页**：稿纸顶缘提供低调的当前档位胶囊（默认 `直出`），点开 `Popover` 即可在三档间一键秒切；完整设置面板支持 **「所有作品 / 这部作品」** 双作用域独立覆盖，内容列宽严格封顶 `≤ 720px`。
- **三档直观模式卡（`RadioGroup` `variant="tile"`，严格遵循“此刻没用的就不出现”）**：
  1. **`极速直出（默认）`**：单写手一气呵成、关思考直出，`1×` 耗时最省用量；下方仅展示「执笔模型角色」与「自动带入本章剧情与创作便签」两行，隐藏一切审稿旋钮。
  2. **`精修循环（Writer + Reviewer）`**：平滑展开角色模型分工（`Writer` / `Reviewer` / `Tune` 各自绑定 `model-roles-contract` 的梯度角色 `main/fast/deep`、专精角色或具体模型；启动前全链路 Preflight 预检，未绑定原位引导去设置，绝不半途炸单）、精修轮次（`1 轮（推荐） | 2 轮`）、审稿双尺开关（剧情与知情承重墙 / 去 AI 套话与文风红线）与把关严苛度（`只抓硬伤 | 均衡打磨`）。
  3. **`深度全链路 & 自定义管线`**：从当前预设平滑长出结构化 `WorkflowPipelineEditor`（绝不给空白画布），串联写前简报预检、起草精修循环舱、人工签章门与写后 `Write-After-Verify` 入账提议；点击连线上的 **`(+)` 槽位锚点** 插入内置白名单工序，点击节点在右侧 `nb-layout` `Splitter` 检查器侧栏调参，支持一键还原预设或导出纯声明式方案。

---

### 3.4 宿主承载与默认「写作景」布局兼容

根据 [`docs/specs/ui/workbench-shell.md`](../specs/ui/workbench-shell.md) 输出 46–48 的已实现合同，NeuroBook 首次打开作品默认处于场景模式的**「写作景」**，具有两条硬物理约束：**① 没有底部状态栏（Status Bar）；② 右缘「本章剧情（右岛）/ 写作搭子 / 硫酸纸边注 / 批注边栏」在标准屏下严格四选一互斥**。

为此制定零冲突宿主承载方案：

| 界面层级与入口 | 在「写作景」（默认无底栏）的落位 | 在「IDE 模式」或「对话流」的落位 |
|---|---|---|
| **档位快切胶囊 & Level 0 极简印记**（`WorkflowModeSwitchPopover` / `WorkflowDirectStamp`） | 挂载于 **稿纸顶栏（Paper Header 右侧工具轨）**，与既有的「助手改过 · 撤回这一轮」标记同轨相邻；高 28px，不占正文宽度，不依赖底栏。 | IDE 模式下同步在 28px 底部状态栏投影紧凑进度项；`manual` 纯手搓模式下整组入口隐藏。 |
| **Level 1/2 循环审校台**（`WorkflowLoopInspector`） | 运行中在稿纸顶栏下缘展示 36px 恒高紧凑工序条（含轮次刻度与 `采用当前稿` 早停钮）；点开审稿病灶与校样详情时，**并入右缘互斥组**（作为右岛「本章剧情」内的「审校账」子面板或同级互斥右抽屉，打开时自动收起搭子/硫酸纸，绝不叠出第五个打架浮窗）。 | 若由星璃在对话中触发写作管线，经 `nbook.agent` 的 `agent.toolCards` 贡献点在消息流内原位渲染受控 `WorkflowRunCard` / `WorkflowLoopInspector`。 |
| **Level 3 工序总谱检视与编排器**（`WorkflowRunInspector` / `WorkflowPipelineEditor`） | 设置窗口内推入 `layout: "fill"` 全宽工序画布子页；运行中需边看总谱边对照正文时，以非模态 **`FloatingWindow`** 打开（遵循“开着还要对照正文不用模态遮挡”原则）。 | 与写作景共用同一非模态 `FloatingWindow` 与设置页分区。 |

---

## 四、敏捷写作管线端到端设计（`nbook.writing` 集成 × StyleLab 对齐）

### 4.1 冻结 5 大核心领域对象（兼容 StyleLab `contract-v1` × 四层 `style.md`）

在 `nbook.writing`（`packages/neuro-book/src/plugins/writing/shared/contracts.ts`）中一次性冻结以下 5 个强类型领域对象（TypeBox Schema 定义），做到与 `neurobook-style-lab` 评测协议、未来 Tagger v2 及主线世界引擎 100% 同构：

#### （1）`ChapterContract`（章节控制契约）
直接对齐 StyleLab `contract-v1` 的 7 槽位控制串，并附加叙事功能位与不可变事实承重墙：
- `slots`（7 槽位控制头）：
  - `mode`: `"EXPAND" | "REWRITE" | "DETECT_AI"`（起草续写 / 局部修稿 / AI 味审校物理分模）；
  - `genre`: 对齐 [book-genesis-notes-and-style-ecosystem.md](book-genesis-notes-and-style-ecosystem.md) 4.2 节的 `contract-v1` 正交题材枚举；
  - `style`: `readonly [string] | readonly [string, string]`（**Schema 层硬限 `minItems: 1, maxItems: 2`**，根治多标签指令打架坑）；
  - `pace`: `"SLOW" | "MEDIUM" | "FAST" | "BLITZ"`；
  - `dialogue`: `"SPARSE" | "BALANCED" | "DENSE"`；
  - `humor`: `0 | 1 | 2 | 3`（整数档位，控制幽默条款条件渲染）；
  - `adherence`: `"STRICT" | "BALANCED" | "LOOSE"`（Tune 局部修稿强制锁定 `"STRICT"`）。
- `beatRole?`: `"action" | "dialogue" | "atmosphere" | "reveal" | "setup"`（可选当前场戏叙事功能位）。
- `invariants`: `ReadonlyArray<ChapterInvariant>`（由 `nbook.plot` `composeBrief` + `gate.ts` 与本章 `notes-ai.json` 确定性编译生成，含：`id`、`kind: "must_keep_fact" | "secrecy_gate" | "address_rule" | "ending_anchor" | "forbid_topic"`、`statement`、可选校验关键词）。

#### （2）`StyleSpec`（四层结构化文风规格）
直接消费 `.nbook/writing/style-snapshot.md` 与 `@notnotype/nb-style-distiller` 编译产物，同时预留零改造挂接 StyleLab `?view=tagger-lab` 纯文字蒸馏包与后续 Tagger v2 `z_form` 向量：
- `stance`: 叙事立场与视角人格（1–2 句）；
- `axesAndCraft`: 全书稳定底色（10 条 S 级连续白话文风轴 + 激活手法规则）；
- `scenePatch?`: 按当前 `beatRole` 功能位或「暖朱砂临时切风芯片」激活的场景级增量覆盖（同步透传给 Reviewer 作为最高优先级豁免依据）；
- `taboos`: 克制忌讳红线清单（`≤ 6` 条高频 `ai_slop` 禁令 + 后台配对的正向动作替代释放阀）；
- `anchors`: 语感锚点联合体——支持通用大模型所需的 `{ kind: "excerpts", segments: string[] }`（`≤ 3` 段 / `≤ 2400` 字高纯度范文）与专精微调底座 / `?view=tagger-lab` 紧凑套装所需的 `{ kind: "micro_sentences", sentences: string[] }`（`≤ 3` 句极短语感锚句），并预留可选 `taggerVectorRef?: string`。

#### （3）`DraftSnapshot`（不可变草稿快照与确定性硬门结果）
- `version`: `"v0" | "v1" | "v2"`（不可变单调版本链）；
- `contentRef`: `ValueRef`（指向 `SqliteValueStore` 内容寻址全文）+ `paragraphHashes: readonly string[]`（用于秒级定位改动段与锁定人工手改段 `lockedParagraphs`）；
- `gate`: `DeterministicGateResult`（**0 Token 纯 TS 前置硬门核验结果**）：
  - `eosOk: boolean`（`finishReason === "stop"` 且末尾标点/段落闭合，无半句截断）；
  - `rep12: number`（字符级 `12-gram` 重复率，硬门槛 `rep12 < 0.10`）；
  - `periodicLoop: boolean`（滑动窗口检测是否存在长度 `12–160` 字、连续重复 `>= 3` 轮的周期死循环）；
  - `thinkLeak: boolean`（检测正文是否残留 `<think>`、`</think>`、`[思考]` 等推理泄漏标签）；
  - `charCount: number` 与 `charRangeOk: boolean`（写作字数复用 `@notnotype/nb-markdown-core` 口径，核对目标字数容差区间）；
  - `endingAnchorOk: boolean`（当本章指定了 `ending` 停顿锚点时核对章末落点）；
  - `passed: boolean`（上述硬指标全绿才允许放行进入神经 Reviewer 或自动定稿）。

#### （4）`ReviewVerdict`（强类型结构化审稿裁决）
由「剧情/事实尺」与「`[MODE:DETECT_AI]` 文风/去 AI 味尺」合并并经**程序原文核销器**清洗后产出，**彻底禁止把自由发挥的长文评语直接喂回写手**：
- `pass: boolean`（仅当 `invariantViolations.length === 0` 且经原文核销的 `blocker` 级 `spanIssues` 为 `0` 时为 `true`）；
- `invariantViolations`: `ReadonlyArray<{ invariantId: string; quote: string; quoteVerified: boolean; reason: string }>`；
- `spanIssues`: `ReadonlyArray<{ id: string; paraIndex: number; quote: string; quoteVerified: boolean; issueType: "translationese" | "hollow_sublimation" | "mechanical_parallelism" | "pov_slip" | "ooc_quip" | "continuity_conflict" | "weak_hook"; severity: "blocker" | "warn"; fixScope: "inline_span" | "paragraph"; instruction: string }>`（`instruction` 限 `≤ 80` 字一句话极简修改动作）；
- `keepSpans`: `ReadonlyArray<{ paraIndex: number; quote: string; quoteVerified: boolean; reason?: string }>`（显式标注本轮草稿中的精彩高光句与鲜活口语，**禁止 Tune 顺手改僵或删削**）。
- **程序原文引文核销铁律**：宿主收到模型 JSON 后，立即在当前 `DraftSnapshot` 文本中对每条 `quote` 做确定性匹配（必须精确命中 `≥ 4` 个码点，复用 [`plot.checks`](../specs/plot/checks.md) 输出 6 准则）。凡找不到原文的幻觉批注一律标记 `quoteVerified: false` 并**从送往 Tune 的指令集中物理剔除**！`warn` 级仅在存在实锤 `blocker` 需改同段时顺带提示，单独 `warn` 不触发新一轮修稿循环。

#### （5）`WriteAfterVerify`（定稿后隔离写库契约）
- `triggerCondition`: **严格绑定在 `DraftCommitted`（用户点击采纳/确认并将终稿写入章节文件成功）之后**，中间草稿 `v0/v1/v2` 与已放弃运行 **0 触发**；
- `checksDigest`: 绑定终稿文本哈希、`worldVersion` 与 `notesAiDigest`；
- `canonOfferRef?`: `ValueRef`——异步调用 `nbook.plot/checks`（窄问题体检 + 盲读试读者泄底测试 + 新事实/人物状态变更提取）生成的**待确认设定与伏笔入账提议卡（`CanonOfferArtifact`）**。作者在右岛或通知卡扫一眼点确认后，才携带幂等键 `${runId}:canon-apply` 与署名 `{ kind: "task", name: "writing-pipeline" }` 原子写入 `nb-canon`，支持一键整批还原。

---

### 4.2 Level 0 → Level 3 四档内置预设矩阵

| 预设档位 | 内置标识 | 完整执行拓扑 | 模型与生成硬参数 | 适用场景与耗时/成本画像 |
|---|---|---|---|---|
| **Level 0（全局默认）** | `fast_single`（极速直出） | `PrepareContext (0 LLM)` → `Writer (ephemeral-stream 流式直出)` → `本地确定性硬门轻检（仅告警不阻塞落稿）` | Writer 默认绑 `role:main`；**默认关闭思考（`disableReasoning: true` / `effort: "off"`）**；输出预算 **`maxTokens ≥ 4096`（默认 `6144`）**；采样走模型家族官方默认（禁激进 `min_p`） | 日常 90% 连载快写、按拍续写；TTFT **`1.0–2.5s`**，成本 **`1.0×`**（命中缓存约 `0.76×`） |
| **Level 1（质量主力）** | `quality_review`（精修循环） | `PrepareContext` → `Writer (v0 即时流式可见)` → `BoundedLoop (maxRounds 默认 1, 硬顶 2)`: `[确定性硬门 → 双尺并行 Reviewer → 程序 quote 核销 → 条件 Tune 局部补丁 → 二次硬门与退化回滚]` | Writer `role:main`（关思考）；双尺 Reviewer 默认绑异构/快逻辑 `role:fast` 或 `role:deep`（允许轻量隐藏思考，**服务端强制剥离**）；Tune 绑 `role:main` 或专精改文角色（`ADHERENCE=STRICT`） | 黄金三章、核心高潮戏、复杂多角色防穿帮章；`v0` 首字仍 **`~1.5s`** 可读，后台 `10–18s` 浮现局部精修稿，成本仅 **`~1.15×–1.45×`** |
| **Level 2（深度全链路）** | `director_full`（深度共创） | `写前 plot.brief 保密/缺项预检` →（可选有界 1 轮节拍微调与 `EXPERT_SLOT ≤ 2` 命题填空）→ `Level 1 起草与双尺精修环` → `HumanGate 审阅定稿落盘` → `异步 Write-After-Verify (plot.checks + CanonOffer 入账卡)` | 盲读试读者独立绑 `role:fast`（关思考、零底牌输入）；其余同 Level 1 | 百万字严谨设定大长篇、多伏笔回收卷末章；先确认落稿再异步出记账提议卡，零世界观污染 |
| **Level 3（自定义预设）** | `custom_declarative`（工序栈编排） | 基于四大语义阶段槽（落笔前准备 / 起草精修环 / 过目签章门 / 落笔后整理）自由开关与组合白名单工序，序列化为纯 JSON 声明 | 节点级独立指定 `role:<id>` 或具体模型，运行级 `limits { maxRounds ≤ 2, maxModelCalls, maxCostUsd }` 硬兜底 | 资深作者专属流派工作流与社区纯数据预设分享 |

**Level 3 与双市场安全护栏**：将纯数据管线预设贡献点 `writing.pipelines` 纳入 [book-genesis-notes-and-style-ecosystem.md](book-genesis-notes-and-style-ecosystem.md) 4.5 节的 **`PURE_DATA_CAPABILITIES` 严格白名单**（共享剪贴板口令 `nbpipe1:` 流式解压 `≤ 32 KiB` 硬熔断 + `0.5s` 零重启热生效）。**永久排除一切可执行脚本、`eval / new Function`、动态模板表达式、`agent.skills` 与 `.svg`**，自定义审校关注词统一经 `neutral()` 标签中和；确需新增底层动作的 5% 代码插件必须走官方签名 `workflow.steps` 贡献点，其执行上下文物理隔绝 API Key、`process.env` 与直接写盘句柄。

---

### 4.3 Prompt Cache 4 区锁定与非对称上下文装配

为让连续多章写作与同章精修吃满 `90%+` 前缀缓存命中率，同时根除指令打架与剧透泄漏，对 **Writer / Reviewer / Tune** 实施非对称四区上下文编译协议：

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ Zone 0：全书静态锁定期（跨章节、跨修稿轮次 100% 字节级不变 → 置于 system） │
│  • 角色极简系统规约（Writer ≤ 150 tok，零废话）                            │
│  • @notnotype/nb-style-distiller StableBase (≤ 4000 tok)：                 │
│    四层 style-snapshot.md + 全书 charter.md + 全书 notes-ai.json           │
├────────────────────────────────────────────────────────────────────────────┤
│ Zone 1：本章静态简报期（同一章多轮审修间 100% 字节级不变 → user 首段）     │
│  • ChapterContract 完整连续 7 槽位控制串 [MODE/GENRE/STYLE/PACE/...]       │
│    （支持专精微调 Cadenza LoRA 档切换至 system 首行逐字节对齐训练分布）    │
│  • nbook.plot composeBrief 确定性简报（含 gate.ts 保密遮挡、左栏称谓表、   │
│    在场人物状态、待回收伏笔、已定案未写拍点、上章末尾 600 字衔接）         │
├────────────────────────────────────────────────────────────────────────────┤
│ Zone 2：本章易变微调期（VolatileTail ≤ 500 tok → user 中段）               │
│  • ≤ 120 字防漂移短锚点 + 暖朱砂临时切风 Delta + 本章 notes-ai.json        │
│  • 条件渲染条款（仅 MODE=EXPAND 且 humor>=2 或含轻快标签时注入幽默规则）   │
├────────────────────────────────────────────────────────────────────────────┤
│ Zone 3：本轮动作指令期（每轮追加在最末尾，绝不扰动前 3 区字节前缀）        │
│  • Round 0：本章目标字数与作者补充口令                                     │
│  • （注：Reviewer 与 Tune 走独立缓存键与极简请求体，绝不污染 Writer 前缀） │
└────────────────────────────────────────────────────────────────────────────┘
```

#### 三角色非对称上下文与四条防崩铁律
1. **三角色各取所需（拒绝全员吞全量上下文）**：
   - **Writer（`nb:wf:${projectId}:writer`）**：接收完整 Zone 0–3（含语感范文/锚句），强制关闭思考（`disableReasoning: true`）。
   - **双尺 Reviewer（`nb:wf:${projectId}:reviewer:{plot|style}`）**：剧情尺重点读 `invariants[]` + 本章细纲拍点 + `Draft v_k`；文风尺挂 `[MODE:DETECT_AI]`，只读 `@notnotype/nb-style-distiller` 编译的紧凑 **`StyleAuditRubric`（`≤ 400 tok`，剔除 2400 字 Few-Shot 范文省下 75% 文风 Token，且强制同步暖朱砂临时切风豁免项，防误判临时变奏为文风崩坏）**。Reviewer 允许开启轻量隐藏思考，但宿主在 `ompCall` 返回处**服务端强制剥离一切 thinking 内容**，绝不写入草稿、绝不透传给 Writer 或 Tune。
   - **Tune 局部修稿（`nb:wf:${projectId}:tune`）**：无需重吞整章 8000 tok 简报，仅接收目标病灶段落的 `<BEFORE>`（前 1 段）+ `<SELECTION>`（待修段）+ `<AFTER>`（后 1 段）+ 本段已核销 `spanIssues[]` + 邻近 `keepSpans[]` + 忌讳红线 + `ADHERENCE=STRICT`，输出极快（仅 `300–800 tok`）、零全局漂移，由宿主程序精确拼回全文。
2. **防指令打架硬编码护栏**：在提示词编译器中强制校验 `ChapterContract.slots.style.length <= 2`；**幽默/吐槽规则仅当 `mode === "EXPAND"` 且（`humor >= 2` 或 `style` 显式含轻快幽默标签）时条件渲染**，严肃章物理零出现。
3. **`notes-private.json` 物理 0 Token 隔离**：`nbook.writing` 与 `nbook.workflow` 的文件读取器白名单显式拉黑 `.nbook/writing/notes-private.json`（配架构单测扫描源码字符串引用），并在“透明生效摘要抽屉”向作者明示：`本轮已注入全书/本章 AI 便签 N 条｜已物理隔离私密备忘 M 条（0 Token）`。

---

### 4.4 编辑器落稿、撤销栈与冲突合并整合

彻底根治早期 AI 写作“流式吐字打碎 `Ctrl+Z` 撤销栈、第 1 轮未审先覆写原稿、后台修稿吃掉作者手改字”三大顽疾：

1. **确认前 100% 装饰层预览（复用并扩展 [`nb-markdown` `inline-draft`](../../packages/nb-markdown/src/editor/inline-draft.ts)）**：
   - 无论是 Level 0 流式直出还是 Level 1/2 多轮 `v0 / v1 / v2` 切换对照，未采纳前全部通过 ProseMirror `DecorationSet`（事务显式标记 `addToHistory: false`）在稿纸上原位渲染流式正文与词/段级校样高亮——**编辑器底层文档模型一字未改、自动保存不触发、磁盘章节文件与 Git 工作区绝对干净**。
2. **单步原子撤销封组（`closeHistory`）与手改段保护（`lockedBy: "human"`）**：
   - 作者点击「采纳」（或空章 Level 0 直出自动落稿）时，严格在编辑器写入事务前后各执行一次 `closeHistory`，使整章初稿或整批 Tune 局部补丁在编辑器历史栈中凝聚为**唯一且独立的一步**，按一次 `Ctrl+Z` 即可毫秒级完整退回起稿前状态，且绝不冲掉起稿前作者的手写历史。
   - 若作者在人工门禁处手改了某几段并点「手改后继续（`Edit-and-Continue`）」，被改段落哈希即标记为 `lockedBy: "human"`，后续 Tune 轮次在程序切片层直接跳过锁定段，严禁 AI 覆写作者亲手定下的字句。
3. **`baselineHash` 乐观锁、`nb-history` 三方合并与纸顶撤回联动**：
   - 管线启动时记录 `chapterBaselineHash`。最终落盘走 `projectFilesContract.write` 传入 `baseline: chapterBaselineHash` 及 `ChangeGroup("writing-pipeline:<runId>")`，天然点亮稿纸顶栏右侧已建好的 **「助手改过 · 撤回这一轮」**（[`nbook.history`](../../packages/nb-history/README.md) 按组整轮还原，作者后来在别段补的字不受影响）。
   - 若管线后台运行期间作者在编辑器里改动了该章导致 `baselineHash` 变化，落盘步绝不静默覆盖，而是返回结构化 `{ ok: false, reason: "changed" }`，调用 `nb-history` 内置的 `node-diff3` 三方合并能力自动对齐无冲突段落，冲突处转入 `DocumentCoordinator` Hunk Diff 逐块审阅安全合入。

---

## 五、与 NeuroBook 全生态衔接边界及系统影响

### 5.1 全生态模块协同与职责切分矩阵

| 邻近系统 / 提案 | 职责定位与协同接口 | 严禁越界的隔离红线 |
|---|---|---|
| **行内 AI（[`nbook.inline-ai`](../specs/workbench/inline-ai.md)，FB-2）** | 负责句/段级微尺度即时改写与短续写（选区 `≤ 4000` 字，产出 `150–400` 字，`Mod+J` / `/` 菜单）；审校检出的 `warn` 级单句润色建议可一键转交 `inline-draft` 微调。 | `inline-ai` 不建 `runs.sqlite` 工作流记录、不跑多轮双尺审稿；整章/大节（`1500–8000+` 字）成稿统一归 `nbook.writing`。 |
| **剧情与世界引擎（[`nbook.plot`](../specs/plot/brief.md) / `nb-canon`）** | 写前零 LLM 调 `plotWorldContract.brief`（含 `gate.ts` 保密遮挡与称谓表）生成 Zone 1 简报与 `invariants[]`；写后定稿确认后（`Write-After-Verify`）调 `plotChecksContract` 生成体检与 `CanonOfferArtifact`。 | 管线起草与循环途中严禁向 `nb-canon` 写入任何条目或剧情变更；入账提议未经作者点头严禁自动入库。 |
| **创作便签与文风生态（[book-genesis-notes-and-style-ecosystem.md](book-genesis-notes-and-style-ecosystem.md)）** | 读取 `.nbook/writing/style-snapshot.md`、`style-overrides/` 与 `notes-ai.json`，调用 `@notnotype/nb-style-distiller` 编译 `StableBase`、`VolatileTail` 与审校专用 `StyleAuditRubric`；纯声明式预设 `writing.pipelines` 接入同一 `PURE_DATA_CAPABILITIES` 热生效双市场。 | 物理级零读取 `.nbook/writing/notes-private.json`；绝不静默篡改作品已锁定的 `style-snapshot.md`。 |
| **写作搭子与 Agent 会话（`nbook.bots` 星璃 / `nbook.agent` / MCP）** | 星璃负责陪作者盘大纲、捏人物、破卡文；需要正式写章时调用 `writing_pipeline` 工具启动 `nbook.writing` 并经 `agent.toolCards` 展示受控进度卡，挂起/完成经 `hostNotice` 唤醒提示；外部 MCP 复用只读 `writing_guidance`。 | 星璃不再在多轮 ReAct `eval` 里手搓整章正文或连发 20 次工具记账；**Bot 工具绝不提供代作者点击 `HumanGate` 确认落盘的权限**。 |
| **模型角色服务（[`nbook.models`](../specs/models/service.md) / [model-roles-contract.md](model-roles-contract.md)）** | 预设默认绑定梯度角色（Writer/Tune → `main`，Reviewer/盲读 → `fast`），并在设置页提供一键添加 `writer` / `reviewer` 专精角色模板；启动前同步遍历全节点调 `port.resolve()` 做 Preflight 预检。 | 严格遵守“角色未绑定零隐式回落（`role-unbound`）”铁律，启动前直接拦截并带原位跳转，绝不半途静默换模型或跑一半炸单。 |
| **统一后台任务（[`nbook.tasks`](../specs/workbench/background-tasks.md)）** | `nbook.workflow` 实现 `TaskProvider` 向全局后台任务中心投影活跃与最近运行（单行 `≤ 2 KiB`，`waiting` 显示为“等你处理”），支持全局查看与一键停下。 | 状态归 `nbook.workflow` 自有 `runs.sqlite` 管辖，不往 `nbook.tasks` 复制第二份持久状态。 |
| **RP 演绎模式（[rp-mode-v2.md](rp-mode-v2.md)）** | 沉浸式多角色对戏探路留在 `nbook.roleplay` 四区会话引擎；试戏满意的桥段提炼为章节拍点后可交 `nbook.writing` 扩写成章；未来复杂幕后多 NPC 并发推演可复用 `nb-workflow` `wf.all`。 | 写作管线不耦合 RP 骰子、变量与双层卡片沙箱。 |
| **StyleLab（`neurobook-style-lab`）与并排应用 `cosmos`** | `ChapterContract` 与 `StyleSpec` 直接兼容 StyleLab `contract-v1`、`?view=tagger-lab` 纯文字套装及后续 Tagger v2；`packages/cosmos` 直接复用升级后的 `@notnotype/nb-workflow` 与 `@notnotype/nb-workflow-ui` 检视情报研报管线。 | 主桌面安装包保持 **0 MB 模型权重增量**，不打包 PyTorch / `mmBERT` 进主包。 |

---

### 5.2 系统影响（数据、接口、安全、迁移与回滚）

- **数据与存储边界**：
  - 工作流运行态存储位于 `<状态根>/workflow/runs.sqlite`（本机状态根，不污染作品 Git 目录，诊断与遥测仅记流程 ID、状态、错误码与计数，绝不上报作者草稿正文）；每部作品每条流程保留未结束运行与最近 10 条已结束运行，过期记录连同 `SqliteValueStore` 孤儿大值自动清扫（`sweepValues`）。
  - 作品目录内仅在作者确认采纳后通过既有 `nbook.files` / `nbook.history` / `nbook.canon` 公开服务写入普通章节 Markdown 与署名修订，不发明任何私有影子稿件库。
- **公开接口与 Monorepo 5 处必改门禁**：
  1. `docs/modules/monorepo-boundaries.md`：登记 `packages/nb-workflow-ui/` 并更新 `packages/nb-workflow/` 的 `./protocol` 子入口说明；
  2. `packages/neuro-book/src/architecture.test.ts`：`PACKAGE_SIDES` 登记 `@notnotype/nb-workflow/protocol`（`neutral`）、`@notnotype/nb-workflow` 与 `./bun-sqlite`（`backend`）、`@notnotype/nb-workflow-ui`（`web`）；
  3. `packages/neuro-book/package.json`：将纯前端包 `@notnotype/nb-workflow-ui` 列入 `devDependencies`（对齐 `watch.test.ts`）；
  4. `scripts/ci/check-documentation.ts` 与 `component-inject-tags.ts`：`COMPONENT_BARRELS` 加入 `packages/nb-workflow-ui/src/vue/index.ts` 并登记文本注入钩子；
  5. `packages/neuro-book/src/manifest.ts` 与 `server.test.ts`：登记内置插件 `nbook.workflow` 与 `nbook.writing` 及其命令域白名单（同时保持 `nb-workflow` 与 `nb-workflow-ui` 均为 `"private": true` 随 `pack-app.ts` 打入应用产物，不进入 `nb-story` 等公开发布包依赖链，确保 `bun run release:check` 零许可证与私有依赖违规）。
- **安全、迁移与回滚**：
  - 旧作品零迁移成本打开，未配工作流时自动走默认 Level 0 直出；`packages/cosmos` 现有 `SqliteWorkflowBackend` 表结构兼容保留或经 `nb_workflow_meta` 版本号无损演进。
  - 若需回滚，关闭或卸载 `nbook.writing` 插件完全不影响既有作品章节文件、`nb-canon` 世界日志与 `nbook.inline-ai` 行内写作。

---

## 六、分期实施路线图、验收门禁与对 Spec 的预期改动

### 6.1 四阶段实施路线图与验收门禁

```text
Phase 1：微内核重构 + nbook.workflow 宿主 + ompCall 缓存修复（后端底座闭环）
   │  门禁：nb-workflow 确定性重放/有界循环/强杀恢复/1MiB 帧护栏单测全绿；缓存键命中实测验证
   ▼
Phase 2：@notnotype/nb-workflow-ui 3 席视觉盲评 → 独立包实装 + /lab 12 项门禁
   │  门禁：nbdev 3 席活原型评审板开发者拍板；boundary + style-tokens + 8 主题×3 视口截图零告警
   ▼
Phase 3：nbook.writing 敏捷写作管线端到端接线 + 样章 *.llm.test.ts 标定 + 实机 E2E
   │  门禁：L0 直出 / L1 双尺局部精修 / 早停回滚 / 三方合并落稿全链路 E2E；亮暗双态实机取证
   ▼
Phase 4：Level 3 插槽式自定义编排 + writing.pipelines 纯声明式双市场分享 + 跨场景扩展
      门禁：32KiB 口令熔断与零代码安全测试；横向支撑全书增量体检、拆书与 cosmos 管线检视
```

1. **Phase 1（引擎微内核重构 + 宿主落地 + Prompt Cache 止血）**：
   - 完成 `packages/nb-workflow` 的 `./protocol` 纯类型剥离、`ephemeral-stream` 快路径、`WorkflowGraphDefinition` 有界循环调度器、`RoundArtifacts` 局部重跑、移除运行时 `typescript` 依赖；
   - 挑拣 `8fbaac37ca`（`nb-canon` 依赖还原修复），落地 `nbook.workflow` 服务端宿主（`runs.sqlite`、租约即借即还、`#unsettledWrite` 围栏、三维预算熔断、`100ms / 64 KiB` `FrameMerger` 流推送、`nbook.tasks` 桥接），归档废止 `writing.book-start`；
   - 补齐 `nbook.workflow`、`nbook.inline-ai`、`nbook.plot` 对 `ompCall` `meta.session`（固定 `promptCacheKey`）的透传。
2. **Phase 2（`@notnotype/nb-workflow-ui` 3 席视觉盲评与独立包 + `/lab` 落地）**：
   - **前置视觉门禁**：先执行配置表单仓库外 `free-design` 自由设计对照反哺 `nb-ui` 原语；再以《星瑕》第 38 章真实题材样本在隔离草稿区制作 **3 席可交互活原型（1600×900 与 390×844 双视口）**，经 `nbdev artifact publish` 评审板对 **Q1（工序轨与有界循环舱母题）、Q2（运行态病灶/Diff 检视与「采用当前稿」早停）、Q3（三档速度/质量渐进配置面板）** 盲评拍板定稿；
   - 建立 `packages/nb-workflow-ui` 六子入口，通过 `boundary.test.ts`、`workflow-projection.contract.test.ts`、`style-tokens.dom.test.ts` 及 `/lab` 四主题 × 明暗两态 × 三视口 × `lab:shot` 无障碍靶尺寸全量验收。
3. **Phase 3（`nbook.writing` 敏捷写作管线端到端接线与真实样章标定）**：
   - 冻结 5 大领域对象，实装 Level 0 默认单 Writer 极速直出、Level 1 双尺审稿 + 程序原文 `quote` 核销 + Tune `<BEFORE>/<SELECTION>/<AFTER>` 局部补丁 + `keepSpans` 护体 + 硬门退化自动回滚、Level 2 写前简报预检与写后异步 `Write-After-Verify` `CanonOffer`；
   - 完成稿纸顶栏快切胶囊与右缘互斥校书台承载、编辑器 `DecorationSet` + `closeHistory` 原子落稿与 `nb-history` 三方合并撤回、星璃 `writing_pipeline` 工具卡桥接；
   - 在获得授权后运行真实题材样章 `*.llm.test.ts`，实测标定前缀缓存命中率、1 轮局部精修收敛率与默认预算阈值，完成亮暗双态实机浏览器 E2E 验收。
4. **Phase 4（Level 3 声明式编排、社区预设热生效与横向复用）**：
   - 实装 `WorkflowPipelineEditor` 插槽式工序编排器与可选 `LayoutEnginePort`（桥接宿主 `elkjs`）；
   - 将 `writing.pipelines` 接入 `PURE_DATA_CAPABILITIES` 零重启热生效市场与 `nbpipe1:` 口令分享；横向复用到全书 200+ 章增量体检、拆书流水线与 `packages/cosmos` 工作流检视。

---

### 6.2 对 Spec 与 ADR 的预期改动

本提案获接受后，将按阶段新建或更新以下 Spec 与 ADR：

1. **修订 [`docs/specs/workflow/host.md`](../specs/workflow/host.md)（`workflow.host`）**：补充 `ephemeral-stream` 快路径语义、声明式有界循环图注册契约、`(project, concurrencyKey)` 细粒度并发互斥键、六类 `WorkflowStreamEvent` 流协议（`100ms / 64 KiB` 合并与 `1 MiB` 单帧保护）、三维预算熔断（轮次 × 次数 × 金额/Token）、`Accept-Early` 早停与局部节点重跑接口；移除对已取代 `writing.book-start` 的首条流程绑定描述。
2. **归档废止 [`docs/specs/writing/book-start.md`](../specs/writing/book-start.md)**：因开书闭环已由 [`writing.book-opening`](../specs/writing/book-opening.md) 与 [book-genesis-notes-and-style-ecosystem.md](book-genesis-notes-and-style-ecosystem.md) 统一承接，移入 `docs/archived/` 避免契约冲突。
3. **新建 `docs/specs/ui/workflow-view.md`（`ui.workflow-view`）**：定义 `@notnotype/nb-workflow-ui` 的纯数据输入视图模型、判别联合动作 `WorkflowUiAction`、可选注入端口、三层渐进式组件（`WorkflowDirectStamp` / `WorkflowLoopInspector` / `WorkflowStageCanvas` / `WorkflowAskDock` / `WorkflowPipelineSettings`）、键盘漫游、四态、三视口转置与 L1 令牌合规验收标准。
4. **新建 `docs/specs/writing/pipeline.md`（`writing.pipeline`）**：定义 `nbook.writing` 的 5 大领域对象合同、Level 0–3 四档行为、确定性前置硬门指标、双尺审稿与 `≥ 4` 码点原文引文核销规则、Tune 局部修稿与退化自动回滚、Prompt Cache 四区装配、`notes-private.json` 物理零接触、编辑器原子落稿与三方合并、`Write-After-Verify` 入账提议卡，以及默认写作景顶栏/右缘互斥落位规则。
5. **联动更新 [`docs/specs/workbench/inline-ai.md`](../specs/workbench/inline-ai.md)、[`docs/specs/runtime/plugins.md`](../specs/runtime/plugins.md) 与待建的 `docs/specs/writing/notes-and-styles.md`**：补齐 `inline-ai` 固定 `promptCacheKey`、`@notnotype/nb-style-distiller` 的 `StyleAuditRubric` 审校瘦身输出，以及 `PURE_DATA_CAPABILITIES` 纳入 `writing.pipelines` 的纯数据白名单校验规则。
6. **新建 ADR**：记录「工作流采用持久重放账本底座 + 结构化有界循环图 IR 双层微内核，以及独立前端包 `@notnotype/nb-workflow-ui` 经结构化协议与 `devDependencies` 契约测试零 `node:*` 解耦」的长期架构决策。

---

## 七、待主人拍板的关键取舍（待定项）

以下 5 项产品与架构关键取舍已收敛全部证据与利弊，请主人拍板定夺：

### 决策 1：日常写作管线在默认「写作景」的入口落位与审校展开形态
- **背景约束**：写作景默认无底部状态栏，且右缘已有「本章剧情 / 写作搭子 / 硫酸纸 / 批注边栏」四选一严格互斥规则。
- **推荐方案（方案 A：稿纸顶栏轻胶囊 + 右缘互斥校书抽屉）**：在稿纸顶栏右侧（紧邻「助手改过 · 撤回这一轮」）放置低调的档位快切胶囊（`[⚡ 直出 ▾]`）与 Level 0 28px 单行印记；当开启 Level 1/2 精修循环时，顶栏下缘仅浮现 36px 恒高进度条（含轮次刻度与显眼的 `采用当前稿` 早停钮），点开查看详细病灶批注与校样 Diff 时，作为右缘互斥组成员展开（自动收起搭子或硫酸纸），零底栏依赖、零第五浮窗打架。
- **备选方案（方案 B：全部内嵌进右岛「本章剧情」面板 / 方案 C：稿纸底部悬浮起稿岛）**：方案 B 稿纸最干净，但关着右岛写作时看不见实时进度与一键早停钮；方案 C 类似对话输入框常驻稿面底部，但在长章尾段打字时容易遮挡视线并与行内浮笺冲突。

### 决策 2：Level 1「精修循环」的默认迭代轮次与修稿粒度策略
- **背景依据**：StyleLab 135 章实测表明 1 轮定向修稿即可拿走 80%+ 去 AI 味收益（成本仅 `~1.2×`），超过 2 轮边际收益骤降且易改僵文气；整章重写极易破坏未命中段落的悬念与马甲保密。
- **推荐方案（方案 A：默认 `1 轮`、硬顶 `2 轮` + 强制默认 `Tune Span 级局部外科补丁`）**：用户切到「精修循环」开箱默认为 `1 轮`（界面提供 `1 轮 | 2 轮` 切换），修稿默认只将实锤病灶所在段落 `<BEFORE>/<SELECTION>/<AFTER>` 送入 Tune 局部替换，其余段落程序字节级锁定不动；仅当作者显式点击「整章重起一稿」时才触发全文重写。
- **备选方案（方案 B：默认 `2 轮` + 允许模型遇多处问题自动退回整章重写）**：上限纠错力度更猛，但单章耗时与输出 Token 成本翻倍，且存在自动重写抹平初稿灵气句的风险。

### 决策 3：独立可视化包命名与编排画布形态上限
- **背景依据**：既要服务 `neuro-book` 写作/拆书/全书体检，也可供并排应用 `packages/cosmos` 情报工作流与文档站复用，同时必须彻底杜绝 n8n 式蜘蛛网连线。
- **推荐方案（方案 A：命名为 `@notnotype/nb-workflow-ui`，采用「零依赖结构化书案工序轨 + 有界循环胶囊舱 + 插槽 `+` 编排」并预留可选 `LayoutEnginePort`）**：包本体 0 第三方图库依赖、`< 0.5ms` 同步排版、天然适配 390px 竖向转置，自定义管线通过槽位 `+` 插入与 `Splitter` 属性栏零连线编排；未来遇到非串并联复杂通用 DAG 时由宿主按需经 `LayoutEnginePort` 注入既有 `elkjs` Worker，永久禁止引入 `@vue-flow/*` 自由拉线画布。
- **备选方案（方案 B：小说专用包 `@notnotype/nb-writing-pipeline-ui` / 方案 C：直接把 `elkjs` 作为必选依赖画自由节点连线图）**：方案 B 无法给 `cosmos` 与通用后台任务复用；方案 C 增加 1.4 MB 必选包重且极易退化回工程接线板观感。

### 决策 4：本地未合入分支 `notnotype/w70-t03-workflow` 与 `writing.book-start` 草案的处置
- **背景依据**：该分支包含有价值的 `nb-canon` 依赖还原修复与 `nbook.workflow` 租约/写未决围栏骨架，但其模型步骤丢弃了流式 `onDelta`、漏传 `meta.session`，且其中的 `nbook.book-start` 四阶段开书已被 `2026-12-25` 定案的 `book-genesis-notes-and-style-ecosystem.md` 取代。
- **推荐方案（方案 A：挑拣底座精华 + 干净重建流式图执行层 + 正式归档废止 `writing.book-start`）**：独立 cherry-pick `nb-canon` 修复（`8fbaac37ca`），吸收 `nbook.workflow` 的 SQLite 租约与 `#unsettledWrite` 围栏设计并按新有界循环图与流式契约干净实装；不合入 `nbook.book-start` 代码并将 `docs/specs/writing/book-start.md` 移入 `docs/archived/`。
- **备选方案（方案 B：先将 `notnotype/w70-t03-workflow` 原样变基合入 `master`，再开新分支大改并删 `book-start`）**：会向 `master` 临时引入无流式、无缓存且与新开书体系重叠的过渡代码与废弃插件 ID。

### 决策 5：实施启动节奏（是否双轨并行启动 `@notnotype/nb-workflow-ui` 3 席视觉盲评与 Phase 1 引擎底座）
- **推荐方案（方案 A：前后端双轨并行启动）**：提案拍板后，后端立即启动 **Phase 1**（`nb-workflow` 微内核重构、`nbook.workflow` 宿主与 `ompCall` Prompt Cache 修复，纯后端确定性单测可独立闭环）；前端同步启动 **Phase 2 前置视觉门禁**（配置表单仓库外 `free-design` 对照 + 基于《星瑕》第 38 章真实数据的 Q1/Q2/Q3 三席可交互活原型 `nbdev` 盲评板），由于 `@notnotype/nb-workflow-ui` 零引擎运行时依赖，待盲评一定调即可直接在 `/lab` 实装并在 Phase 3 无缝会师。
- **备选方案（方案 B：严格串行，等 Phase 1 后端全部合入后再启动 UI 盲评）**：战线单线程最稳，但总体日历周期会拉长一轮盲评交互等待时间。

---

## 八、决策记录

暂无（待开发者审阅拍板后记录）。
