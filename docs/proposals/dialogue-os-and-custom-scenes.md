---
schema: nbook.proposal/v1
status: accepted
created: 2026-12-26
decided: 2026-12-27
supersedes: []
superseded-by: null
specs:
  - docs/specs/ui/workbench-shell.md
  - docs/specs/ui/workbench-layout.md
  - docs/specs/workbench/views.md
  - docs/specs/workbench/editor.md
  - docs/specs/workbench/commands.md
  - docs/specs/workbench/inline-ai.md
  - docs/specs/bots/delegates.md
  - docs/specs/agent/external-sessions.md
  - docs/specs/ui/agent-conversation-view.md
adrs: []
---

# 对话原生工作台（Dialogue OS）与无代码自定义场景（桌面端 + 手机端）

本提案将已通过多轮原型走查验收与跨模型六维架构深审定稿的「第三维度『对话原生工作台（Dialogue OS）』、渐进式台前多窗体系、手机端悬浮光学任务栏与无代码自定义场景」设计基线，冻结为与现行 `packages/neuro-book`、`@notnotype/nb-layout`、`@notnotype/nb-workbench-layout`、`@notnotype/nb-ui` 及 `@notnotype/nb-agent-ui` 100% 对齐的产品与工程架构契约。

---

## 一、产品定位与三维度工作台统一模型（`对话 | 场景 | IDE`）

### 1.1 问题与诊断

现行工作台已通过 [`ui/workbench-shell.md`](../specs/ui/workbench-shell.md) 输出 46–49 与 [`ui/workbench-layout.md`](../specs/ui/workbench-layout.md) 建立起「单棵布局树（`LayoutDoc`）+ 双维外壳（`场景 | IDE`）」底座，但在面向「AI 原生长篇共创」与「全设备流畅多任务」时暴露出四处结构性缺口：

1. **对话未成为独立主维度，主从关系受限**：
   - 在现行 `WorkbenchMode = "scene" | "ide"` 中，写作景与设定景将搭子置于右下角辅助胶囊（`workbench.companions`），而 `nbook.scene.agent`（`order: 30`）只是场景条末尾的第 5 枚场景，采用固定的「联系人 | 聊天 | 单一对照文档」三岛排布（[`ui/workbench-shell.md`](../specs/ui/workbench-shell.md) 输出 48）。
   - 当深度共创作者以与常驻 Bot（主伴写、设定考据官等）推敲剧情为主线，需要在对话途中随时召出某章手稿速改 10 秒（`Esc` 即收）、拉出因果网与手稿并排核对、或追踪后台子代理委托任务时，现行固定三岛既无法承载居中精装速览，也无法在保持宽幅对话为主舞台的前提下按需切换双窗幕组。
2. **早期桌面多窗原型（R3）存在首屏认知过载与状态空间膨胀**：
   - R3 验证了桌面级创作 OS 的空间感，但若在第 1 分钟把双层顶栏、顶栏多窗按钮群、右缘 9–10 枚长 Dock、左缘 4 张常驻窗台与多张状态卡同屏摊开（超过 25 个控件抢夺注意力），会让新作者无所适从；同时若在对话维度再重复造一套与 `IDE` 模式 `LayoutDoc.floats` 重叠的自由多浮窗引擎，会导致状态机与重画布性能管理复杂度成倍膨胀。
3. **移动端窄屏缺乏原生多任务导航**：
   - 现行 [`ui/workbench-layout.md`](../specs/ui/workbench-layout.md) 非目标明确指出“窄于 600 时只有这棵树，界面会很挤，放不下按输出 10 降级（临时最大化单面板盖住正文）”。手机端缺少符合单手拇指热区的悬浮任务切换、打开视图与后台 Bot 委托任务的统一调度中心，以及按需展开的上下轻分屏。
4. **自定义场景仅有内存预留口，无持久化与无代码捕获链路**：
   - [`scene-store.ts`](../../packages/neuro-book/src/plugins/workbench/web/state/scene-store.ts) 已预留 `registerCustomScene` / `unregisterCustomScene`，但尚未定义用户把顺手的窗口/分栏组合无代码固化为声明式场景、全局持久化、跨书复用及插件缺失优雅降级的数据契约。

### 1.2 目标与非目标（含首期「4 砍 2 简」范围收敛）

#### 目标
- **升格三维度统一外壳（`对话 | 场景 | IDE`）**：确立「一即全、全即一」——同一作品、同一份单棵 `LayoutDoc` 与视图/文档保活池，在不同专注粒度下的三种无损投影；在 `对话` 维度中，**Agent / Bot 对话是唯一常驻主角，其余 20+ 创作积木皆是按需召出、用完即退的附属品**；同时原地收口旧 `nbook.scene.agent` 并按首次引导偏好智能分流启动维度。
- **桌面端 R4 三阶段渐进式披露**：首屏收敛至 `44px` 单层极静顶栏（与 `SHELL_TITLEBAR_HEIGHT` 零跳动对齐）及 3 个视觉焦点（Stage 1）→ 单窗居中精装 Sheet、`Esc` 即收与按需台前双窗对照（Stage 2）→ 20+ 项光学书库、借用 `VIEW_RAIL` 呈现的完整 Bot 三层树与主动显式保存自定义场景（Stage 3）。
- **零硬编码积木目录与四段式「L1 精准语境 + 用户自治」光学 Dock**：直接聚合现行 `workbench.views`、`editor.pages` 与公开命令元数据；构建零额外 LLM 调用、零误报的 L1 结构化确定性「此刻相关」推荐区 + 多实体常驻钉选区 + 活跃/最小化窗口区 + 全量书库。
- **专注打磨的台前双窗引擎与跨端共享 `WorkspaceSurfaceSession`**：桌面端首期聚焦「居中精装 Sheet + 台前命名幕组（1–2 窗同台 + 左缘 `184px` 挂起条）+ 单侧可选固定贴边对照（`PinnedSplit`）+ 一键归净/复原」，解决同组多编辑器标签并排投影与重画布 `display: none` 停放冻结；数据结构保留远期自由浮窗扩展位。
- **手机端统一任务栏与多任务导航（分两步稳健交付）**：Phase 3a 落地底部悬浮光学任务条（左右划 MRU 秒切）、iOS 风格多任务叠卡切换器（融合后台搭档 `needs-you` 待拍板原位直达操作）、`52%/94%` Detent Bottom Sheet 与语音口述优先；Phase 3b 增量落地 `38%/62%` 上下轻分屏对照。
- **无代码「搭积木存为自定义场景」闭环**：一键将当前台前双窗/分栏拓扑捕获为声明式 `workbench.scenes` 用户全局记录（`nbook.storage` `user/local`），在场景维度直入顶栏场景条、在对话维度入驻 `场景 ▾` 与 Dock，支持标准明文 `.scene.json` 导入导出、只读 UI 命令白名单校验与插件缺失优雅降级。

#### 非目标（首期明确砍除与延后项）
- **不造第二套视图组件树或第二套文档缓冲**：严禁为 `对话` 维度另起独立于 `WorkbenchSurface` 内容层与 `nbook.editor` 文档模型的平行挂载树。
- **首期不重复实现对话维度独立自由多浮窗（Cut 1）**：`IDE` 模式已内置完整的 `LayoutDoc.floats`（16 窗缩放、记忆矩形与 14% 窄带停靠）；Phase 1–3 在 `对话` 维度不实现独立 `free-float` 引擎、14% 边缘磁吸、Exposé 平铺总览与双引擎互切器，避免重画布多层叠压与状态复杂度失控。
- **不做基于正文/聊天纯文本扫描的 L2/L3 关键词猜测推荐（Cut 2）**：不在语境 Dock 中发起任何后台 LLM 请求，也不做易受 1–2 字短别名噪音干扰的全书实体 Trie 文本扫描。
- **首期不写 `.nbook/scenes/` 作品覆盖层与 `nbscene1:` 压缩口令（Cut 3）**：规避 `nbook.files` 对 `project://.nbook/` 的 `protected-path` 拦截、免去为纯前端插件 `nbook.workbench` 新开后端 RPC 及跨仓库场景劫持攻击面。
- **不抢占 `Mod+K` 快捷键、不设 90 秒自动弹窗催存场景（Cut 4）**：`Mod+K` 保持归属 Markdown 插入链接；保存自定义场景一律由作者显式点击触发。
- **不破坏现行 IDE 模式与内置场景合同**，不支持操作系统级跨浏览器原生多窗口撕裂。

### 1.3 当前行为与源码证据

本提案所有工程契约均对照主线源码与现行 Spec 逐行核实：

1. **双维外壳、顶栏尺寸与场景投影现状**：
   - [`scenes.ts`](../../packages/neuro-book/src/plugins/workbench/shared/scenes.ts) 定义 `WorkbenchMode = "scene" | "ide"` 与 `WORKBENCH_SCENES_POINT = "workbench.scenes"`；内置场景含写作（10）、设定（20）、因果（25）、编排（28）、Agent（30）、扮演（40）。
   - [`sizes.ts`](../../packages/neuro-book/src/plugins/workbench/web/shell/sizes.ts) 锁定 `SHELL_TITLEBAR_HEIGHT = 44`（[`ui/workbench-shell.md`](../specs/ui/workbench-shell.md) 输出 28、46、50 均为 `44px`）。
   - [`scene-store.ts`](../../packages/neuro-book/src/plugins/workbench/web/state/scene-store.ts) 已接入首次引导 `assist: "manual" | "light" | "deep"`（缺省为 `"light"`），并预留了 `registerCustomScene` / `unregisterCustomScene`；但 [`scene-tabs.ts`](../../packages/neuro-book/src/plugins/workbench/web/state/scene-tabs.ts) 当前将非 `"scene"` 模式一律归入 `IDE` 指针槽位。
2. **内容层单实例保活与同组多标签投影约束**：
   - [`WorkbenchSurface.vue`](../../packages/neuro-book/src/plugins/workbench/web/components/WorkbenchSurface.vue) 与 [`useContentLayer.ts`](../../packages/nb-layout/src/vue/useContentLayer.ts) 将所有视图与编辑器标签平铺在同一父元素下，保证跨位置切换零 DOM 父节点迁移。
   - **关键约束 1（同组双标签激活）**：在 [`EditorGroup.vue`](../../packages/neuro-book/src/plugins/editor/web/components/EditorGroup.vue) 中，内容可见性 `current` 仅认 `ownGroup.active === props.tabId`。当第 12 章手稿与因果网同处于默认唯一编辑组 `g0` 时，若不在组件层支持外部呈现激活集，纯投影无法同时点亮 `g0` 内的两个标签；而若另开同章第二标签，则会按 `tabId|editor` 拆出独立 `controlSlots` 导致撤销栈分裂。
   - **关键约束 2（停放渲染开销）**：[`useContentLayer.ts`](../../packages/nb-layout/src/vue/useContentLayer.ts) 当前仅对停放项施加 `visibility: hidden` + `inert` 而非 `display: none`，且四大重型画布（因果网、章节编排、图鉴墙、时间轴）均为 `editor.pages`（[`pages.ts`](../../packages/neuro-book/src/plugins/editor/web/pages.ts) 的 `EditorPageContext` 尚无 `visible` 引用）。在 450 章 / 1500 拍规模下，仅靠 `visibility: hidden` 仍会留存巨量 SVG/DOM 参与浏览器样式与布局重算。
   - **关键约束 3（页边薄纸寄生性）**：`workbench.margin-sheets`（如硫酸纸 `nbook.plot.chapter-vellum`）经 `provide(editorMarginSheetKey)` 渲染在 Markdown 稿面内部右缘，并非 `LayoutDoc` 面板或内容层独立节点。
3. **文件系统保护、文档协调与 Agent 视图边界**：
   - `nbook.files` 对 `project://.nbook/` 开启了 `controlDirectory: true`，任何读写均返回 `protected-path` 且不发变更通知；`nbook.workbench` 为纯 `browser` 插件，无服务端入口。
   - `nbook.editor` 的 `documentCoordinator.begin([address])` 会先 `flush()` 防抖输入并等待在途保存，但**仅对 `unresolved / unrepresentable / conflict` 返回 `blocked`，对 `"dirty"` 文档仍返回 `{ok: true, lease}`**；且仓内尚无外部向 `EditorDocument` 注入行内 Diff hunk 的公开服务。
   - `nbook.agent.conversation`（带 `confinedTo: "auxiliarybar"`、`VIEW_HEAD`、`VIEW_OWN_HEAD`、`VIEW_RAIL`）与 `nbook.agent.external-chats`（Codex 外部对话）是两个独立 `workbench.views`；依赖方向固定为 `nbook.bots → nbook.agent → nbook.workbench`；命令域白名单 `COMMAND_DOMAINS` 登记的是 `"view"` 而非 `"scene"`；快捷键 `Mod+K` 已被编辑器锁定为 Markdown 插入链接（命令面板为 `Mod+Shift+P`）。

### 1.4 三维度工作台统一模型、分层顶栏与跨维无损切换契约

工作台顶层模式 `WorkbenchMode` 正式定义为正交的三个维度：

```ts
export type WorkbenchMode = "dialogue" | "scene" | "ide";
```

```mermaid
flowchart TD
    subgraph Kernel["单窗口共享运行时底座（唯一实例池 · 零重复挂载）"]
        LD["权威 LayoutDoc (workbench.layout) + ViewContainer 归属"]
        VI["useViewInstances 单视图实例池 (workbench.views)"]
        ED["EditorArea (presentedActive 扩展) + DocumentCoordinator 单文档缓冲池"]
        BT["nbook.agent.conversation (借出 VIEW_RAIL) + nbook.agent.external-chats"]
        SS["WorkspaceSurfaceSession (对话维度 Sheet / 台前双窗 / 手机任务态)"]
    end

    D["维度一：对话 (Dialogue OS)<br/>44px 极静顶栏（对话 | 场景 ▾ | IDE）<br/>宽幅宣纸对话主舞台 + 居中 Sheet / 台前双窗 + L1 语境自治 Dock / 手机悬浮任务条"]
    S["维度二：场景 (Focused Scenes)<br/>44px 场景顶栏（保留五景直露条 + 钉选自定义场景，右端 对话 | 场景 | IDE）<br/>写作 / 设定 / 因果 / 编排 / 扮演 / 用户自定义场景"]
    I["维度三：IDE (Full Workbench)<br/>44px IDE 顶栏（菜单 + 命令搜索 + 布局开关 + 维度入口）<br/>活动栏 + 视图容器分节 + 多编辑组网格 + 右栏侧轨 + 状态栏"]

    Kernel --> D
    Kernel --> S
    Kernel --> I
    D <-->|"纯呈现投影切换，0 卸载"| S
    S <-->|"三态独立标签指针"| I
    D <-->|"单文档缓冲与撤销栈零撕裂"| I
```

#### 顶栏分层稳定架构与默认启动规则（开发者已拍板定案）

1. **恒定 `44px` 单层分层顶栏（零纵向跳动、各维效率最优）**：
   - 三个维度的顶栏高度统一锁定为 `SHELL_TITLEBAR_HEIGHT = 44px`，跨维度切换时工作台画布上下边界 `0px` 跳动：
     - **在 `对话` 维度**：左段为作品菜单按钮；**中段恒定呈现正交三维度分段控件 `对话 | 场景 ▾ | IDE`**（绝不把具体场景名混插进维度开关；点击 `场景` 直接切入上次活跃场景，点击 `▾` 展开内置五景与用户自定义场景列表）；右段不重复写当前搭档名（搭档的头像与名字写在白纸面板头第一行），只留单枚克制的后台状态点（别的 Bot 等你处理时亮）与 `···` 菜单。
     - **在 `场景` 维度**：中段**完整保留现行 `WorkbenchSceneBar` 直露场景条**（`写作 | 设定 | 因果 | 编排 | 扮演`，以及标记了 `pinToTitlebar: true` 的用户自定义场景按 `order` 参与 `MAX_INLINE` 排布，保持领域场景间 **1 步点击秒切**不退化）；右段模式开关由两格升级为三格 **`对话 | 场景 | IDE`**，且在场景间切换时顶栏三段坐标零位移（严格遵守 [`ui/workbench-shell.md`](../specs/ui/workbench-shell.md) 输出 46）。
     - **在 `IDE` 维度**：维持现行菜单、居中命令搜索与区域显隐按钮，右端提供切回 `对话` 或 `场景` 的一致性入口。
2. **新作品与存量作品的默认启动维度**：
   - **存量已有记录作品**：严格读取 `workbench.scene` 持久化记录恢复上次停留的 `mode` 与 `activeSceneId`；
   - **新开无记录作品**：仅当用户在首次引导（`nbook.onboarding`）中显式选择了 **`assist === "deep"`（深度共创）**，或从书架通过 **「✦ 星空共创」** 流程建书进入时，默认落入 **`对话` 维度（Stage 1 极简书案）**；其余情况（含首次引导缺省值 `"light"` 轻量协作与 `"manual"` 纯手搓）默认落入 **`场景 · 写作景`**，保护传统长篇码字作者首屏见稿纸的直觉，同时顶栏显著提供 1 键切入 `对话` 入口。
3. **原内置 `nbook.scene.agent` 原地升格收口**：
   - 将原场景条末尾的 `nbook.scene.agent`（`order: 30`）正式升格收口为顶层 `对话` 维度，`场景` 目录专注承载工序场景（`写作 / 设定 / 因果 / 编排 / 扮演` + 自定义场景），彻底消除双重对话入口；
   - **零破坏向后兼容**：读取到历史存储记录 `activeSceneId === "nbook.scene.agent"`、解析启动地址参数 `/?project=x&scene=agent`（[`ui/workbench-shell.md`](../specs/ui/workbench-shell.md) 输出 49）或执行命令 `nbook.agent.open` 时，工作台自动无损重定向至 `mode: "dialogue"`；`WorkbenchShell.vue` 中所有 `stageScene` / `ViewContext.stage` 判定统一从 `activeScene.agentMode === "stage"` 解耦重构至 `mode === "dialogue"`；并在 `对话` 维度提供「展开常驻搭档侧栏 + 右侧手稿贴边对照」一键形态以 100% 覆盖原三岛习惯。

#### 跨维度无损切换与同组双标签投影四条工程铁律

1. **单实例保活与双对话视图原地切换**：
   - `对话 ↔ 场景 ↔ IDE` 切换全程复用 `WorkbenchSurface` 同一内容层中的单视图实例（`useViewInstances`）与单文档缓冲（`DocumentStore`）；主对话舞台默认承载 `nbook.agent.conversation`（若该视图此前在 `IDE` 模式被拖为浮动窗，`dialogue` 投影层在呈现时自动将其归位为主舞台，不篡改 `IDE` 的 `floats` 记录）；切至外部引擎（如 Codex）时仅把主舞台承载目标切为同在内容层保活的 `nbook.agent.external-chats`。
2. **`EditorGroup.vue` `presentedActive` 扩展解决同编辑组双标签并排（修复 P0-1）**：
   - 针对“第 12 章手稿（`tab:t1`）与因果网页面（`tab:t2`）同在唯一编辑组 `g0` 内、台前双窗需同时并排渲染”的核心场景：**严禁另开同章第二份标签（防 `controlSlots` 撤销栈分裂），也严禁直接 `split` 改写底层 `LayoutDoc`（防污染 `IDE` 布局）**。
   - **标准机制**：将 [`EditorGroup.vue`](../../packages/neuro-book/src/plugins/editor/web/components/EditorGroup.vue) 的可见激活判定由单一 `ownGroup.active === props.tabId` 扩展为优先读取外壳传入的呈现激活集 `presentedActiveTabs?: ReadonlySet<string>`（未处于多槽位呈现投影时回退原逻辑，仍共享同一个 `ownGroup`、`EditorDocument` 与单一 `controlSlots` 撤销栈）；`projectDialogueLayout` 直接将选中的两个 `contentKey` 映射到台前左右两个槽位矩形（投影树不写盘，故不受 `LayoutDoc` 写盘出口 `fitsSkeleton` 限制）。
   - **焦点与命令路由一致性**：在 `mode === "dialogue"` 下，编辑器与视图命令（`Ctrl+S`、`Ctrl+W`、`nbook.view.open`、`nbook.editor.open`）优先作用于当前聚焦的 `SurfaceSlot`（`nbook.view.open` 原地以居中 Sheet 或台前槽位打开目标视图，绝不把用户踢回 `IDE` 模式）。
3. **`scene-tabs.ts` 三态独立指针**：
   - 扩展 [`scene-tabs.ts`](../../packages/neuro-book/src/plugins/workbench/web/state/scene-tabs.ts) 的位置键为 `"dialogue" | <sceneId> | "ide"` 三类独立槽位：在 `dialogue` 维度临时翻阅的参考页面不会覆盖 `IDE` 模式的活动标签记忆；而当用户在 `dialogue` 维度的焦点槽位为某章手稿并点击顶栏切去 `写作景` 或 `IDE` 时，按 `arrivedBy = "mode"` 让该活动手稿自然跟随过去。
4. **严禁破坏 View Container 归属**：
   - `dialogue` 维度召出任何侧栏/底部工具视图时，绝不改写底层 `LayoutDoc` 的 `PanelRecord.container`、区域入口顺序或 `confinedTo: "auxiliarybar"` 约束，切回 `IDE` 模式分毫不差。

---

## 二、渐进式披露（Progressive Disclosure）状态机与引导契约

### 2.1 R4 减法哲学：按认知时机分层，零突兀打扰

桌面端 R4 定稿将首屏认知负荷压至最低，所有进阶多窗与自治能力均随用户显式意图渐进展开：

| 界面要素 | 过早暴露态（反面基线） | R4 Stage 1 初见极简基线（第 1 分钟） | Stage 2 / Stage 3 按需生长态 |
| --- | --- | --- | --- |
| **顶栏结构** | 双层顶栏，平铺「总览 / 归净 / 存场景 / 弹出因果网 / 对照手稿」 | **单层 `44px` 极静顶栏**：左作品名｜中 `对话 / 场景 ▾ / IDE`｜右单枚状态点（别的 Bot 等你时亮）+ `···`（当前搭档头像与名字写在白纸面板头第一行） | 台前展开双窗时，页头/顶栏轻柔露出「归净」与「存为场景…」显式微入口 |
| **主对话画布** | 同屏堆叠试稿卡、状态卡、校对卡与底部快捷胶囊墙 | **居中 `720px` 宽幅宣纸书案**：单轮至多 **1 张主焦点轻活卡** + **1–2 个自然语言下一步按钮**（如「打开第 12 章看看」「顺便核对因果线」） | 活卡片实时映射双向生命徽标（`弹窗速览 / 已同台并排 / 已挂入窗台或 Dock / 已贴边对照`） |
| **边缘 Dock** | 默认外露 9–10 枚长图标列 | **默认微型光学 Dock**（有 L1 推荐时为 `1 推荐 + 手稿 + 设定 + 全部` 共 `3+1`；空白新对话无推荐时优雅收为 `2+1`） | 用户在书库点亮星标（★）或钉入实体后，按用户自治清单自然伸展为四段式光学 Dock |
| **左缘幕组窗台** | 常驻 4 张窗台微缩卡抢占左侧视野 | **100% 隐藏、零像素占位** | 仅当存在挂起幕组（或台前正展开双窗、主对话退居窗台）时，左缘才滑出 `184px` 微缩挂起条 |
| **输入区** | 多排外露工具按钮与模式标签 | **干净单行舒展输入栏**：融合 `/` 统一命令菜单与右侧语音口述钮 | 键入 `/` 打开分组菜单（上方会话指令 `/compact` 等，下方打开工作台创作积木） |

### 2.2 形式化三阶段状态机与键盘/安全网契约

```mermaid
stateDiagram-v2
    [*] --> Stage1_CalmCanvas : 进入对话维度（台前 0 展开附属窗）

    Stage1_CalmCanvas --> Stage2a_FocusedSheet : 点击活卡 / 自然语言按钮 / Dock 积木 / 斜杠积木项回车
    Stage2a_FocusedSheet --> Stage1_CalmCanvas : 按 Esc（末端冒泡） / 点击「完成」 / 点背景柔遮罩（静默收起保活，不强关脏标签）

    Stage2a_FocusedSheet --> Stage2b_DualStage : 点击页头「并排对照」 / 再开第 2 块积木 / Shift+Enter
    Stage1_CalmCanvas --> Stage2b_DualStage : 激活含双槽位的自定义场景 / 开启单侧贴边对照

    Stage2b_DualStage --> Stage2a_FocusedSheet : 收起其中一窗且仅留单窗速览
    Stage2b_DualStage --> Stage1_CalmCanvas : 一键「归净」 / Esc 整组退回左缘或 Dock

    Stage1_CalmCanvas --> Stage3a_AppLibrary : 点击 Dock「+ 全部」 / Mod+Shift+O（或 Mod+Shift+P 聚合面板）
    Stage2b_DualStage --> Stage3a_AppLibrary : 点击 Dock「+ 全部」 / Mod+Shift+O
    Stage3a_AppLibrary --> Stage2a_FocusedSheet : 点选某项积木直达
    Stage3a_AppLibrary --> Stage1_CalmCanvas : Esc / 点外侧收起（台前无展开窗时）

    Stage2b_DualStage --> Stage3b_SaveSceneSheet : 用户主动点击双窗页头或顶栏 ··· 中的「存为场景…」
    Stage3b_SaveSceneSheet --> Stage2b_DualStage : 确认存入全局场景 / 点「取消」
```

#### 各阶段精确行为与防踩坑不变量

1. **Stage 1 · 初见极简态（`CalmCanvas`）与后台感知安全网**：
   - **精确定义**：当前台前无展开的附属窗口（即无 `focused-sheet`、`active-stage` 与 `pinned-split`；允许已打开的编辑器标签在后台静默保活，或已最小化槽位静候在 Dock 段三）。
   - **防审批失明微信号**：当别的 Bot 或其派出的子代理活处于 `needs-you`（待拍板审批/提问）状态时，工作台顶栏右端仅亮起单枚极克制的静态状态点（`--status-warning` 琥珀实点），不写当前搭档名、不新增文字按钮、不破 3 焦点预算，点击即跳去正在等你处理的那位 Bot；当前 Bot 的头像与名字直接写在白纸面板头第一行。
   - **防迷失复位出口**：顶栏右端 `···` 菜单固定提供三项低频安全网：`存为自定义场景…`、`打开全部积木与工作台设置…`、`恢复默认清爽布局`（一键重置 Dock `autoHide`/方位与当前对话窗口会话态，不触碰任何作品正文或已存自定义场景）。
2. **Stage 2a · 单窗专注改稿态（`FocusedSheet`）与 `Esc` 退栈优先级**：
   - 居中浮起 `820px` 宽（手稿采用 `34em` 版心宋体，同 [`workbench/editor.md`](../specs/workbench/editor.md) 输出 32）的精装宣纸 Sheet，页头仅留 **`并排对照`** 与 **`完成 (Esc)`** 两枚动作；内嵌改稿审阅时整张 Sheet 至多一枚 Primary 实底按钮。
   - **`Esc` 零阻力收起与防误杀优先级**：
     - 在 Sheet 中按 `Esc`（或点 `完成` / 点背景遮罩）的语义是**将 Sheet 收起停放回后台（若该文档有未保存 `dirty` 修改，自动在 Dock 段三保留最小化折角纸标以便随时点回，绝不强行关闭 `EditorDocument` 弹出阻断式“保存/不保存”模态框）**；
     - `Esc` 监听严格挂载于冒泡末端，遇到 `event.defaultPrevented || event.isComposing` 立即放行，严格遵守退栈次序：`① 输入法 IME 组字 → ② 编辑器内斜杠/选区菜单、链接卡、批注卡、行内 AI 浮笺 → ③ 顶层对话框/书库浮层 → ④ 居中 Sheet 收起 → ⑤ 台前双窗整组退回`。
3. **Stage 2b · 按需台前双窗与命名幕组（`DualStage`）**：
   - 仅当用户点击 `并排对照`、打开第 2 个视图或按 `Shift+Enter` 时，工作台展开为台前双窗并排（由 `@notnotype/nb-layout` `Splitter` 承载连续比例调节）；
   - 左缘首次轻柔滑出 `184px` 挂起微缩条（承载退居幕后的 `对话 · 主伴写` 或其他挂起幕组，单击即交换回台前）；双窗顶部控制条右侧安静提供 `归净` 与 `存为场景…` 文字/图标微钮（砍掉 90 秒自动计时弹窗，零打扰）。
4. **Stage 3a · 全量光学书库与 `VIEW_RAIL` 搭档树（`AppLibrary`）**：
   - **无冲突唤出入口**：点击 Dock 末端 `+ 全部`、快捷键 `Mod+Shift+O`（或在 `dialogue` 维度按 `Mod+Shift+P` 进入融合积木与命令的快速面板；**绝不占用 Markdown 插入链接快捷键 `Mod+K`**）。
   - **双栏无框玻璃面板**：单层 `.nb-ui-dialog-surface`，内部无白卡片墙，左右以单条内缩 `1px` `--divider` 分隔：
     - **左栏（4 组全量 20+ 积木）**：支持 Spotlight 实时搜索、单击直达（已开窗时可选「并排同台」）与星标（★）实时钉入/移出 Dock 常驻区；
     - **右栏上半区（零反向依赖挂载完整 Bot 三层树）**：提供宿主挂载槽元素，经现行 **`VIEW_RAIL` 视图段借用协议**（[`workbench/views.md`](../specs/workbench/views.md) 输出 21）由 `nbook.agent.conversation` 将同一份 `AgentChatTree` `Teleport` 入内（底部接「外部 Agent 引擎」切换行）；从白纸面板头或顶栏状态点切入搭档名单时复用同一借用通道；
     - **右栏下半区（Dock 自治）**：紧凑 `SegmentedControl` 切换 Dock 方位（`左 | 底 | 右`）与 `边缘自动隐藏` 开关。
5. **Stage 3b · 显式「存为我的场景」3 区确认卡（`SaveSceneSheet`）**：
   - 用户主动点击 `存为场景…` 时打开极简 3 区确认卡（无右上角 `×`，底部为规范动词 `取消` / `存入场景`）：① 场景名称与图标（自动预填如 `精修对照`）；② 人类可读组合清单（并排积木、默认协作搭档，零代码零 JSON）；③ 单开关「加入场景顶栏快捷切换」（默认开启）。

### 2.3 渐进披露持久化记录

经 `nbook.storage` 在 `user/local` 分区登记精简记录 `workbench.dialogue-onboarding`（`version: 1`，上限 `4 KiB`）：

```ts
interface DialogueOnboardingRecord {
    readonly version: 1;
    /** 用户是否已主动编辑过 Dock 星标钉选（一旦自定义，允许清空至 0 枚常驻，不再强填初始默认 2 枚） */
    readonly dockCustomized: boolean;
}
```

---

## 三、统一积木注册表与多方位「语境智能 + 用户自治」Dock 架构

### 3.1 零硬编码积木注册表（`CreativeBlockCatalog`）

工作台不写死任何固定长度工具数组，而是由 `nbook.workbench` 响应式聚合所有已接受的 `workbench.views`、无必选动态句柄的 `editor.pages` 及显式登记了积木入口的公开 `commands`，生成统一的 `CreativeBlockDescriptor` 目录：

```ts
export type CreativeBlockCategory = "manuscript" | "plot" | "canon" | "tools";

export interface CreativeBlockMetadata {
    /** 归属的四组秩序；未声明时内置插件按宿主领域映射，第三方插件默认归入 "tools" */
    readonly category?: CreativeBlockCategory;
    /** 书库内的组内排序权重；第三方未填默认 1000 */
    readonly libraryOrder?: number;
    /** 简短一句用途说明（Text 文字值，供书库与 `/` 菜单副标题使用） */
    readonly subtitle?: Text;
    /** 是否在书库中隐藏（带参子页面如 nbook.canon.entry 默认自动隐藏） */
    readonly hiddenFromLibrary?: boolean;
}
```

- **对现有贡献点的纯增量兼容**：在 [`ViewDeclaration`](../../packages/neuro-book/src/plugins/workbench/shared/views.ts) 与 `EditorPageDeclaration`（`instances: true` 的带参子页面默认不入顶层书库）上新增可选 `block?: CreativeBlockMetadata`。
- **现行 20+ 创作积木的真实代码映射矩阵（已逐一核对现仓真实贡献类型与 ID）**：

| 分组秩序 | 席位名称 | 现仓真实贡献点、视图/页面/命令 ID | 归属插件 |
| --- | --- | --- | --- |
| **一、手稿与编排**（`manuscript`） | 1. 章节手稿 | 默认 Markdown 编辑器 `nbook.editor.markdown`（经 `nbook.editor.open` 打开当前/最近章） | `nbook.editor` |
| | 2. 大纲与章节目录 | `workbench.views` → `nbook.canon.chapters` | `nbook.canon` |
| | 3. 章节编排板 | `editor.pages` → `nbook.plot.arrange`（命令 `nbook.plot.open-arrange`） | `nbook.plot` |
| | 4. 版本历史与对比 | `workbench.overlays` + 命令 → `nbook.history.open-versions` | `nbook.history` |
| | 5. 作者阅读预览 / 文件树 | 命令 `nbook.editor.open-preview`（`nb-reader`）与 `workbench.views` → `nbook.explorer` | `nbook.editor` / `nbook.explorer` |
| **二、剧情与因果**（`plot`） | 6. 因果网画布 | `editor.pages` → `nbook.plot.causal-net`（命令 `nbook.plot.open-causal-net`） | `nbook.plot` |
| | 7. 本章剧情速览 | `workbench.views` → `nbook.plot.chapter-cheat`（稿面内另配页边硫酸纸 `nbook.plot.chapter-vellum`） | `nbook.plot` |
| | 8. 伏笔追踪账本 | `editor.pages` → `nbook.plot.ledger` | `nbook.plot` |
| | 9. 人物知情与秘密矩阵 | `editor.pages` → `nbook.plot.secrets` | `nbook.plot` |
| | 10. 故事时间线与角色目标 | `editor.pages` → `nbook.plot.timeline`、`nbook.plot.goals` | `nbook.plot` |
| **三、设定与世界**（`canon`） | 11. 世界设定条目树 | `workbench.views` → `nbook.canon.entries`（点选条目带参打开 `nbook.canon.entry`） | `nbook.canon` |
| | 12. 人物与关系图鉴墙 | `editor.pages` → `nbook.canon.gallery` | `nbook.canon` |
| | 13. 决策守卫与规则约束 | `editor.pages` → `nbook.plot.decisions`（后续 [创作便签与文风插件](book-genesis-notes-and-style-ecosystem.md) 落地后自动同组入库） | `nbook.plot` |
| | 14. 世界改动与修订记录 | `workbench.views` → `nbook.canon.revisions` | `nbook.canon` |
| | 15. 一致性校对与待处理 | `workbench.views` → `nbook.canon.pending`（带实时 `badge` 待处理计数） | `nbook.canon` |
| **四、外部、演练与工具**（`tools`） | 16. 参考资料书架 | `workbench.views` → `nbook.explorer.reference` | `nbook.explorer` |
| | 17. 扮演舞台、卡库与状态雷达 | `editor.pages` → `nbook.roleplay.stage`；`workbench.views` → `nbook.roleplay.library`、`nbook.roleplay.radar`；命令 `nbook.roleplay.import-card` | `nbook.roleplay` |
| | 18. 字数与写作统计 | `editor.pages` → `nbook.stats.dashboard` | `nbook.stats` |
| | 19. 后台任务、通知与命令面板 | `workbench.views` → `nbook.tasks.list`、`nbook.workbench.notifications`；命令 `nbook.quick-open.open-commands` | `nbook.tasks` / `nbook.workbench` |
| | 20. 外部 Agent 与插件管理 | `workbench.views` → `nbook.agent.external-chats`；命令 `nbook.settings.open`（直达 `nbook.plugins.installed` 设置页） | `nbook.agent` / `nbook.plugins` |

- **插件动态入库与 `/` 斜杠菜单无冲突分区**：
  - 任何新启用的官方扩展（如 `nbook.radar`、`nbook.export`）或第三方社区插件（按 [`workbench/views.md`](../specs/workbench/views.md) 前缀规范如 `acme.radar.tension`、`studio.export.epub`）注册的视图与无参页面，零硬编码自动入库 App Library（未声明 `category` 时默认归入 `tools` 且 `libraryOrder = 1000`）；
  - **与现行 Agent `/` 斜杠命令共存（修复 P0-5）**：不覆盖 `nbook.agent` 已实现的会话斜杠命令（`/compact`、`/reload`、`/fork`、`/rename`、`/mode`、`/clear` 及 `agent.extensions` 命令）；工作台经 `nb-agent-ui` 触发器扩展协议将创作积木作为 `/` 候选弹层的**第二分组（「打开创作工具」分区）**注入（回车直开居中 Sheet，`Shift+Enter` 并排拉入台前同台）。`nbook.agent.external-chats`（Codex）输入框保持原生行为，由右侧 Dock 与顶栏一致承载积木唤出。

### 3.2 多方位光学 Dock 四段架构与 L1 精准确定性「此刻相关」引擎

```text
┌──────────────────── 光学 Dock（右缘竖排[默认] / 左缘竖排 / 底缘横排 / 边缘自动隐藏） ────────────────────┐
│ [段一 · 此刻相关]  仅消费 L1 结构化确定性信号浮现 1–2 枚目标；无信号命中时整段与分隔线优雅隐去（零伪推荐）│
│ ─────────────── 1px 短发丝分隔线 ─────────────────────────────────────────────────────────────────────── │
│ [段二 · 常驻钉选]  用户自主钉选的积木 / 具体章节 / 角色设定卡 / 常驻 Bot / 自定义场景（初始：手稿、设定） │
│ ─────────────── 1px 短发丝分隔线（无活跃/最小化动态窗时自动隐去本段与分隔线） ──────────────────────────── │
│ [段三 · 活跃窗区]  当前打开中（青黛实点）与已最小化（琥珀折角纸标）、且不在常驻区的动态槽位              │
│ ─────────────── 1px 短发丝分隔线 ─────────────────────────────────────────────────────────────────────── │
│ [段四 · 全量书库]  「+ 全部」（呼出 20+ 项光学书库 + VIEW_RAIL 搭档三层树 + Dock 方位自治面板）          │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

#### L1 精准确定性推荐规则（Cut 2：零额外 LLM 调用、零文本扫描噪音）

1. **零额外模型调用、零网络请求、零短别名误报**：完全在浏览器内存同步计算（耗时 `< 0.2ms`），不做全书实体名称子串匹配，彻底杜绝普通闲聊误命中短别名导致 Dock 图标乱跳。
2. **仅认三条 100% 高置信结构化信号**：
   - **信号 1（本轮结构化 `toolCalls` 与活卡实体锚点）**：读取当前对话最近 2 轮 `AgentConversationContext.messages` 中已落地的结构化工具调用参数与活卡绑定目标——例如 Bot 调用了章节读写/改稿卡（指向 `project://chapters/ch12.md`）则浮现 `第 12 章手稿`；调用了伏笔/知情/因果工具则对应浮现 `nbook.plot.ledger`、`nbook.plot.secrets` 或 `nbook.plot.causal-net`；调用了设定条目工具（带 `entryId`）则直接浮现该具体设定条目快捷项。
   - **信号 2（跨维度刚离开的活动手稿锚点）**：当作者从 `场景（写作景）` 或 `IDE` 切入 `对话` 维度且当时正打开着某章手稿时，自动将该章置于段一首位，方便随时一键拉出对照。
   - **信号 3（待处理世界诊断冒出）**：当公开状态 `nbook.canon/pendingCount > 0` 时，温和浮现 `nbook.canon.pending`（带待处理计数角标）。
3. **空态隐去、去重与离散刷新**：
   - 已存在于「段二 · 常驻钉选」或「段三 · 活跃窗区」的目标自动去重；
   - 新书空白对话无任何上述信号命中时，段一完全隐藏（不塞任何凑数假推荐）；流式回复中仅在**工具调用落定**或**轮次完成**时离散更新，支持悬停或右键一键「钉入常驻区」。

### 3.3 多实体钉选与 Dock 持久化 Schema

经 `nbook.storage` 分两层本机记录保存：
- 全局 Dock 偏好与通用积木钉选：`workbench.dialogue-dock`（`scope: "user"`, `locality: "local"`, `version: 1`）；
- 作品级实体钉选补充（具体章节、设定条目 ID）：`workbench.dialogue-dock-project`（`scope: "project"`, `locality: "local"`, `version: 1`）。

```ts
export type DockPlacement = "right" | "left" | "bottom";

export type DockBlockRef =
    | {readonly kind: "view"; readonly viewId: string}
    | {readonly kind: "page"; readonly pageId: string}
    | {readonly kind: "command"; readonly commandId: string; readonly args?: Readonly<Record<string, unknown>>};

export type DockPinnedItem =
    | {readonly kind: "block"; readonly target: DockBlockRef}                              // 无歧义积木引用
    | {readonly kind: "document"; readonly address: string; readonly fallbackTitle: string} // 具体章节或资料
    | {readonly kind: "canon-entry"; readonly entryId: string; readonly fallbackTitle: string} // 具体设定条目/角色卡
    | {readonly kind: "bot"; readonly ownerPlugin: string; readonly contactId: string}     // 常驻搭档或外部引擎入口
    | {readonly kind: "scene"; readonly sceneId: string};                                  // 内置或用户自定义场景

export interface DialogueDockRecord {
    readonly version: 1;
    /** 停靠方位；桌面默认 "right" */
    readonly placement: DockPlacement;
    /** 边缘自动隐藏：开启后收为贴边 3px 青黛微光呼吸条，指针移入 12px 热区或键盘聚焦滑出 */
    readonly autoHide: boolean;
    /** 段一「此刻相关」槽位上限：默认 2，可在 0..2 间调节（0 即关闭） */
    readonly maxContextualItems: 0 | 1 | 2;
    /** 段二用户常驻钉选有序清单（上限 16 项） */
    readonly pinned: ReadonlyArray<DockPinnedItem>;
}
```

---

## 四、共享底座上的台前多窗体系与布局职责边界

### 4.1 统一任务表面会话抽象：`WorkspaceSurfaceSession`（桌面 + 手机同构）

桌面端的居中 Sheet、台前命名幕组、单侧贴边对照，以及手机端的悬浮任务条滑切、叠卡总览与轻分屏，共用同一份 `WorkspaceSurfaceSession` 状态模型（持久化于 `nbook.storage` `project/local` 记录 `workbench.surface-session`，上限 `64 KiB`）：

```ts
/** 桌面窗口排布引擎枚举：Phase 1–3 锁定实现 "stage-set"；"free-float" 仅作远期架构预留 */
export type DialogueWindowEngine = "stage-set" | "free-float";

/**
 * 单个被召出的工作表面目标（全部指向 WorkbenchSurface 内容层中的真实单实例节点）。
 * 注：页边薄纸（workbench.margin-sheets）寄生于 Markdown 稿面内部，不作为独立 SurfaceTarget。
 */
export type SurfaceTarget =
    | {readonly kind: "view"; readonly viewId: string}
    | {readonly kind: "editor-tab"; readonly tabId: string; readonly addressOrPage: string};

export type SurfacePresentationState =
    | "focused-sheet"   // Stage 2a：居中 820px 精装宣纸弹窗（单窗速览，Esc 即收）
    | "active-stage"    // 台前幕组：当前处在台前同台展示的幕组成员（1–2 窗并排）
    | "staged-shelf"    // 台前幕组：挂起在左缘 184px 窗台微缩条中的待命幕组成员
    | "pinned-split"    // 单侧固定贴边对照栏（与主对话并排常驻）
    | "minimized";      // 已最小化收拢回光学 Dock 段三（或归净暂存）

/** 离场一次冻结的不可变微缩快照（Snapshot-on-Park，零响应式订阅） */
export interface FrozenMiniatureSnapshot {
    readonly title: string;
    readonly subtitle?: string;
    readonly excerptLines?: ReadonlyArray<string>;
    readonly badgeText?: string;
    readonly capturedAt: number;
}

export interface SurfaceSlot {
    readonly slotId: string;
    readonly target: SurfaceTarget;
    readonly state: SurfacePresentationState;
    /** 最近一次聚焦单调序号（驱动命令目标路由、Esc 命中顺序与手机端左右划切 MRU 序） */
    readonly zOrder: number;
    /** 槽位退入 staged-shelf / minimized / 手机叠卡瞬间冻结的纯静态摘要 */
    readonly snapshot: FrozenMiniatureSnapshot | null;
}

/** 台前命名幕组（1–2 个 SurfaceSlot 的逻辑编组，宽屏 >= 1680px 可选 3 窗） */
export interface StageSetGroup {
    readonly groupId: string;
    readonly title: string;
    readonly slotIds: ReadonlyArray<string>;
    /** 幕组内并排比例权重（交由 nb-layout Splitter 求解） */
    readonly weights: ReadonlyArray<number>;
}

/** 移动端呈现专有状态（与桌面共用同一 slots 表，跨断点/平板旋转零丢槽位） */
export interface MobileSurfaceState {
    /** 当前全屏/主视口正在展示的槽位 id；null 表示当前停在主对话流 */
    readonly activeSlotId: string | null;
    /** Detent Bottom Sheet 当前驻留档位 */
    readonly sheetDetent: "medium" | "large";
    /** Phase 3b 上下轻分屏配对：上屏参考槽位 + 下屏目标（"dialogue" 或具体手稿 slotId）；null 表示未开启分屏 */
    readonly splitPair: {readonly topSlotId: string; readonly bottomTarget: "dialogue" | string} | null;
}

export interface WorkspaceSurfaceSession {
    readonly version: 1;
    readonly engine: "stage-set";
    /** 当前对话主舞台承载的视图（内置搭档对话 vs 外部 Agent 对话） */
    readonly activeDialogueViewId: "nbook.agent.conversation" | "nbook.agent.external-chats";
    /** 当前会话所有已召出表面的权威表（上限 12 个槽位） */
    readonly slots: Readonly<Record<string, SurfaceSlot>>;
    /** 命名幕组清单与当前台前激活幕组（null 表示主对话独占舞台） */
    readonly stageGroups: ReadonlyArray<StageSetGroup>;
    readonly activeStageGroupId: string | null;
    /** 单侧固定贴边对照槽位（Simplify 2：至多 1 侧，守住 1280px 下 720px 对话版心） */
    readonly pinnedSplit: {readonly slotId: string; readonly side: "left" | "right"; readonly widthRatio: number} | null;
    /** 移动端视图编排状态 */
    readonly mobile: MobileSurfaceState;
    /** 「一键归净」快照：记录归净前瞬间的激活幕组、贴边栏与各槽位形态；任何新增/关闭/状态变更槽位操作立即将其清空为 null */
    readonly cleanDeskSnapshot: {
        readonly activeStageGroupId: string | null;
        readonly pinnedSplit: WorkspaceSurfaceSession["pinnedSplit"];
        readonly slotStates: Readonly<Record<string, SurfacePresentationState>>;
    } | null;
}
```

### 4.2 与 `nb-layout`、`nb-workbench-layout`、`FloatingShell`、`FloatingWindow` 的精确职责边界

| 模块 / 组件 | 在 Dialogue OS 中的精确职责 | 明确禁止事项 |
| --- | --- | --- |
| **`@notnotype/nb-layout`**（`NestedGrid`、`Splitter`、`useContentLayer`） | **唯一空间几何与平级内容层承载底座**。负责主对话舞台与单侧 `PinnedSplit` 贴边对照栏、台前双窗并排比例手势分割，以及内容项停放离场过渡后切 `display: none` 的底座能力。 | `nb-layout` 保持零业务感知的纯通用布局包（[ADR 0054](../adr/0054-nb-layout-general-library.md)），不写入任何 Dialogue OS 或幕组业务状态。 |
| **`@notnotype/nb-workbench-layout`、`WorkbenchSurface.vue` & `EditorGroup.vue`** | 持有权威 `LayoutDoc` 与平级内容层。新增纯函数投影器 `projectDialogueLayout(doc, surfaceSession, viewport)` 将活跃 `SurfaceSlot` 投影为内容层目标矩形，并通过 `presentedActiveTabs` 同时点亮同编辑组内的双标签，全程**零父节点迁移、零实例重建**。 | 严禁在 `dialogue` 维度的临时开窗/并排中篡改用户在 `IDE` 模式下的侧栏容器分节或拆分底层 `LayoutDoc` 编辑组。 |
| **`nb-ui` `FloatingShell`** | 仅继续承担**场景模式（`scene`）下的 `workbench.companions` 写作搭子三态壳**（`float / dock / collapsed`）与右下角 `nb-pet` 精灵扩展锚点。 | 不用于包裹 `dialogue` 维度的工作台工具视图或主编辑器。 |
| **`nb-ui` `FloatingWindow` / `ModalDialog`** | 仅继续承担**设置窗口、对象属性表单（编辑一拍/编辑视角）、脏写拦截双栏对照浮层及 Stage 3b「存为场景」确认卡**等独立对话框，走 `8900+` 对话框层级带。 | 不用于包裹 `workbench.views` 或 `EditorArea` 主稿面，严禁把内容层实例 Teleport 到 `body` 造成重挂。 |

### 4.3 台前双窗核心交互、单侧贴边对照与跨断点状态映射

1. **台前命名幕组与左缘 `184px` 窗台**：
   - 台前默认并排 `1–2` 个槽位（视口 `≥ 1680px` 时支持拉入第 `3` 个），改完按 `Esc` 或点背景柔遮罩整组优雅退回左缘 `184px` 命名窗台（主屏瞬时恢复 `80%+` 宽幅宣纸对话剧场）；未形成多窗或挂起组时左缘窗台 100% 隐藏零占位。
   - 支持对幕组原地改名（如 `精修组 · 第12章 + 因果网`），单击窗台微缩卡即刻交换上台，亦可从右缘 Dock 将新积木「拉入当前同台」。
2. **单侧固定贴边对照（`pinnedSplit`）与 Dock 避让规则**：
   - 支持将单块高频参考视图（或某章手稿）固定在主对话左侧或右侧（`widthRatio` 范围 `0.25..0.48`），与对话舞台同屏常驻（如搭配展开的搭档侧栏即可一键复现原 `Agent 景` 三岛工作流）；
   - **Dock 零遮挡避让**：同一时刻至多存在 1 侧 `pinnedSplit`；当 `pinnedSplit.side === "right"` 且光学 Dock 也停在 `"right"` 时，光学 Dock 固定排布在贴边栏最外缘右侧（贴边栏让出 Dock 轨宽，或开启 `autoHide` 时贴边栏右内边距保留 `14px` 滚动条安全区），绝不遮挡贴边栏垂直滚动条。
3. **一键「归净 / 复原」严格快照语义**：
   - 点击「归净」将当前 `activeStageGroupId`、`pinnedSplit` 与活跃槽位形态记入 `cleanDeskSnapshot`，并将附属槽位统一收为 `minimized`，瞬时还给作者清净书案；
   - 紧接着点击「复原」按快照原样弹回；**一旦归净后发生了任何新开槽位、关闭槽位或手动激活槽位操作，`cleanDeskSnapshot` 立即自动清空为 `null`**，彻底杜绝恢复悬空 `slotId`。
4. **对话流活卡片双向生命态同步**：
   - `nb-agent-ui` 中的试稿活卡、因果核查卡、人物知情卡通过受控 `SurfacePresencePort` 实时显示：`弹窗速览`（未展开）、`已同台并排`（青黛）、`已在窗台 · <幕组名> / 已收在 Dock`（琥珀）、`已贴边对照`（苔绿）；点击已打开项直接聚焦或切幕上台，永不重复开窗。
5. **桌面 ↔ 移动跨断点与平板旋转（如 iPad 横竖屏）无损映射表**：

| 转换方向与前态 | 映射规则（共用同一 `WorkspaceSurfaceSession.slots`，零销毁） |
| --- | --- |
| **桌面 → 移动**（台前正展开 `FocusedSheet` 或双窗 `active-stage`） | 取当前焦点（`zOrder` 最高）的槽位写入 `mobile.activeSlotId` 全屏呈现（底栏左侧露出一键回对话圆钮），其余槽位按 `zOrder` 降序留在悬浮任务条与叠卡画廊中；`stageGroups` 与 `pinnedSplit` 原样冻结保留。 |
| **桌面 → 移动**（处于 Stage 1 纯对话，或仅含 `minimized` 槽位） | `mobile.activeSlotId = null`（停在全宽主对话流）；若有后台槽位或运行中搭档任务，底部自动长出悬浮光学任务条。 |
| **移动 → 桌面**（手机正停在某附属槽位 `mobile.activeSlotId = S`，或开启了 `splitPair`） | 若冻结的 `stageGroups` 中包含 `S`，恢复该幕组至台前（`active-stage`）；若是在手机端新开的单个槽位 `S`，映射为桌面 `focused-sheet`（若来自 `splitPair` 的两个槽位，则自动组为台前双窗并排）。 |

> **关于远期自由多浮窗（Engine A）的架构演进预留**：若 Phase 3 之后根据大屏重度考据用户反馈决定启用对话内自由多浮窗，`WorkspaceSurfaceSession` 仅需放开 `engine: "free-float"` 并在 `SurfaceSlot` 附加 `floatRect`，且切往 `free-float` 期间必须将 `stageGroups` 作为只读分组元数据冻结保留（切回 `stage-set` 时按原命名幕组与 `weights` 归队，不打散用户编组）。Phase 1–3 不实现该分支。

---

## 五、手机端统一任务栏与多任务导航系统（方案 1 为底 + 分期吸收方案 2）

### 5.1 触控优先断点与防误判滞回契约（修复 P1-4）

为彻底避免桌面用户在 `1440px` 屏幕上将窗口贴半屏（如 `700px` 宽）用鼠标查资料时被误判为手机而丢失桌面交互，移动端编排器采用**宽度 + 指针精度联合判定与 `24px` 滞回区间**：

- **进入移动端编排器条件**：`viewportWidth < 640px`，**或**（`viewportWidth < 768px` 且 `matchMedia("(pointer: coarse)").matches` 为真）；
- **退回桌面端编排器条件（`+24px` 滞回防临界抖动）**：精细指针（鼠标/触控板）需 `viewportWidth >= 664px`；粗指针（触屏平板竖屏转横屏）需 `viewportWidth >= 792px`；
- **`640px–768px` 精细指针窄桌面窗口**：保持桌面 `44px` 顶栏（按 `sceneBarTier` 紧凑折让）与单窗 `FocusedSheet` / 单列对话布局，不弹出移动端底部悬浮任务条。

### 5.2 悬浮光学底栏：初见无栏、按需生长、拇指锚定（Phase 3a 核心）

移动端首屏严守「`44px` 单行顶栏 + 全宽宣纸对话流 + 底部单枚光学输入胶囊」，**不把 390px 底栏塞成拥挤的常驻工具栏**：

```text
[态 A · 初见极简（仅主对话，0 附属视图且 0 后台搭档任务）]
┌──────────────────────────────────────────┐
│ [搭档树 ≡]       《星瑕》 · 林微·    [···] │  ← 44px 单行顶栏（顶部叠加 safe-area-inset-top）
├──────────────────────────────────────────┤
│         全宽单列宣纸对话流 + 轻活卡        │
├──────────────────────────────────────────┤
│  ( + )  [ 和林微聊聊，或点右边口述… ] (🎙️) │  ← 唯一底部输入胶囊（44×44px 触控圆钮）
└──────────────────────────────────────────┘

[态 B · 多任务自然生长（已开手稿/因果网 或 有后台搭档任务运行/待拍板）]
  ├─ 当前在主对话页（mobile.activeSlotId === null）：输入胶囊下方平滑生长出「悬浮光学任务胶囊」
  │    ┌──────────────────────────────────────────┐
  │    │   [📄 正在切回 · 第12章 ••• | 🟢 林微 68%] [❐ 3]   │ ← 左右距屏边 >= 24px 安全带；横划秒切
  │    └──────────────────────────────────────────┘
  └─ 当前在手稿/因果网等附属视图（mobile.activeSlotId !== null）：收起对话输入框，变形为三锚点导航坞：
       ┌──────────────────────────────────────────┐
       │  ( 林· )   [ 📄 第12章 ⇄ 因果网  | ❐ 3 ]  ( + )  │
       └──────────────────────────────────────────┘
          ↑ 左圆钮 1 秒回主聊天       ↑ 中央滑切与叠卡触发       ↑ 右圆钮呼出 20+ 项书库
```

- **左右轻划秒切（Horizontal Track Swipe）**：在中央悬浮任务胶囊热区内水平轻划（位移 `≥ 28px` 或速度 `≥ 0.35px/ms`），按 `WorkspaceSurfaceSession` 的 `zOrder`（MRU 序）在主对话与已打开视图间丝滑横切；
- **双行灵动脉搏**：主行展示目标视图标题与位置圆点，副行实时聚合后台搭档进度与待拍板状态（如 `苏墨 · 1 项待你拍板`）。

### 5.3 iOS 风格多任务叠卡切换器 + 后台搭档待拍板直达操作（Phase 3a 核心）

在悬浮任务胶囊上**上拉**或点击右端**叠卡计数钮（`[❐ N]`）**，展开全屏光学多任务总览（App Switcher Deck）：

1. **上区 · 横向微缩叠卡画廊（Open Surfaces Carousel）**：
   - 渲染所有已打开槽位的 `FrozenMiniatureSnapshot` 轻量语义微缩卡（零真实重画布挂载）；
   - 单击卡片即刻切入；向上轻扫（`swipe-up`）或点右上角关闭钮移除槽位（遇最后一个打开的 `dirty` 手稿标签走标准保存确认）；Phase 3b 解锁后卡片左下角提供 `⬒ 轻分屏对照` 按钮。
2. **下区 · 后台搭档任务中心（吸收方案 2 原位直达操作力）**：
   - 直接聚合现行 [`bots/delegates.md`](../specs/bots/delegates.md) 的派出会话树、`nbook.agent` 外部审批与 [`workbench/background-tasks.md`](../specs/workbench/background-tasks.md) 任务源：
     - **`待你拍板`（`needs-you` 琥珀置顶）**：展示一行变更摘要与**原位直达操作按钮**——单步选择或工具写审批可直接点击 `批准` / `拒绝`，正文或设定确认卡点击 `去审阅` 一步直达确认向导或对应手稿视图，**彻底省去“退回主页 → 开搭档抽屉 → 选搭档 → 切委托单 → 找条目”的 5 步折返**；
     - **`运行中`（`running` 青黛进度环 `tabular-nums`）**：支持一键 `停止` 或跳入该派出会话追问；
     - **`已完成`（`done`）**：支持一键跳入产出位置。

### 5.4 `52%/94%` Detent Bottom Sheet（Phase 3a）与 `38%/62%` 上下轻分屏（Phase 3b 增量）

1. **双档驻留纸面抽屉（Detent Bottom Sheet，Phase 3a）**：
   - 在手机对话流中点开设定条目、本章剧情速览或单处改稿对照时，默认以 **`52%` 半屏高度（`medium`）** 滑出实心宣纸 Sheet，上半屏保留对话上下文可见；上推顶部抓手吸附至 **`94%` 全高档（`large`）**，下拉越过阈值收起。
2. **移动端 `38%/62%` 上下轻分屏（Simplify 1：独立排入 Phase 3b）**：
   - **上屏 `38%` 紧凑参考区（Compact Reference Mode）**：重型页面（如因果网、设定页）进入上屏参考区时**强制隐藏外层多页签 `HubBar` 与多行筛选工具条**，仅渲染专门适配扁屏（净高约 `220px`）的紧凑节点流/键值列表，顶栏配参考源快切下拉与 `收起对照`；
   - **中央 `32px` 触感分屏拖条**：支持上推一键恢复全屏、在 `30%–50%` 间微调比例，右端内嵌**后台任务迷你脉搏胶囊**（如 `● 知秋 72%`）；
   - **下屏 `62%` 专注工作区**：若当前会话中已打开手稿章节，页头右侧提供 `对话 | <当前手稿章名>` 两格 `SegmentedControl` 零延迟翻转；若当前未打开任何手稿章节（如上屏看因果网、下屏纯聊剧情），则自动隐藏分段开关、下屏专注承载对话流。

### 5.5 语音口述优先、Spotlight 书库、手势安全带与 `visualViewport` 契约

- **语音口述一等公民**：输入为空时输入胶囊右端默认呈现 `44×44px` 麦克风圆钮（非空变形为发送箭头），点按展开声波聆听条流式听写。
- **Spotlight 20+ 项书库与 Bot 三层树抽屉**：底栏 `+` 拉起带顶置实时搜索框与常用置顶磁贴的书库 Sheet；顶栏左端拉起借用 `VIEW_RAIL` 渲染的完整 Bot 三层树与 `宣纸白 | 纸墨夜` 切换。
- **边缘 `24px` 手势安全带与滚动仲裁（修复 P1-7）**：
  - 底部悬浮任务胶囊左右外缘距屏幕物理边强制保留 **`≥ 24px` 安全边距**，且不拦截底部系统 Home Indicator 热区，彻底规避横滑切视图误触 iOS Safari / Android 边缘系统返回上一页；
  - Sheet 与分屏的下拉收起手势仅在内部滚动容器 `scrollTop <= 0`、`deltaY > 0` 且 `|dy/dx| > 1.5` 时激活，绝不干扰正文长按选字与正常上下滚动。
- **iOS Safari 精确虚拟键盘避让（`visualViewport.offsetTop` 契约）**：
  - 软键盘弹出（`window.innerHeight - visualViewport.height > 140`）时，显式使用 **`visualViewport.height + visualViewport.offsetTop`** 计算底部输入胶囊贴合软键盘上沿的坐标，并锁定外层 `html / body` 禁止视口橡皮筋滚动漂移；同时临时收折悬浮光学任务条（Phase 3b 轻分屏态下同步将上屏 `38%` 临时折为 `36px` 单行可点摘要条，收起键盘自动弹回 `38%`）。
- **全面屏安全区与 60fps 轻渲染**：全面计入 `env(safe-area-inset-top/bottom/left/right)`；窄屏仅最顶层单张活动浮层允许单层轻量模糊（低端机或减弱透明度回退实心宣纸色），叠卡与列表项零 `backdrop-filter`，一切手势帧仅写 `transform: translate3d(...)` 与 `opacity`。

---

## 六、无代码「搭积木存为自定义场景」数据契约与持久化

### 6.1 无代码捕获映射：从顺手桌面拓扑到全局声明式场景

作者在 `对话` 维度（点击双窗页头或顶栏 `···` › `存为自定义场景…`）或 `场景 / IDE` 维度拼好顺手界面点击保存时，工作台自动将当前活跃拓扑捕获为纯声明式记录（零代码、零 JSON 暴露）：

- **从 `对话` 维度捕获**：提取当前台前同台幕组（1–2 个积木槽位及 `weights`）与单侧 `pinnedSplit` 槽位（若槽位为具体章节文件，默认泛化为 `{kind: "active-manuscript"}` 以便跨作品即开即用）、当前协作搭档归属插件（`openContact: {plugin}`）及推荐上下文积木。
- **从 `场景 / IDE` 维度捕获**：提取当前可见侧栏容器与 `visibleViews`、主画布 `stageSurface` / `defaultPage` / `tabScope`、按需右岛 `onDemandAuxViews`、页边薄纸 `marginSheet`、底部面板策略 `panel` 与安全的布局切换 `titlebarActions`。

### 6.2 强类型判别 Schema 与 `workbench.scenes` 向后兼容扩展（修复 P0 / P1-8）

1. **消除视图与页面同名二义性（`DialogueSceneSlotTarget` 判别联合）**：
   - 鉴于仓内视图 ID 与页面 ID 允许同名（如 `nbook.agent.conversation` 同时注册在 `workbench.views` 与 `editor.pages`），槽位目标强制采用带 `kind` 判别式的联合类型。
2. **严格遵守 [`ui/workbench-shell.md`](../specs/ui/workbench-shell.md) 输出 51 `openContact` 合同**：
   - `openContact` 仅声明 `{readonly plugin: string}`，**不写死本机具体 `contactId`**，具体打开哪位当前联系人由归属插件决定，保证场景跨书、跨机器导入永不携带悬空 ID。

```ts
export type DialogueSceneSlotTarget =
    | {readonly kind: "view"; readonly viewId: string}
    | {readonly kind: "page"; readonly pageId: string}
    | {readonly kind: "active-manuscript"};

export interface DialogueSceneSlotDecl {
    readonly target: DialogueSceneSlotTarget;
    readonly placement: "stage" | "pinned-left" | "pinned-right";
    readonly weight?: number;
}

export interface DialogueScenePreset {
    /** 台前同台（1–2 项）+ 单侧贴边（0–1 项），总计 1..3 个槽位 */
    readonly slots: ReadonlyArray<DialogueSceneSlotDecl>;
    /** 切入该场景时附加到 Dock 的推荐积木清单（至多 6 项） */
    readonly contextBlocks?: ReadonlyArray<DialogueSceneSlotTarget>;
}

export interface CustomSceneRecordV1 {
    readonly schema: "nbook.custom-scene/v1";
    /** 严格匹配 ^user\.scene\.[a-z0-9-]{1,48}$（总长 <= 64），与内置 nbook.scene.* 及插件命名空间物理隔离 */
    readonly id: string;
    /** 为真时在「场景」维度的 WorkbenchSceneBar 中参与顶栏直露排布，并在「对话」维度「场景 ▾」置顶 */
    readonly pinToTitlebar: boolean;
    readonly createdAt: string;
    readonly updatedAt: string;
    /** 纯字符串标题（1..40 字符）与可选说明（<= 120 字符），禁外部未知插件 TextRef */
    readonly title: string;
    readonly description?: string;
    /** 含新增可选字段 openContact?: {plugin: string} 与 dialoguePreset?: DialogueScenePreset 的场景声明 */
    readonly declaration: SceneDeclaration;
}
```

### 6.3 用户全局存储、`.scene.json` 安全导入加固与全槽位缺失降级

1. **用户全局层单一权威存储（Cut 3 & 决策 4：规避 `.nbook/` `protected-path`）**：
   - 首期所有自定义场景统一存储在 `nbook.storage` 的 `user/local` 记录 `workbench.custom-scenes`（`version: 1`，上限 `256 KiB`，最多 32 个自定义场景），所有作品打开即共享，启动时经 [`scene-store.ts`](../../packages/neuro-book/src/plugins/workbench/web/state/scene-store.ts) 的 `registerCustomScene(id, declaration)` 热注入场景目录；
   - 支持导出单个标准明文 `<slug>.scene.json` 文件与从本地选择 `.scene.json` 导入（首期不做 `.nbook/scenes/` 作品目录覆盖与 `nbscene1:` 压缩口令；未来若确需随作品 Git 同步，另行立项受控后端 RPC 并强制采用隔离命名空间 `project.scene.*`，永不覆盖 `user.scene.*`）。
2. **五重导入安全护栏与跨版本容错（修复 P1-8 / P1-9）**：
   - **体积与结构深度熔断**：导入 `.scene.json` 原始字节数严格 **`≤ 32 KiB`**，JSON 解析后递归嵌套深度 **`≤ 12`**、单对象键数 **`≤ 64`**，拒绝 `__proto__` / `constructor` 原型污染键；
   - **`titlebarActions` 纯 UI 切换命令白名单**：自定义场景声明中的 `titlebarActions[].command.id` **严禁绑定任意写命令**（如 `nbook.editor.revert`、`nbook.files.*`），校验器仅白名单放行纯工作台呈现切换命令：`nbook.view.toggle-scene-view`、`nbook.view.toggle-scene-view-float`、`nbook.view.toggle-margin-sheet`、`nbook.view.toggle-stage-editor`、`nbook.view.set-part-hidden`；
   - **图标与文本净化**：`icon` 仅匹配 `^i-lucide-[a-z0-9-]+$`（不匹配自动回退 `i-lucide-layout-template`），`title` / `description` 强制收窄为纯文本字符串，零 HTML/SVG/外链注入面；
   - **跨版本未知字段平滑容错**：参考仓内 `ThemeCatalog` 的 `ignoredFields` 做法，导入校验在核实必填核心字段合法后，对高版本新增的不认识可选字段予以剥离忽略并记一条轻量诊断，避免因 `additionalProperties: false` 导致跨版本导入整份失败。
3. **插件禁用或视图缺失时的三级优雅降级（Fail-Soft）**：
   - **绝不报错崩溃、绝不静默篡改或删除用户的自定义场景记录**；
   - **部分附属槽位缺失**：有效槽位照常展开，自动跳过未启用插件的槽位并发出一条轻量状态通知；
   - **全部槽位或主画布 `stageSurface` 缺失**：若场景为传统 `stageSurface` 场景，在画布中央显示标准缺失说明与「打开插件设置 / 切回默认场景」按钮；若场景为 `dialoguePreset` 且其引用的全部第三方积木均不可用，则自动优雅回退至 **Stage 1 纯对话书案**并给出一次性非阻断提示，待插件重新启用后立即自动恢复完整多窗形态。

---

## 七、与现行生态系统的关键边界与防冲突设计

### 7.1 单文档编辑协调锁（`documentCoordinatorKey`）严格时序与防撕裂契约（修复 P0-4）

同一章手稿（如 `project://chapters/ch12.md`）可能同时被对话流改稿活卡/委托确认卡、居中精装 Sheet、台前双窗及 `IDE` 编辑组引用。为彻底消除双写覆盖竞态：

1. **单一 `EditorDocument` 与单 `tabId` 复用**：
   - Sheet、台前槽位与单侧贴边栏打开任意章节文件时，底层 100% 复用 `nbook.editor` 已有文件标签与内存 `EditorDocument`（若已在任一槽位打开，点击活卡直接聚焦该槽位并滚至锚点，绝不新开同章第二标签）。
2. **`begin → affected` 无竞态排他租约写入协议**：
   - 鉴于 [`store.ts`](../../packages/neuro-book/src/plugins/editor/web/documents/store.ts) 中 `documentCoordinator.begin([address])` 会先 `flush()` 刷新编辑器控件防抖输入并等待在途保存，但 `begin()` 本身不阻断 `"dirty"` 文档：
   - 当作者在对话流活卡片、委托单确认卡或手机端叠卡任务中心点击 **「采纳润色 / 批准写入」** 时，执行器**必须严格按以下先后顺序执行**：
     1. **先拿租约并刷入防抖输入**：调用 `const res = await documentCoordinator.begin([address])`；若 `res.ok === false`（存在 `unresolved / conflict`），直接拒绝直写并转入下方冲突审阅流；
     2. **持租约复核 `dirty` 与磁盘基线**：在持有 `res.lease`（此时编辑器新保存已被挂起、控件防抖输入已全部刷入内存）的前提下，调用 `const states = documentCoordinator.affected([address])` 并核对当前磁盘文件哈希是否等于活卡生成时的基线 `baseHash`；
     3. **干净无漂移直写**：仅当 `states.length === 0`（无 `"dirty" | "saving" | "unresolved" | "conflict"`）且磁盘哈希等于 `baseHash` 时，在租约内执行原子暂存写入与 `nbook.history` 记账，完成后调 `res.lease.end({kind: "done"})`；已打开的编辑器视图随文件变更事件无感更新正文；
     4. **脏缓冲区或基线漂移安全拦截（Fail-Closed，不虚构未实现的注入 API）**：一旦 `states.length > 0`（作者已在 Sheet 里手改过该章未保存）或磁盘哈希已漂移，**立即调用 `res.lease.end({kind: "done"})` 释放租约，严禁落盘覆盖作者手写字句**！一期自动在居中 Sheet / 台前双窗中聚焦该章，并弹出**新旧双栏对照合并浮层**（提示“该章有未保存修改或内容已更新”，支持作者先一键保存当前手改再应用、分段复制合并或放弃该卡；Phase 2+ 若在 `workbench/editor.md` 与 `workbench/inline-ai.md` 正式扩展外部行内草稿 hunk 注入接口后，可升级为原位行内对照）。

### 7.2 `VIEW_RAIL` 搭档三层树借用与外部 Agent（Codex / ACP）双视图舞台边界（修复 P0-5）

1. **零反向依赖借用 `VIEW_RAIL` 呈现完整 Bot 三层树**：
   - 严格守住 `nbook.bots → nbook.agent → nbook.workbench` 单向依赖边界：`nbook.workbench` 不导入 `nb-agent-ui` 的 `AgentChatTree` 也不读取 `nbook.bots` 服务；
   - 顶栏右侧搭档浮屉、Stage 3a 光学书库右栏上半区，以及“常驻搭档侧栏”对照态，统一复用 [`workbench/views.md`](../specs/workbench/views.md) 输出 21 的 **`VIEW_RAIL` 视图段借用协议**：当浮屉/书库展开时，`nbook.workbench` 将宿主槽位的 DOM 节点经 `ViewRail.setPlacement` 借给 `nbook.agent.conversation`，由其内部 `Teleport` 渲染唯一一份完整的 `联系人 → 主/副聊天（含新建/改名/删除） → 派出会话 + persona.md / memory/ / 目录直达` 三层树。
2. **外部 Agent（Codex 及后续 Antigravity / ACP）双视图舞台切换与安全隔离**：
   - 搭档面板底部独立列出「外部 Agent 引擎」入口（不混入内置 Bot 的 `bots://` 目录）；
   - 点击切换至 Codex 时，工作台仅将 `WorkspaceSurfaceSession.activeDialogueViewId` 切换为 `nbook.agent.external-chats`（[`agent/external-sessions.md`](../specs/agent/external-sessions.md)），主对话舞台原地无缝呈现 Codex 会话及其专属模型/思考等级/额度控件，右侧光学 Dock、居中 Sheet、台前双窗与手机悬浮任务条 100% 保持协同；
   - 底层安全隔离契约零妥协：外部 Agent 照旧经 `nbook.mcp-server` 会话凭据鉴权、开线程强制核对 `thread/memoryMode = disabled`（失败即 `memory-not-isolated` 拒发），其对开放工具的写入审批卡统一汇入当前输入框审批位与手机端任务中心「待你拍板」队列（作用域严格锁定单场外部对话）。

### 7.3 长篇巨著（450 章 / 1500 拍，乃至 1000–10000 章）性能预算与三条平台前置铁律（修复 P0-2）

充分吸收近期 `CausalHubPage` 在 450 章 / 1500 拍下因 `visibility: hidden` 留存后台巨量 DOM/SVG 导致平移掉帧的实战教训，立下**三条 Phase 1 必落的平台级前置条件**与帧率门禁：

1. **前置条件一：`nb-layout` / `WorkbenchSurface` 停放离场后切 `display: none`**：
   - 升级 [`useContentLayer.ts`](../../packages/nb-layout/src/vue/useContentLayer.ts) 的内容项停放机制：当任意工具视图或编辑器标签退入后台停放态（进入左缘窗台 `staged-shelf`、Dock `minimized`、手机后台叠卡或切离当前维度）时，在离场过渡动画结束（减弱动效时立即）后，外层容器必须从 `visibility: hidden` **切换为 `display: none`**，彻底将其移出浏览器的样式重算树、布局树与合成树；
   - 停放前统一记录外层滚动偏移并在唤醒恢复 `display` 的同一同步帧还原；所有重型画布（因果网、章节编排、图鉴墙、时间轴）的 `ResizeObserver` 回调强制忽略 `width === 0 || height === 0` 的停放测量帧。
2. **前置条件二：向 `EditorPageContext` 透传响应式 `visible: Readonly<Ref<boolean>>`**：
   - 在 `nbook.editor` 的 [`pages.ts`](../../packages/neuro-book/src/plugins/editor/web/pages.ts) `EditorPageContext` 中新增 `visible: Readonly<Ref<boolean>>`（综合面板是否停放、该标签是否处于 `group.active` 或 `presentedActiveTabs`、以及是否被别的面板最大化盖住实时求值），使四大 `editor.pages` 重型画布与 `workbench.views` 一样在不可见瞬间立即挂起内部布局求解、视口虚拟化重算与帧循环。
3. **前置条件三：微缩卡“离场一次冻结（Snapshot-on-Park）”零响应式订阅**：
   - 左缘 `184px` 窗台微缩卡与手机端 iOS 叠卡画廊，**严禁**缩放挂载真实画布/编辑器 DOM，**也严禁**挂响应式 `computed` 订阅 `EditorDocument` 或剧情 store；
   - 仅在槽位退入后台那一刻生成一份不可变纯 JSON `FrozenMiniatureSnapshot`（渲染 `< 30` 个轻量静态文本/几何节点，单卡耗时 `< 1.5ms`，$O(1)$ 复杂度，后台驻留期间 `0` 次重算）；由于首期已砍除独立自由多浮窗 Engine A，桌面台前天然至多并排 `2` 个活跃视图（完全落在 [`plot/causal-net.md`](../specs/plot/causal-net.md) 输出 31“双标签同开 1000 章页面堆 `≤ 300 MB`”的已验证预算内）。
4. **手势帧率门禁**：
   - 台前双窗分隔拖动、Dock 悬停伸展以及手机端底栏横划、叠卡滚动、Sheet 抽拉全程只写合成层 `transform` 与 `opacity`，450 章 / 1500 拍样本下每步手势主线程开销 **`≤ 4ms`**，长任务 **`≤ 200ms`**，稳定 60fps。

### 7.4 `nb-ui` 双轴表面模型、三层语义令牌与「零 AI 味」审美红线

全端界面严格遵守 [`theme/system.md`](../specs/theme/system.md)、[nb-ui 表面模型](nb-ui-surface-model.md) 与 [`ui-development-spec.md`](../../packages/nb-ui/docs/ui-development-spec.md)，接受 `governance:check` 机检：

1. **单层材质轴铁律（绝不玻璃叠玻璃）**：
   - 仅直接压在窗体暖案台底（`--shell-ground` / `--bg-main`）上的第一层容器（`44px` 顶栏、光学 Dock、左缘幕组窗台、光学书库外框、手机悬浮任务胶囊）可消费材质轴（`.nb-ui-popover-surface` / `.nb-ui-dialog-surface`，守不透明度下限与 `prefers-reduced-transparency` 实心回退）；
   - Sheet 与台前窗口内部稿面一律采用实心宣纸层级轴（手稿 `--page-surface`、工具面板 `--panel-surface`），浮层内部靠间距与内缩 `1px` `--divider` 发丝线成组，**严禁毛玻璃内嵌白卡片墙或二层模糊**。
2. **「纸比桌亮、输入不暗于纸」与零硬编码颜色**：
   - 100% 消费三层语义令牌，零固定 hex/rgba、零 Tailwind 调色板类、零 `dark:` 变体；`nbook`（宣纸白 / 纸墨夜）与 `macos` 四组合下纸面恒亮于案台，对话输入栏不暗于纸面。
3. **「零 AI 味」七条视觉禁令**：
   - 零 macOS 红黄绿交通灯；零左边框装饰色条与零 Tab 彩色顶边；零中文斜体（引文与文学强调一律用楷体）；零“彩头横幅 + 大框 + 底提示条”三段式机械盒子；一块区域至多一枚 Primary 主按钮；动态数字统一 `tabular-nums` 且条件状态不插拔文档流；桌面 `1280×800` / `1440×900` 与手机 `390×844` 全态水平溢出恒为 `0px`。

---

## 八、影响、对 Spec 的预期改动与分阶段落地路线

### 8.1 系统影响评估

- **数据与迁移**：
  - 现行 `workbench.layout`（`version: 1`）、`editor.tabs`、`.nbook/project.json` 与世界日志 **零破坏、零磁盘迁移**；
  - `workbench.scene` 的 `mode` 增量扩展 `"dialogue"`（读到旧记录 `activeSceneId === "nbook.scene.agent"` 内存无损映射至 `mode: "dialogue"`）；新增 `nbook.storage` 本机记录 `workbench.dialogue-onboarding`（`user/local`）、`workbench.dialogue-dock`（`user/local` + `project/local`）、`workbench.surface-session`（`project/local`）与 `workbench.custom-scenes`（`user/local`，配标准 `.scene.json` 文件导入导出）。
- **接口与包边界**：
  - `@notnotype/nb-layout`：升级 `useContentLayer` 停放离场切 `display: none` 能力（若涉及公开类型调整，按包规范同步运行 `bun run api:report`）；
  - `nbook.editor`：`EditorGroup.vue` 支持 `presentedActiveTabs` 呈现激活集，`EditorPageContext` 新增 `visible: Readonly<Ref<boolean>>`；
  - `nbook.workbench`：扩展 `CreativeBlockMetadata`、`SceneDeclaration`（`openContact: {plugin}`、`dialoguePreset`），并在已登记的 `"view"` 命令域下新增 `nbook.view.save-custom-scene`、`nbook.view.manage-custom-scenes`、`nbook.view.import-custom-scene`、`nbook.view.export-custom-scene`；
  - `@notnotype/nb-agent-ui`：扩展活卡片 `SurfacePresencePort` 双向生命态与 `/` 菜单积木分区分组触发协议。
- **安全与回滚**：
  - 自定义场景仅存 `user/local`、不碰 `.nbook/` 受保护路径，强制 `32 KiB` 体积与 `12` 层深度上限、纯字符串标题、图标正则白名单及 `titlebarActions` 纯 UI 切换命令白名单；
  - 回滚至旧版本时，`workbench.scene` 遇到不认识的 `mode: "dialogue"` 自动按存储校验回落默认 `mode: "scene"`，原有布局与作品文件毫发无损。

### 8.2 对 Spec 的预期改动清单

提案已冻结为 `accepted`，后续按规格驱动流程依次更新或新建以下 Spec：

1. **更新 [`docs/specs/ui/workbench-shell.md`](../specs/ui/workbench-shell.md) 与 [`docs/specs/ui/workbench-layout.md`](../specs/ui/workbench-layout.md)**：
   - `workbench-shell.md`：`WorkbenchMode` 升为 `对话 | 场景 | IDE`；锁定 `44px` 分层稳定顶栏（对话维度恒定 `对话 | 场景 ▾ | IDE`，场景维度保留直露场景条 + 右端三格维度开关）；按 `assist === "deep"` / 星空共创分流新书默认维度；将 `nbook.scene.agent` 升格收口进 `对话` 维度并规定历史记录、`?scene=agent` 与 `nbook.agent.open` 的无损重定向；晋升完善输出 51 `openContact: {plugin}`；
   - `workbench-layout.md`（及 `nested-grid.md`）：补齐内容项停放过渡结束后切 `display: none` 与滚动偏移保存恢复规则。
2. **新建 `docs/specs/ui/dialogue-workbench.md`（`capability: ui.dialogue-workbench`，owner: `nbook.workbench`）**：
   - 定义 Stage 1 → Stage 2a（`820px` 精装 Sheet、末端冒泡 `Esc` 静默收起退栈）→ Stage 2b（台前 1–2 窗命名幕组、左缘 `184px` 窗台、单侧 `pinnedSplit`、一键归净/复原）→ Stage 3a（`Mod+Shift+O` / `+ 全部` 双栏光学书库、`VIEW_RAIL` 借用挂载完整 Bot 三层树、外部 Agent 双视图舞台切换）；定义 `CreativeBlockCatalog` 零硬编码聚合、四段光学 Dock 与 L1 结构化确定性推荐规则、以及 Snapshot-on-Park 性能验收门禁。
3. **新建 `docs/specs/ui/mobile-taskbar.md`（`capability: ui.mobile-taskbar`，owner: `nbook.workbench`）**：
   - 定义 `< 640px`（或粗指针 `< 768px`）带 `+24px` 滞回的触控移动编排、桌面 ↔ 移动跨断点映射表、悬浮光学任务条（左右 `≥ 24px` 安全带与横划 MRU 秒切）、三锚点导航变形、iOS 多任务叠卡 + 后台搭档 `needs-you` 原位直达拍板、`52%/94%` Detent Bottom Sheet、Phase 3b `38%/62%` 上下轻分屏（紧凑参考模式）、语音口述胶囊、`visualViewport.height + offsetTop` 软键盘避让与 `safe-area-inset` 验收。
4. **新建 `docs/specs/workbench/custom-scenes.md`（`capability: workbench.custom-scenes`，owner: `nbook.workbench`）**：
   - 定义显式触发的 3 区 Save Sheet、`CustomSceneRecordV1`（`DialogueSceneSlotTarget` 判别联合、`user/local` 存储）、`nbook.view.*-custom-scene` 命令、明文 `.scene.json` 五重安全校验与未知字段容错、以及部分/全部插件缺失时的三级优雅降级。
5. **增量更新 [`docs/specs/workbench/views.md`](../specs/workbench/views.md)、[`docs/specs/workbench/editor.md`](../specs/workbench/editor.md) 与 [`docs/specs/ui/agent-conversation-view.md`](../specs/ui/agent-conversation-view.md)**：
   - `views.md` / `editor.md`：新增可选 `block?: CreativeBlockMetadata`、`EditorPageContext.visible` 透传、`EditorGroup` `presentedActiveTabs` 同组多标签呈现激活，以及活卡经 `documentCoordinator` `begin → affected` 严格租约写入与脏缓冲双栏对照保护；
   - `agent-conversation-view.md`：新增 `SurfacePresencePort` 四态活卡生命徽标与 `/` 菜单创作积木分区契约。

### 8.3 分阶段落地路线（Phase 1 → Phase 2 → Phase 3a / 3b）

| 阶段 | 交付主题与核心切片 | 交付物与可验收里程碑 |
| --- | --- | --- |
| **Phase 1 · 平台停放底座、三维外壳与 R4 台前双窗闭环** | 1. **平台性能与编辑器前置**：`nb-layout` 停放离场切 `display: none`、`EditorPageContext.visible` 透传、`EditorGroup.vue` `presentedActiveTabs` 同组双标签激活、`scene-tabs.ts` 三态指针；<br/>2. **三维外壳与收口**：`WorkbenchMode` 升格 `对话 \| 场景 \| IDE`、`44px` 分层稳定顶栏、按 `deep`/星空共创分流默认维度、原 `nbook.scene.agent` 无损收口重定向；<br/>3. **R4 渐进主干**：Stage 1 极简书案（含顶栏搭档状态微点与 `···` 复位安全网）→ Stage 2a `820px` 居中精装 Sheet（`Esc` 零阻力收起）→ Stage 2b 台前双窗幕组（左缘 `184px` 窗台 + Snapshot-on-Park 静态微缩卡 + 一键归净/复原）；<br/>4. 活卡片双向生命态与 `documentCoordinator` `begin → affected` 防撕裂守卫。 | 450 章 / 1500 拍真实样本下后台停放零布局重算开销；同组打开「第 12 章 + 因果网」并排对照零空白、零撤销栈分裂；跨三维度切换零纵向跳动、零丢字。 |
| **Phase 2 · 零硬编码光学书库、四段 L1 语境 Dock 与无代码全局自定义场景** | 1. `CreativeBlockCatalog` 零硬编码聚合 20+ 内置与第三方积木 + Stage 3a 双栏光学书库（`+ 全部` / `Mod+Shift+O`，经 `VIEW_RAIL` 借用挂载完整 Bot 三层树，支持一键切换 Codex 外部对话舞台）；<br/>2. 四段式多方位（右/左/底/自动隐藏）光学 Dock：落地零 LLM 零误报的 L1 结构化确定性「此刻相关」推荐与多实体（积木/章节/设定条目/Bot/场景）常驻钉选 + 单侧 `pinnedSplit` 贴边对照；<br/>3. 输入栏 `/` 菜单「打开创作工具」融合分区；<br/>4. 显式触发的 3 区 Save Sheet、`workbench.custom-scenes`（`user/local`）持久化、`.scene.json` 五重安全导入导出、只读 UI 命令白名单与插件缺失优雅降级。 | 第三方插件新注册视图零配置自动入库；熟手可把顺手双窗/贴边组合无代码存为全局自定义场景直入场景条，禁用插件优雅回退不崩溃。 |
| **Phase 3a · 手机端悬浮任务条、叠卡直达拍板与语音口述闭环** | 1. `< 640px`（及粗指针 `< 768px`）带 `+24px` 滞回的移动端编排器与桌面 ↔ 移动无损状态映射；<br/>2. 底部悬浮光学任务条（初见无栏、按需生长、左右 `≥ 24px` 安全带与横划 MRU 秒切、三锚点拇指导航变形）；<br/>3. iOS 风格多任务叠卡切换器 + 后台搭档任务中心（含 `needs-you` 待拍板原位一键批准/直达审阅）；<br/>4. `52%/94%` Detent Bottom Sheet、语音口述优先输入胶囊、Spotlight 书库、`visualViewport.height + offsetTop` 软键盘精确避让与 `safe-area-inset` 60fps 验收。 | `390×844` 真机达成单手拇指横划秒切视图、叠卡内一步拍板后台搭档任务、软键盘零漂移遮挡且桌面 `700px` 半屏窗口绝不误触发手机 UI。 |
| **Phase 3b · 手机端 `38%/62%` 上下轻分屏增量强化** | 1. 移动端 `38%/62%` 上下轻分屏容器与 `32px` 触感分屏拖条（含上推恢复全屏与后台任务迷你脉搏胶囊）；<br/>2. 重型页面（因果网、设定条目）扁屏紧凑参考模式（隐藏外层 `HubBar` 与多行工具栏）及软键盘弹出时上屏自动折为 `36px` 单行可点摘要条。 | 手机竖屏边看因果线紧凑节点流、边在下方专注对话或细改正文，键盘弹起仍有充裕编辑视野。 |

---

## 九、待定项

无（原四项架构取舍已于 2026-12-27 全部拍板定案，结论已合入上述各章节正文并记入下方决策记录）。

---

## 十、决策记录

- **2026-12-26 · 开发者设计验收定稿（前置视觉与交互基线冻结）**：
  1. **桌面端基线**：锁定 `dialogue-mode-r4/desktop` 极简渐进路线——单层顶栏、首屏收敛至 3 个视觉焦点、左缘窗台未开多窗 100% 隐藏、默认微型光学 Dock，按 Stage 1 → Stage 2（居中精装 Sheet、`Esc` 即收、按需双窗）→ Stage 3（20+ 项光学书库、完整 Bot 三层树、无代码存场景）渐进披露。
  2. **手机端基线**：锁定以 `mobile-taskbar-r1/seat-1` 为底座（初见无栏、按需生长的底部悬浮光学任务条、左右划秒切、iOS 风格多任务叠卡切换器、20+ 项书库与 Bot 三层树），并融合吸收 `mobile-taskbar-r1/seat-2` 的后台搭档任务待拍板原位直达操作与 `38%/62%` 上下轻分屏。
- **2026-12-27 · 开发者架构终审拍板（全吸 6 项 P0 补齐 + 4 砍 2 简 + 4 项架构取舍裁决，提案正式 `accepted` 冻结）**：
  1. **全量合入跨模型深审 7 处 P0 工程契约补齐**：① `EditorGroup.vue` 扩展 `presentedActiveTabs` 支持同组双标签并排投影，从 `SurfaceTarget` 剔除寄生型的 `margin-sheet`，`scene-tabs.ts` 升为三态独立指针；② 顶栏高度统一对齐 `44px`（`SHELL_TITLEBAR_HEIGHT`），撤除冲突快捷键 `Mod+K`，`/` 积木速唤并入 Agent 斜杠菜单分区，自定义场景命令归入 `nbook.view.*` 域，修正表 3.1 真实贡献点映射；③ 经 `VIEW_RAIL` 借用协议零反向依赖挂载 `AgentChatTree`，明确内置对话与外部 Agent（Codex）双视图舞台切换；④ 移动端激活断点收紧为 `< 640px` 或粗指针 `< 768px`（带 `+24px` 滞回），补齐 `WorkspaceSurfaceSession.mobile`、跨断点映射、`visualViewport.offsetTop` 与边缘 `24px` 安全带；⑤ `DialogueSceneSlotTarget` 改为带 `kind` 的判别联合，删除 `openContact.preferredContactId`，增加 `titlebarActions` 纯 UI 切换命令白名单与未知字段容错；⑥ `documentCoordinator` 严格遵循 `begin() → affected()` 持租约核查时序，脏写拦截走双栏对照浮层，不虚构未实现的外部行内 Diff 注入 API；⑦ 增列 `nb-layout` 停放切 `display: none`、`EditorPageContext.visible` 透传与微缩卡 Snapshot-on-Park 零订阅三条 Phase 1 平台前置条件。
  2. **执行首期「4 砍 2 简」**：① 砍掉首期对话内独立 Engine A 自由多浮窗、14% 磁吸、Exposé 与双引擎迁移器，专注打磨居中 Sheet + 台前双窗（保留数据结构演进位）；② 砍掉 Dock L2/L3 文本扫描，仅留零误报的 L1 结构化确定性信号；③ 砍掉一期 `.nbook/scenes/` 作品覆盖层与 `nbscene1:` 压缩口令；④ 砍掉 `Mod+K` 抢占与 Stage 3b 的 90 秒启发式自动弹窗；⑤ 手机端 `38%/62%` 上下轻分屏移至 Phase 3b；⑥ 桌面 `pinnedSplit` 收缩为单侧至多 1 栏固定对照。
  3. **四项关键架构取舍最终裁决**：
     - **默认启动维度**：仅首次引导选 `assist === "deep"`（深度共创）及书架「✦ 星空共创」新建作品默认进入 `对话` 维度；首次引导缺省值 `light` 与 `manual` 保持默认进入 `场景 · 写作景`；已有记录作品按 `workbench.scene` 恢复。
     - **分层稳定 `44px` 顶栏**：`对话` 维度顶栏中段恒定只画正交三维度 `对话 | 场景 ▾ | IDE`（不混插具体场景名）；`场景` 维度完整保留现行 `WorkbenchSceneBar` 直露五景条（及 `pinToTitlebar` 自定义场景，保持 1 步点击切换），右端维度切换器升为三格 `对话 | 场景 | IDE`。
     - **旧 `nbook.scene.agent` 升格收口**：从场景条移除 `nbook.scene.agent`，原地升格为顶层 `对话` 维度；对历史存储记录、`?scene=agent` 启动参数与 `nbook.agent.open` 命令做无损自动重定向，重构 `ViewContext.stage` 至 `mode === "dialogue"` 并支持一键展开搭档侧栏加贴边手稿复现原三岛布局。
     - **自定义场景存储归属**：默认且首期仅存于用户全局层（`nbook.storage` `user/local` 记录 `workbench.custom-scenes`）跨书共享，配标准明文 `.scene.json` 安全导入导出，延后作品级 `.nbook/scenes/`。
- **2026-12-28 · Bot 面板融合清单第 5 条同步修订**：当前 Bot 的头像与名字写在白纸面板头的第一行（没有底色与横线），工作台顶栏右端不再写当前搭档名，只留单枚状态点，别的 Bot 等你处理时亮（依据 [`fusion.md`](../../.agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t07-fidelity-bot-chat-delegates/fusion.md)“开发者定下的五条”第 5 条）。
