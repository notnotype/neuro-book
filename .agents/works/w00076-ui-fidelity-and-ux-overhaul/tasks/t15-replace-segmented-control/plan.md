# `SegmentedControl` 分批替换计划

- **盘点基线**：`master`（`99dfafd85b`），全仓共 **111 个生产文件 / 164 处标签**（去 `WorkbenchTitleBar.vue` L596 隐藏测量副本后 **163 处功能点**；含 `packages/cosmos` **3 文件 / 3 处**，属独立项目，只列不改）。
- **定案口径**（据 `w00076 t15` `switch-review` 开发者答复）：
  - **换看法（甲）**：无底槽、各项直接排开、选中单独浮起一块，可按需带图标。
  - **筛选（甲·单行）**：无底槽浮纸单行筛选，放不下的收进末端“更多”（选中项在“更多”里显影），数量为 0 的平时不出现；每一项都带线条图标，“更多”也带；选了收起的项，前排不挪位。原稿 `artifacts/filter-review/filter.html#a-1200`。
  - **定值（甲·表单）**：无底槽分开的小块，选中浮起；用于设置、弹窗与浮层里的离散取值。
  - **档位（乙·刻度线）**：带刻度的线；用于有序高低档位（思考档、字号、行距、段距、列宽、追溯层数、1–5 评分等），其中模型思考档与选模型由 `w00074 t03` 第 5 稿另行重画。
  - **进到里面一层**：页面不放一排切换条；切到另一页或独立子层时从当前页入口进入、能退回，旁边常驻名单不消失。
  - **下拉 / 开关**：动态多选项、排序与时间窗改用 `Select` / `DropdownMenu`；纯布尔是非项改用 `Switch` 或单颗双态轻钮。

---

## 一、并行分支重叠总表（合入与排期避让）

在 `master`（`99dfafd85b`）之外，核查当前三条活跃分支（含各自 worktree 未提交改动）与本清单的重叠：

| 并行分支 | 重叠性质 | 涉及文件与现状 | 协调做法 |
|---|---|---|---|
| **`w76-t14-polish`** | **直接文件重叠 + 组件层重叠** | 1. 改动 `packages/nb-ui/src/components/controls/SegmentedControl.vue` / `.md` / `index.ts`（新增红点 `indicator`）；<br>2. 在本地工作区已移除 `models` 下 `CompactionPage.vue`（1 处）、`ProviderHeader.vue`（1 处）、`ProviderKeyForm.vue`（2 处）共 **4 处**，并重做“服务商与模型”页头为内层进入；<br>3. 改动 `SettingsWindow.vue` / `SettingsPart.vue`（紧邻 `SettingsSide.vue`）。 | `models` 3 文件（4 处）由 `t14` 随分支完成，Batch 1 不重复碰；Batch 0 改 `nb-ui` 与 Batch 1 改 `SettingsSide.vue` 等 `t14` 合入或对齐后再动，避免 `index.ts` 与设置窗冲突。 |
| **`w76-t07-batch1`** | **直接文件重叠（5 文件）+ 同插件相邻（7 文件）** | 1. 已直接移除 `ConversationHost.vue`（L276）中的 `SegmentedControl`；<br>2. 直接改过但仍含 `SegmentedControl` 的 **4 文件（6 标签）**：`AgentDiffView.vue`、`ExternalChatsHost.vue`、`WorkbenchSceneBar.vue`、`WorkbenchTitleBar.vue`（含测量副本）；<br>3. 同包/插件相邻：`nb-agent-ui` 其余 3 文件、`BotStrip.vue`、`theme-editor` 3 文件。 | Batch 1 的顶栏（`WorkbenchTitleBar` / `WorkbenchSceneBar`）与 Batch 7（Agent / Bot）在 `w76-t07-batch1` 合入 `master` 之后再切入，合入后直接以它的新结构为准继续替换。 |
| **`w76-t05-right-3`** | **界面范围重叠（当前无源码 diff）** | 当前分支仅有设计稿（`right-side/seat-3` 与 `right-merged/index.html`），尚无产品代码改动；但实装阶段将重构工作台右栏顶头（`ConversationHost.vue` 对话/本章剧情）、壳层右轨（`WorkbenchTitleBar` / `WorkbenchSceneBar`）及后续左栏 `EntriesPanel.vue` 与 `ArrangeStrands.vue`。 | 右栏与壳层按 `t05` 定稿（无底槽浮纸顶头）推进，Batch 7 与 Batch 1 不抢跑；左栏设定树与跨章伏笔在 Batch 2 / Batch 3 中按同一浮纸控件同步收敛。 |
| *另注：`w00074 t03`* | *外部设计任务重叠* | `AgentRoleModelPicker.vue`（L415 角色/模型、L420 思考档）正在调研开源设计并重画第 5 稿。 | Batch 7 将 `AgentRoleModelPicker.vue` 单列为等待项，直接由 `w00074 t03` 落地。 |

---

## 二、挑出来单列的特例：应改为「下拉」「开关」「进到里面一层」

> 下面 39 处（主仓现存 38 处功能点 + `t14` 未合入 1 处）不该按普通横排小块机械替换，逐一写明一句理由。

### 2.1 应改为「进到里面一层」（19 处，含 1 处 `t14` 未合入）

| 文件与行号 | 现选项 | 理由 | 重叠分支 |
|---|---|---|---|
| *设置“服务商与模型”页头（`t14` 未合入）* | 服务商 / 谁来做 / 保护与压缩 | 切到另外两页时不能让左栏服务商名单消失，从当前页进到里面一层再退回。 | `w76-t14-polish` |
| `neuro-book/.../settings/SettingsSide.vue` L179 | 所有作品 / 本书 | 不是同级切页而是切作用域，应在书名入口钻入本书覆盖层（或改双书封范围卡），保持左栏目录常驻不跳。 | 紧邻 `w76-t14-polish` |
| `neuro-book/.../agent/ConversationHost.vue` L276 | 对话 / 分身（委托单）/ 文件 | 委托单与记忆文件是盖在聊天上的二级内容，进到里面一层并保留返回最轻。 | `w76-t07-batch1`（已移除）、`w76-t05-right-3` |
| `neuro-book/.../bots/BotStrip.vue` L38 | 动态 N 位 Bot | 切的是不同 Bot 的独立工作空间，应收敛进侧栏常驻名单，不用一排头像当切换条。 | 紧邻 `w76-t07-batch1` |
| `neuro-book/.../models/ProviderHeader.vue` L154 | 内置图标 / 上传 / 首字 | 换图标浮层默认直出内置图标网格，上传与首字作次级入口切入，减少顶栏噪声。 | `w76-t14-polish`（已替换） |
| `nb-agent-ui/.../AgentRoleModelPicker.vue` L415 | 按角色 / 按模型 | 选模型浮层首屏应直接给常用项，完整模型清单点进下一层并支持返回，不压高首屏。 | `w00074 t03` 第 5 稿 |
| `neuro-book/.../plot/beats/CausalHubPage.vue` L236 | 因果网 / 伏笔账 / 秘密 / 待定 / 时间轴 | 五块是独立大页面，在岛头摆五段切换会与五景顶栏叠成双层导航，宜以因果网为主层、其余四块按入口钻入并可退回。 | — |
| `neuro-book/.../plot/ForeshadowDrawer.vue` L322 | 伏笔属性 / 节点编排 | 抽屉首屏先改属性并展示节点摘要，点“节点编排（N）”进抽屉内一层带返回，免去顶头大横条。 | — |
| `neuro-book/.../plot/timeline/TimelineSide.vue` L57 | 这一拍 / 未落格 N / 对不上 N | 窄右栏默认聚焦当前拍，未落格与问题清单做成页头轻数字入口点入查看、一键退回。 | — |
| `neuro-book/.../plot/DecisionPopover.vue` L311 | 定案 / 编辑 / 放弃（或编辑 / 取代 / 重开） | 锚定浮层首屏先做主动作，次要动作作为子层入口按需钻入，不把三套表单头全铺开。 | — |
| `neuro-book/.../plot/KnowingCellPopover.vue` L503 | 计划揭示 / 关联待定 | 揭示格浮层首屏直填揭示计划，关联待定收作次级子层按需进入。 | — |
| `neuro-book/.../canon/EntryPropertiesDialog.vue` L137 | 基本信息 / 模块 | 属性窗口首屏放基本信息，模块增删作为内层子视图进入并返回，窗口头更安静。 | — |
| `neuro-book/.../canon/groups/PanelView.vue` L113 | 当前数值本体 / 上限 | 右侧默认展示本体流水，点击卡片里的上限读数钻进上限流水并可返回，比顶上并排更贴数据层次。 | — |
| `nb-reader/.../ShellCommentTabs.vue` L35 | 段评 N / 章评 N | 评论抽屉按触发位置直达对应层，页头只留返回/转看另一层的轻入口，避免无段评时露灰块。 | — |
| `nb-story/.../DrawerCard.vue` L182 & `RecordsTable.vue` L42 | 他知道的 / 关于他的（2 处） | 两份是表结构不同的记录集，下方又紧贴 6 项状态筛选，做成切层入口可彻底消除双层横条叠罗汉。 | — |
| `nb-site-web/.../SurveyEditPage.vue` L615 & L623 | 作答步 / 发送步（宽/窄 2 处） | 预览本身就是两步流，由预览内“下一步 / 返回修改”直接进入下一层，比外挂切换条更真实。 | — |
| `dev-panel/.../NewPage.vue` L143 | 新建 Work / 新建 Task | 两种新建表单结构差异大，选定后进入对应表单层并留顶头切换返回，提交中也不再露出半灰切换条。 | — |

### 2.2 应改为「下拉（`Select` / `DropdownMenu`）」（15 处）

| 文件与行号 | 现选项 | 理由 | 重叠分支 |
|---|---|---|---|
| `neuro-book/.../canon/entry-page/EntryPage.vue` L412 | 跟随 + 主线 / 各世界线（动态 N） | 世界线数量不固定且名称可能很长，页头用轻量下拉选单最稳妥、不撑破胶囊。 | — |
| `neuro-book/.../canon/entries/EntriesPanel.vue` L123 | 不限 + 各分卷（动态 N） | 长篇分卷数不定且卷名偏长，在 260px 窄侧栏筛选浮层里用下拉远比横排紧凑。 | 后续 `w76-t05` 左栏 |
| `neuro-book/.../editor/settings/WritingPage.vue` L108 | 停顿后 / 失焦时 / 切窗时 / 关闭 | 四个偏长的中文短语在设置行里会顶宽右侧，改为 `Select` 正好对齐 `ide-settings` 通过稿。 | — |
| `neuro-book/.../plot/timeline/TimelineToolbar.vue` L88 | 纪元 / 年 / 月 / 日 / 时（最多 5 项） | 窄屏本来就是 `Select`，时间轴工具条控件极多，全宽统一改为轻量下拉既省宽又去掉双套实现。 | — |
| `neuro-book/.../writing/DraftArtifact.vue` L84 | 初稿 / 各修订版本（动态 N） | 多轮改稿后版本号必然超出单行，用带时间与回退标记的版本下拉更清晰。 | — |
| `neuro-book/.../stats/StatsPage.vue` L344 | 近 7 天 / 近 30 天 / 近 1 年 / 全部 | 统计时间窗是低频上下文维度，收进下拉避免和主图表与指标切换争抢视线。 | — |
| `neuro-book/.../radar/RadarMasthead.vue` L275 | 1 天 / 7 天 / 30 天 | 同栏已有频道与榜单选择，对比窗口改为下拉避免顶栏连排三组切换器。 | — |
| `nb-story/.../LedgerPage.vue` L46 & L80 | 动态 N 项资源 / 道具（2 处） | 长篇资源与道具常超十项，横排必然换行爆宽，改用下拉选择具体流水对象。 | — |
| `nb-story/.../RelationsPage.vue` L134 | 力导向 / 同心 / 环形 / 应力 | 图谱排版算法属于低频工具配置，放进工具条下拉把空间留给画布。 | — |
| `nb-story/.../QuestionsPage.vue` L89 | 最近有进展 / 按提出顺序 | 排序不是筛选，与同排 5 项状态筛选并列时改成排序下拉，与 `GalleryPage` 统一。 | — |
| `nb-story/.../ReviseDialog.vue` L118 | 其余 7 种实体种类 | 7 选 1 表单项排成横条既挤又易换行，用标准 `Select` 选目标类别最干脆。 | — |
| `nb-site-novels-web/.../DiscoverFilters.vue` L90 & `AuthorPage.vue` L197 | 最近更新 / 最新上架 / 字数最多（2 处） | 书库与作者页排序改为排序下拉，与下方连载状态和 AI 声明筛选拉开层级。 | — |
| `nb-site-web/.../DashboardPage.vue` L277 | 7 天 / 28 天 / 90 天 | 管理看板时间窗口与本地统计页一致，改用轻下拉更克制。 | — |

*(注：上表共 13 行 / 15 处功能点，涵盖动态 N 项、多于 5 项离散选择器、排序与时间窗。)*

### 2.3 应改为「开关（`Switch`）或单颗双态轻钮」（5 处）

| 文件与行号 | 现选项 | 理由 | 重叠分支 |
|---|---|---|---|
| `neuro-book/.../plot/ForeshadowDrawer.vue` L344 | 持续追踪 / 放弃追踪 | 数据模型本身就是布尔值 `draft.dropped`，改用“持续追踪”开关省去两段冗余文字。 | — |
| `neuro-book/.../plot/beats/StoryBeatArrangeSide.vue` L287 | 全部 / 只看定了 | 侧栏区头很窄，实质是“只看已定”单布尔过滤，改用小开关或单颗轻切钮最利落。 | — |
| `neuro-book/.../plot/timeline/TimelineToolbar.vue` L90 | 历法日期 / 第 N 天 | 实质是“按第 N 天计日”布尔开关（未设第 1 天时禁用并提示原因），减轻工具条拥挤。 | — |
| `nb-workflow-ui/.../WorkflowNodeInspector.vue` L113 | 全部 N / 已标记 M | 检视器空间紧凑，实质是“只看已标记（M）”过滤开关，单颗轻切钮一步到位。 | — |
| `nb-site-novels-web/.../WorkDetailPage.vue` L553 | 正序 / 倒序 | 目录升降序是单维度翻转，一颗带方向图标的轻切钮比两段按钮更轻快。 | — |

---

## 三、全仓分批实施清单（按页面分批，每批独立验收）

统计核对：以下 Batch 0–Batch 10 合计精确覆盖主仓 `master` 全部 **111 文件 / 164 处标签**（0 遗漏、0 重复），每批标明前置依赖、验收方式与并行分支重叠。

### Batch 0 · 基础控件原语与表单底座（前置，1 文件 / 1 处）

- **目标**：在 `packages/nb-ui` 落地 4 个无底槽新原语（浮纸看法切换、单行浮纸筛选含“更多”溢出与 0 条隐藏、分开浮纸表单单选、带刻度线档位组件）并写齐同名 `.md`、单测与 Lab 场景；同步迁移 `nb-form` 通用单选控件。此阶段暂留 `SegmentedControl` 共存，全部业务批完成后在 Batch 10 删除。
- **协调**：等 `w76-t14-polish` 对 `packages/nb-ui/src/components/index.ts` 的导出合入后再接，避免出口冲突。
- **独立验收**：`nb-ui` 与 `nb-form` 单测 + DOM 测试通过；Lab 展示台亮暗 1440/390 与键盘漫游、0 跳动自检通过。

| 文件与行号 | 页面 / 位置 | 现选项 | 目标写法 | 重叠分支 |
|---|---|---|---|---|
| `packages/nb-form/src/vue/controls/ChoiceControl.vue` L41 | 声明式表单单选字段（`widget="segmented"`） | 动态 2–5 项 | **定值（甲·表单）** | — |

---

### Batch 1 · 工作台顶栏、设置窗口与外观（17 文件 / 24 处，含 1 测量副本）

- **协调**：
  - `models` 3 文件（4 处）已在 `w76-t14-polish` 本地移除，直接由 `t14` 收口、本批不重复动；
  - `WorkbenchTitleBar`、`WorkbenchSceneBar` 与 `w76-t07-batch1` 直接重叠（且顶栏右轨关联 `w76-t05-right-3`），待 `w76-t07-batch1` 合入后再改；
  - `SettingsSide.vue` 紧邻 `w76-t14-polish` 的 `SettingsWindow.vue`，待 `t14` 合入后同步落地；
  - 其余 10 个独立设置与主题页（`editor` / `projects` / `network` / `mcp-server` / `web-tools` / `onboarding` / `feedback` / `theme-editor`）零冲突，可随 Batch 0 完成后立刻开干。
- **独立验收**：截取工作台场景/IDE 顶栏、设置窗口（外观/写作/作品/网络/MCP/联网/反馈）及引导页亮暗 + 390 前后并排图；跑受影响 DOM/e2e 用例。

| 文件与行号 | 页面 / 位置 | 现选项 | 目标写法 | 重叠分支 |
|---|---|---|---|---|
| `packages/neuro-book/src/plugins/workbench/web/components/WorkbenchSceneBar.vue` L186 | 场景模式顶栏五景 | 最多 5 景（带图标） | **换看法（甲）**（无底槽浮纸景签，超出收更多） | `w76-t07-batch1`、`w76-t05-right-3` |
| `packages/neuro-book/src/plugins/workbench/web/components/WorkbenchSceneBar.vue` L235 | 场景模式顶栏模式切换 | 2 项：场景 / IDE | **换看法（甲）** | `w76-t07-batch1`、`w76-t05-right-3` |
| `packages/neuro-book/src/plugins/workbench/web/components/WorkbenchTitleBar.vue` L554 | IDE 模式顶栏模式切换 | 2 项：场景 / IDE | **换看法（甲）** | `w76-t07-batch1`、`w76-t05-right-3` |
| `packages/neuro-book/src/plugins/workbench/web/components/WorkbenchTitleBar.vue` L596 | IDE 顶栏隐藏测量副本 | 同 L554 | *同步替换测量副本* | `w76-t07-batch1` |
| `packages/neuro-book/src/plugins/settings/web/components/SettingsSide.vue` L179 | 设置左栏作品范围 | 2 项：所有作品 / 本书 | **进到里面一层**（或双书封范围卡，与 `t14` 统筹） | 紧邻 `w76-t14-polish` |
| `packages/neuro-book/src/plugins/workbench/web/components/theme-editor/ThemeSettingsPage.vue` L74 | 设置·外观·主题明暗 | 3 项：亮 / 暗 / 跟随系统 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/workbench/web/components/theme-editor/ThemeEditor.vue` L285 | 主题编辑器明暗预览 | 2 项：亮色 / 暗色（带图标） | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/workbench/web/components/theme-editor/ThemeEditor.vue` L355 | 主题编辑器基底 | 2 项：NeuroBook / macOS | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/workbench/web/components/theme-editor/ThemeEditorScene.vue` L118 | 主题编辑器载入指示 | 4 项：进度条 / 三点 / 脉冲 / 翻页 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/workbench/web/components/theme-editor/ThemeEditorScene.vue` L127 | 主题编辑器场景预览态 | 3 项：跟随 / 空闲 / 工作中 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/onboarding/web/components/StepAppearance.vue` L123 | 首次引导·明暗 | 3 项：亮 / 暗 / 跟随系统 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/onboarding/web/components/StepAppearance.vue` L133 | 首次引导·语言 | 2 项：简体中文 / English | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/editor/web/components/settings/TypographyPage.vue` L77 | 设置·外观·正文字体 | 4 项：跟随主题 / 宋体 / 楷体 / 黑体 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/editor/web/components/settings/WritingPage.vue` L108 | 设置·写作·自动保存 | 4 项：停顿后 / 失焦时 / 切窗时 / 关闭 | **下拉（`Select`）** | — |
| `packages/neuro-book/src/plugins/projects/web/components/WorksSettingsPage.vue` L135 | 设置·作品·启动打开 | 2 项：上次的作品 / 书架 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/network/web/components/NetworkPage.vue` L233 | 设置·网络·代理方式 | 3 项：跟随系统 / 自定义 / 直连 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/mcp-server/web/components/McpServerPage.vue` L174 | 设置·外部 Agent·接入 | 2 项：地址接入 / 命令接入 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/web-tools/web/components/SearchSettingsPage.vue` L260 | 设置·联网·搜索服务商 | 2 项：DeepSeek / Tavily | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/web-tools/web/components/SearchSettingsPage.vue` L313 | 设置·联网·搜索深度 | 2 项：基础 / 深度 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/feedback/web/components/IssueSettingRow.vue` L54 | 设置·反馈·遇错上报 | 2 项：自动附带 / 从不（可空选） | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/models/web/components/CompactionPage.vue` L52 | 设置·模型·对话压缩 | 3 项：留余量 / 按比例 / 按 Token | **定值（甲·表单）** | `w76-t14-polish`（已移除） |
| `packages/neuro-book/src/plugins/models/web/components/connect/ProviderKeyForm.vue` L109 | 接入模型·本机软件 | 3 项：Ollama / LM Studio / vLLM | **定值（甲·表单）** | `w76-t14-polish`（已移除） |
| `packages/neuro-book/src/plugins/models/web/components/connect/ProviderKeyForm.vue` L112 | 接入模型·服务商地区 | 2 项：国内 / 国际（或地区列） | **定值（甲·表单）** | `w76-t14-polish`（已移除） |
| `packages/neuro-book/src/plugins/models/web/components/ProviderHeader.vue` L154 | 服务商·换图标弹窗 | 3 项：内置图标 / 上传 / 首字 | **进到里面一层**（由 `t14` 收口） | `w76-t14-polish`（已替换） |

---

### Batch 2 · 设定系统（`canon`：图鉴墙、条目页、侧栏、历法与就地编辑）（11 文件 / 16 处）

- **依赖**：单行筛选原稿 `artifacts/filter-review/filter.html#a-1200`（已定）。
- **协调**：`EntriesPanel.vue` 位于工作台左栏，与 `w76-t05` 后续左栏整理相关，但当前无代码冲突，可作为单行筛选样板率先落地。
- **独立验收**：设定图鉴墙 1200 / 1000 / 700 / 390 单行筛选与“更多”回显实测；条目页模块轻轨、就地编辑意图、属性窗口、数值流水与历法编辑全套前后对比图。

| 文件与行号 | 页面 / 位置 | 现选项 | 目标写法 | 重叠分支 |
|---|---|---|---|---|
| `packages/neuro-book/src/plugins/canon/web/components/gallery/GalleryPage.vue` L96 | 设定图鉴墙·种类筛选 | 动态 1+N 项（通常 8 项，带条数） | **筛选（甲·单行）**（0 条不现，超出收更多） | — |
| `packages/neuro-book/src/plugins/canon/web/components/entries/EntriesPanel.vue` L101 | 设定侧栏·组织方式 | 2 项：按树 / 按种类 | **换看法（甲）** | 后续 `w76-t05` 左栏 |
| `packages/neuro-book/src/plugins/canon/web/components/entries/EntriesPanel.vue` L119 | 设定侧栏浮层·按种类 | 动态 1+N 项（带条数） | **筛选（甲·单行）**（0 条不现，超出收更多） | 后续 `w76-t05` 左栏 |
| `packages/neuro-book/src/plugins/canon/web/components/entries/EntriesPanel.vue` L123 | 设定侧栏浮层·按分卷 | 动态 1+N 项（分卷名） | **下拉（`Select`）** | 后续 `w76-t05` 左栏 |
| `packages/neuro-book/src/plugins/canon/web/components/entries/EntriesPanel.vue` L127 | 设定侧栏浮层·出场态 | 3 项：不限 / 已出场 / 未出场 | **筛选（甲·单行）** | 后续 `w76-t05` 左栏 |
| `packages/neuro-book/src/plugins/canon/web/components/entry-page/EntryPage.vue` L412 | 条目页头·世界线视角 | 动态 1+N 项：跟随 + 各线 | **下拉（`Select`）** | — |
| `packages/neuro-book/src/plugins/canon/web/components/entry-page/EntryRail.vue` L73 | 条目页轻轨·模块看法 | 3 项：整理 / 给 Agent 看 / 原文 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/canon/web/components/entry-page/EntryPropertiesDialog.vue` L137 | 条目属性对话框分页 | 2 项：基本信息 / 模块 | **进到里面一层** | — |
| `packages/neuro-book/src/plugins/canon/web/components/groups/PanelView.vue` L113 | 条目数值·本体/上限 | 2 项：数值本体 / 上限 | **进到里面一层** | — |
| `packages/neuro-book/src/plugins/canon/web/components/text/EntryTextEditor.vue` L317 | 条目正文·编辑模式 | 2 项：富文本 / 源文字 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/canon/web/components/calendar/CalendarEditor.vue` L309 | 历法编辑·模式 | 2 项：表单 / 源文字（可禁用） | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/canon/web/components/editing/ConfirmBar.vue` L160 | 就地编辑（bar）·意图 | 2 项：从最初起 / 从第 N 章起 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/canon/web/components/editing/ConfirmBar.vue` L169 | 就地编辑（drawer）·意图 | 2 项：从最初起 / 从第 N 章起 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/canon/web/components/editing/ConfirmBar.vue` L245 | 就地编辑（inline）·意图 | 2 项：从最初起 / 从第 N 章起 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/canon/web/components/editing/ElementDialog.vue` L96 | 列表元素弹窗·意图 | 2 项：修改初始 / 记为剧情变更 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/canon/web/components/entry-page/EntryPageHost.vue` L2474 | 删除元素确认·意图 | 2 项：修改初始 / 记为剧情变更 | **定值（甲·表单）** | — |

---

### Batch 3 · 剧情编排与因果网（`plot/beats`）（9 文件 / 18 处）

- **协调**：`ArrangeStrands.vue`（跨章伏笔）与 `w76-t05` 后续工作相关，但当前无代码冲突，直接按甲统一替换。
- **独立验收**：因果景入口钻层、因果网排布与 1–3 层刻度线、章节编排宽/窄视图与未讲拍筛选、编辑拍与视角弹窗全套前后截图与 plot DOM 测试。

| 文件与行号 | 页面 / 位置 | 现选项 | 目标写法 | 重叠分支 |
|---|---|---|---|---|
| `packages/neuro-book/src/plugins/plot/web/components/beats/CausalHubPage.vue` L236 | 因果景岛头五大子页 | 5 项：因果网 / 伏笔账 / 秘密 / 待定 / 时间轴 | **进到里面一层** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatNet.vue` L5997 | 因果景岛头·网图方向 | 2 项：横向 / 纵向 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatNet.vue` L6106 | 独立网图工具条·方向 | 3 项：自动 / 横向 / 纵向 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatNet.vue` L6591 | 网图选中栏·上下游 | 3 项：直接 / 上游 / 下游 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatNet.vue` L6593 | 网图选中栏·追溯层数 | 3 项：1 层 / 2 层 / 3 层 | **档位（乙·刻度线）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatNetSide.vue` L309 | 网图侧栏·命中呈现 | 3 项：标亮 / 淡化其余 / 只看这些 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatNetSide.vue` L558 | 网图侧栏·上下游 | 3 项：直接 / 上游 / 下游 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatNetSide.vue` L560 | 网图侧栏·追溯层数 | 3 项：1 层 / 2 层 / 3 层 | **档位（乙·刻度线）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatNetEdit.vue` L411 | 编辑一拍·确定度 | 2 项：定了 / 设想 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatNetTimeField.vue` L152 | 时间栏·已有锚点起止 | 2 项：开始 / 结束 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatNetTimeField.vue` L218 | 时间栏·新建锚点起止 | 2 项：开始 / 结束 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatArrange.vue` L3823 | 章节编排宽顶栏·方向 | 3 项：自动 / 横排 / 纵排 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatArrange.vue` L3825 | 章节编排宽顶栏·版式 | 2 项：单列 / 按视角 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatArrange.vue` L3916 | 章节编排窄浮层·方向 | 3 项：自动 / 横排 / 纵排 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatArrange.vue` L3920 | 章节编排窄浮层·版式 | 2 项：单列 / 按视角 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatArrangePovEdit.vue` L273 | 编辑视角·关联类型 | 3 项：人物 / 地点 / 主题 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatArrangeSide.vue` L287 | 未讲之拍侧栏·筛选 | 2 项：全部 / 只看定了 | **开关（`Switch`）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/beats/ArrangeStrands.vue` L221 | 跨章伏笔·比例尺 | 2 项：同轴 / 全书压缩 | **换看法（甲）** | 后续 `w76-t05` 伏笔底条 |

---

### Batch 4 · 伏笔、秘密矩阵、待定与时间轴（`plot` 其余 11 文件 / 17 处）

- **无分支冲突**，可与 Batch 3 并行或紧随其后完成。
- **独立验收**：伏笔脉络轴 + 抽屉钻层与新建窗、秘密矩阵单行筛选 + 揭示浮层、待定页单行筛选 + 处理浮层、时间轴工具条 + 右栏钻层 + 分叉窗口前后对比图与 DOM 测试。

| 文件与行号 | 页面 / 位置 | 现选项 | 目标写法 | 重叠分支 |
|---|---|---|---|---|
| `packages/neuro-book/src/plugins/plot/web/components/ForeshadowToolbar.vue` L60 | 伏笔脉络轴·透视维度 | 3 项：按卷 / 按人物 / 按物件 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/ForeshadowCreateWindow.vue` L98 | 新建伏笔·重要程度 | 3 项：主线 / 支线 / 细节 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/ForeshadowCreateWindow.vue` L103 | 新建伏笔·落点 | 2 项：排进章节 / 先放待排（可禁用） | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/ForeshadowDrawer.vue` L322 | 伏笔抽屉·属性/节点 | 2 项：伏笔属性 / 节点编排（带数） | **进到里面一层** | — |
| `packages/neuro-book/src/plugins/plot/web/components/ForeshadowDrawer.vue` L339 | 伏笔抽屉·重要程度 | 3 项：主线 / 支线 / 细节 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/ForeshadowDrawer.vue` L344 | 伏笔抽屉·追踪意图 | 2 项：持续追踪 / 放弃追踪 | **开关（`Switch`）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/ForeshadowDrawer.vue` L425 | 伏笔抽屉·节点挂载 | 2 项：挂在章纲 / 挂在一拍（可禁用） | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/SecretsPage.vue` L416 | 秘密矩阵·知情分段 | 4 项：全部 / 仅读者知 / 读者不知 / 无计划 | **筛选（甲·单行）**（0 条不现） | — |
| `packages/neuro-book/src/plugins/plot/web/components/KnowingCellPopover.vue` L503 | 秘密格浮层·计划/待定 | 2 项：计划揭示 / 关联待定 | **进到里面一层** | — |
| `packages/neuro-book/src/plugins/plot/web/components/DecisionsPage.vue` L269 | 待定与约束·状态筛选 | 4 项：待定 / 已定 / 已结束 / 全部（带数） | **筛选（甲·单行）**（0 条不现） | — |
| `packages/neuro-book/src/plugins/plot/web/components/DecisionPopover.vue` L311 | 待定浮层·处理动作 | 2–3 项：定案/编辑/放弃 或 编辑/取代/重开 | **进到里面一层** | — |
| `packages/neuro-book/src/plugins/plot/web/components/timeline/TimelineToolbar.vue` L88 | 时间轴工具条·刻度 | 最多 5 项：纪元 / 年 / 月 / 日 / 时 | **下拉（`Select`）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/timeline/TimelineToolbar.vue` L90 | 时间轴工具条·计日写法 | 2 项：历法日期 / 第 N 天（可禁用） | **开关（`Switch`）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/timeline/TimelineSide.vue` L57 | 时间轴右栏·三清单 | 3 项：这一拍 / 未落格 N / 对不上 N | **进到里面一层** | — |
| `packages/neuro-book/src/plugins/plot/web/components/timeline/TimelineWhen.vue` L133 | 写时间说法·输入方式 | 2 项：打一句中文 / 逐格填表单 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/timeline/ForkWindow.vue` L220 | 建/改分叉·分叉类型 | 4 项：回溯 / 支线 / 梦境 / 假想（带图标） | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/plot/web/components/timeline/ForkWindow.vue` L255 | 建/改分叉·分叉去向 | 3 项：继续并行 / 回到母线 / 终止 | **定值（甲·表单）** | — |

---

### Batch 5 · 书架、开书、写作、搜索、导出、历史、统计与反馈（13 文件 / 17 处）

- **无分支冲突**，全部为互相独立的浮窗或整页，验收面干净。
- **独立验收**：逐页截前后对比图（书架、模板建书、一起开书、全书查找替换、导出成书台、版本历史、候选稿与写本章、统计页、写反馈与问卷 1–5 刻度线、JSON 查看器）+ 受影响 DOM 测试。

| 文件与行号 | 页面 / 位置 | 现选项 | 目标写法 | 重叠分支 |
|---|---|---|---|---|
| `packages/neuro-book/src/plugins/projects/web/components/BookshelfPage.vue` L177 | 书架页·视图 | 2 项：卡片 / 列表 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/projects/web/components/TemplateStudioDialog.vue` L373 | 模板建书台·分类筛选 | 3–4 项：全部 / 小说 / 样例 / 扩展 | **筛选（甲·单行）** | — |
| `packages/neuro-book/src/plugins/book-opening/web/components/BookOpening.vue` L174 | 一起开书·模式 | 2 项：一起构思 / 自己填 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/book-opening/web/components/WorldSheet.vue` L37 | 一起开书·世界地貌 | 5 项：云屿 / 潮雾 / 夜塔 / 琥珀沙海 / 霜玉 | **定值（甲·表单）**（单行浮纸，窄屏收更多） | — |
| `packages/neuro-book/src/plugins/search/web/components/SearchPanel.vue` L864 | 全书查找·命中域筛选 | 4 项：全部 / 章节 / 设定 / 拍（带数） | **筛选（甲·单行）**（0 条不现） | — |
| `packages/neuro-book/src/plugins/search/web/components/SearchPanel.vue` L875 | 全书查找·引号范围 | 3 项：不限 / 引号内 / 引号外 | **筛选（甲·单行）** | — |
| `packages/neuro-book/src/plugins/export/web/components/ExportDialog.vue` L763 | 作品导出·范围 | 3 项：全书 / 自选章节 / 当前章（可禁用） | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/export/web/components/ExportDialog.vue` L879 | 作品导出·格式二选一 | 2 项：格式声明的版式选项 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/history/web/components/VersionWindow.vue` L135 | 版本历史·看法 | 2 项：与现在对照 / 读全文 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/writing/web/components/DraftArtifact.vue` L84 | 候选稿·修订版本 | 动态 N 份版本（含回退态） | **下拉（`Select`）** | — |
| `packages/neuro-book/src/plugins/writing/web/components/StartDraftDialog.vue` L118 | 写这一章·质量档位 | 2 项：快速直出 / 精修审稿 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/stats/web/components/StatsPage.vue` L344 | 统计页·时间范围 | 4 项：近 7 天 / 近 30 天 / 近 1 年 / 全部 | **下拉（`Select`）** | — |
| `packages/neuro-book/src/plugins/stats/web/components/StatsPage.vue` L423 | 统计页·图表指标 | 3 项：Token / 费用 / 请求数 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/stats/web/components/StatsPage.vue` L424 | 统计页·图表类型 | 2 项：折线 / 柱状 | **换看法（甲）** | — |
| `packages/neuro-book/src/plugins/feedback/web/components/ComposeStep.vue` L64 | 写反馈·类别 | 3 项：问题 / 建议 / 其他 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/feedback/web/components/SurveyQuestion.vue` L136 | 问卷作答·1–5 评分 | 5 项：1–5（原 `variant="keys"`） | **档位（乙·刻度线）** | — |
| `packages/neuro-book/src/ui/JsonViewer.vue` L182 | 通用 JSON 查看器模式 | 3 项：文本 / 树形 / 表格（仅图标） | **换看法（甲）** | — |

---

### Batch 6 · 扫榜（`radar`）与角色扮演（`roleplay`）（7 文件 / 11 处）

- **无分支冲突**，两插件自成一体。
- **独立验收**：扫榜顶条、字数筛、手工录入/导出/三栏拆书弹窗 + 角色扮演执笔台与规则弹窗前后对比图与插件 DOM 测试。

| 文件与行号 | 页面 / 位置 | 现选项 | 目标写法 | 重叠分支 |
|---|---|---|---|---|
| `packages/neuro-book/src/plugins/radar/web/components/RadarMasthead.vue` L257 | 扫榜顶条·频道筛选 | 3 项：全部 / 男频 / 女频 | **筛选（甲·单行）** | — |
| `packages/neuro-book/src/plugins/radar/web/components/RadarMasthead.vue` L275 | 扫榜顶条·对比天数 | 3 项：1 天 / 7 天 / 30 天 | **下拉（`Select`）** | — |
| `packages/neuro-book/src/plugins/radar/web/components/RadarWorksTable.vue` L444 | 扫榜作品表·字数段 | 4 项：全部字数 / 幼苗 / 连载中段 / 长篇 | **筛选（甲·单行）** | — |
| `packages/neuro-book/src/plugins/radar/web/components/RadarDialogs.vue` L180 | 手工录入·频道 | 3 项：男频 / 女频 / 综合 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/radar/web/components/RadarDialogs.vue` L194 | 手工录入·覆盖范围 | 2 项：整榜 / 摘录 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/radar/web/components/RadarDialogs.vue` L459 | 扫榜导出·格式 | 3 项：Markdown 简报 / CSV / JSON | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/radar/web/components/RadarDialogs.vue` L466 | 扫榜导出·范围 | 2 项：当前页 / 全部匹配 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/radar/web/components/RadarTriptychDialog.vue` L378 | 三栏拆书·批注类型 | 3 项：我的判断 / 反例 / 待核实 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/roleplay/web/components/PlayMode.vue` L17 | 角色扮演·写作/推演 | 2 项：写正文 / 先推演 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/roleplay/web/components/RulesDialog.vue` L166 | 正则规则·生效阶段 | 3 项：回复 / 输入 / 显示 | **定值（甲·表单）** | — |
| `packages/neuro-book/src/plugins/roleplay/web/components/StageComposer.vue` L55 | 执笔台·发言身份 | 2 项：角色发言 / 导演指令 | **定值（甲·表单）** | — |

---

### Batch 7 · Agent 对话、Bot 与工作流视图（9 文件 / 11 处）

- **协调（高重叠批，务必排在相关分支合入后）**：
  - `ConversationHost.vue` 已在 `w76-t07-batch1` 移除分段条，并与 `w76-t05-right-3` 右栏重做衔接；
  - `ExternalChatsHost.vue`、`AgentDiffView.vue` 在 `w76-t07-batch1` 有直接改动，等其合入后再替换；
  - `AgentRoleModelPicker.vue`（2 处）随 `w00074 t03` 第 5 稿另行重画，不在此批先改；
  - `nb-workflow-ui`（2 文件 / 2 处）零冲突，可独立先行验收。
- **独立验收**：外部对话、Bot 页、分支树、审批 Diff、切模式向导与工作流运行视图前后对比图 + `nb-agent-ui` / `nb-workflow-ui` 测试。

| 文件与行号 | 页面 / 位置 | 现选项 | 目标写法 | 重叠分支 |
|---|---|---|---|---|
| `packages/neuro-book/src/plugins/agent/web/ConversationHost.vue` L276 | 对话顶头·聊天/分身 | 2 项：对话 / 分身（带待办数） | **进到里面一层**（由 `t07` / `t05` 收口） | `w76-t07-batch1`（已移除）、`w76-t05-right-3` |
| `packages/neuro-book/src/plugins/agent/web/ExternalChatsHost.vue` L112 | 外部对话·引擎选择 | 2 项：Codex / Antigravity（带图标） | **定值（甲·表单）** | `w76-t07-batch1` |
| `packages/neuro-book/src/plugins/bots/web/components/BotStrip.vue` L38 | Bot 页顶·Bot 切换 | 动态 N 位 Bot | **进到里面一层**（收敛进常驻名单） | 紧邻 `w76-t07-batch1` |
| `packages/nb-agent-ui/src/vue/composer/AgentRoleModelPicker.vue` L415 | 选模型浮层·角色/模型 | 2 项：按角色 / 按模型 | **进到里面一层**（交 `w00074 t03` 第 5 稿） | `w00074 t03`、紧邻 `w76-t07-batch1` |
| `packages/nb-agent-ui/src/vue/composer/AgentRoleModelPicker.vue` L420 | 选模型浮层·思考档 | 3–6 项：关 / 低 / 中 / 高 / 极高 | **档位（乙·刻度线）**（交 `w00074 t03` 第 5 稿） | `w00074 t03`、紧邻 `w76-t07-batch1` |
| `packages/nb-agent-ui/src/vue/panels/AgentSessionTree.vue` L213 | 会话分支树·看法 | 2 项：列表 / 图 | **换看法（甲）** | 紧邻 `w76-t07-batch1` |
| `packages/nb-agent-ui/src/vue/panels/AgentSessionTree.vue` L217 | 会话分支树·节点筛选 | 4 项：默认 / 隐藏工具 / 仅用户 / 全部 | **筛选（甲·单行）** | 紧邻 `w76-t07-batch1` |
| `packages/nb-agent-ui/src/vue/wizard/AgentDiffView.vue` L66 | 审批 Diff·看法 | 2 项：行内 / 并排 | **换看法（甲）** | `w76-t07-batch1` |
| `packages/nb-agent-ui/src/vue/wizard/AgentModeSwitchWizard.vue` L71 | 模式切换向导·审批档 | 2–4 项审批模式 | **定值（甲·表单）** | 紧邻 `w76-t07-batch1` |
| `packages/nb-workflow-ui/src/vue/WorkflowRunShell.vue` L161 | 工作流运行·主视图 | 2 项：拓扑图 / 时间线 | **换看法（甲）** | — |
| `packages/nb-workflow-ui/src/vue/WorkflowNodeInspector.vue` L113 | 节点检视器·子项筛选 | 2 项：全部 / 已标记（带数） | **开关（`Switch`）** | — |

---

### Batch 8 · 剧情图谱查看器（`packages/nb-story`，11 文件 / 18 处）

- **无分支冲突**，独立查看器包，适合一次性整体改造并整包验收。
- **独立验收**：全书图、数值台账、悬念、关系图、待确认、时间线、抽屉人物卡与宽表、改类别弹窗前后对比图 + `nb-story` 测试。

| 文件与行号 | 页面 / 位置 | 现选项 | 目标写法 | 重叠分支 |
|---|---|---|---|---|
| `packages/nb-story/src/web/pages/BookGraphPage.vue` L87 | 全书图·排布 | 2 项：按章节 / 按关联 | **换看法（甲）** | — |
| `packages/nb-story/src/web/pages/BookGraphPage.vue` L89 | 全书图·情节粒度 | 2 项：按主线 / 逐段情节 | **换看法（甲）** | — |
| `packages/nb-story/src/web/pages/LedgerPage.vue` L46 | 数值页·选择资源 | 动态 N 项资源 | **下拉（`Select`）** | — |
| `packages/nb-story/src/web/pages/LedgerPage.vue` L72 | 数值页·任务状态 | 2 项：进行中 / 已完成 | **筛选（甲·单行）** | — |
| `packages/nb-story/src/web/pages/LedgerPage.vue` L80 | 数值页·选择道具 | 动态 N 项道具 | **下拉（`Select`）** | — |
| `packages/nb-story/src/web/pages/QuestionsPage.vue` L88 | 悬念页·状态筛选 | 5 项：没解开 / 未解 / 有进展 / 已解 / 全部 | **筛选（甲·单行）**（0 条不现） | — |
| `packages/nb-story/src/web/pages/QuestionsPage.vue` L89 | 悬念页·排序 | 2 项：最近有进展 / 按提出顺序 | **下拉（`Select`）** | — |
| `packages/nb-story/src/web/pages/RelationsPage.vue` L134 | 关系图·排版算法 | 4 项：力导向 / 同心 / 环形 / 应力 | **下拉（`Select`）** | — |
| `packages/nb-story/src/web/pages/RevisionsPage.vue` L68 | 待确认页·来源筛选 | 4 项：全部 / 马甲核对 / 抽取候选 / 我的 | **筛选（甲·单行）** | — |
| `packages/nb-story/src/web/pages/TimelinePage.vue` L45 | 时间线·排法 | 2 项：按故事时间 / 按章节 | **换看法（甲）** | — |
| `packages/nb-story/src/web/shell/CardRelations.vue` L62 | 人物卡·关系类别 | 5 项：人物 / 组织 / 物品 / 地点 / 其他（带数） | **筛选（甲·单行）**（0 条不现） | — |
| `packages/nb-story/src/web/shell/DrawerCard.vue` L182 | 抽屉人物卡·记录类 | 2 项：他知道的 N / 关于他的 N | **进到里面一层** | — |
| `packages/nb-story/src/web/shell/DrawerCard.vue` L183 | 抽屉人物卡·知情状态 | 6 项：全部 / 知道 / 认为 / 怀疑 / 听说 / 不知道 | **筛选（甲·单行）**（0 条不现，超出收更多） | — |
| `packages/nb-story/src/web/shell/RecordsTable.vue` L42 | 主区记录宽表·记录类 | 2 项：他知道的 / 关于他的 | **进到里面一层** | — |
| `packages/nb-story/src/web/shell/RecordsTable.vue` L43 | 主区记录宽表·知情态 | 6 项：全部 / 知道 / 认为 / 怀疑 / 听说 / 不知道 | **筛选（甲·单行）**（0 条不现，超出收更多） | — |
| `packages/nb-story/src/web/shell/RelationDetail.vue` L65 | 关系详情·说法类别 | 4 项：全部 / 关系 / 态度 / 其他（带数） | **筛选（甲·单行）**（0 条不现） | — |
| `packages/nb-story/src/web/shell/ReviseDialog.vue` L118 | 修订弹窗·改实体种类 | 7 项：其余 7 种种类 | **下拉（`Select`）** | — |
| `packages/nb-story/src/web/shell/ReviseDialog.vue` L130 | 修订弹窗·把握 | 2 项：可能是（候选）/ 就是（确定） | **定值（甲·表单）** | — |

---

### Batch 9 · 独立 Web 包与工具站（可分 4 小批各自独立验收，19 文件 / 28 处）

四个包零分支冲突、互不依赖，可按需拆分提交与验收：

#### Batch 9a · 阅读器（`packages/nb-reader`，2 文件 / 8 处）
- **独立验收**：桌面 Aa 浮层与 390 手机底部抽屉前后对比（4 组刻度线档位 + 3 组定值 + 评论抽屉钻层）+ `nb-reader` 测试。

| 文件与行号 | 页面 / 位置 | 现选项 | 目标写法 | 重叠分支 |
|---|---|---|---|---|
| `packages/nb-reader/src/vue/ReaderSettings.vue` L177 | 阅读设置·阅读方式 | 2–3 项：滚动 / 单页 / 双页 | **定值（甲·表单）** | — |
| `packages/nb-reader/src/vue/ReaderSettings.vue` L209 | 阅读设置·字号 | 4 项：16 / 17 / 19 / 21 | **档位（乙·刻度线）** | — |
| `packages/nb-reader/src/vue/ReaderSettings.vue` L239 | 阅读设置·行距 | 4 项：1.65 / 1.85 / 2.05 / 2.20 | **档位（乙·刻度线）** | — |
| `packages/nb-reader/src/vue/ReaderSettings.vue` L254 | 阅读设置·段距 | 3 项：紧凑 / 适中 / 宽松 | **档位（乙·刻度线）** | — |
| `packages/nb-reader/src/vue/ReaderSettings.vue` L269 | 阅读设置·正文列宽 | 3 项：窄 / 适中 / 宽 | **档位（乙·刻度线）** | — |
| `packages/nb-reader/src/vue/ReaderSettings.vue` L284 | 阅读设置·字体 | 3 项：宋体 / 楷体 / 黑体 | **定值（甲·表单）** | — |
| `packages/nb-reader/src/vue/ReaderSettings.vue` L326 | 阅读设置·章扉版式 | 2 项：居中 / 居左 | **定值（甲·表单）** | — |
| `packages/nb-reader/src/vue/shell/ShellCommentTabs.vue` L35 | 评论面板·段评/章评 | 2 项：段评 N / 章评 N（可禁用） | **进到里面一层** | — |

#### Batch 9b · 小说站与写作台（`packages/nb-site-novels-web`，6 文件 / 8 处）
- **独立验收**：发现页（桌面与 390 筛抽屉）、作者主页、作品目录、导入弹窗、写作台 AI 声明与对齐微条前后对比 + `nb-site-novels-web` 测试。

| 文件与行号 | 页面 / 位置 | 现选项 | 目标写法 | 重叠分支 |
|---|---|---|---|---|
| `packages/nb-site-novels-web/src/components/discover/DiscoverFilters.vue` L90 | 发现页·排序 | 3 项：最近更新 / 最新上架 / 字数最多 | **下拉（`Select`）** | — |
| `packages/nb-site-novels-web/src/components/discover/DiscoverFilters.vue` L94 | 发现页·连载状态 | 5 项：全部 / 连载中 / 已完结 / 暂停 / 弃坑 | **筛选（甲·单行）** | — |
| `packages/nb-site-novels-web/src/components/discover/DiscoverFilters.vue` L98 | 发现页·AI 声明 | 4 项：全部 / 人工 / AI 辅助 / AI 生成 | **筛选（甲·单行）** | — |
| `packages/nb-site-novels-web/src/components/ImportDialog.vue` L641 | 导入弹窗·初始状态 | 2 项：先存草稿 / 直接发布（可禁用） | **定值（甲·表单）** | — |
| `packages/nb-site-novels-web/src/components/studio/StudioEditorOverlays.vue` L405 | 写作台微条·段落对齐 | 4 项：左 / 中 / 右 / 两端（仅图标） | **定值（甲·表单）**（图标浮纸四键） | — |
| `packages/nb-site-novels-web/src/pages/AuthorPage.vue` L197 | 作者主页·排序 | 2 项：最近更新 / 按字数 | **下拉（`Select`）** | — |
| `packages/nb-site-novels-web/src/pages/StudioHomePage.vue` L551 | 写作台·AI 披露 | 3 项：人工 / AI 辅助 / AI 生成 | **定值（甲·表单）** | — |
| `packages/nb-site-novels-web/src/pages/WorkDetailPage.vue` L553 | 作品目录·正倒序 | 2 项：正序 / 倒序 | **开关（单颗升降序轻钮）** | — |

#### Batch 9c · 官方站管理面板（`packages/nb-site-web`，6 文件 / 7 处）
- **独立验收**：注册码、用户、反馈列表单行筛选、看板天数下拉、出题页两步预览与 1–5 评分刻度线前后对比 + `nb-site-web` 测试。

| 文件与行号 | 页面 / 位置 | 现选项 | 目标写法 | 重叠分支 |
|---|---|---|---|---|
| `packages/nb-site-web/src/pages/admin/CodesPage.vue` L204 | 管理·注册码筛选 | 4 项：全部 / 可用 / 用完或过期 / 已停用 | **筛选（甲·单行）**（0 条不现） | — |
| `packages/nb-site-web/src/pages/admin/UsersPage.vue` L175 | 管理·用户筛选 | 4 项：全部 / 管理员 / 已封禁 / 邮箱待验 | **筛选（甲·单行）**（0 条不现） | — |
| `packages/nb-site-web/src/pages/admin/MessagesPage.vue` L232 | 管理·反馈类别筛选 | 4 项：全部 / 问题 / 建议 / 其他 | **筛选（甲·单行）** | — |
| `packages/nb-site-web/src/pages/admin/DashboardPage.vue` L277 | 管理·看板统计天数 | 3 项：7 天 / 28 天 / 90 天 | **下拉（`Select`）** | — |
| `packages/nb-site-web/src/pages/admin/SurveyEditPage.vue` L615 | 管理·出题宽屏预览步 | 2 项：作答步 / 发送步 | **进到里面一层** | — |
| `packages/nb-site-web/src/pages/admin/SurveyEditPage.vue` L623 | 管理·出题窄屏预览步 | 2 项：作答步 / 发送步 | **进到里面一层** | — |
| `packages/nb-site-web/src/pages/admin/surveys/SurveyPreview.vue` L76 | 管理·问卷评分预览 | 5 项：1–5（原 `variant="keys"`） | **档位（乙·刻度线）** | — |

#### Batch 9d · 开发者面板（`packages/dev-panel`，5 文件 / 5 处）
- **独立验收**：产物评审页视口与灯箱对比、文档页渲染/差异、新建 Work/Task 与 Markdown 编辑器前后对比 + `dev-panel` 测试。

| 文件与行号 | 页面 / 位置 | 现选项 | 目标写法 | 重叠分支 |
|---|---|---|---|---|
| `packages/dev-panel/src/web/pages/ArtifactPage.vue` L821 | 产物页顶栏·视口宽 | 3 项：自适应 / 1440 / 390（仅图标） | **换看法（甲）**（图标浮纸三键） | — |
| `packages/dev-panel/src/web/parts/ArtifactLightbox.vue` L563 | 放大预览·对比模式 | 3 项：单图 / 并排 / 叠图（带图标） | **换看法（甲）** | — |
| `packages/dev-panel/src/web/pages/DocsPage.vue` L107 | 文档页·渲染/差异 | 2 项：渲染 / 与 master 的差异（可禁用） | **换看法（甲）** | — |
| `packages/dev-panel/src/web/pages/NewPage.vue` L143 | 新建页·Work / Task | 2 项：新建 Work / 新建 Task | **进到里面一层** | — |
| `packages/dev-panel/src/web/parts/FileEditor.vue` L29 | Markdown 编辑器 | 2 项：编辑 / 预览 | **换看法（甲）** | — |

---

### Batch 10 · 跨项目协商 `packages/cosmos` 与彻底删除 `SegmentedControl`

1. **`packages/cosmos`（3 文件 / 3 处 · 独立项目，只列不改）**：删共用组件前先与 Cosmos 同步（由对方迁移至新原语或自持过渡）：
   - `packages/cosmos/src/plugins/workbench-shell/web/components/panels/ResearchPanel.vue` L86（2 项：对话 / 记忆，参考：**进到里面一层**）
   - `packages/cosmos/src/plugins/workbench-shell/web/components/reading/ReadingSheet.vue` L341（3 项：窄 / 中 / 宽，参考：**档位（乙·刻度线）**）
   - `packages/cosmos/src/plugins/workbench-shell/web/components/reading/TopicReader.vue` L47（动态 1+N 分组，参考：**筛选（甲·单行）**）
2. **最终清理**：全仓归零后，删除 `packages/nb-ui/src/components/controls/SegmentedControl.vue` / `.md`、清理 `packages/nb-ui/src/components/index.ts` 与 `packages/neuro-book/src/sdk/components.ts` 导出、清理 Lab 夹具与 `e2e/lab-nb-ui.e2e.ts`、删除 `nb-form` 过期的 `segmented` 名称别名，跑全量类型检查与受影响测试收官。

---

## 四、推荐执行顺序与风险提示

1. **立即可动（无外部阻塞）**：本轮 `artifacts/filter/index.html` 拍板后，先做 **Batch 0** → **Batch 2（设定）** → **Batch 3 / 4（剧情）** → **Batch 5 / 6（工作台业务页）** → **Batch 8 / 9（独立包）**。
2. **等并行分支合入后再接**：
   - `w76-t14-polish` 合入后再收 **Batch 1** 里的 `SettingsSide.vue` 并核对 `models` 3 文件已无残留；
   - `w76-t07-batch1`（及 `w76-t05-right-3` 实装）合入后再收 **Batch 1** 顶栏（`WorkbenchTitleBar` / `WorkbenchSceneBar`）与 **Batch 7**（Agent / Bot）；
   - `w00074 t03` 第 5 稿定稿后由该任务直接落地 `AgentRoleModelPicker.vue`。
3. **最终删组件门槛**：必须先确认 `packages/cosmos` 3 处解耦，并全仓 `grep` 核实 `<SegmentedControl` / `NbSegmentedControl` 归零后再删 `nb-ui` 源码。
