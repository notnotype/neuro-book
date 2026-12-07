# 实施计划：剧情与设定统一（w00039 / t48）

## 1. Context

### 背景与目标
当前设定侧（`nbook.canon`）与剧情侧（`nbook.plot`）分属两个侧栏与两套割裂心智：
- 设定条目树与剧情总览（谁知道什么、伏笔账本、目标表）分离，且剧情表只读、无故事编排入口；
- 人物态度拆在 `nbook.plot.attitude`（`att`），与 `nbook.canon.rel`（`rel`）割裂；
- 人物目标在条目树里铺开大量子节点，人物页“知道什么”底部出现重复原始字段表，伏笔账本“接下来”与“待排回收”口径矛盾，且未区分一般关联设定与状态敏感物件；
- `StoryChange` 缺少因果边与日常拍标记，`binder.ts` 丢失活页夹卷/分组层级，`WorldHost` 未接入浏览器确认签发导致界面无法拍板决策，Agent `eval` `canon` 对象仅支持 6 个设定条目读写方法。

本 Task 目标：在保持 `nb-canon` 内核通用、`nbook.plot → nbook.canon` 单向依赖（ADR 0041）的前提下，统一作者 Web UI 与 Agent `eval` `canon` 的设定/剧情编排工作台，使作者与 Agent 共用同一套「承载树（前史 / 卷→章→拍 / 未排章）× 因果树（`causedBy` + `standalone`）」与伏笔、秘密/知情、目标、关系/态度、轻决策读写能力。

### 依据与已确认决定
- **设计评审**：`.agents/works/w00039-novel-writing-plugins/tasks/t48-plot-unify/artifacts/review/index.html`（v1–v7，三轮交互评审全部批准并关闭，`62b97f1bd`）；静态参考稿位于 `packages/neuro-book/src/plugins/lab/web/drafts/w00039-t48/`。
- **架构与规范依据**：
  - [ADR 0041](../../../../docs/adr/0041-world-engine-kernel-mechanisms-plot-plugin-semantics.md)（内核只加通用机制，剧情语义归剧情插件）
  - [ADR 0039](../../../../docs/adr/0039-world-engine-segmented-revision-log.md)（世界日志落点与本机目录分工）
  - [ADR 0027](../../../../docs/adr/0027-builtin-and-third-party-plugins-are-equal.md)（内置与第三方走同一贡献点）
  - `docs/specs/canon/{model,components,revisions,project,author-ui,agent-tools}.md`
  - `docs/specs/plot/{author-ui,foreshadowing,goals,knowledge,decisions,brief}.md`
  - `docs/specs/agent/contributions.md`
  - `packages/nb-ui/docs/design-language.md`、`packages/nb-ui/docs/ui-development-spec.md`
- **已锁定的关键拍板（2026-12-03 / 2026-12-04 / 2026-12-07 设计审查后补充确认）**：
  1. **范围与延后**：本次做设定与剧情统一编排及 Agent `eval` `canon` 扩充；写手简报（`t36`）、写完后检查、记账管线、故事时间/世界线编辑界面留后（保留底层字段）。
  2. **统一「故事」侧栏**（`t48-sidebar=unified`）：删除 `nbook.plot.sidebar` 并在工作台布局恢复中做一次性跨插件退役清理；顶部 4 个无框总览入口（故事编排 / 伏笔账本 / 谁知道什么 / 待定与约束），下方接设定条目树，首次打开默认展开「人物」与「剧情线」分组。
  3. **目标方案乙**（2026-12-03、`t48-char-goals=tab`）：后端保留独立 `目标` 条目（保留对称冲突、隐秘绑定、`premiseChanged` 诊断），默认条目树经 `hiddenInTree` 隐藏（可见子孙向上提升避免失联）；人物页提供固定第 5 核心分页「目标」（含新建、编辑、状态推进与正式删除入口），保留全局目标表页（命令 + 人物页入口打开，不占侧栏第 5 行）。
  4. **人物页固定 5 核心分页**（2026-12-07 确认）：始终按顺序呈现 **人物 / 关系 / 目标 / 知道什么 / 经历**；普通/龙套人物尚未启用 `nbook.canon.rel` 或 `nbook.plot.knowing` 模块时仍露出空态核心分页，首次添加关系或知情时原子自动启用对应模块并写入。
  5. **开发期破坏性切换（`att → rel` 与旧版式）**（2026-12-07 确认）：当前处于开发期无对外发布存量作品，直接删除 `nbook.plot.attitude` 与 `AttitudeBoard`、合入 `nbook.canon.rel`（version 1，放宽 `targets`，增加 `态度`/`起因`/`称呼` 子字段）并清理默认 `boardLayout` 末尾 `<Fields>`，仅迁移样本与测试夹具，不编写旧日志历史迁移器。
  6. **作者确认签名的轻量暂缓策略**（2026-12-07 确认）：持久化签名密钥、离线复验与对抗无沙箱本机代码的 OS 隔离暂缓；`WorldHost` 使用进程内临时随机 HMAC 密钥（不落盘进 `.nbook/world/`），仅向 `RemoteConsumer.location === "browser"` 且携带 `authorConfirm`（与显式 `authorizations` 互斥、核对预览版本）的请求签发 `via: "confirm"`，同步打通还原对话框的受保护确认；作为界面通路与防 Agent 普通工具误调护栏，不承诺隔离已获批运行的同权限无沙箱本地代码。
  7. **双树故事编排与待收编三类互斥判据**（`review v6` + 2026-12-07 确认）：承载树放工作台左栏（复用 `.binder` 卷章层级 + 经公开命令跳正文 + 存在时单列「原章已移出」分组，不做卷章结构增删改）；模式 1「写章编排」右栏「局部因果」按需自动展开（`t48-r3-local-causal-default=auto`）；模式 2「因果梳理」左抽屉「待收编」在完整有效图上按互斥判据分列：未接因（无前因无后果且非前史/非日常，可标日常）、无根拍（无前因但有后果的链头）、悬尾未接（已有前因、已写拍且无后果，提供接后果/标完结，不直接标日常）；主区缩进大纲（`Enter`/`Tab`/`Shift+Tab`/`Esc` 退出焦点 + `↳ 另源于`）与 SVG 节点连线画布切换；`早于前因` 仅非阻断红字/红线提示与行内修正浮层。
  8. **三张总览表可写**（`t48-tables-edit=true`）：伏笔账本、谁知道什么、待定与约束全部支持锚定浮层就地写入。

### 工作方式与约束
- 实现阶段在独立 worktree 的特性分支开发，主工作区保持 `master`（只做 `.agents/works/` 与规划文档提交）；忽略主工作区现有其他任务的未提交改动。
- 严格遵守 `packages/neuro-book/src/architecture.test.ts`：跨插件运行时只允许引用对方 `shared/contracts.ts`，依赖方向严格单向 `plot → canon`，绝不反向 `canon → plot`。
- 界面严格使用 `@notnotype/nb-ui/components` 与 UnoCSS `<span class="i-lucide-*" />` + 设计 Token，禁止写死色值或沿用草稿原型里的内存模拟状态（全部接入真实 `canonReadsKey`、`world.write` 协调层与 `plotAuthorContract`）。

---

## 2. 技术选型

| 通用问题 | 选用方案 | 理由 | 否决方案 |
|---|---|---|---|
| `eval` 全局对象 `canon` 承接剧情高阶方法 | 扩展 `agent.evalObjects` 支持 `extensible?: boolean`（`canon` 声明 `extensible: true`，`plot` 随启动登记集追加 6 个方法）；`AgentTools` 用同一份裁决表驱动执行、目录与文档，Profile 按对象跨插件合并单行 | 保持 `plot → canon` 单向依赖与 ADR 0041；`docs://eval/canon.md`、Profile 与执行侧口径完全一致 | 在 `canon` 反向导入 `plot`（破坏单向依赖）；另建全局对象 `plot`（割裂 Agent 统一 `canon` 心智）；只过滤 `all()` 不过滤 `catalog()`/`profile-view`（导致设置页出现重复行或死开关） |
| 浏览器拍板决策与还原的作者来源签发 | `WorldHost` 持有进程内 `node:crypto` 随机 HMAC-SHA256 临时密钥（不落盘）；`remote.ts` 校验 `consumer.location === "browser"`、`authorConfirm` 与显式 `authorizations` 互斥、核对预览版本后签发 `via: "confirm"` | 零新依赖、不污染进 Git 的 `.nbook/world/`、无磁盘密钥并发/损坏问题、保留 `nb-canon` 完整授权校验、同步打通受保护还原确认，并按开发者决定暂缓重型持久密钥与 OS 隔离 | 把私钥写进 `.nbook/world/`（违反 ADR 0039 Git 提交边界）；放宽内核跳过授权（破坏已有内核契约与测试）；另建跨 OS 用户守护进程（过度扩张本次范围） |
| 态度与关系合并的 Schema 演进 | 在 `nbook.canon.rel`（`version: 1`）的 `rel.关系` 列表项上追加 `态度`（语义档）、`起因`（ref `知识点`）、`称呼`（text）并放宽 `targets`；开发期破坏性删除 `nbook.plot.attitude`，不写旧日志迁移器 | `canon.components` 规定版本不匹配会变只读；保持 v1 且在开发期直接清理样本/夹具，干净无双写垫片 | 升 `rel` 到 v2（导致现有 `rel` 变只读）；写复杂历史补丁重写器（无对外存量作品，收益极低） |
| 因果图判环（含补偿还原）、倒置判定与 SVG 布局 | 手写轻量纯函数（DFS 三色判环覆盖普通发布与补偿还原；基于内核全序在完整有效图先算提示；分层树布局 + 贝塞尔曲线 SVG） | 单作品故事变更在百至千级，纯函数 < 120 行、零外部重型图库包体积，且确保普通发布与 `revert` 均不破坏 DAG 不变量 | 只在普通发布判环、放任补偿还原恢复旧边成环；在按章/线筛选后的子图上算提示（导致切换筛选时未接因/悬尾跳变） |
| 活页夹卷/章层级与工作台有界快照 | `binder.ts` 沿用 `fast-xml-parser` 解析 `<group>` 递归树，与章序/章标题作为同一份宿主输入原子切换并进 `CanonSnapshot`；`workshop` 返回受 `CANON_BUDGET_BYTES` 约束的卷章索引 + 分页摘要拍 | 同一份快照保证卷章树与拍数同代；分页短摘要避免 1000 章×1KiB 触及 960 KiB `too-large` 导致工作台打不开 | 浏览器拼 `chapters` 与 `workshop` 两次 RPC（两代混拼）；首读全量返回完整 `text` 与 `patches`（大书超预算打不开） |
| 侧栏设定树隐藏目标与可见后代保护 | `WorldService.tree()` 增加规范化 `excludeKinds`，采用“隐藏匹配种类节点、将其可见子孙向上提升到最近可见祖先”的统一投影，同步用于 `items`、`hasChildren`、`remaining`、墓碑与游标签名 | 避免空展开箭头与页大小漂移，同时防止已有/误挂在目标下的普通设定变成不可达黑洞 | 前端过滤 `EntryTree.vue`（空箭头与页长漂移）；整支直接裁掉（隐藏父下普通设定失联） |

---

## 3. 关键设计

### 3.1 `packages/nb-canon`（内核：因果 DAG、补偿护栏、受限视图投影、树提升过滤与活页夹分组）
- **改动文件**：
  - `src/core/schema.ts`：`StoryChangeSchema` 与 `StoryChange` 新增可选 `causedBy?: string[]`、`standalone?: boolean`；导出 `BinderNode`（`{kind: "group", title: string, children: BinderNode[]} | {kind: "chapter", id: string}`）。
  - `src/world/references.ts`：`walkReferences` 的 `kind === "change"` 分支新增 `list("causedBy", "change", record.causedBy, false)`（自动获得 `tmp:` 替换、`refs` 记录与 `revert` 依赖追踪）。
  - `src/world/world.ts`：
    1. **普通发布因果校验（`validateCausalEdges`）**：
       - 对每个写入对象按改前/改后 `causedBy` 边集合差分，仅对**本次新增或改绑的边**校验目标存在（在候选世界 `changes` 中）且状态不为 `undone`（已存且未改动的指向 `undone` 边原样放行，不卡死下游无关编辑）；
       - 校验无自环、无重复项、`standalone === true` 与非空 `causedBy` 互斥（报错码 `invalid-causal`，带具体对象 `ref` 与 `path` 如 `causedBy[0]`）；
       - 对完整候选图做三色 DFS 判环；安放时间倒置**不阻断**写入。
    2. **补偿还原因果护栏（`revert` / `previewRevert`）**：
       - 在 `#revertPlan` / 补偿发布前，对补偿候选世界运行相同的因果结构与 DAG 判环检查（防止“A→B 被 R 删除，后续 S 加 B→A，单独还原 R 恢复 A→B 成环”）；若违反因果 DAG 不变量，拒收并返回结构化失败（`invalid-causal`），绝不写盘留下有环日志。
    3. **多 `replaces` 合并判环修复**：
       - 替代环检测改为遍历所有 `replaces` 边（不再只沿首条 `replaces`），保障多计划合并的原子安全。
  - `src/service/service.ts` & `src/service/reads.ts`：
    - `tree(parent, options)` 新增 `excludeKinds?: readonly string[]`：规范化去重排序并纳入游标读取参数；构建层与计算 `hasChildren`、`remaining`、墓碑保留时采用统一“隐藏匹配节点并提升可见后代”投影。
    - 宿主输入新增规范化 `groups?: readonly BinderNode[]`：与 `chapters` / `chapterLines` / `chapterTitles` 在写队列与发通知前整体原子切换；仅改卷名或分组而章序不变时不推进版本，照常发 `inputChanged("chapters")` 并更新章组代次/读戳；`CanonSnapshot`（项目内只读视图）同步携带 `chapters` 详情与 `groups`。
    - **受限视图（`viewed`）投影**：
      - `viewed().changes()` 与 `viewed().presence()` 投影返回对象的 `causedBy`，仅保留指向当前受限视图可见变更的端点 id，不泄露截止位置之后或其他世界线的变更 id；
      - `viewed().chapters()` 按可见章 id 集自底向上递归裁剪 `groups`（删掉不含可见章的组，不泄露未来章与未来卷名）。
  - `src/index.ts` & `src/schema.ts`：导出 `BinderNode`、`neededAuthorizations` / 因果校验辅助类型与更新后的 schema；保持主入口不引 `node:*` / `bun:*`。

### 3.2 `packages/neuro-book/src/plugins/agent`（可扩展全局对象与一致工具索引）
- **改动文件**：
  - `shared/points.ts`：`EvalObjectDeclarationSchema` 新增 `extensible: Type.Optional(Type.Boolean())`。
  - `backend/eval/objects.ts`：`EvalObject` 新增 `readonly extensible: boolean`。
  - `backend/tools.ts`：
    - 抽出统一的**有效工具裁决索引**（根据当前声明快照一次计算对象归属 + 同名方法冲突）：
      - 归属规则：`object !== undefined && (object.plugin === plugin || object.extensible === true)`，否则排除并诊断 `eval-object-missing`；
      - 冲突规则：同一 `${global.object}.${global.method}` 出现 > 1 条工具时全部排除并各诊断 `eval-method-conflict`；
    - `all()`、`catalog()`、`methodsOf()`、`evalMethods()` 与 `forSession()` 全部从该同一裁决索引派生（杜绝执行侧排除而 Profile 目录仍列出的不一致）。
  - `web/profile-view.ts`（& `shared/profile-tools.ts`）：
    - 构建对象展示行时，先跨插件按 `global.object` 聚合所有有效方法，再将整行归入该对象所有者插件分组下，保证 Profile 设置页里 `canon` 只显示单一一行（汇总 `canon` + `plot` 的全部有效方法，支持按默认集/对象级开关/缺省方法补齐）。
  - 生命周期口径：按本次启动登记集聚合生成 `docs://eval/canon.md` 与 Profile 目录（与现行插件平台启动语义一致）。

### 3.3 `packages/neuro-book/src/plugins/canon`（Shared + Backend：内置组件、活页夹层级、轻量确认签发、Agent 内核扩展）
- **改动文件**：
  - `shared/components.ts`：
    - `REL_COMPONENT`（`nbook.canon.rel`，`version: 1`）：放宽 `targets` 允许任意条目；`关系` 列表 `item` 保留 `关系`（text）、`备注`（text），追加 `态度`（text, `precision: "semantic"`）、`起因`（ref, `targets: ["知识点"]`）、`称呼`（text）。
    - 新增 `PLOTLINE_COMPONENT`（`nbook.canon.plotline`，namespace `plotline`，v1，`kinds: [ENTRY_KINDS.plotline]`）：`层级`（`main`/`side`）、`状态`（`active`/`paused`/`resolved`/`abandoned`）、`主题`（text）、`核心人物`（ref-keyed list，子字段 `角色`）、`简介`（semantic text），默认版式 `<PlotlineCard />`。
    - `BUILTIN_ENTRY_KINDS`：新增 `剧情线` 种类（默认 `[PLOTLINE_COMPONENT]`，图标 `i-lucide-git-branch`）。
  - `shared/entry-kinds.ts`：`EntryKindDeclarationSchema` 新增 `hiddenInTree?: boolean`；`mergeEntryKinds` 合并规则为任一登记为真即真；导出 `hiddenEntryKinds(merged)`。
  - `shared/causal.ts`（新增纯函数模块，供 `canon/backend`、`plot/core` 与前端共用）：
    - `computeCausalHints(allActiveChanges, chapterOrder, revisionOrder)`：始终在**完整有效图**（裁剪/筛选前）上按内核全序（安放 + 修订版本 + 变更 id 决胜键）计算：
      - 互斥三类待收编分类：`unlinked`（非前史、非日常、既无有效前因也无有效后果）、`rootless`（非前史、无有效前因但有后果）、`dangling`（已有有效前因、已写拍且无有效后果）；
      - 倒置明细 `inversions: [{causeId, causeAt, selfAt}]`（未排章与原章已移出的拍不判倒置）。
  - `shared/contracts.ts`：
    - `canonWorldContract`：`tree` 输入追加 `excludeKinds?: string[]`；`publish` 与 `revert` 输入追加可选 `authorConfirm?: {readonly previewVersion: number; readonly quote?: string; readonly id?: string}`；
    - `CanonSnapshot` 同步携带章表与 `groups`；
    - 新增 `CANON_SIDEBAR_ITEMS_POINT = "canon.sidebar-items"` 贡献点 schema；`CANON_ENTRY_TABS_POINT` 追加可选 `afterComponent?: string`；
    - 暴露公开的章节正文跳转命令常量 `CANON_OPEN_CHAPTER_COMMAND = "nbook.canon.open-chapter"`（供 `plot` 工作台安全跨插件调用，避免私引内部实现）。
  - `backend/binder.ts`：保留原 `chapters` / `lines`，新增解析并规范化的 `groups: readonly BinderNode[]`（递归保留 `<group title>` 与 `<chapter id>`，同名组不合并丢失，空组不影响扁平 `chapters`）。
  - `backend/author-sign.ts`（新增，轻量内存签发）：
    - 在宿主进程内存生成 32 字节随机 HMAC-SHA256 密钥（不落盘进 `.nbook/world/`）；
    - 提供 `verifyAuthorSource(source)`（先验证固定 64 字符 hex 格式再 `timingSafeEqual`，防不等长异常）与 `signBrowserConfirm`（按 `WriteRequest` / `RevertRequest` 复用 `@notnotype/nb-canon` 的 `authorizationBinds` + `signedContent` 签发 `via: "confirm"`）。
  - `backend/world-host.ts`、`backend/plugin.ts` & `backend/remote.ts`：
    - `createWorldHost(projectId, root, report)` 向 `WorldService.open` 传入 `project: projectId`、`verifyAuthorSource` 以及含 `groups` 的 `binder`；`reloadBinder` 整组原子更新章序/标题/分组；
    - `provideRemote(canonWorldContract, (consumer) => remoteWorld(host, holdings, consumer))`；
    - `remote.ts` 处理 `publish` 与 `revert` 的 `authorConfirm`：
      1. 必须满足 `consumer.location === "browser"`（非浏览器带 `authorConfirm` 一律拒收 `author-source-invalid`）；
      2. `authorConfirm` 与显式 `authorizations` 互斥（同时传入时显式拒收 `author-source-invalid`，避免重复授权或吞掉坏授权）；
      3. 在写队列进入实际发布前核对当前世界版本与 `authorConfirm.previewVersion` 一致（防止预览与提交之间出现新依赖或状态漂移，不一致返 `version-conflict` 要求前端重预览再确认）；
      4. 一致时按内核需授权清单逐项签发 `via: "confirm"` 交内核最终校验。
  - `plugin.ts` & `backend/agent-object.ts`：
    - `evalObject("nbook.canon.canon", { ..., extensible: true })`，更新 `CANON_OBJECT_DOCS`；
    - 新增 5 个内核编排方法：`canon.chapters()`、`canon.changes(filter?)`、`canon.writeChanges({title, why?, version, ops, requestId?, preview?})`、`canon.decisions(filter?)`、`canon.writeDecisions({title, why?, version, ops, requestId?, preview?})`；
    - 统一明确：`writeChanges` / `writeDecisions` 的 `version` 为基线世界版本号（用于对象级乐观锁）；支持调用方传可选 `requestId` 实现跨 eval 调用重试幂等与 `outcome` 查结局（不传时按 `invocation` 派生）；回执返回受预算约束的 `impact` 摘要（补读超预算或失败时以结构化 `{available: false, reason}` 标明，绝不以空数组冒充）。

### 3.4 `packages/neuro-book/src/plugins/plot`（Shared + Core + Backend：态度切口、伏笔增强、有界工作台、Agent 剧情方法）
- **改动文件**：
  - `shared/declarations.ts`：
    - 删除 `COMPONENT_IDS.attitude`（`nbook.plot.attitude`）与 `VIEW_TAG_IDS.attitude`（`AttitudeBoard`）；**同一切片同步移除 `plot/web/plugin.ts` 中 `AttitudeBoard` 注册与 `entry-views.dom.test.ts` 旧引用**，确保 S2 编译绿；
    - `FORESHADOW_COMPONENT`（v1）新增 `相关` 字段（ref-keyed list，子字段 `说明` text，不限 `targets`，不触发 `objectTouched`）；保留敏感 `物件`；
    - `boardLayout` 去掉末尾拼接的 `\n\n### 字段\n\n<Fields module="${namespace}" />`。
  - `plugin.ts`：
    - `PERSON_MAIN_PRESET` 仅追加 `[COMPONENT_IDS.knowing]`；
    - 向 `CANON_ENTRY_KINDS_POINT` 登记 `伏笔`、`知识点`、`目标`（`hiddenInTree: true`）。
  - **全量 `att → rel` 切口（含保密关卡修复）**：
    - `core/goals.ts`、`core/author/goals.ts`、`core/author/knowing.ts`：全面切至读取 `rel.关系` 的 `态度`/`起因`/`称呼`；
    - `core/brief/appearance.ts`、`core/brief/gate.ts`、`core/brief/context.ts`：`称呼` 与态度改读 `rel.关系`；`appearance.ts` 从 `SKIPPED_NAMESPACES` 移除 `"att"`，并对 `rel.关系` **无条件只投影 `关系` 与 `备注` 子字段**，彻底不经默认样子段输出 `态度`/`起因`/`称呼`（严防绕过在场/马甲保密关卡）。
  - `core/foreshadowing.ts` & `core/author/ledger.ts`：
    - `rawTellings` 同时收录**未排章计划**上的 `nbook.plot.node` 标注（与已排章计划分开存储，不参与章序与“接下来 / 待排回收”计算，但可列出与编辑）；
    - `ledger.ts` 返回的每个节点携带稳定可写身份 `{ownerKind: "change" | "entry", ownerId, tellingId, markIndex, source: "node" | "reveal" | "inherited", editableTarget}`（揭示/继承派生节点给出原知识点或原计划定位）；
    - `ledger.ts` 统一按本行展示阶段（`!dropped && !paid`）与**读取位置之后**仍生效未兑现的已排章计划节点集合计算 `next` 与 `unplanned`；输出项带 `related`（`fs.相关`）与 `objects`（`fs.物件`）。
  - `core/author/workshop.ts`（新增，有界快照）：
    - 基于同一份 `CanonSnapshot`（已含同代 `chapters` + `groups`）与 `canon/shared/causal.ts` 先在完整有效图上算全量因果提示与各承载节点计数（前史 / 各章 / 未排章 / 原章已移出）；
    - 返回**有界载荷**（受 `CANON_BUDGET_BYTES` 保护并支持游标分页）：承载树索引（卷→章含拍数）+ 当前请求范围/页的轻量摘要拍（id、kind、status、at、160 字截断短文本、lines、causedBy、standalone、cast/patches/marks/links 摘要、因果提示）；单拍完整 `text`/`patches`/`told` 由前端点开拍时按 ID 调 `canonWorldContract.object` 读取。
  - `core/author/decisions.ts`（新增）：基于同一 `CanonSnapshot` 算出待定/已定/已放弃/被取代决策列表，解析 `about` 中的条目/章名与到期状态。
  - `shared/author.ts` & `backend/author.ts` & `backend/plugin.ts`：
    - `plotAuthorContract` 扩 `callers: ["browser", "server"]`；新增 `workshop`（支持游标分页与承载/剧情线筛选）与 `decisions`；扩 `plotLines` 返回 `plotline` 字段与节拍数；
    - 无章作品读 `experience` 时，若调用方未显式传 `position` 或传特殊标识，支持涵盖前史的读取位置（保证无章时新建的前史立即可见，不改变 `initial` 的内核语义）。
  - `backend/agent-plot.ts`（新增）& `backend/server.ts`：
    - 在 `plotServerPlugin` 注册 6 个挂载到 `canon` 的高阶方法（`foreshadowing`、`secrets`、`goals` 设 `defaultForAll: true`；`writeGoal`、`writeForeshadow`、`writeSecret` 走常规写审批）；
    - **全部 6 个方法（读和写）**均经 `projectsKey` 取得会话项目租约、按租约路由调用 `plotAuthorContract` / `canonWorldContract`，在 `finally` 释放租约；不跨插件深导入 `canon/backend/agent-core.ts`；
    - 3 个写方法支持 `version` 与可选 `requestId` 幂等恢复（调用失败且结果不明时返回可查结局的结构化信息）。

### 3.5 `packages/neuro-book/src/plugins/workbench` & `editor` & `canon/web`（宿主接缝、统一「故事」侧栏、人物 5 分页与合并关系表）
- **最小宿主接缝**：
  - `plugins/editor/shared/contracts.ts` & `editor/web/state.ts`：在公开合同上暴露当前活动组的响应式 `activePageType: Readonly<Ref<string | null>>`（普通文件或空组返回 `null`），供侧栏总览入口精确高亮，避免用 `onMounted` 驱动失效。
  - `plugins/workbench/web/state/default-tree.ts`（布局恢复）：加入针对已退役 `nbook.plot.sidebar` 的一次性清理规则（从已存布局移除旧槽位，防止老布局出现 `data-view-missing` 占位）。
- **`packages/neuro-book/src/plugins/canon/web`**：
  - `plugin.ts`：
    - 注册公开命令 `nbook.canon.open-chapter`（封装现有 `openChapter` 逻辑，找不到正文文件时返回 `{opened: false, reason: "no-file"}` 供调用方轻提示）；
    - 接收 `CANON_SIDEBAR_ITEMS_POINT` 并把 `activePageType` 传给 `EntriesView.vue`。
  - `entries-view.ts` & `components/entries/EntriesView.vue`：
    - 标题统一为「故事」；顶部渲染 `canon.sidebar-items` 4 个无框总览入口（绑定 `data-active`）；
    - 首次打开（无作者手动收起记录时）默认展开「人物」与「剧情线」两个分组；
    - 调 `world.tree()` 传入 `excludeKinds: hiddenEntryKinds(entryKinds)`，并把规范化 `excludeKinds` 纳入客户端层缓存键。
  - `components/entry-page/EntryPageHost.vue`：
    - 实现人物页**固定 5 核心分页**排序与空态露出逻辑：对于 `kind === "人物"`，核心顺序严格固定为 `person` → `rel`（未启用时呈现空态分页）→ `nbook.plot.goals`（`afterComponent: nbook.canon.rel`）→ `know`（未启用时呈现空态分页）→ `nbook.plot.experience`，再接 `text`（保留未提交主文字稿/版式稿的缺省选中优先权）与其他已启用模块与 `plot`；在空态「关系」或「知道什么」页首次写入时，原子附带启用对应模块；
    - 模块页头「编辑版式」并入 `…` 菜单（`[data-layout-more]`），退出版式编辑回到有内容阅读态时焦点回到 `[data-layout-more]`（空版式保留独立按钮并回焦到该按钮）。
  - `components/groups/ModuleListView.vue`（`shape: "rel"`，对应 `<Relations />` 真实挂载点）& 关系锚定浮层/元素编辑对话框：
    - 重构 `shape: "rel"` 为等高 4 列对齐表（对象链接 / 关系与备注 / 态度与起因 / 称呼），语义档未归纳显示「还没归纳」；
    - 解决现有 `ElementDialog.vue` 对已有行语义字段只读的问题：对 `rel.关系` 行的语义档 `态度` 接入真实可写入口（初值改起点、或在当前章位置调用 `recordNote` / 剧情变化记一笔，保持正文与预览中只读边界不变）；对象选择器支持任意条目种类；支持人物未启用 `rel` 时的空态首次添加（原子启用模块 + 加行）。
  - `components/groups/PlotlineCard.vue`（新增，挂 `<PlotlineCard />`）：展示主/支线圆点、状态、主题、核心人物、简介、节拍摘要与「在故事编排中按此线查看」按钮（经工作台共享筛选意图跳转单例工作台页，不给单例页开页命令传非法 `arg`）。
  - `revert.ts` & `components/revisions/RevertHost.vue`：
    - 收到 `has-dependents` 后对最终 `withDependents: true` 与最终标题重新预览补偿内容与所需授权；
    - 收到 `needed.length > 0` 时不再直接进 `blocked`，改为展示将还原的决策改动并允许作者点击确认（随 `authorConfirm: {previewVersion}` 经 `world.write("revert", ...)` 提交；世界版本变动时先重预览再确认）。

### 3.6 `packages/neuro-book/src/plugins/plot/web`（双树故事编排、可写全局页与人物 5 分页）
- **改动文件**：
  - `plugin.ts` & `pages.ts`：
    - 删除 `nbook.plot.sidebar`、`nbook.plot.show-sidebar` 与 `AttitudeBoard`；
    - 向 `CANON_SIDEBAR_ITEMS_POINT` 贡献 4 个顶部入口（`workshop` / `ledger` / `secrets` / `decisions`）；
    - 注册页面 `nbook.plot.workshop`、`nbook.plot.decisions` 与对应命令；提供前端轻量公开意图信号（或命令）用于给已开/新开的单例 `workshop` 传入一次性剧情线筛选；
    - 注册人物附加分页 `nbook.plot.goals`（`requires: nbook.canon.person`, `afterComponent: nbook.canon.rel`, `order: 10`）；移除 `nbook.plot.experience` 的 `needsChanges: true`。
  - **共用写入协调与浮层安全基线**（`plot/web/write-queue.ts` 新增）：
    - 所有剧情写入统一经 `canonReadsKey` 暴露的窗口 `world.write` 协调层发布（保证成功返回前完成本窗口重读 + `unknown-outcome` 查结局），不绕开它裸调 `canonWorldContract.publish`；
    - 故事编排连续按键写入使用**基于编辑意图的串行队列**（队列存意图与待改字段基线，出队时从最新已读对象重建完整 `after` 并做字段级基线检查，绝不直接拿旧整对象套新 `baseVersion` 覆盖并行修改）；
    - 所有锚定浮层（伏笔/知情/决策/编排/倒置修正）在打开时绑定快照的 `{version, inputDigest, line, position, mode}`；换线、重筛选或锚点消失时自动关闭或提示重核，防止旧行误写到新线或新位置。
  - `components/workshop/*`（新增正式组件）：
    - `StoryWorkshopPage.vue`：顶栏模式切换/剧情线筛选/新建拍/新建剧情线；390px 窄编辑区自动退化为单栏 + 可切换抽屉（无横向滚动）；
    - `CarrierTreePane.vue`：前史 + 递归 `.binder` `groups` 卷→章（带拍数与调 `nbook.canon.open-chapter` 图标，无正文轻提示）+ 未排章池 + 存在时的「原章已移出」分组；
    - `ChapterBeatsPane.vue`：拍流展示与内联编辑、合法原子移拍（有正文讲述或子线受限时先提示处理）、未写计划合法拆分（同次修订撤销/保留+新建并交接因果边与标注，不误用 `splitFrom` 或多条 `replaces`）与合并、仅无前因拍可切换 `standalone`；
    - `LocalCausalPane.vue`：自动展开规则（`t48-r3-local-causal-default=auto`）+ 标签内手动记忆；
    - `CausalInboxDrawer.vue`：严格按互斥三类分列（未接因 / 无根拍 / 悬尾未接），未接因可标日常，悬尾提供接后果/标完结；
    - `CausalOutliner.vue`：`Enter`/`Tab`/`Shift+Tab` + `Esc` 退出行内编辑（不构成键盘焦点陷阱）+ `↳ 另源于` 多因副行 + 倒置警告；
    - `CausalCanvas.vue`：轻量 SVG 节点连线画布 + `--status-danger` 曲线与菱形 `!` 标记 + 锚定 `InversionFixPopover.vue`。
  - `components/LedgerPage.vue` + `ForeshadowPopover.vue`：等高行对齐、清晰筛选、`+ 新建伏笔`、按节点可写身份 `{ownerKind, ownerId, tellingId, markIndex}` 精准增改删已排章与未排章节点（揭示/继承派生节点提示并跳源编辑）、区分 `相关` 与 `物件`。
  - `components/SecretsPage.vue` + `KnowingCellPopover.vue`：`+ 新建秘密`、单元格浮层处理缺 `know` 模块（原子自动启用+写行）/缺行/推导值/不可写态、揭示列新建揭示计划或挂待定决策。
  - `components/DecisionsPage.vue` + `DecisionPopover.vue`：待定（按到期紧迫度排序）/ 已定 / 已放弃与被取代切换，`+ 新建待定`，拍板/放弃/重开/取代携带 `authorConfirm: {previewVersion}` 经宿主轻量通道签发。
  - `components/CharacterGoalsTab.vue`：人物页「目标」分页，支持新建、编辑、状态推进、**正式删除目标**（带对称冲突影响确认，走墓碑删除可还原）及右上「查看全部目标」。
  - `components/KnowingBoard.vue`、`PointBoard.vue`、`ExperienceTab.vue`、`GoalsPage.vue`：
    - `KnowingBoard.vue`：去掉末尾冗余 `<Fields>`，**显式保留独立语义字段 `know.听过的说法` 的可写区**，并支持未启用 `know` 模块的空态首次添加（原子启用）；
    - `PointBoard.vue`：去掉末尾冗余 `<Fields>`，保留全字段就地可写；
    - `ExperienceTab.vue`：无章作品用包含前史的位置读取，「+ 添加前史」自动把该人物以 `role: "present"` 写入 `cast`；
    - `GoalsPage.vue`：适配 `rel` 态度与就地编辑。

### 3.7 `packages/neuro-book/src/server/dev` & Lab（样本与夹具同步）
- 将 `xingxia.ts` / `xingxia-plot.ts` 与所有测试夹具中的 `att.态度` 数据迁移到 `rel.关系` 子字段；
- 补充内置 `剧情线`（主线/支线）、代表性因果链（前史→第 1 章→计划、多因汇聚、孤立未接因、无根链头、已写悬尾、`standalone` 日常拍、未排章灵感）、伏笔的 `相关` 设定与敏感 `物件`、待定与已定决策，以及带 `<group>` 卷分组的 `binder.xml`；
- 清理旧 `AttitudeBoard` Lab 场景，登记新增正式组件场景。

---

## 4. Spec 与文档改动

已同步完成并根据三路设计审查与开发者确认修订，待复跑 `bun run docs:check` 最终核验：

| 文件 | 改动摘要 |
|---|---|
| `docs/specs/agent/contributions.md` | `agent.evalObjects` 加 `extensible?: boolean`；输出 24/25 规定同一有效工具裁决索引驱动目录/Profile/执行、`eval-method-conflict` 及 Profile 单行跨插件聚合（按启动登记集） |
| `docs/specs/canon/model.md` | 剧情变更加 `causedBy`/`standalone`；输出 39 明确增量差分边校验、补偿还原守 DAG、`viewed` 裁剪不可见边；验收 11 拆分为同批互引、跨修订依赖与还原护栏、校验与保留边三组 |
| `docs/specs/canon/components.md` | 输出 18 引用表剧情变更行补 `causedBy[]` |
| `docs/specs/canon/revisions.md` | 输出 3 补 `invalid-causal`（带对象与下标）与补偿还原 DAG 守卫；输出 21 定稿为进程内临时密钥轻量浏览器确认通道（不落盘、互斥、核对预览版本，诚实声明信任边界与暂缓范围） |
| `docs/specs/canon/project.md` | 输出 28 补 `groups` 同代原子切换、通知与 `viewed` 递归裁剪；输出 30 补 `excludeKinds` 隐藏节点并提升可见后代的统一投影；输入表移除磁盘持久化密钥描述 |
| `docs/specs/canon/author-ui.md` | 统一“故事”侧栏 + `canon.sidebar-items` + 首次展开人物/剧情线 + 旧侧栏退役清理；`hiddenInTree`；`剧情线` 模块；`rel` 合并态度四列可写表（开发期破坏性切换）及空态延迟启用；`afterComponent`；输出 22 打通受保护还原确认；输出 55「编辑版式」进 `…` 且回焦 `[data-layout-more]` |
| `docs/specs/canon/agent-tools.md` | `canon` 标 `extensible: true`；输出 23a–23f 明确 5 个内核编排方法 + 6 个剧情高阶方法（全走项目租约、明确 `version`/`requestId`/受预算 `impact` 摘要、`defaultForAll` 与启动登记集语义） |
| `docs/specs/plot/goals.md` | 标明开发期破坏性删除 `nbook.plot.attitude` 并入 `rel.关系`，`目标` 标 `hiddenInTree: true` |
| `docs/specs/plot/foreshadowing.md` | 增一般关联 `相关`；输出 9 明确未排章节点可编辑不计入章序、稳定可写节点定位及严格“读取位置之后”的 `next`/`unplanned` 口径 |
| `docs/specs/plot/knowledge.md` | 输出 15 知识点关联态度改读 `rel.关系` |
| `docs/specs/plot/brief.md` | 输出 13 明确默认样子段无条件只投影 `rel.关系` 的 `关系`/`备注`，绝不经该段输出态度/起因/称呼 |
| `docs/specs/plot/decisions.md` | 链接作者界面轻决策拍板交互到 `plot.author-ui` |
| `docs/specs/plot/author-ui.md` | 全量定稿有界分页 `workshop`、三类互斥待收编、合法拆合/移拍、编辑意图串行队列、窗口 `world.write` 与浮层快照绑定、固定 5 核心人物分页（含目标删除、`听过的说法` 保留、无章前史可读）与 390px/键盘无障碍 |

---

## 5. 切片

所有实现切片在独立特性 worktree 上按序推进，**每片保证编译绿（含 Vue 入口）、单测/DOM 测试绿、可独立原子提交**：

| 切片 | 范围（对应第 3 节） | 提交边界 | 自跑验证命令 |
|---|---|---|---|
| **S1：内核因果 DAG、还原护栏、树提升投影、活页夹分组与轻量签发** | 3.1（`nb-canon`：`causedBy`/`standalone`、`walkReferences`、差分校验与普通/补偿双路径 DAG 判环、多 `replaces` 判环、`tree(excludeKinds)` 提升投影、`chapters.groups` 原子切换与 `viewed` 裁剪）+ 3.3 底层（`binder.ts`、`shared/causal.ts`、`author-sign.ts` 进程内临时密钥、`world-host.ts`、`remote.ts` 浏览器互斥与预览版本核对） | `nb-canon` 与 `canon/backend` 底层闭环，不改 UI | `bun test packages/nb-canon/tests/ packages/neuro-book/src/plugins/canon/backend/binder.test.ts packages/neuro-book/src/plugins/canon/backend/world-host.test.ts packages/neuro-book/src/plugins/canon/backend/author-sign.test.ts` |
| **S2：可扩展 eval 对象一致表与模型统一（`剧情线`、`att → rel`、`fs.相关`、`hiddenInTree`）** | 3.2（`agent` `extensible`、统一有效工具索引、`eval-method-conflict`、`profile-view.ts` 单行聚合）+ 3.3 `shared/`（`PLOTLINE_COMPONENT`、`REL_COMPONENT` 扩充、`hiddenInTree`、`CANON_SIDEBAR_ITEMS_POINT`、`afterComponent`、`CANON_OPEN_CHAPTER_COMMAND`）+ 3.4 `shared/` & `core/`（删 `attitude` 与 **`plot/web/plugin.ts` 中 `AttitudeBoard` 同步撤除**、全量 `att → rel` 切口含 `brief/` 无条件过滤、`fs.相关`、`foreshadowing.ts` 未排章节点与节点身份、`ledger.ts` 未来口径）+ 3.7 样本迁移 | 所有领域声明、读取核心、样本与 Vue 入口一起编译绿 | `bun test packages/neuro-book/src/plugins/agent/backend/eval/ packages/neuro-book/src/plugins/plot/core/ packages/neuro-book/src/plugins/plot/plot.test.ts packages/neuro-book/src/server/dev/ packages/neuro-book/src/architecture.test.ts && bun run typecheck` |
| **S3：剧情后端有界工作台与 Agent `eval` `canon` 编排** | 3.3 `agent-object.ts`（`chapters`/`changes`/`writeChanges`/`decisions`/`writeDecisions`、`requestId`、受预算 `impact` 摘要）+ 3.4 `core/author/{workshop,decisions}.ts`（有界分页）、`plot/shared/author.ts`（`callers: ["browser", "server"]`）、`plot/backend/{author,server,agent-plot}.ts`（6 个剧情高阶方法全走项目租约） | 后端读视图与 Agent `eval` `canon` 完整编排端到端跑通 | `bun test packages/neuro-book/src/plugins/canon/backend/ packages/neuro-book/src/plugins/plot/backend/ packages/neuro-book/src/architecture.test.ts` |
| **S4：宿主接缝、统一「故事」侧栏、人物 5 核心分页与受保护还原 UI** | 3.5 全部（`editor` `activePageType`、`workbench` 退役 `nbook.plot.sidebar` 迁移、`nbook.canon.open-chapter`、`EntriesView.vue` 4 入口 + 默认展开人物/剧情线 + `excludeKinds`、`EntryPageHost.vue` 固定 5 分页含空态延迟启用 + `编辑版式` 进 `…` 回焦 `[data-layout-more]`、`ModuleListView.vue` `rel` 4 列对齐含语义态度可写入口、`PlotlineCard.vue`、`revert.ts` 受保护还原预览确认）+ 3.6 人物部分（删 `nbook.plot.sidebar`、注册 4 侧栏入口、`CharacterGoalsTab.vue` 含删除目标、`KnowingBoard.vue` 保留 `听过的说法`、`PointBoard.vue`、`ExperienceTab.vue` 无章读前史与 `cast`） | 侧栏统一、目标树隐藏、人物 5 核心分页与受保护还原可交互 | `bun run --cwd packages/neuro-book test:vitest src/plugins/canon/web/ src/plugins/plot/web/entry-views.dom.test.ts && bun run typecheck` |
| **S5：三张可写全局总览页与目标表** | 3.6 共用 `write-queue.ts` / 浮层快照绑定 + `LedgerPage.vue`/`ForeshadowPopover.vue`（含未排章与节点定位）、`SecretsPage.vue`/`KnowingCellPopover.vue`（含缺模块补建）、`DecisionsPage.vue`/`DecisionPopover.vue`（浏览器确认签发）、`GoalsPage.vue` + i18n | 所有全局表支持锚定浮层写入、浮层防切线串写、决策拍板与还原闭环 | `bun run --cwd packages/neuro-book test:vitest src/plugins/plot/web/tables-pages.dom.test.ts src/plugins/plot/web/secrets-page.dom.test.ts src/plugins/plot/web/decisions-page.dom.test.ts && bun test packages/neuro-book/src/plugins/plot/locales.test.ts` |
| **S6：双树「故事编排」工作台** | 3.6 `components/workshop/*`（承载树含原章已移出、章节拍流合法拆合/移拍、编辑意图串行队列、自动展开局部因果、互斥三类待收编、缩进大纲快捷键与 `Esc` 退出、SVG 画布与早于前因非阻断修正浮层、390px 窄编辑区退化）+ Lab 正式场景登记 | 双树故事编排全功能落地并通过 Vitest DOM 测试 | `bun run --cwd packages/neuro-book test:vitest src/plugins/plot/web/workshop.dom.test.ts && bun run typecheck` |
| **S7：端到端验收、规模验证、视觉自检与收口** | 更新/补全 `e2e/plot-author.e2e.ts`、`e2e/canon-write.e2e.ts`、`e2e/canon-author.e2e.ts`；1000 章模拟作品同时核验耗时与远程字节预算；并行开发服务真实浏览器（1280×860 与 390px 窄编辑区、深浅主题）截屏核查；`bun run docs:check` | 全量校验绿、真实浏览器验收无缺陷 | 见第 7 节验证清单 |

---

## 6. 验收映射

| Spec 编号 | 覆盖测试 / Smoke |
|---|---|
| `canon.model` 输出 39、验收 11(a)(b)(c)；`canon.components` 输出 18；`canon.revisions` 输出 3（`invalid-causal`、补偿 DAG、多 `replaces` 判环） | `packages/nb-canon/tests/causal.test.ts`（新增：同批 `tmp:` 互引、跨修订 `has-dependents`/`withDependents`、还原恢复旧边成环拒收、多 `replaces` 判环、已撤销前因保留边只改无关字段放行、新增指 `undone` 拒收、倒置允许写入、`viewed` 裁剪不可见端点） |
| `canon.revisions` 输出 21（轻量浏览器确认通道 + 互斥 + 预览版本核对） | `packages/neuro-book/src/plugins/canon/backend/author-sign.test.ts`（新增：真实 `WorldHost` + `remoteWorld`，验 `browser` + 匹配预览版本放行、`previewVersion` 过时拒收、`authorConfirm` 与 `authorizations` 共存拒收、`server` 传 `authorConfirm` 拒收、无授权定稿拒收） |
| `canon.project` 输出 28（`groups` 原子切换/通知/`viewed` 裁剪）、输出 30（`excludeKinds` 提升投影） | `packages/nb-canon/tests/service.test.ts`（新增 `excludeKinds` 含 `D→H→X` 提升、`hasChildren`、墓碑、游标；新增 `groups` 改卷名发 `inputChanged` 与 `viewed().chapters()` 裁剪测试）；`canon/backend/binder.test.ts`（嵌套/同名/空 `<group>`） |
| `agent.contributions` 输出 24、25（`extensible`、统一有效索引、Profile 单行合并） | `packages/neuro-book/src/plugins/agent/backend/eval/objects.test.ts`（跨插件扩展、冲突同时排除出 `all`/`catalog`/`methodsOf`/`evalMethods`）+ `plugins/agent/web/profile-view.test.ts`（`canon` 跨插件只呈一行） |
| `canon.agent-tools` 输出 15、23a–23f、验收 6 | `canon/backend/agent-object.test.ts` + `plot/backend/agent-plot.test.ts`（含无窗口冷启动/租约归还、`requestId` 跨调用幂等、`impact` 超预算降级）+ `e2e/canon-write.e2e.ts` |
| `plot.goals`（`att → rel` 切口）；`plot.brief` 输出 13（保密关卡）；`plot.knowledge` 输出 15 | `plot/core/goals.test.ts`、`plot/core/brief/gate.test.ts`、`plot/core/brief/appearance.test.ts`（含“身份给写手但主人不认得”与“目标不在场”反例不泄露态度/称呼）、`plot/plot.test.ts` |
| `plot.foreshadowing` 字段 `相关`、输出 9（未排章 + 节点定位 + 未来口径 `unplanned`） | `plot/core/foreshadowing.test.ts`、`plot/core/author/tables.test.ts`（含同章同角色多节点、未排章节点写回、子线回收主线未回收与过期回收计划边界） |
| `canon.author-ui` 输出 1、2、22、36、55、58 | Vitest：`canon/web/{entries-view,entry-page,module-list-rel,revert}.dom.test.ts`（首次展开人物/剧情线、受保护还原预览确认、关系 4 列含语义态度编辑、`编辑版式` 回焦 `[data-layout-more]`）+ `workbench` 旧侧栏退役单测 + `e2e/canon-author.e2e.ts` |
| `plot.author-ui` 验收 1–5（双树有界工作台、互斥待收编、意图写队列、三张可写总览、人物 5 核心分页） | Vitest：`plot/web/{entry-views,tables-pages,secrets-page,decisions-page,workshop}.dom.test.ts`（含缺 `rel`/`know` 空态自动启用、目标删除、`听过的说法` 编辑、无章前史、浮层切线保护、意图队列防覆盖、390px 窄屏与 `Esc` 退出）+ `e2e/plot-author.e2e.ts` |
| 架构与单向依赖不变量 | `packages/neuro-book/src/architecture.test.ts`、`packages/nb-canon/tests/architecture.test.ts` |

---

## 7. 验证

### 7.1 起点基线（开工 S1 前先记录）
- `bun test packages/nb-canon/tests/ packages/neuro-book/src/architecture.test.ts`
- `bun run --cwd packages/neuro-book test:e2e -- e2e/canon-author.e2e.ts e2e/plot-author.e2e.ts e2e/canon-write.e2e.ts`

### 7.2 实施中针对性重跑
- 后端/内核切片（S1–S3）：跑对应 `bun test` 文件与 `architecture.test.ts`；
- 前端切片（S4–S6）：Vue DOM 测试一律用 `bun run --cwd packages/neuro-book test:vitest <文件>`（不用 `bun test`，`bunfig.toml` 排除 `.dom.test.ts`），辅以 `bun run typecheck` 及并行开发服务（独立指定 `NBOOK_DEV_PORT` / `NBOOK_DEV_RPC_PORT` / `NBOOK_DEV_BACKEND_PORT`）真实浏览器截屏核查。

### 7.3 合入前总验证清单（≤ 8 个 e2e 文件，无需 `NB_E2E_WIDE`）
1. **静态与文档**：`bun run typecheck`、`bun run docs:check`
2. **核心单元与集成（Bun）**：
   - `bun test packages/nb-canon/tests/`
   - `bun test packages/neuro-book/src/architecture.test.ts`
   - `bun test packages/neuro-book/src/plugins/agent/backend/eval/`
   - `bun test packages/neuro-book/src/plugins/canon/backend/ packages/neuro-book/src/plugins/canon/shared/`
   - `bun test packages/neuro-book/src/plugins/plot/core/ packages/neuro-book/src/plugins/plot/backend/ packages/neuro-book/src/plugins/plot/plot.test.ts packages/neuro-book/src/plugins/plot/locales.test.ts`
   - `bun test packages/neuro-book/src/server/dev/`
3. **前端组件 DOM（Vitest）**：
   - `bun run --cwd packages/neuro-book test:vitest src/plugins/canon/web/ src/plugins/plot/web/ src/plugins/agent/web/profile-view.test.ts`
4. **E2E 清单（4 个文件）**：
   - `bun run --cwd packages/neuro-book test:e2e -- e2e/canon-author.e2e.ts e2e/canon-entry-tree-drag.e2e.ts e2e/plot-author.e2e.ts e2e/canon-write.e2e.ts`
5. **规模与字节预算核验（S3/S7）**：
   - 1000 章 / 500 秘密 / 200 人物 / 60 目标 / 30 伏笔 / 1000+ 拍（含 1 KiB 文本拍）模拟作品，同时验证响应字节严格 `< CANON_BUDGET_BYTES`（960 KiB）、首次计算 `< 1s`、同输入复用/翻页 `< 100ms`。
6. **真实浏览器视觉与交互自检**：
   - 桌面（`1280×860`）与窄编辑区（`390×860`）实测统一「故事」侧栏、人物 5 核心分页（含龙套空态自动启用、合并关系 4 列、目标删除、`听过的说法`）、三张可写总览页与锚定浮层、受保护还原对话框、故事编排双模式（含 `Esc` 退出焦点、倒置修正浮层）。

### 未验证边界
- 真实外部 LLM 对 `eval` `canon` 新方法的多轮自动编排效果（需开发者后续单独授权真实模型评测）。
- 写手简报（`t36`）、写完后检查与记账管线的界面流程不在本 Task 范围（仅保证 `att → rel` 切口下既有 `brief` / `checks` 单元测试全绿）。

---

## 8. 测试分工与可观察契约

统一约定以下稳定 `data-*` 可观察契约（主实现与 DOM/E2E 测试共用）：

| 区域 | 属性 / 选择器契约 | 可观察状态 |
|---|---|---|
| 统一「故事」侧栏 | `data-story-sidebar-nav`、`data-story-nav-item="workshop\|ledger\|secrets\|decisions"`、`data-active="true\|false"` | 固定 4 项无框行，活动页类型匹配时 `data-active="true"` |
| 人物页 5 核心分页 | `[role="tab"][data-tab-key="data:person\|data:rel\|extra:nbook.plot.goals\|data:know\|extra:nbook.plot.experience"]` | 固定顺序呈现（含缺模块空态）；关系 4 列含 `data-rel-row="<targetId>"`；目标分页含 `data-goal-item="<goalId>"`；版式更多菜单 `data-layout-more` |
| 故事编排工作台 | `data-workshop-mode="write\|causal"`、`data-carrier-node="prehistory\|unscheduled\|orphaned\|chapter:<id>"`、`data-local-causal-open="true\|false"` | 切换模式更新 `data-workshop-mode`；局部因果随自动规则与手动切换更新 `data-local-causal-open` |
| 因果梳理（待收编 + 大纲/画布） | `data-inbox-group="unlinked\|rootless\|dangling"`、`data-causal-view="outline\|canvas"`、`data-beat-id="<changeId>"`、`data-beat-inverted="true\|false"`、`data-beat-unlinked="true\|false"`、`data-beat-standalone="true\|false"` | 互斥分类；倒置节点标 `data-beat-inverted="true"`；点击倒置徽章打开 `[data-inversion-fix-popover]` |
| 可写总览页与浮层 | `data-ledger-row="<entryId>"`、`data-ledger-unplanned="true\|false"`、`data-secret-cell="<pointId>:<personId>"`、`data-decision-row="<decisionId>"`、`data-decision-status="pending\|decided\|dropped\|superseded"` | 浮层统一带 `role="dialog"` 与错误区，绑定打开时快照并在换线/失效时关闭或提示重核 |

---

## 9. 不做与风险

### 明确不做
- 不做旧作品 `att` 日志与旧默认 `boardLayout` 历史自动迁移器（开发期破坏性切换，清理样本与夹具）。
- 暂缓持久化作者签名密钥、离线历史签名复验与对抗无沙箱本机代码的 OS 权限隔离（本期仅进程内临时密钥 + 浏览器确认通路）。
- 不做故事时间轴、世界线分叉编辑 UI、写手简报 UI、写完后检查、记账管线。
- 不在「故事编排」左栏做活页夹卷/章的新建、重命名、拖拽排序或删除（仅提供跳正文按钮）。

### 主要风险与兜底
1. **`att → rel` 切口波及简报保密关卡（`plot/core/brief/`）**
   - 兜底：`appearance.ts` 无条件只投影 `rel.关系` 的 `关系`/`备注`，绝不经默认样子段输出 `态度`/`起因`/`称呼`；由 `gate.test.ts` 与 `appearance.test.ts` 覆盖“身份给写手但主人不认得”与“目标不在场”反例。
2. **连续编排与多窗口并行的丢写风险**
   - 兜底：故事编排写队列保存**编辑意图与字段基线**而非预拼整对象，出队时从最新对象重建提交；浮层绑定打开时的 `{version, inputDigest, line, position}` 防跨线误写；所有写入经 `world.write` 协调层保证返回前重读。
3. **1000 章大作品触及远程预算 `CANON_BUDGET_BYTES`**
   - 兜底：`workshop` 改为有界分页摘要（160 字截断短文本 + 卷章索引，完整拍按 ID 延迟读），S7 1000 章×1 KiB 样本实测响应字节 `< 960 KiB`。
4. **补偿还原破坏因果 DAG 不变量**
   - 兜底：`nb-canon` 在普通发布与 `revert` / `previewRevert` 补偿路径统一校验候选世界因果 DAG，S1 `causal.test.ts` 专项覆盖“删边→加反向边→还原删边”成环反例。
5. **人物页固定 5 分页在缺少 `rel` / `know` 模块时的交互一致性**
   - 兜底：空态核心分页照常按固定顺序呈现，首次添加关系/知情时在同一次原子修订中补建对应模块并写入数据，由 S4 `entry-views.dom.test.ts` 与 `entry-page.dom.test.ts` 验证龙套人物全流程。
