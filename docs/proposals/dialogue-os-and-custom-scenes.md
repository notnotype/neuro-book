---
schema: nbook.proposal/v1
status: reviewing
created: 2026-12-26
decided: null
supersedes: []
superseded-by: null
specs:
  - docs/specs/ui/workbench-shell.md
  - docs/specs/ui/workbench-layout.md
  - docs/specs/workbench/views.md
  - docs/specs/workbench/editor.md
  - docs/specs/bots/delegates.md
  - docs/specs/agent/external-sessions.md
  - docs/specs/ui/agent-conversation-view.md
adrs: []
---

# 对话原生工作台（Dialogue OS）与无代码自定义场景（桌面端 + 手机端）

本提案将已通过多轮原型走查验收的「第三维度『对话原生工作台（Dialogue OS）』、桌面双窗口排布引擎、手机端悬浮光学任务栏与无代码自定义场景」设计基线，转化为与现行 `packages/neuro-book`、`@notnotype/nb-layout`、`@notnotype/nb-workbench-layout`、`@notnotype/nb-ui` 及 `@notnotype/nb-agent-ui` 100% 对齐的产品与工程架构契约。

---

## 一、产品定位与三维度工作台统一模型（`对话 | 场景 | IDE`）

### 1.1 问题与诊断

现行工作台已通过 [`ui/workbench-shell.md`](../specs/ui/workbench-shell.md) 输出 46–49 与 [`ui/workbench-layout.md`](../specs/ui/workbench-layout.md) 建立起「单棵布局树（`LayoutDoc`）+ 双维外壳（`场景 | IDE`）」底座，但在面向「AI 原生长篇共创」与「全设备流畅多任务」时暴露出四处结构性缺口：

1. **对话未成为独立主维度，主从关系倒置**：
   - 在现行 `WorkbenchMode = "scene" | "ide"` 中，写作景与设定景将搭子置于右下角辅助胶囊（`workbench.companions`），而 `nbook.scene.agent`（`order: 30`）只是场景条末尾的第 5 枚场景，采用固定的「联系人 | 聊天 | 单一对照文档」三岛排布（[`ui/workbench-shell.md`](../specs/ui/workbench-shell.md) 输出 48）。
   - 当作者以与常驻 Bot（如主伴写、设定考据官）推敲剧情为主线，需要在对话途中随时召出某章手稿速改 10 秒、拉出因果网与人物知情表并排核对、或追踪后台子代理委托任务时，现行三岛结构既无法承载居中精装速览（`Esc` 即收），也无法在保持对话为主舞台的前提下灵活编组 2–3 块创作积木。
2. **早期桌面多窗原型（R3）存在首屏认知过载**：
   - R3-A（自由多浮窗）与 R3-B（台前幕组）验证了桌面级创作 OS 的空间掌控力，但若在第 1 分钟把双层顶栏、顶栏多窗控制群、右缘 9–10 枚长 Dock、左缘 4 张常驻窗台与多张状态卡同屏摊开（超过 25 个控件抢夺注意力），会让新作者无所适从。工作台缺少形式化的**渐进式披露（Progressive Disclosure）状态机**。
3. **移动端窄屏（`< 768px`）缺乏原生多任务导航**：
   - 现行 [`ui/workbench-layout.md`](../specs/ui/workbench-layout.md) 非目标明确指出“窄于 600 时只有这棵树，界面会很挤，放不下按输出 10 降级（临时最大化单面板盖住正文）”。手机端缺少符合单手拇指热区的悬浮任务切换、打开视图与后台 Bot 委托任务的统一调度中心，以及边看因果线边改稿/对话的上下轻分屏。
4. **自定义场景仅有内存预留口，无持久化与无代码捕获链路**：
   - [`scene-store.ts`](../../packages/neuro-book/src/plugins/workbench/web/state/scene-store.ts) 已预留 `registerCustomScene` / `unregisterCustomScene`，但尚未定义用户把顺手的窗口/分栏组合无代码固化为声明式场景、落盘持久化、跨书复用及插件缺失优雅降级的数据契约。

### 1.2 目标与非目标

#### 目标
- **升格三维度统一外壳（`对话 | 场景 | IDE`）**：确立「一即全、全即一」——同一作品、同一份单棵 `LayoutDoc` 与视图/文档保活池，在不同专注粒度下的三种无损投影；在 `对话` 维度中，**Agent / Bot 对话是唯一常驻主角，其余 20+ 创作积木皆是按需召出、用完即退的附属品**。
- **桌面端 R4 三阶段渐进式披露**：首屏收敛至 46px 单层极静顶栏与 3 个视觉焦点（Stage 1）→ 单窗居中精装 Sheet、`Esc` 即收与按需双窗自成长（Stage 2）→ 20+ 项光学书库、完整 Bot 三层树与温柔浮现的无代码存场景（Stage 3）。
- **零硬编码积木目录与四段式「语境智能 + 用户自治」光学 Dock**：直接聚合现行 `workbench.views`、`editor.pages` 与插件扩展元数据；构建零额外 LLM 调用的确定性「此刻相关」推荐区 + 多实体常驻钉选区 + 活跃/最小化窗口区 + 全量书库。
- **共享底座上的桌面双窗口引擎（Engine A 自由多浮窗 + Engine B 台前幕组）**：定义统一的 `WorkspaceSurfaceSession` 状态模型，严格界定与 `nb-layout`、`nb-workbench-layout`、`FloatingShell` 及 `FloatingWindow` 的职责边界，支持两套引擎一键无损互切。
- **手机端统一任务栏与多任务导航（方案 1 底座 + 吸收方案 2）**：复用同一份 `WorkspaceSurfaceSession` 与后台任务状态源，落地底部悬浮光学任务条（左右划秒切）、iOS 风格多任务叠卡切换器（融合后台搭档待拍板直达操作）、Detent Bottom Sheet、38%/62% 上下轻分屏与语音口述优先体验。
- **无代码「搭积木存为自定义场景」闭环**：一键将当前窗口/幕组/贴边分栏拓扑捕获为声明式 `workbench.scenes` 用户记录，直入顶栏场景条，支持安全导入导出与插件缺失优雅降级。

#### 非目标
- **不造第二套视图组件树或第二套文档缓冲**：严禁为 `对话` 维度另起独立于 `WorkbenchSurface` 内容层与 `nbook.editor` 文档模型的平行挂载树。
- **不破坏现行 IDE 模式与内置场景合同**：`IDE` 模式的活动栏、视图容器（View Container）、侧轨、分节折叠与实时布局拖放（[`ui/workbench-layout.md`](../specs/ui/workbench-layout.md)），以及 `写作 / 设定 / 因果 / 编排 / 扮演` 场景既有行为保持 100% 兼容。
- **不在语境推荐引擎中发起任何后台 LLM 请求**：Dock「此刻相关」严禁静默消耗用户 Token 或制造网络延迟。
- **不在自定义场景中引入可执行脚本或自由像素绝对定位模板**：自定义场景保持纯声明式 JSON 数据合同。
- **不支持操作系统级跨浏览器原生多窗口撕裂**：所有浮窗与幕组均为单浏览器窗口内的工作台表面（与 [`ui/workbench-layout.md`](../specs/ui/workbench-layout.md) 非目标一致）。

### 1.3 当前行为与源码证据

本提案所有架构衔接均建立在已核实的仓内真实源码与 Spec 之上：

1. **双维模式与场景投影**：
   - [`scenes.ts`](../../packages/neuro-book/src/plugins/workbench/shared/scenes.ts) 定义 `WorkbenchMode = "scene" | "ide"` 与 `WORKBENCH_SCENES_POINT = "workbench.scenes"`；内置插件已贡献 `nbook.scene.writing`（10）、`nbook.scene.canon`（20）、`nbook.scene.causal`（25）、`nbook.scene.arrange`（28）、`nbook.scene.agent`（30）与 `nbook.scene.roleplay`（40）。
   - [`scene-projection.ts`](../../packages/neuro-book/src/plugins/workbench/web/state/scene-projection.ts) 的 `projectSceneLayout()` 通过纯函数从权威 `LayoutDoc` 派生呈现树与 `removedPanels`，绝不篡改底层 `workbench.layout` 存储记录。
   - [`scene-store.ts`](../../packages/neuro-book/src/plugins/workbench/web/state/scene-store.ts) 持久化 `workbench.scene`（`mode` + `activeSceneId`）与 `workbench.companion`，并已预留 `registerCustomScene(id, declaration)` 与 `unregisterCustomScene(id)`。
2. **单实例保活与按矩形摆放**：
   - [`WorkbenchSurface.vue`](../../packages/neuro-book/src/plugins/workbench/web/components/WorkbenchSurface.vue) 与 `@notnotype/nb-layout` 的 `NestedGrid` / `useContentLayer` 保证了**所有面板外框、分隔线、内容项是同一父元素的平级子元素**：无论视图停靠在侧栏容器、浮动在 `LayoutDoc.floats`、还是被场景投影放入 `removedPanels` 停放（`useLeafParking`），DOM 父节点永不改变，组件实例不卸载，输入、光标、撤销栈与滚动位置完整保留（[`ui/workbench-layout.md`](../specs/ui/workbench-layout.md) 输出 14、16、39）。
   - [`WorkbenchShell.vue`](../../packages/neuro-book/src/plugins/workbench/web/components/WorkbenchShell.vue) 的 `useViewInstances` 确保每个 `viewId` 全局只有一个受管代际实例，且通过 `ViewContext.visible`、`location`、`stage` 响应式通知视图。
3. **浮层零件职责分工**：
   - [`FloatingShell.md`](../../packages/nb-ui/src/components/feedback/FloatingShell.md) 是 L2 三态（`float | dock | collapsed`）无偏见轻浮层壳，现用于 `workbench.companions` 写作搭子与角落胶囊。
   - [`FloatingWindow.md`](../../packages/nb-ui/src/components/feedback/FloatingWindow.md) 是基于 `DialogSurface` 的受控非模态表单/对象编辑窗口（带 8900 起 10 车道最近聚焦叠放、`dirty` 关闭询问、四边四角 `resizable`）。
   - `LayoutDoc.floats` + `FloatWindowHandles.vue` 是 `@notnotype/nb-layout` 承载工作台工具视图与编辑组应用内浮动的原生机制（最多 16 扇窗，支持 `floatRects` 记忆与拖回 14% 窄带停靠）。
4. **单文档编辑协调与 Agent / Bot 底座**：
   - [`workbench/editor.md`](../specs/workbench/editor.md) 已定义共享 `EditorDocument`（多编辑组同开一章共用正文缓冲、独立撤销栈、并发未裁决输入状态条）及跨插件租约服务 `documentCoordinatorKey`。
   - [`bots/delegates.md`](../specs/bots/delegates.md) 已实现 `AgentChatTree`（联系人 → 主/副聊天 → 派出的子代理活 + `persona.md` / `memory/`）与 `AgentDelegates`（委托单与确认卡）；[`agent/external-sessions.md`](../specs/agent/external-sessions.md) 已实现独立视图 `nbook.agent.external-chats` 承载本机 Codex 对话与 MCP 审批卡。

### 1.4 三维度工作台统一模型与跨维无损切换契约

我们将工作台顶层模式 `WorkbenchMode` 从二维扩展为正交的三个维度：

```ts
export type WorkbenchMode = "dialogue" | "scene" | "ide";
```

```mermaid
flowchart TD
    subgraph Kernel["单窗口共享运行时底座（唯一实例池 · 零重复挂载）"]
        LD["权威 LayoutDoc (workbench.layout) + ViewContainer 归属"]
        VI["useViewInstances 单视图实例池 (workbench.views)"]
        ED["EditorArea + DocumentCoordinator 单文档缓冲池 (editor.tabs / editor.pages)"]
        BT["Bot 会话树与外部 Agent 会话池 (nbook.bots / nbook.agent)"]
        SS["WorkspaceSurfaceSession (对话工作台附属窗口/幕组会话态)"]
    end

    D["维度一：对话 (Dialogue OS)<br/>宽幅宣纸对话唯一主舞台 + 按需 Sheet / 台前幕组 / 自由浮窗 + 四段光学 Dock / 手机悬浮任务条"]
    S["维度二：场景 (Focused Scenes)<br/>面向特定工序的沉浸投影（写作 / 设定 / 因果 / 编排 / 扮演 / 用户自定义场景）"]
    I["维度三：IDE (Full Workbench)<br/>全量多栏树（活动栏 + 视图容器分节 + 多编辑组网格 + 右栏侧轨 + 状态栏）"]

    Kernel --> D
    Kernel --> S
    Kernel --> I
    D <-->|"切换只换投影矩阵，0 卸载"| S
    S <-->|"共享 active 标签与会话"| I
    D <-->|"浮动/分栏意图无损映射"| I
```

#### 三维度职责与无损切换四条铁律

| 维度 | 核心主角 | 空间秩序 | 适用心流 |
| --- | --- | --- | --- |
| **`对话`（Dialogue OS）** | 居中宽幅宣纸 Agent / Bot 对话案面（桌面 `720px` 阅读版心置于 `80%+` 留白书案；手机全宽单列对话流） | 一切工具视图与手稿默认退居幕后；按需以居中精装 Sheet（`Esc` 即收）、台前命名幕组（1–3 窗）或自由浮窗召出 | 灵感推演、大纲共创、逐段试稿润色、跨章伏笔核查、手机碎片时间口述与审阅委托 |
| **`场景`（Scenes）** | 当前工序的专属主画布（沉浸宋体稿纸、图鉴墙、因果网画布、章节编排板、扮演舞台或自定义场景组合） | 隐藏无关活动栏与状态栏，仅暴露该场景声明的左岛、按需右岛/页边薄纸与右下角伴写胶囊 | 长时间沉浸码字、集中搭世界设定、排千章因果拍或跑单人扮演 |
| **`IDE`（Full IDE）** | 完整 `LayoutDoc` 多栏拆分树 | `活动栏 | 侧栏容器分节 | 多组编辑区 + 底部面板 | 右栏 + 右轨` 全量展开，底部带状态栏 | 重度工程化整理、批量文件迁移、源码/正则调试、多容器自由拖拽拼装 |

1. **严禁重复挂载编辑器或视图实例**：
   - 在 `对话`、`场景`、`IDE` 之间任意切换时，全部 `workbench.views` 实例与 `EditorArea` 标签继续驻留在 `WorkbenchSurface` 的同一内容层（`useContentLayer`）中；`对话` 维度下的主对话画布直接复用 `nbook.agent.conversation`（或用户切至外部搭档时的 `nbook.agent.external-chats`）同一实例，不创建第二份会话宿主。
   - 当某视图在当前维度未展开时，统一走现行 `useLeafParking` 停放协议（`ViewContext.visible = false`、DOM `inert`、保留最后非零布局尺寸），绝不触发卸载与重新 `load()`。
2. **严禁跨维度丢失未保存编辑或打断流式生成**：
   - 编辑器未保存的 `dirty` 正文、ProseMirror/Monaco 撤销历史、选区光标、未裁决并发输入状态，以及正在流式输出的 Bot 回复、写了一半的输入框草稿（`agent.drafts`），在跨维度切换前后 100% 原样保持。
3. **严禁污染现行 View Container 归属与 `confinedTo` 约束**：
   - `对话` 维度召出任意工具视图（如 `nbook.canon.entries`、`nbook.plot.chapter-cheat`）作为 Sheet、幕组槽位或自由浮窗时，仅在 `dialogue` 投影层计算其目标矩形（`DialogueSurfaceProjection`），**绝不改写**底层 `LayoutDoc` 中各分节的 `PanelRecord.container`、区域入口顺序或消息视图的 `confinedTo: "auxiliarybar"` 约束（[`workbench/views.md`](../specs/workbench/views.md) 输出 22）。切回 `IDE` 模式时，用户精心排好的侧栏容器与分节比例分毫不差。
4. **焦点文档与上下文自然跟随**：
   - 在 `对话` 维度中正在精修第 12 章手稿（Sheet 或同台窗口处于焦点态）时，点击顶栏切入 `场景（写作景）` 或 `IDE`，活动编辑组自动停在第 12 章标签（复用 [`scene-tabs.ts`](../../packages/neuro-book/src/plugins/workbench/web/state/scene-tabs.ts) 的 `arrivedBy = "mode"` 跟随语义）；反之从 `写作景` 切入 `对话` 维度时，刚才正在写的章节自动作为 Dock 第一枚「此刻相关」锚点静候手边，不强行弹窗遮挡对话书案。

---

## 二、渐进式披露（Progressive Disclosure）状态机与引导契约

### 2.1 R4 减法哲学：按认知时机分层，而非阉割能力

桌面端 R4 定稿的核心洞见在于：**不把熟手在第 30 天才需要的空间秩序，摊在新用户进入软件的第 1 分钟**。全量 20+ 项积木、双窗口引擎与自定义场景 100% 保留，但严格按用户真实意图分三阶段渐进解锁：

| 界面要素 | 过早暴露态（反面基线） | R4 Stage 1 初见极简基线（第 1 分钟） | Stage 2 / Stage 3 按需生长态 |
| --- | --- | --- | --- |
| **顶栏结构** | 双层顶栏，平铺「总览 / 归净 / 存场景 / 弹出因果网 / 对照手稿」 | **单层 `46px` 极静顶栏**：左作品名｜中 `对话 / 场景 / IDE`｜右当前搭档名 + 低调 `···`；零多窗管理噪音按钮 | 打开 `≥ 2` 扇附属窗时，`···` 旁轻柔浮现「归净 / 总览」微入口；保存专属场景后按偏好入驻顶栏 |
| **主对话画布** | 同屏堆叠试稿卡、右栏状态卡、校对卡与底部快捷胶囊墙 | **居中 `720px` 宽幅宣纸书案**：单轮至多 **1 张主焦点轻活卡** + **1–2 个自然语言下一步按钮**（如「打开第 12 章看看」「顺便核对因果线」） | 活卡片实时映射四态生命徽标（`弹窗速览 / 同台打开中 / 已挂入窗台或 Dock / 已贴边分栏`） |
| **边缘 Dock** | 默认外露 9–10 枚长图标列 | **默认 `3 + 1` 微型光学 Dock**（`此刻推荐 1 枚` + `章节手稿` + `世界设定` + `+ 全部`），悬停出中文名 | 用户在书库点亮星标（★）或钉入实体后，按用户自治清单自然伸展为四段式光学 Dock |
| **左缘幕组窗台** | 常驻 4 张窗台微缩卡抢占左侧视野 | **100% 隐藏、零像素占位** | 仅在 Engine B 下打开第二个附属视图形成挂起上下文时，左缘才轻柔浮出 `184px` 微缩挂起条 |
| **输入区** | 多排外露工具按钮与模式标签 | **干净单行舒展输入栏**：内置 `/` 速唤触发与右侧语音口述钮 | 键入 `/` 就地弹出光学候选菜单（回车直开 Sheet/浮窗，`Shift+Enter` 直接并排同台） |

### 2.2 形式化三阶段状态机定义

工作台在 `dialogue` 维度维护一个确定性的披露状态机，分为**会话瞬态呈现层（`DialogueStageView`）**与**跨会话成长里程碑记录（`DialogueDisclosureMilestone`）**：

```mermaid
stateDiagram-v2
    [*] --> Stage1_CalmCanvas : 进入对话维度（0 附属窗）

    Stage1_CalmCanvas --> Stage2a_FocusedSheet : 点击活卡 / 自然语言按钮 / Dock 积木 / 斜杠命令
    Stage2a_FocusedSheet --> Stage1_CalmCanvas : 按 Esc / 点击「完成」 / 点击背景柔遮罩

    Stage2a_FocusedSheet --> Stage2b_DualStage : 点击页头「并排对照」 / 再开第 2 块积木 / Shift+Enter
    Stage1_CalmCanvas --> Stage2b_DualStage : 拖出活卡贴边 / 激活多窗预设

    Stage2b_DualStage --> Stage2a_FocusedSheet : 关闭其中一窗且仅剩单窗速览
    Stage2b_DualStage --> Stage1_CalmCanvas : 一键「归净」 / Esc 退回（Engine B 整组挂入左缘或全收）

    Stage1_CalmCanvas --> Stage3a_AppLibrary : 点击 Dock「+ 全部」 / 按 Mod+K
    Stage2a_FocusedSheet --> Stage3a_AppLibrary : 按 Mod+K
    Stage2b_DualStage --> Stage3a_AppLibrary : 点击 Dock「+ 全部」 / 按 Mod+K
    Stage3a_AppLibrary --> Stage2a_FocusedSheet : 点选某项积木直达
    Stage3a_AppLibrary --> Stage1_CalmCanvas : Esc / 点外侧收起（未开窗时）

    Stage2b_DualStage --> Stage3b_SaveScenePrompt : 双窗/多窗稳定协作达阈值且该组合未保存过
    Stage3b_SaveScenePrompt --> Stage2b_DualStage : 存入顶栏场景 / 点「暂不」静默退避
```

#### 各阶段精确行为契约

1. **Stage 1 · 初见极简态（`CalmCanvas`）**：
   - **进入条件**：当前无打开的附属视图窗口，且无挂起的多窗幕组。
   - **视觉不变量**：顶栏恒定单层 `46px`（`≤ 48px` 硬门禁）；左缘窗台 `display: none` 零占位；全屏严格保持 **3 个视觉焦点**（居中 `720px` 对话流、底部单行输入栏、右缘 `3+1` 微型光学 Dock）；Dock 首枚「此刻推荐」仅以一枚极克制的青黛微点（`--accent`）提示上下文就绪，无闪烁红点、无弹窗气泡打扰。
2. **Stage 2a · 单窗专注改稿态（`FocusedSheet`）**：
   - **触发动作**：点击 Bot 回复中的主焦点活卡、「打开第 12 章看看」自然语言动作按钮、Dock 单击某积木、或 `/` 菜单回车。
   - **视觉与键盘契约**：背景对话书案轻微景深退后（不卸载、流式回复照常推进），居中浮起 `820px` 宽（手稿采用 `34em` 版心宋体，与 [`workbench/editor.md`](../specs/workbench/editor.md) 输出 32 沉浸稿纸完全同源）的精装宣纸 Sheet；页头仅留 **`并排对照`** 与 **`完成 (Esc)`** 两枚克制动作；正文内嵌柔和青瓷/玫瑰 Diff 审阅块时，整张 Sheet 严格遵守“一块区域至多一个 primary 主按钮”（如 `采纳润色`）。用户改完按 `Esc` 零阻力秒回 Stage 1，焦点归还触发前位置或输入框。
3. **Stage 2b · 按需双窗与窗口引擎自成长态（`DualStage`）**：
   - **触发动作**：在 Stage 2a 点击 `并排对照`、在对话中追点「顺便核对因果线」打开第二个视图、或按 `Shift+Enter` 从 `/` 菜单并排唤出。
   - **空间展开**：工作台平滑过渡为双窗并排（如左：第 12 章手稿；右：可点击节点联动的因果网）。
   - **左缘挂起条按需现身**：在默认「台前幕组（Engine B）」下，左缘首次轻柔滑出 `184px` 挂起微缩条（承载退居幕后的 `对话 · 主伴写` 等微缩卡，单击即切回主舞台）；若用户切至「自由多浮窗（Engine A）」，左缘微缩条自动收起，两扇窗原地转为可自由拖拽、点击提层的立体宣纸浮窗。
   - **首次双窗非打扰微引导**：仅在用户**历史首次**进入 Stage 2b 时，于视口底部中央浮现一条单行可关闭轻提示（提供 `台前幕组` 与 `自由多浮窗` 即时体验切换芯片），不阻断操作、不弹模态框；用户关闭或体验切换一次后永久标记 `dualEngineTipSeen = true`，不再重复弹出。
4. **Stage 3a · 全量光学书库与工作台自治态（`AppLibrary`）**：
   - **触发动作**：点击 Dock 末端 `+ 全部` 或快捷键 `Mod+K`（与 [`workbench/quick-open.md`](../specs/workbench/quick-open.md) 协同：在 `dialogue` 维度下 `Mod+K` 打开带顶置 Spotlight 搜索框的统一光学书库，输入 `>` 前缀无缝切入全量命令面板，肌肉记忆零冲突）。
   - **双栏无框玻璃架构**：单层毛玻璃面板（`.nb-ui-dialog-surface`），内部无嵌套白卡片墙，左右仅以单条内缩 `1px` `--divider` 发丝线分隔：
     - **左栏（4 组 × 5+ 项全量积木）**：展示全部 20+ 创作积木；每项支持「单击直达（已开双窗时可选拉入同台）」与「星标（★）实时钉入/移出 Dock 常驻区」，星标切换瞬间外侧 Dock 同步高亮增减反馈。
     - **右栏上半区（完整 Bot 三层树）**：内嵌复用 `nb-agent-ui` 的 `AgentChatTree` 数据源，完整展开 `第 1 层：搭档（含外部引擎搭档） → 第 2 层：主聊天 + 副聊天（支持 + 新聊天） → 第 3 层：派出会话（带等你/在做/做完微点）` 及底部 `记忆 · 人设 · 文件` 三枚直达入口（同一浮屉亦可通过点击顶栏右侧当前搭档名轻巧滑出）。
     - **右栏下半区（工作台自治）**：两行紧凑 `SegmentedControl`——「Dock 方位：`左 | 底 | 右 | 自动隐藏`」与「多窗方式：`台前幕组 | 自由浮窗`」。
5. **Stage 3b · 温柔浮现的「存为我的场景」（`SaveScenePrompt`）**：
   - **触发谓词（严禁刚开窗就弹窗骚扰）**：当前处于 Stage 2b 多窗组合态、该视图组合签名（如 `sorted([editor:manuscript, page:nbook.plot.causal-net])`）尚不存在于内置或用户自定义场景中、且用户在该组合下完成了至少 **1 次实质交互**（编辑保存、节点联动点击或连续停留协作满 `90s`）。
   - **退避契约**：右下角（避开角落通知栈）轻声浮现单行胶囊提示「这套搭配很顺手，存成你的专属场景？」（含 `存入场景…` 与 `×` 忽略）；若用户忽略，同一组合签名在当前作品会话内不再提示，跨会话累计忽略 2 次后全局静默（用户仍可随时从顶栏 `···` › `存为自定义场景…` 主动唤出）。
   - **Apple Save Sheet 极简 3 区确认卡**：无右上角 `×`，底部以规范动词 `取消` / `存入场景` 命名出口（遵守 [`ui-development-spec.md`](../../packages/nb-ui/docs/ui-development-spec.md) 第 4.8 节）：
     1. **名称与图标**：根据当前组合自动预填可读名（如 `精修对照`、`设定核查`）与推荐图标，支持一键改名选图标；
     2. **人类可读组合清单**：以自然白话列出「同台视图、多窗方式、默认协作搭档」，零 JSON、零布局树术语；
     3. **单开关**：「加入顶栏快捷切换」（默认开启）。确认后立即固化进顶栏场景入口。

### 2.3 渐进披露持久化记录

经 `nbook.storage` 在 `user/local` 分区登记轻量记录 `workbench.dialogue-onboarding`（`version: 1`，上限 `16 KiB`）：

```ts
interface DialogueOnboardingRecord {
    version: 1;
    /** 是否已看过或交互过 Stage 2b 双窗引擎体验轻提示 */
    dualEngineTipSeen: boolean;
    /** 已忽略过「存为场景」轻提示的视图组合签名 -> 忽略次数 */
    dismissedSceneCombos: Record<string, number>;
    /** 用户是否已主动演进到自定义 Dock（一旦改过星标钉选，不再退回固定 2 枚初始预设） */
    dockCustomized: boolean;
}
```

---

## 三、统一积木注册表与多方位「语境智能 + 用户自治」Dock 架构

### 3.1 零硬编码积木注册表（`CreativeBlockCatalog`）

工作台**不维护任何写死的 20 项工具数组**，而是由 `nbook.workbench` 在浏览器端通过纯函数响应式聚合已接受的插件贡献声明（`workbench.views`、`editor.pages`、`workbench.margin-sheets` 及显式标注了积木入口的 `commands`），生成统一的 `CreativeBlockDescriptor` 目录：

```ts
export type CreativeBlockCategory = "manuscript" | "plot" | "canon" | "tools";

export interface CreativeBlockMetadata {
    /** 归属的四组秩序；未声明时内置插件按宿主领域默认映射，第三方插件默认归入 "tools" */
    readonly category?: CreativeBlockCategory;
    /** 书库内的组内排序权重；第三方未填默认 1000 */
    readonly libraryOrder?: number;
    /** 简短一句用途说明（Text 文字值，供书库悬停与 `/` 菜单副标题使用） */
    readonly subtitle?: Text;
    /** 语境智能匹配标签（纯静态声明词表，如 ["foreshadow", "timeline", "chapter"]，零代码执行） */
    readonly contextSignals?: ReadonlyArray<string>;
    /** 是否在书库中隐藏（如纯内部调试页或必须带动态内部句柄才能打开的回执子页） */
    readonly hiddenFromLibrary?: boolean;
}
```

- **对现有贡献点的纯增量兼容**：在 [`ViewDeclaration`](../../packages/neuro-book/src/plugins/workbench/shared/views.ts) 与 `EditorPageDeclaration` 上新增可选字段 `block?: CreativeBlockMetadata`（遵循 [`workbench/views.md`](../specs/workbench/views.md)“声明字段只增不改；新增可选字段不影响旧插件”的兼容承诺）。
- **现行 20+ 创作积木的真实代码映射矩阵（4 组 × 5 核心席位 + 动态扩展）**：

| 分组秩序 | 席位名称 | 复用现行贡献点与真实 ID | 归属插件 |
| --- | --- | --- | --- |
| **一、手稿与编排**（`manuscript`） | 1. 章节手稿 | `nbook.editor.markdown`（命令 `nbook.editor.open` 打开当前/最近章） | `nbook.editor` |
| | 2. 大纲与章节目录 | `workbench.views` → `nbook.canon.chapters` | `nbook.canon` |
| | 3. 章节编排板 | `editor.pages` → `nbook.plot.arrange` | `nbook.plot` |
| | 4. 版本历史与对比 | `workbench.overlays` / 命令 → `nbook.history.open-versions` | `nbook.history` |
| | 5. 作者阅读预览 / 文件树 | 命令 `nbook.editor.open-preview`（`nb-reader`）与 `workbench.views` → `nbook.explorer` | `nbook.editor` / `nbook.explorer` |
| **二、剧情与因果**（`plot`） | 6. 因果网画布 | `editor.pages` → `nbook.plot.causal-net` | `nbook.plot` |
| | 7. 本章剧情与页边硫酸纸 | `workbench.views` → `nbook.plot.chapter-cheat` + `nbook.plot.chapter-vellum` | `nbook.plot` |
| | 8. 伏笔追踪账本 | `editor.pages` → `nbook.plot.ledger` | `nbook.plot` |
| | 9. 人物知情与秘密矩阵 | `editor.pages` → `nbook.plot.secrets` | `nbook.plot` |
| | 10. 故事时间线与世界线 | `editor.pages` → `nbook.plot.timeline`（含角色目标表 `nbook.plot.goals`） | `nbook.plot` |
| **三、设定与世界**（`canon`） | 11. 世界设定条目树 | `workbench.views` → `nbook.canon.entries`（及 `nbook.canon.entry`） | `nbook.canon` |
| | 12. 人物与关系图鉴墙 | `editor.pages` → `nbook.canon.gallery` | `nbook.canon` |
| | 13. 规则约束与创作便签 | `editor.pages` → `nbook.plot.decisions` + `nbook.writing` 便签与文风面板 | `nbook.plot` / `nbook.writing` |
| | 14. 世界改动与修订记录 | `workbench.views` → `nbook.canon.revisions` | `nbook.canon` |
| | 15. 一致性校对与待处理 | `workbench.views` → `nbook.canon.pending`（带实时 `badge` 待处理计数） | `nbook.canon` |
| **四、外部、演练与工具**（`tools`） | 16. 参考资料书架 | `workbench.views` → `nbook.explorer.reference` | `nbook.explorer` |
| | 17. 扮演舞台与角色卡导入 | `editor.pages` → `nbook.roleplay.stage`、`nbook.roleplay.library`、`nbook.roleplay.radar` | `nbook.roleplay` |
| | 18. 字数与写作统计 | `editor.pages` → `nbook.stats.dashboard` | `nbook.stats` |
| | 19. 后台任务、通知与指令 | `workbench.views` → `nbook.tasks.list`、`nbook.workbench.notifications`、`quick-open` | `nbook.tasks` / `nbook.workbench` |
| | 20. 外部 Agent 与插件扩展 | `workbench.views` → `nbook.agent.external-chats` + 设置页 `nbook.plugins.installed` | `nbook.agent` / `nbook.plugins` |

- **第三方与新插件零配置自动入库**：
  - 任何新安装并启用的插件——无论是官方新模块（如独立张力雷达 `nbook.radar`、多格式出版导出 `nbook.export`）还是社区第三方插件按命名空间规范（[`workbench/views.md`](../specs/workbench/views.md) 输入校验：第三方以 `<publisher>.<plugin>.` 为前缀，如 `acme.radar.tension`、`studio.export.epub`）注册的 `workbench.views` 或 `editor.pages`——只要未标记 `hiddenFromLibrary: true`，工作台目录接收者在收到声明的同一同步帧即将其自动编入对应分类（缺省归入第 4 组 `tools`，排在内置积木之后 `order >= 1000`），同时自动接入 `/` 斜杠速唤菜单、App Library Spotlight 搜索与星标钉选能力；插件停用或卸载时自动按 [`workbench/views.md`](../specs/workbench/views.md) 输出 6–7 收回或降级为可移除占位。

### 3.2 多方位光学 Dock 四段架构与确定性「此刻相关」推荐引擎

光学 Dock 采用开放式短发丝线（`--divider` 内缩 `10px`）区隔的**四段有机结构**，且在 Stage 1 默认折叠为极克制的 `3 + 1` 微型态：

```text
┌──────────────────── 光学 Dock（右缘竖排[默认] / 左缘竖排 / 底缘横排 / 边缘自动隐藏） ────────────────────┐
│ [段一 · 此刻相关]  随当前对话上下文确定性浮现 1–3 枚工具或作品实体（Stage 1 默认仅露最高置信度 1 枚）      │
│ ─────────────── 1px 短发丝分隔线 ─────────────────────────────────────────────────────────────────────── │
│ [段二 · 常驻钉选]  用户自主钉选的积木 / 具体章节 / 角色设定卡 / 常驻 Bot / 自定义场景（默认：手稿、设定） │
│ ─────────────── 1px 短发丝分隔线（无活跃/最小化窗时自动隐去本段与分隔线） ──────────────────────────────── │
│ [段三 · 活跃窗区]  当前打开中（青黛实点）与已最小化（琥珀微环折角标）、但不在常驻区的动态窗口            │
│ ─────────────── 1px 短发丝分隔线 ─────────────────────────────────────────────────────────────────────── │
│ [段四 · 全量书库]  「+ 全部」（呼出 20+ 项光学书库 + Bot 三层树 + Dock 方位/引擎自治面板）               │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

#### 「此刻相关」语境智能推荐引擎：确定性规则与零额外模型调用红线

为兼顾“对话聊到哪、最趁手的工具就静候在手边”的灵动体验与绝对的隐私、零成本与可预测性，推荐引擎遵守以下**四条硬约束**：

1. **零额外 LLM 调用、零网络请求**：100% 运行于浏览器端内存纯函数，绝不向任何本地或云端大模型发送额外推理请求，绝不产生任何隐藏 Token 账单或遥测上报。
2. **四级确定性信号优先级打分（单次求值预算 `< 2ms`）**：
   - **信号 L1（权重 100 · 本轮结构化工具调用与活卡引用）**：读取当前对话最近 2 轮 `AgentConversationContext.messages` 中的 `toolCalls` 与活卡锚点——例如 Bot 刚调用了伏笔查询/修订工具或生成了第 12 章 `manuscript-diff` 活卡，立即置顶推荐 `第 12 章手稿`、`nbook.plot.ledger`（伏笔账本）或 `nbook.plot.causal-net`（因果网）。
   - **信号 L2（权重 80 · 作品实体精确命中）**：将最近 1 条用户消息与最近 1 条助手消息文本，与内存已缓存的当前作品轻量实体字典（`nbook.canon` 条目名称/别名 Trie 树 + 章节号正则 `第\s*\d+\s*章`）做纯本地 Aho-Corasick / 前缀扫描——例如对话提到「星瑾」与「第 3 章存折」，直接推荐实体快捷项 `角色卡：星瑾` 与 `第 3 章手稿`。
   - **信号 L3（权重 60 · 静态领域关键词与插件 `contextSignals` 词表匹配）**：匹配积木声明的 `contextSignals`（如命中“时间线/几岁/哪一年”映射 `nbook.plot.timeline`；命中“谁知道/瞒着/信息差”映射 `nbook.plot.secrets`；命中“字数/进度”映射 `nbook.stats.dashboard`）。
   - **信号 L4（权重 40 · 待处理诊断冒出）**：当 `nbook.canon/pendingCount > 0` 或刚完成一章写后检查时，温和浮现 `nbook.canon.pending`（一致性校对）。
3. **去重与防抖动（Anti-Jitter）**：
   - 已经在「段二 · 常驻钉选区」或「段三 · 活跃窗口区」存在的目标自动从「段一」去重，避免同一图标在 Dock 出现两次；
   - 流式输出期间（`run.state === "running"`）仅在**工具调用落地**或**本轮回复完成（`done`）**两个离散时刻刷新推荐槽位，不在每个流式 Token 到达时跳变图标；Stage 1 初见态限制最多露出 `1` 枚最高分推荐，Stage 2/3 最多露出 `3` 枚，且支持右键或悬停一键「钉入常驻区」。

### 3.3 多实体钉选与 Dock 持久化 Schema

常驻钉选区不仅支持钉入 20+ 创作积木，还支持直接钉入**具体作品实体**与**自定义场景**。经 `nbook.storage` 分两层持久化：
- 全局 Dock 偏好与通用积木钉选：`workbench.dialogue-dock`（`scope: "user"`, `locality: "local"`, `version: 1`）；
- 作品级实体钉选补充（具体章节、角色卡、本书专属场景）：`workbench.dialogue-dock-project`（`scope: "project"`, `locality: "local"`, `version: 1`），渲染时合并排在通用积木之后（用户亦可自由混排）。

```ts
export type DockPlacement = "right" | "left" | "bottom";

export type DockPinnedItem =
    | {readonly kind: "block"; readonly id: string}                                      // 积木 id（viewId / pageId / commandId）
    | {readonly kind: "document"; readonly address: string; readonly fallbackTitle: string} // 具体章节或资料，如 project://chapters/ch12.md
    | {readonly kind: "canon-entry"; readonly entryId: string; readonly fallbackTitle: string} // 具体设定条目/角色卡，如星瑾
    | {readonly kind: "bot"; readonly ownerPlugin: string; readonly contactId: string}   // 常驻搭档或外部引擎入口
    | {readonly kind: "scene"; readonly sceneId: string};                                // 内置或用户自定义场景

export interface DialogueDockRecord {
    readonly version: 1;
    /** 停靠方位；桌面默认 "right"，窄屏 < 768px 自动转由手机端悬浮底栏接管 */
    readonly placement: DockPlacement;
    /** 边缘自动隐藏：开启后平时收为贴边 3px 青黛呼吸微光条，指针移入边缘 12px 热区或键盘聚焦时滑出 */
    readonly autoHide: boolean;
    /** 段一「此刻相关」槽位上限：Stage 1 初始为 1，熟手可在 0..3 间调节（0 即关闭智能推荐） */
    readonly maxContextualItems: 0 | 1 | 2 | 3;
    /** 段二用户常驻钉选有序清单（上限 16 项） */
    readonly pinned: ReadonlyArray<DockPinnedItem>;
}
```

---

## 四、共享底座上的桌面双窗口引擎（自由浮窗 Engine A vs 台前幕组 Engine B）

### 4.1 统一任务表面抽象：`WorkspaceSurfaceSession`

自由多浮窗（Engine A）与台前幕组（Engine B）以及手机端多任务切换器，**不是三套各自管理状态的独立产品**，而是建立在同一套 `WorkspaceSurfaceSession` 状态模型之上的不同空间编排器（Policy）：

```ts
export type DialogueWindowEngine = "stage-set" | "free-float";

/** 单个被召出的工作表面目标（全部复用单实例池中的真实内容项，不持有业务数据副本） */
export type SurfaceTarget =
    | {readonly kind: "view"; readonly viewId: string}
    | {readonly kind: "editor-tab"; readonly tabId: string; readonly addressOrPage: string}
    | {readonly kind: "margin-sheet"; readonly sheetId: string};

/** 单个表面在当前会话中的呈现生命周期形态 */
export type SurfacePresentationState =
    | "focused-sheet"   // Stage 2a：居中 820px 精装宣纸弹窗（单窗速览，Esc 即收）
    | "active-stage"    // Engine B：当前处在台前同台展示的幕组成员（1–3 窗并排）
    | "staged-shelf"    // Engine B：挂起在左缘 184px 窗台微缩条中的待命幕组成员
    | "free-floating"   // Engine A：自由拖拽/缩放的立体宣纸浮窗
    | "pinned-split"    // Engine A/B 共用：经边缘光学磁吸拍平、与主对话并排固定分栏的槽位
    | "minimized";      // 已最小化收拢回光学 Dock 段三（或归净暂存）

export interface SurfaceSlot {
    readonly slotId: string;
    readonly target: SurfaceTarget;
    readonly state: SurfacePresentationState;
    /** Engine A 下的自由窗口几何与尺寸预设档；切去 Engine B 期间原样冻结保留，切回即复原 */
    readonly floatRect: {readonly x: number; readonly y: number; readonly width: number; readonly height: number} | null;
    readonly sizePreset: "S" | "M" | "L" | "custom";
    /** 最近一次聚焦单调序号（驱动 Engine A 叠放车道、Esc 命中顺序与手机端左右划切 MRU 序） */
    readonly zOrder: number;
}

/** Engine B 的命名幕组（1–3 个 SurfaceSlot 的逻辑编组，如「精修组 · 第12章 + 因果网」） */
export interface StageSetGroup {
    readonly groupId: string;
    readonly title: string;          // 用户命名或按成员标题自动推导
    readonly slotIds: ReadonlyArray<string>; // 1..3 项
    /** 幕组内并排比例权重（交由 nb-layout Splitter 求解） */
    readonly weights: ReadonlyArray<number>;
}

export interface WorkspaceSurfaceSession {
    readonly version: 1;
    /** 桌面端当前激活的排布引擎；默认 "stage-set"（台前幕组） */
    readonly engine: DialogueWindowEngine;
    /** 当前会话所有已召出表面的权威表（上限 12 个活跃/挂起槽位，防无界膨胀） */
    readonly slots: Readonly<Record<string, SurfaceSlot>>;
    /** Engine B 的幕组清单与当前台前激活幕组（null 表示主戏纯对话剧场在台前） */
    readonly stageGroups: ReadonlyArray<StageSetGroup>;
    readonly activeStageGroupId: string | null;
    /** 贴边固定分栏槽位（左边缘或右边缘磁吸拍平的常驻对照栏，至多左右各 1 栏） */
    readonly pinnedSplits: {readonly leftSlotId: string | null; readonly rightSlotId: string | null; readonly widthRatio: number};
    /** 「一键归净」快照：记录归净前瞬间的各槽位状态，再次点击「复原」无损弹回 */
    readonly cleanDeskSnapshot: Readonly<Record<string, SurfacePresentationState>> | null;
}
```

### 4.2 与 `nb-layout`、`nb-workbench-layout`、`FloatingShell`、`FloatingWindow` 的职责边界

为彻底杜绝“多套浮层组件职责重叠或绕过布局内核硬写 DOM”，严格划定以下工程边界：

| 模块 / 组件 | 在 Dialogue OS 中的精确职责 | 明确禁止事项 |
| --- | --- | --- |
| **`@notnotype/nb-layout`**（`NestedGrid`、`Splitter`、`useContentLayer`、`FloatWindowHandles`） | **唯一空间几何与内容层承载底座**。负责主对话舞台与 `PinnedSplit` 贴边分栏、Engine B 台前 2–3 窗并排比例手势分割，以及 Engine A 应用内浮窗的四边四角缩放手柄与平级 `contents` 矩形定位。 | `nb-layout` 保持零业务感知的纯通用布局包（[ADR 0054](../adr/0054-nb-layout-general-library.md)），不写入任何 Dialogue OS 或幕组业务状态。 |
| **`@notnotype/nb-workbench-layout` & `WorkbenchSurface.vue`** | 持有单棵 `LayoutDoc` 与平级内容层。新增纯函数投影器 `projectDialogueLayout(doc, surfaceSession, viewport)`，将 `SurfaceSlot` 投影为内容层目标矩形（`GridRect` / `GridFloatInput`），保证视图从 Dock → Sheet → 台前双窗 → 自由浮窗 → IDE 分节全程**零父节点迁移、零实例重建**。 | 严禁在 `dialogue` 维度的临时开窗/拖拽中篡改用户在 `IDE` 模式下的侧栏容器分节结构。 |
| **`nb-ui` `FloatingShell`** | 仅继续承担**场景模式（`scene`）下的 `workbench.companions` 写作搭子三态壳**（`float / dock / collapsed`）与右下角 `nb-pet` 精灵扩展锚点。 | 不用于承载 Engine A 的多文档/多工具缩放浮窗（`FloatingShell.md` 明确不提供窗口边缘缩放与多车道叠放）。 |
| **`nb-ui` `FloatingWindow` / `ModalDialog`** | 仅继续承担**设置窗口、对象属性表单（如编辑一拍/编辑视角）、版本对比浮层及 Stage 3b「存为场景」确认卡**等独立对话框，走 `8900+` 对话框层级带。 | 不用于包裹 `workbench.views` 或 `EditorArea` 主稿面，避免把已挂载在 `WorkbenchSurface` 内容层里的编辑器 Teleport 到 `body` 造成二次重挂。 |

### 4.3 核心桌面窗口交互与 Engine A ↔ Engine B 无损互切契约

1. **Engine B · 台前幕组（`stage-set`，默认推荐）**：
   - **心流保护**：台前同台最多并排 `2` 个槽位（视口 `≥ 1680px` 时允许手动拉入第 `3` 个），主舞台周围保持呼吸留白，改完按 `Esc` 或点击背景柔遮罩整组优雅退回左缘窗台，主屏瞬时恢复 `80%+` 宽幅宣纸对话剧场。
   - **左缘命名幕组窗台（`184px`）**：仅当存在挂起幕组（或台前正展开附属幕组、对话主剧场退居挂起位）时显示；支持对幕组重命名（如 `精修组 · 第12章 + 因果网`），悬停拉平微缩卡，单击任意幕组执行丝滑交换，亦可从右缘 Dock 将新积木「拉入当前同台」。
2. **Engine A · 自由多浮窗（`free-float`，大屏重度考据）**：
   - **原创书墨器物标题栏**：每扇浮窗顶部采用单层光学毛玻璃标题条（`--dialog-surface` + `--overlay-blur`），正文区为实心宣纸面（稿面 `--page-surface`、工具面 `--panel-surface`）；右端仅设 4 枚克制器物控件：`S / M / L` 尺寸预设档、`贴边分栏（拍平进 PinnedSplit）`、`收回 Dock（Minimized）`、`关闭（Esc）`。**严禁模仿 macOS 红黄绿交通灯**。
   - **边缘光学磁吸（Edge Optical Snap）**：拖拽浮窗标题栏靠近视口左缘或右缘 `14%` 窄带（与 [`ui/workbench-layout.md`](../specs/ui/workbench-layout.md) 输出 39 回到停靠的 `14%` 窄带阈值一致）并停留 `120ms` 时，边缘浮现半透明青黛落位预览膜（`--drop-area-fill` / `--drop-area-border`，提示「松手贴靠分栏」）；松手即将该槽位转入 `pinned-split`，主对话舞台自动按 `NestedGrid` 轨道让出同宽，实现零遮挡边查边聊；从贴边栏标题再次拖离即恢复原 `floatRect` 自由浮窗。
3. **共享全局空间掌控（Exposé 总览 & 一键归净）**：
   - **案台总览平铺（Exposé）**：打开 `≥ 2` 个槽位时可经顶栏微入口或快捷键唤出，将当前所有 `active-stage / free-floating / staged-shelf / minimized / pinned-split` 窗口按非重叠网格等比摊开在案台上，清晰标注状态徽标，点选即置顶切入，支持单卡一键关闭。
   - **一键「归净 / 复原」**：点击「归净」将全部打开中的附属表面一键写入 `cleanDeskSnapshot` 并转为 `minimized`，瞬时还给作者一张彻底清净的宣纸对话书案；在未新开其它窗口前再次点击同一位置（此时显示为「复原 N 窗」）即可按快照原位弹回。
4. **Engine A ↔ Engine B 一键无损状态迁移表**：

| 槽位在切换前状态 | 从 `台前幕组 (B)` 切往 `自由浮窗 (A)` | 从 `自由浮窗 (A)` 切往 `台前幕组 (B)` |
| --- | --- | --- |
| 台前激活幕组成员（`active-stage`） | 转为 `free-floating`；若该槽位已有历史 `floatRect` 则恢复原坐标，否则按双窗黄金错位矩形自动排布于视口内 | — |
| 左缘挂起幕组成员（`staged-shelf`） | 左缘窗台隐去；槽位转为 `minimized` 安静收入 Dock 段三（不突然满屏炸开 6 扇浮窗遮挡视线） | — |
| 自由浮窗打开中（`free-floating`） | — | 按 `zOrder` 最高的前 `1–2` 扇浮窗自动编为当前台前激活幕组（`active-stage`），原 `floatRect` 冻结保留；其余打开中的浮窗自动编组退入左缘 `staged-shelf` 待命 |
| 居中单窗速览（`focused-sheet`） | 保持 `focused-sheet` 不变（或点自由拖拽即无缝转为 `free-floating`） | 保持 `focused-sheet` 不变 |
| 贴边固定分栏（`pinned-split`） | 保持 `pinned-split` 贴边对照不变 | 保持 `pinned-split` 贴边对照不变（或可一键收入幕组） |
| 已最小化（`minimized`） | 保持 `minimized` 在 Dock 段三不变 | 保持 `minimized` 在 Dock 段三不变 |
| **对话流活卡片生命态回写** | 实时刷新为：`弹窗速览` / `浮窗打开中`（青黛） / `已缩回 Dock`（琥珀） / `已铺入分栏`（苔绿），点击已打开项直接 `raise` 置顶，永不重复开窗 | 实时刷新为：`弹窗速览` / `已同台并排`（青黛） / `已在窗台 · <幕组名>`（琥珀） / `已铺入分栏`（苔绿），点击直接切幕聚焦 |

---

## 五、手机端统一任务栏与多任务导航系统（方案 1 为底 + 吸收方案 2）

当视口宽度 `< 768px`（或移动触控设备竖屏）时，工作台激活**移动端对话 OS 编排器**，与桌面端 100% 共享同一份 `WorkspaceSurfaceSession`、`CreativeBlockCatalog` 与后台任务状态源，彻底取代旧版窄屏仅靠单树挤压降级的体验。

### 5.1 悬浮光学底栏：初见无栏、按需生长、拇指锚定（方案 1 底座）

移动端首屏严守「单行极简顶栏 + 全宽宣纸对话流 + 底部单枚光学输入胶囊」，**不把 390px 底栏塞成拥挤的桌面常驻任务栏**：

```text
[态 A · 初见极简（仅主对话，0 附属视图且 0 后台任务）]
┌──────────────────────────────────────────┐
│ [搭档树 ≡]       《星瑕》 · 林微     [···] │  ← 44px 单行顶栏（含 safe-area-inset-top）
├──────────────────────────────────────────┤
│                                          │
│         全宽单列宣纸对话流 + 轻活卡        │
│                                          │
├──────────────────────────────────────────┤
│  ( + )  [ 和林微聊聊，或点右边口述… ] (🎙️) │  ← 唯一底部输入胶囊（44px 触控圆钮）
└──────────────────────────────────────────┘

[态 B · 多任务自然生长（已开手稿/因果网 或 有后台搭档任务运行/待拍板）]
  ├─ 当前在主对话页：输入胶囊下方平滑生长出单行「悬浮光学任务胶囊」
  │    ┌──────────────────────────────────────────┐
  │    │ [📄 正在切回 · 第12章 ••• | 🟢 林微 68%] [❐ 3] │ ← 左右轻划秒切视图；右端计数展开叠卡
  │    └──────────────────────────────────────────┘
  └─ 当前在手稿/因果网等附属全屏视图：收起对话输入框，底栏变形为三锚点拇指导航坞：
       ┌──────────────────────────────────────────┐
       │  ( 林· )   [ 📄 第12章 ⇄ 因果网  | ❐ 3 ]  ( + )  │
       └──────────────────────────────────────────┘
          ↑ 左独立圆钮 1 秒回主聊天     ↑ 中央滑切与叠卡触发     ↑ 右独立圆钮呼出 20+ 项书库
```

- **左右轻划秒切（Horizontal Track Swipe）**：在中央悬浮任务胶囊上水平轻划（位移阈值 `≥ 28px` 或速度 `≥ 0.35px/ms`），按 `WorkspaceSurfaceSession` 的 `zOrder`（MRU 序）在主对话与已打开的附属视图之间丝滑横切，伴随圆点指示器实时位移，无需先点开二级面板。
- **双行灵动脉搏**：胶囊主行显示当前/上一视图标题与页面圆点，副行实时聚合后台搭档进度环与待拍板提醒（如 `林微 · 伏笔核查中 68%` 或 `苏墨 · 1 项待你拍板`）。

### 5.2 iOS 风格多任务叠卡切换器 + 后台搭档待拍板直达操作（方案 1 + 吸收方案 2）

在悬浮光学任务胶囊上**上拉**或点击右端**叠卡计数钮（`[❐ N]`）**，展开全屏光学多任务总览（App Switcher Deck）：

1. **上区 · 横向真实预览叠卡画廊（Open Surfaces Carousel）**：
   - 将 `WorkspaceSurfaceSession` 中所有打开的视图（手稿章节、因果网、角色卡、主/副聊天）渲染为带轻量语义微缩排版的横向滚动叠卡；
   - **手势操作**：单击卡片即刻切入；卡片向上轻扫（`swipe-up`）或点右上角关闭钮即从会话移除（遇 `dirty` 未保存文档先走标准保存/确认守卫）；每张非主对话卡片左下角提供一枚 **「⬒ 轻分屏对照」** 快捷入口。
2. **下区 · 后台搭档任务中心（Live Partner Activities，深度吸收方案 2 直达操作力）**：
   - 数据源直接聚合现行 [`bots/delegates.md`](../specs/bots/delegates.md) 的派出会话树、`nbook.agent` 运行中会话与 [`workbench/background-tasks.md`](../specs/workbench/background-tasks.md) 的项目/会话级任务，绝不另建孤立任务队列；
   - **三态分组与原位直达拍板**：
     - **`待你拍板`（`needs-you`，最高优先级置顶，琥珀色呼吸标）**：当后台搭档产出确认卡（`choice` 选择、`manuscript-diff` 改稿确认、`canon-batch` 设定入库或工具写审批）时，卡片直接展示一行变更摘要与**原位直达操作按钮**——单步选择/审批可直接点击 `批准写入` / `稍后看`，复杂正文 Diff 点击 `审阅并采纳` 一步直达该确认卡或上下轻分屏对照态，**彻底免去“退出当前稿面 → 打开左抽屉 → 找对搭档 → 切委托单页签 → 翻找某件活”的 5 步折返**；
     - **`运行中`（`running`，青黛环形进度条 `tabular-nums`）**：展示实时阶段文案与百分比，支持一键 `暂停/停止` 或切入该派出会话插话追问；
     - **`刚完成`（`done`）**：支持一键 `查看结果` 跳入产出位置。

### 5.3 Detent Bottom Sheet 与 38%/62% 上下轻分屏（吸收方案 2）

1. **双档驻留纸面抽屉（Detent Bottom Sheet）**：
   - 在手机对话流中点开角色设定卡、伏笔详情或单段润色预览时，默认以 **`52%` 半屏高度（Medium Detent）** 从底部滑出实心宣纸 Sheet，上半屏仍能看见刚才那句 Bot 回复；向上拖拽顶部抓手（Grabber）平滑吸附至 **`94%` 全高精修档（Large Detent）**，向下轻拉越过阈值即收起归还全屏对话。
2. **移动端上下轻分屏（`38%` 参考区 / `62%` 专注工作区）**：
   - 专为手机端「边看因果线/人物卡，边改正文或边和搭档推敲」设计：
     - **上屏 `38%` 紧凑参考区**：顶栏带轻量下拉切换器（可在已打开的参考积木如「因果线（自动切换为移动端紧凑节点流列表）」「星瑕角色卡」「本章便签」间秒切）与 `收起对照` 按钮，独立纵向滚动；
     - **中央触感分屏拖条（`32px` 触控带）**：左侧微字提示「上推恢复全屏」，中央抓手支持**上推一键收起上屏恢复全屏**或拖拽在 `30%–50%` 间微调比例，右端内嵌**后台任务迷你脉搏胶囊**（如 `● 知秋 72%`），分屏码字时亦不漏掉后台搭档进展；
     - **下屏 `62%` 专注工作区**：页头右侧配备 `对话 | 第 N 章` 两格迷你分段切换器（`SegmentedControl`），无需退出分屏即可在「和林微对话微调」与「34 字韵律宋体正文细改」之间零延迟翻转。

### 5.4 语音口述优先、Spotlight 20+ 项书库与 Bot 三层树

- **语音口述一等公民**：手机输入胶囊右端在输入为空时默认呈现 `44×44px` 麦克风圆钮（输入非空时平滑变形为发送上箭头）；点按进入声波聆听条（`voice-wave-bar`，消费 `--ease-loop` 柔和律动，尊重 `prefers-reduced-motion`），实时听写文本流式落入输入框供发送前微调。
- **20+ 项 Spotlight 书库抽屉**：点击输入胶囊左侧 `+`、底栏右侧 `+` 或叠卡底部「打开工具 · 20 项书库」，拉起带顶置 **Apple Spotlight 实时搜索框** 的书库 Sheet（支持搜积木名、章节号、角色名，以及编辑顶部 4–8 枚手机常用置顶磁贴）。
- **Bot 三层树与外观抽屉**：点击顶栏左端搭档头像/菜单钮（或叠卡内「搭档三层树」），拉起完整三层树 Sheet（`搭档 → 主/副聊天 → 派出会话 + 长期记忆 / 搭档人设 / 参考文件`）及 `宣纸白 | 纸墨夜` 一键切换。

### 5.5 触控手势仲裁、虚拟键盘避让、安全区与 60fps 轻渲染策略

1. **手势无冲突仲裁（Gesture Arbitration）**：
   - 底栏左右划切仅绑定在 `.floating-taskbar` 胶囊热区内，不拦截系统底部边缘的 iOS Home Indicator 上滑回桌面手势；
   - Detent Sheet 与轻分屏上屏的下拉关闭，仅当内部滚动容器处于 `scrollTop <= 0` 且手势方向为向下（`deltaY > 0` 且纵向斜率 `|dy/dx| > 1.5`）时才接管面板位移，杜绝与长文选字、列表正常上下滚动打架（吸取 [`ui-development-spec.md`](../../packages/nb-ui/docs/ui-development-spec.md) 第 4.2 节 `Drawer` 全区域抢手势导致无法选字的教训）。
2. **虚拟键盘弹出避让（`visualViewport` 动态契约）**：
   - 监听 `window.visualViewport` 的 `resize` 与 `scroll`：软键盘弹起（视口高度缩减 `> 140px`）时，底部输入胶囊贴合软键盘上沿零缝隙抬升，悬浮光学任务条临时收折隐藏以省出宝贵纵向视野；
   - **轻分屏态下的键盘智能让位**：当用户在 `38%/62%` 轻分屏的下屏聚焦输入法打字时，上屏 `38%` 参考区自动临时折叠为 `36px` 单行可点摘要条（写明当前参考项标题，点一下可临时 peek 展开，收起键盘后自动弹回 `38%`），确保软键盘之上仍有充足的 6–8 行正文/对话可见区，绝不把编辑区挤成一条两行高的窄缝。
3. **全面屏安全区（Safe Area Insets）**：
   - 顶栏内边距计入 `max(8px, env(safe-area-inset-top))`；底部悬浮层、叠卡底部坞与所有 Bottom Sheet 底部留白严格计入 `max(10px, env(safe-area-inset-bottom))`，横屏左右计入 `env(safe-area-inset-left/right)`，在刘海屏、灵动岛与圆角底边机型上零裁切、零贴底误触。
4. **60fps 移动端轻渲染预算**：
   - `< 768px` 下遵循单层材质降级：仅当前最顶层活动浮层保留轻量 `backdrop-filter: blur(10px)`（低端机或 `prefers-reduced-transparency` 直接回退高不透明度实心宣纸色），严禁在滚动卡片列表或叠卡轮播的每张卡片上开启 `backdrop-filter`；
   - 所有面板抽拉、左右滑切与分屏折叠仅驱动 GPU 合成属性 `transform: translate3d(...)` 与 `opacity`，拖拽帧内零 `height`/`top` 布局重排（Reflow）。

---

## 六、无代码「搭积木存为自定义场景」数据契约与持久化

### 6.1 无代码捕获映射：从当前桌面拓扑到声明式场景

作者无需理解容器 ID、布局树或 JSON。当用户在 `对话` 维度（Stage 3b 温柔提示或顶栏 `···` › `存为自定义场景…`）或 `IDE` 模式拼好顺手界面点击保存时，工作台自动将当前活跃拓扑映射为声明式 `CustomSceneRecord`：

- **从 `对话` 维度捕获**：记录当前排布引擎偏好（`stage-set` 或 `free-float`）、当前同台/浮窗/贴边分栏中的积木槽位清单与比例、关联的默认搭档角色（`openContact`），以及是否覆盖 Dock 常驻组合。
- **从 `场景 / IDE` 维度捕获**：提取当前可见侧栏容器与 `visibleViews`、编辑区主画布 `stageSurface` / `defaultPage` / `tabScope`、按需右岛 `onDemandAuxViews`、页边薄纸 `marginSheet`、底部面板策略 `panel` 与至多 2 枚高频 `titlebarActions`。

### 6.2 自定义场景 Schema 与 `workbench.scenes` 向后兼容扩展

1. **对现行 [`SceneDeclarationSchema`](../../packages/neuro-book/src/plugins/workbench/shared/scenes.ts) 的纯增量可选扩展**：
   - 补齐 [`ui/workbench-shell.md`](../specs/ui/workbench-shell.md) 输出 51 已规划的 `openContact?: {plugin: string; preferredContactId?: string}`；
   - 新增可选的对话式多窗排布预设 `dialoguePreset?: DialogueScenePreset`——当一个自定义场景是由 `对话` 维度保存的「对话 + 多窗幕组/贴边对照」组合时，激活该场景会在保持顶栏该场景高亮的同时，直接驱动 `WorkspaceSurfaceSession` 一步摆好声明的 1–3 个积木槽位与搭档对话！

```ts
export interface DialogueSceneSlotDecl {
    /** 积木视图 id（workbench.views）或页面 id（editor.pages）或 "editor:active-manuscript" */
    readonly target: string;
    readonly placement: "stage" | "pinned-left" | "pinned-right" | "float";
    readonly weight?: number;
    readonly floatPreset?: "S" | "M" | "L";
}

export interface DialogueScenePreset {
    readonly engine: "stage-set" | "free-float";
    /** 最多 4 个槽位（台前 1–3 窗 + 贴边对照） */
    readonly slots: ReadonlyArray<DialogueSceneSlotDecl>;
    /** 可选：切入该场景时临时附加到 Dock 的专属工具 id 清单（至多 6 项） */
    readonly contextBlocks?: ReadonlyArray<string>;
}

export interface CustomSceneFileV1 {
    readonly schema: "nbook.custom-scene/v1";
    /** 稳定标识：必须匹配 ^user\.scene\.[a-z0-9-]+$，与内置 nbook.scene.* 及插件命名空间物理隔离 */
    readonly id: string;
    /** 是否钉入顶栏快捷切换条；false 时仅出现在「场景 ▾」完整列表、光学书库与 Dock 钉选候选里 */
    readonly pinToTitlebar: boolean;
    readonly createdAt: string;
    readonly updatedAt: string;
    /** 标准 SceneDeclaration（含新增可选字段 openContact 与 dialoguePreset），直接喂给 sceneStore.registerCustomScene() */
    readonly declaration: SceneDeclaration;
}
```

### 6.3 存储分层、安全导入导出与插件缺失优雅降级

1. **双层存储与热注册**：
   - **用户全局层（默认）**：存放在 `user://scenes/<slug>.scene.json`（经 `nbook.files` 受管读写），所有作品打开即共享，直接复用 [`scene-store.ts`](../../packages/neuro-book/src/plugins/workbench/web/state/scene-store.ts) 已实现的 `registerCustomScene(id, declaration)` / `unregisterCustomScene(id)` 注入场景目录。
   - **作品可选覆盖层**：当作者在保存面板显式打开「仅存为本作品专属场景（随作品目录保存）」时，写入 `.nbook/scenes/<slug>.scene.json`（与 [开书、便签与文风提案](book-genesis-notes-and-style-ecosystem.md) 的 `.nbook/writing/` 一致：受 Git 版本控制，同时免疫 Agent `autoWrites: ["project://"]` 的免审批误改）；同 `id` 时作品层优先于用户层。
2. **安全分享与强校验护栏**：
   - 支持导出单个 `.scene.json` 文件或复制紧凑剪贴板口令 `nbscene1:<base64url-deflate>`；
   - **安全硬红线**：导入口令采用流式解压 **32 KiB 字节熔断**（防 Zip Bomb）；入库前强制过 `Value.Check(CustomSceneFileV1Schema, data)`，严格拒绝原型污染键（`__proto__`、`constructor`）、拒绝任何 HTML/JS 字符串与外部 URL 图标（`icon` 仅白名单放行 `^i-lucide-[a-z0-9-]+$`，越界回退默认图标 `i-lucide-layout-template`），`command.id` 在执行时照旧过 `workbench.commands` 公开命令注册表与 `when` 门禁，绝无任意命令注入面。
3. **插件禁用、卸载或视图缺失时的优雅降级（Fail-Soft）**：
   - 当自定义场景引用的某个第三方插件（如 `acme.radar.tension`）被禁用或卸载时：**绝不报错崩溃、绝不静默删除用户的 `.scene.json` 原文件**；
   - 场景激活时，仍然有效的槽位（如手稿编辑器、主伴写对话）照常展开；缺失视图所在的槽位若属于附属分栏则自动跳过并在状态通知轻提示一句「场景中的『张力雷达』所属插件未启用，已跳过该视图」，若整张场景的主画布 `stageSurface` 缺失则在画布中央原位展示标准占位说明与「前往插件设置 / 切回默认场景」按钮；待插件重新启用后无需重新配置立即自动恢复完整形态。

---

## 七、与现行生态系统的关键边界与防冲突设计

### 7.1 单文档编辑协调锁（`documentCoordinatorKey`）与防双写撕裂契约

在 Dialogue OS 中，同一章手稿（如 `project://chapters/ch12.md`）可能同时出现在三个交互面：① 对话流中 Bot 交出的试稿/改稿活卡（`manuscript-diff`）；② Stage 2a 居中精装 Sheet 或 Engine A 浮窗编辑器；③ `PinnedSplit` 贴边对照或 IDE 编辑组。为彻底杜绝“活卡落盘覆盖了浮窗里刚敲的字”或“双编辑器状态撕裂”：

1. **单一 `EditorDocument` 真相源**：
   - Sheet、Engine B 台前槽位、Engine A 浮窗与 `PinnedSplit` 打开任意章节文件时，底层 100% 挂载 `nbook.editor` 的正式编辑组视图，共享同一份内存 `EditorDocument`（[`workbench/editor.md`](../specs/workbench/editor.md) 输出 11–13：一处输入其余视图同步更新，并发冲突进入组底未裁决状态条）。
   - 对话活卡片点击「打开第 12 章看看」时，若第 12 章已在任一活跃槽位打开，直接聚焦/置顶该槽位并滚动至目标段落锚点，**绝不重复开第二扇同章浮窗**。
2. **活卡片/确认卡写入强制走 `documentCoordinatorKey` 租约与基线校验**：
   - 当作者在对话流活卡片、委托单确认卡（[`bots/delegates.md`](../specs/bots/delegates.md) 输出 14–15）或手机端叠卡任务中心点击 **「采纳润色 / 批准写入第 12 章」** 时，写入执行器必须先调用 `documentCoordinator.affected([address])` 与 `documentCoordinator.begin([address])` 获取排他结算租约：
     - **无冲突直写**：若该章未打开，或虽打开但无 `dirty` / `unresolved` / `conflict` 且磁盘哈希等于卡片生成时的基线（`baseHash`），则在租约保护下完成原子暂存提交与 `nbook.history` 记账，已打开的编辑器视图随文件变更事件无感刷新正文并原位展示可一键「撤回这一步」的留痕标记（对齐 [`workbench/inline-ai.md`](../specs/workbench/inline-ai.md)）；
     - **脏缓冲区或基线漂移拦截（Fail-Closed）**：若作者刚才已在 Sheet/浮窗里手改了该章且尚未保存（或磁盘版本已前进），`begin()` 或基线比对立即拦截盲写，**绝不静默覆盖作者手写字句**！此时自动在居中 Sheet（桌面）或上下轻分屏（手机）中打开该章，将活卡建议以标准行内逐段对照草稿（Inline Diff hunk）注入当前 `EditorDocument`，由作者逐段点选采纳或一键合并，并进入编辑器统一的撤销栈。

### 7.2 Bot 三层树与外部 Agent（Codex / Antigravity ACP 等）的统一呈现与隔离边界

1. **统一搭档选择器与完整三层树复用**：
   - 顶栏右侧当前搭档入口、光学书库右栏及手机端左抽屉共用同一套搭档目录视图模型：
     - **内置常驻搭档（`nbook.bots`）**：按 [`bots/delegates.md`](../specs/bots/delegates.md) 完整呈现 `第 1 层：联系人（未读与运行/待拍板动静冒到头像） → 第 2 层：主聊天 + 副聊天（支持就地新建/改名/删除） → 第 3 层：派出的子代理活 + 人设（persona.md）/ 记忆（memory/）/ 目录直达`。
     - **外部引擎搭档分组（External Agents：Codex 及后续 Antigravity / ACP 标准协议客户端）**：在搭档面板底部独立成组（「外部 Agent 引擎」），不混入内置 Bot 的 `bots://` 文件树，但**在 Dialogue OS 舞台层享受同等一等公民体验**——点击切换至 Codex（复用 [`agent/external-sessions.md`](../specs/agent/external-sessions.md) 的 `nbook.agent.external-chats` 宿主与模型/思考等级/额度控件）或后续接入的 ACP 外部 Agent 会话时，主对话书案原地切换为该外部对话流，右侧四段光学 Dock、居中 Sheet、台前幕组、自由浮窗及手机端悬浮任务条全部照常协同工作！
2. **严格的权限、记忆与审批边界不放松**：
   - 界面统一呈现**不改变**底层安全隔离合同：外部 Agent 照旧走 `nbook.mcp-server` 对话凭据鉴权、启动时强制执行 `thread/memoryMode = disabled` 记忆隔离（关不掉则 `memory-not-isolated` 拒发），且对 NeuroBook 开放工具的写入审批卡统一汇入当前主对话输入框审批位与手机端任务中心「待你拍板」队列（作用域仍严格锁定单场外部对话，不跨场免审）。

### 7.3 长篇巨著（450 章 / 1500 拍，乃至 1000–10000 章）下的多窗与微缩预览性能预算

长篇网文作品常达 450 章 / 1500 拍以上（极端验收基线见 [`plot/causal-net.md`](../specs/plot/causal-net.md) 输出 31 的 1000 章 / 7500 拍与 10000 章 / 75000 拍）。若在 Engine B 左缘幕组窗台、Exposé 总览平铺、Engine A 多浮窗以及手机端多任务叠卡中同时挂载并实时重绘多个重型 SVG / Canvas / DOM 画布，必将导致帧率崩盘与内存越界。为此制定**四条刚性性能预算契约**：

1. **严禁在任何微缩预览卡中挂载真实重型视图子树**：
   - Engine B 左缘 `184px` 幕组微缩卡、Exposé 总览缩略卡与手机端 iOS 叠卡画廊，**严禁**通过 `transform: scale(0.18)` 挂载真实的 `CausalNet`、`ChapterArrange`、ProseMirror 或 Monaco DOM/Canvas 实例！
   - **分级静态语义微缩快照（Semantic Miniature Snapshot）**：
     - 当一个视图从台前活跃态退入 `staged-shelf`、`minimized` 或打开叠卡总览时，视图实例在 `WorkbenchSurface` 内容层中立即进入 `parked` 停放冻结态（`ViewContext.visible = false`，停止内部 `ResizeObserver`、布局求解、动画帧循环与高频响应式重绘，复用 `@notnotype/nb-layout` `frozen-slot` 理念）；
     - 微缩卡仅渲染由视图轻量导出的**纯静态语义摘要模型（`< 30` 个轻量 DOM 节点）**：手稿卡展示章标题 + 最后编辑处 4 行纯文本摘录 + 字数；因果网/编排卡展示当前聚焦场名 + 3–5 个极简静态几何色点/连线示意 SVG（固定节点数 `≤ 12`）+ 问题计数；对话卡展示搭档头像 + 最近一条回复摘要。微缩卡渲染耗时恒定 **`< 1.5ms`**，与全书是 10 章还是 10000 章彻底解耦（$O(1)$ 复杂度）！
2. **同屏活跃重画布硬上限（Active Heavy Canvas Cap `≤ 2`）**：
   - 在桌面端 Engine B 台前或 Engine A 自由浮窗中，主舞台同屏处于实时交互挂载态的重型画布视图（因果网、章节编排、图鉴墙、时间轴）最多允许 **`2` 个并发活跃**（对齐 [`plot/causal-net.md`](../specs/plot/causal-net.md) 输出 31“两个标签同开的页面堆 1000 章 `≤ 300 MB`”的既有预算）；
   - 在 Engine A 中若用户打开了第 3 扇以上重型浮窗，仅 `zOrder` 最高的前 2 扇保持实时视口虚拟化渲染（只挂视野内节点，[`plot/causal-net.md`](../specs/plot/causal-net.md) 输出 30），被压在下层的非聚焦重型浮窗自动切换为冻结快照封面，点击置顶瞬间（`< 16ms`）恢复实时视口交互。
3. **拖拽与滑切帧率门禁**：
   - 桌面浮窗拖拽、边缘磁吸预览、Dock 悬停伸展以及手机端底栏滑切、叠卡滚动、轻分屏拖条手势期间，跟手位移 100% 走合成层 `transform`（复用 [`ui/workbench-layout.md`](../specs/ui/workbench-layout.md) 输出 38“移动中每帧至多一次样式重算、不触发布局”），450 章 / 1500 拍真实样本下主线程每步手势开销 **`≤ 4ms`**（严于单画布平移 `8ms` 上限），长任务 **`≤ 200ms`**，60fps 稳定无掉帧。

### 7.4 `nb-ui` 双轴表面模型、三层语义令牌与「零 AI 味」审美红线

Dialogue OS 全端组件必须通过 `governance:check` 与 `token-consumption.test.ts` 机检，严格遵守 [`theme/system.md`](../specs/theme/system.md)、[nb-ui 表面模型](nb-ui-surface-model.md) 与 [`ui-development-spec.md`](../../packages/nb-ui/docs/ui-development-spec.md)：

1. **单层材质轴铁律（绝不玻璃叠玻璃）**：
   - 只有直接压在窗体暖案台底（`--shell-ground` / `--bg-main`）之上的第一层浮起容器——46px 顶栏（可选平铺）、光学 Dock、左缘幕组窗台、全量光学书库外框、浮窗标题条与手机端悬浮任务胶囊——可消费材质轴（`.nb-ui-popover-surface` / `.nb-ui-dialog-surface`，受不透明度可读性下限与 `prefers-reduced-transparency` 回退保护）；
   - 浮窗与 Sheet 内部的正文稿面一律采用实心层级轴宣纸色（手稿 `--page-surface`、工具面板 `--panel-surface`），书库与任务中心内部靠间距与内缩 `1px` `--divider` 发丝线成组，**严禁在毛玻璃浮层内再套一层白卡片墙或二层 `backdrop-filter`**。
2. **「纸比桌亮、输入不暗于纸」明度不变量**：
   - 在 `nbook` 宣纸白与纸墨夜双态以及 `macos` 主题下，全部颜色 100% 派生自三层语义令牌（配色变量 → 角色变量 → 主题声明角色），**零硬编码 hex/rgba、零 Tailwind 调色板类、零 `dark:` 变体**；纸面恒亮于案台底，底部对话输入栏表面亮度绝不暗于纸面（拒绝灰暗凹陷的传统后台输入框感）。
3. **「零 AI 味」七条视觉禁令**：
   - **零 macOS 红黄绿交通灯**：窗口控制使用原创温润纸墨文字/线性图标控件；
   - **零左边框装饰色条（`border-left: 3px solid ...`）与零 Tab 彩色顶边**；
   - **零中文斜体**：中文引文、角色心声与文学强调一律消费楷体（Kaiti），不合成伪斜体；
   - **零三段式机械盒子**：活卡片与确认卡禁止“彩色背景头横幅 + 大框 + 底部提示横幅”三段堆叠，禁止整卡漫铺刺眼警示黄底；
   - **一块区域至多一个 Primary 实底主按钮**：其余并列动作走次级描边或幽灵文字态；
   - **零布局跳动与零多余说明灰字**：动态进度计数统一加 `tabular-nums` 固定轨宽，条件状态不插拔文档流；删掉一切解释系统内部机制的冗余副标题；
   - **双端零横向溢出**：桌面 `1280×800` / `1440×900` 与手机 `390×844` 明暗全态水平溢出恒为 `0px`。

---

## 八、影响、对 Spec 的预期改动与分阶段落地路线

### 8.1 系统影响评估

- **数据与迁移**：
  - 现行 `workbench.layout`（`version: 1`）、`editor.tabs`、`.nbook/project.json` 与世界引擎日志 **零破坏、无需数据迁移**；
  - `workbench.scene` 存储记录的 `mode` 联合类型增量扩展 `"dialogue"` 值；新增本机存储记录 `workbench.dialogue-onboarding`、`workbench.dialogue-dock`（及项目层可选 `workbench.dialogue-dock-project`）、`workbench.surface-session`（按项目保存上次未关闭的幕组/浮窗拓扑，上限 `128 KiB`），以及文件级自定义场景 `user://scenes/*.scene.json` 与可选 `.nbook/scenes/*.scene.json`。
- **接口与包边界**：
  - `@notnotype/nb-layout` 保持纯通用零改动（或仅按需补齐无业务语义的浮动矩形辅助纯函数并同步 `api:report`）；
  - `packages/neuro-book` 的 `nbook.workbench` 新增 `CreativeBlockMetadata` 可选声明字段、`SceneDeclaration` 的 `openContact` 与 `dialoguePreset` 可选字段、以及自定义场景管理命令集（`nbook.scene.save-custom`、`nbook.scene.manage-custom`、`nbook.scene.import`、`nbook.scene.export`）；
  - `@notnotype/nb-agent-ui` 活卡片扩展注册表新增标准「表面生命态查询接口（`SurfacePresencePort`）」，让试稿卡、因果核查卡等宿主工具卡以纯受控 props 渲染四种双向生命态并派发统一的 `{type: "surface.open" | "surface.focus" | "surface.split"}` action。
- **安全与回滚**：
  - 自定义场景严格执行纯声明式 JSON Schema 校验、图标类名正则白名单与口令解压 `32 KiB` 熔断，零代码执行风险；
  - 若回滚至仅支持 `"scene" | "ide"` 的旧版本：`workbench.scene` 读取到未知 `mode: "dialogue"` 时按 `nbook.storage` Schema 校验回落默认 `mode: "scene"`，已有 `workbench.layout`、`editor.tabs` 与作品正文毫发无损。

### 8.2 对 Spec 的预期改动清单

提案获批冻结后，将按规格驱动流程更新或新建以下 Spec（先入 `planned` 条目或新建 `planned` Spec，验收通过后晋升 `implemented`）：

1. **更新 [`docs/specs/ui/workbench-shell.md`](../specs/ui/workbench-shell.md)**：
   - 顶栏模式开关由双维（`场景 | IDE`）升级为三维（`对话 | 场景 | IDE`），规定 `dialogue` 维度下 `46px` 单层极静顶栏布局、窄屏 `< 768px` 让位规则、启动参数 `?scene=agent` 向 `dialogue` 维度的兼容映射，以及完成输出 51 `openContact` 与自定义场景顶栏钉选规则。
2. **新建 `docs/specs/ui/dialogue-workbench.md`（`capability: ui.dialogue-workbench`，owner: `nbook.workbench`）**：
   - 完整定义：Stage 1 → Stage 2a/2b → Stage 3a/3b 渐进披露状态机与退避条件；`CreativeBlockCatalog` 聚合规则与插件动态入库；四段式多方位光学 Dock 与确定性「此刻相关」推荐信号规则；`WorkspaceSurfaceSession` 在 Engine A（自由浮窗 + 14% 边缘磁吸）与 Engine B（台前命名幕组 + 左缘 `184px` 窗台）下的行为、Exposé 总览、一键归净/复原、两引擎无损切换迁移表，以及 450 章 / 1500 拍微缩快照与同屏活跃重画布 `≤ 2` 的性能验收门禁。
3. **新建 `docs/specs/ui/mobile-taskbar.md`（`capability: ui.mobile-taskbar`，owner: `nbook.workbench`）**：
   - 完整定义 `< 768px` 移动端呈现：初见无栏与按需生长的悬浮光学任务条、左右轻划 MRU 秒切、三锚点拇指导航变形、iOS 多任务叠卡总览 + 后台搭档任务「待你拍板」原位直达操作、Detent Bottom Sheet（`52% / 94%`）、`38% / 62%` 上下轻分屏、语音口述胶囊、`visualViewport` 软键盘避让（含分屏上区自动临时折叠）、`safe-area-inset` 安全区与 60fps 合成层动效验收。
4. **新建 `docs/specs/workbench/custom-scenes.md`（`capability: workbench.custom-scenes`，owner: `nbook.workbench`）**：
   - 完整定义无代码「存为我的场景」3 区 Save Sheet、拓扑自动捕获规则、`CustomSceneFileV1`（`user://scenes/` 与 `.nbook/scenes/` 双层覆盖）、`dialoguePreset` 合同、`nbscene1:` 口令 `32 KiB` 熔断校验、重命名/排序/删除以及插件缺失时的优雅降级与验收场景。
5. **增量更新 [`docs/specs/workbench/views.md`](../specs/workbench/views.md)、[`docs/specs/workbench/editor.md`](../specs/workbench/editor.md) 与 [`docs/specs/ui/agent-conversation-view.md`](../specs/ui/agent-conversation-view.md)**：
   - `views.md` / `editor.md`：补充可选的 `block?: CreativeBlockMetadata` 声明字段，以及对话活卡/确认卡经 `documentCoordinatorKey` 写入同一章节时的脏缓冲拦截转行内 Diff 合并条款；
   - `agent-conversation-view.md`：补充活卡片 `SurfacePresencePort` 四态生命徽标与斜杠 `/` 积木速唤触发契约。

### 8.3 分阶段落地路线（Phase 1 → Phase 2 → Phase 3）

| 阶段 | 交付主题与核心切片 | 交付物与可验收里程碑 |
| --- | --- | --- |
| **Phase 1 · 三维外壳、R4 渐进底座与台前幕组（桌面闭环）** | 1. `WorkbenchMode` 升格 `对话 \| 场景 \| IDE` 与 `46px` 单层极静顶栏；<br/>2. `CreativeBlockCatalog` 零硬编码聚合 20+ 内置与插件积木 + Stage 3a 双栏光学书库（含完整 Bot 三层树与外部 Agent 切换）；<br/>3. Stage 1 `3+1` 微型 Dock → Stage 2a `820px` 居中精装 Sheet（`Esc` 秒收）→ Stage 2b 默认 Engine B（台前幕组 + 按需左缘 `184px` 窗台）；<br/>4. 活卡片双向生命态与 `documentCoordinatorKey` 防撕裂合并守卫 + 微缩静态快照性能门禁。 | 桌面端新用户第 1 分钟仅 3 个清爽焦点，聊到改稿处一键开 Sheet、`Esc` 即回，点「并排对照」自然展开双窗，切换 `对话 ↔ 场景 ↔ IDE` 零丢字、零重挂。 |
| **Phase 2 · 自由浮窗引擎 A、四段语境 Dock 与无代码自定义场景** | 1. Engine A（自由多浮窗：`S/M/L` 器物头栏、四边缩放、14% 边缘光学磁吸贴边进 `PinnedSplit`）+ Engine A ↔ B 一键无损切换 + Exposé 总览与归净复原；<br/>2. 四段式多方位（左/底/右/自动隐藏）光学 Dock，落地零 LLM 确定性「此刻相关」推荐引擎与多实体（章节/角色卡/Bot/场景）常驻钉选；<br/>3. `/` 输入栏积木速唤菜单；<br/>4. Stage 3b 温柔浮现「存为我的场景」3 区 Save Sheet、`user://` 与 `.nbook/scenes/` 持久化及插件缺失优雅降级。 | 熟手可在台前幕组与自由多浮窗间零损耗切换，常驻钉选具体角色卡与章节，并无代码把顺手搭配固化进顶栏场景入口。 |
| **Phase 3 · 手机端统一任务栏、多任务叠卡、轻分屏与场景分享生态** | 1. `< 768px` 移动端悬浮光学任务条（初见无栏、按需生长、左右轻划 MRU 秒切、三锚点拇指导航变形）；<br/>2. iOS 风格多任务叠卡切换器 + 后台搭档任务中心（含 `needs-you` 待拍板原位一键批准/跳入审阅）；<br/>3. Detent Bottom Sheet（`52% / 94%`）、`38% / 62%` 上下轻分屏（含后台迷你脉搏与 `visualViewport` 软键盘智能折让）、语音口述胶囊与 Spotlight 书库；<br/>4. `nbscene1:` 剪贴板口令 / `.scene.json` 安全分享导入导出，并可按纯声明式白名单接入市场生态。 | `390×844` 真机与移动浏览器达成单手拇指秒切视图、原位处理后台搭档拍板、上下分屏边看因果线边改稿及 60fps 零横向溢出验收。 |

---

## 九、待定项（待主人拍板的 4 项关键架构取舍）

以下 4 项架构取舍不阻碍提案整体技术闭环，但在冻结转入 `accepted` 与编写正式 `planned` Spec 前需请主人拍板定夺（每项均附首席架构师推荐方案）：

### 待定项 1：新作品与存量作品的默认启动维度（`对话` vs 按首次引导 `assist` 智能分流）
- **背景**：现行 [`ui/workbench-shell.md`](../specs/ui/workbench-shell.md) 输出 46 默认进入 `场景` 模式（写作景），而 [`scene-store.ts`](../../packages/neuro-book/src/plugins/workbench/web/state/scene-store.ts) 已接入首次引导 `nbook.onboarding` 的写作协助偏好 `assist: "manual" | "light" | "deep"`。
- **选项 A（推荐 · 按创作偏好智能分流 + 记忆上次维度）**：首次引导选「深度共创（`deep`）」「轻量协作（`light`）」或从书架「✦ 星空共创」新建作品的用户，首次打开默认进入 **`对话` 维度（Stage 1 极简书案）**；引导选「纯手搓（`manual`）」的传统码字作者默认进入 **`场景 · 写作景`**（不主动弹出 AI 噪音）；任何作品一旦由用户手动切过维度，后续打开严格按 `workbench.scene` 持久化记录恢复上次停留维度。
- **选项 B（全员默认进 `对话`）**：所有新开作品统一默认进入 `对话` 维度，纯手搓作者需自行点一次顶栏切去 `场景` 或 `IDE`。
- **选项 C（保守维持默认进 `写作景`）**：所有新开作品仍默认进入 `场景 · 写作景`，`对话` 仅摆在顶栏第一位供点击进入。

### 待定项 2：顶栏导航条对「自定义场景 / 内置场景」的暴露粒度
- **背景**：R4 Stage 1 要求 `46px` 单层极静顶栏（居中仅 `对话 / 场景 / IDE` 三个词），而 Stage 3b「存为我的场景」提供了「加入顶栏快捷切换」开关。需要锁定两者在顶栏的精确融合形态。
- **选项 A（推荐 · 渐进自适应单层顶栏）**：初见（Stage 1/2）顶栏中段严格只画 **`对话 | 场景 ▾ | IDE`**（点击 `场景` 直达当前/上次场景，点击 `▾` 展开内置场景与自定义场景面板）；仅当用户在 Stage 3b 显式开启某场景的「加入顶栏快捷切换」开关后，该钉选场景才作为平级项出现在 `对话` 与 `场景 ▾` 之间（宽屏至多直露 `3` 枚钉选场景，如 `对话 | 精修对照 | 场景 ▾ | IDE`；窗口收窄时按 `sceneBarTier` 自动收拢回 `场景 ▾`，顶栏永远保持单层 `46px`）。
- **选项 B（顶栏永久固定三项）**：顶栏中段永久只画 `对话 | 场景 ▾ | IDE` 不横向生长，所有内置与自定义场景一律通过 `场景 ▾` 弹层、光学 Dock 钉选区或快捷键切换。
- **选项 C（按维度变形顶栏）**：在 `对话` 维度画 `对话 | 场景 | IDE`；切入 `场景` 维度时中段展开为 `← 对话 | 写作 | 设定 | 因果 | 编排 | +自定义 | IDE`（不推荐：切换维度时顶栏中心锚点会左右位移，违背 [`ui/workbench-shell.md`](../specs/ui/workbench-shell.md) 输出 46“换场景时顶栏三段都不移动”的稳定性原则）。

### 待定项 3：现行内置 `Agent 景`（`nbook.scene.agent`）的去留与合并策略
- **背景**：现行内置五景末尾包含 `nbook.scene.agent`（`order: 30`，固定三岛布局）。`对话` 升格为第一顶层维度后，如何处置原有的 `nbook.scene.agent`？
- **选项 A（推荐 · 原地升格收口，对外零破坏重定向）**：将原 `nbook.scene.agent` 正式升格为顶层 `对话` 维度，`场景` 列表专注承载领域工序场景（`写作 / 设定 / 因果 / 编排 / 扮演` + 自定义场景），彻底消除“顶栏既有『对话』维度、点开『场景』里面又有一个『Agent 景』”的双重入口困惑；同时对历史存储记录 `activeSceneId === "nbook.scene.agent"`、启动地址参数 `/?project=x&scene=agent` 及命令 `nbook.agent.open` 做无损自动重定向至 `mode: "dialogue"`（若用户喜欢原三岛对照，在 `对话` 维度将手稿贴边 `PinnedSplit` 并展开搭档树即可 100% 等价重现，且能一键存为自定义场景）。
- **选项 B（双轨并存）**：顶层有 `对话` 维度，同时在 `场景` 列表里继续保留旧版固定三岛 `Agent 景`。

### 待定项 4：无代码自定义场景的默认存储归属（全局跨书复用 vs 仅作品本地）
- **背景**：作者保存的「精修对照」场景可能既包含通用积木（如手稿 + 因果网），也可能在某次保存时关联了特定作品实体。
- **选项 A（推荐 · 默认 `user://scenes/` 跨书通用 + 可选 `.nbook/scenes/` 作品专属覆盖）**：保存面板默认存为用户全局场景（换开新书立即可用；若含具体章节锚点，在新书中自动优雅映射为“该书当前活动章节”），并提供一个可选开关「仅存为本作品专属场景（写入 `.nbook/scenes/` 随 Git 同步）」。
- **选项 B（仅按作品隔离存储）**：所有自定义场景默认只存当前作品本地，新书需重新保存或手动导入。

---

## 十、决策记录

- **2026-12-26 · 开发者设计验收定稿（前置视觉与交互基线冻结）**：
  1. **桌面端基线**：锁定 `dialogue-mode-r4/desktop` 极简渐进路线——46px 单层顶栏、首屏收敛至 3 个视觉焦点、左缘窗台未开多窗 100% 隐藏、默认 `3+1` 微型光学 Dock，按 Stage 1 → Stage 2（居中精装 Sheet、`Esc` 即收、按需双窗）→ Stage 3（Apple App Library 20+ 项书库、完整 Bot 三层树、温柔浮现存场景）渐进披露。
  2. **双窗口引擎收编**：在同一共享底座上同时收编 `dialogue-mode-r3/seat-b`（台前幕组 Engine B，默认推荐）与 `dialogue-mode-r3/seat-a`（自由多浮窗 Engine A，含边缘磁吸贴边分栏、Exposé 总览、归净复原）及四段式「此刻相关 + 用户自治」多方位光学 Dock，支持无损自由切换。
  3. **手机端基线**：锁定以 `mobile-taskbar-r1/seat-1` 为底座（初见无栏、按需生长的底部悬浮光学任务条、左右划秒切、iOS 风格多任务叠卡切换器、20+ 项书库与 Bot 三层树），并融合吸收 `mobile-taskbar-r1/seat-2` 精华（`38% / 62%` 上下轻分屏对照 + 后台搭档任务待拍板原位直达操作）。
  4. **当前状态**：架构提案已与仓内现行源码及 Spec 完成对齐并进入 `reviewing`，待第九节 4 项关键架构取舍拍板后写入本节并冻结为 `accepted`。
