# `SegmentedControl` 全仓真实用法清点

- **盘点基线**：主仓 `master`（`de591fc2b8`）。
- **统计口径**：计入所有生产代码中的 `<SegmentedControl>` / `<NbSegmentedControl>` 标签，**排除**单测 / DOM 测试 / e2e、组件库与应用 Lab、`packages/neuro-book-legacy/` 以及 `SegmentedControl.vue` 本体。
- **范围说明**：`packages/cosmos` 是并排独立项目，按要求**只列不改**；`w00076 t14` 评审中的设置“服务商与模型”页头尚未合入 `master`，未计入下表总数，单列于文末附注。

## 汇总

| 维度 | 文件数 | 标签数 | 说明 |
|---|---:|---:|---|
| `packages/neuro-book` | 71 | 106 | 含 `WorkbenchTitleBar.vue` L596 一处隐藏测量副本（真实功能点 105） |
| `packages/nb-story` | 11 | 18 | 剧情图谱查看器 |
| `packages/nb-site-novels-web` | 6 | 8 | 小说站与写作台 |
| `packages/nb-site-web` | 6 | 7 | 官方站管理面板（含 `SurveyEditPage.vue` 宽/窄双槽） |
| `packages/dev-panel` | 5 | 5 | 开发者面板 |
| `packages/nb-agent-ui` | 4 | 6 | Agent 对话与审批视图 |
| `packages/nb-reader` | 2 | 8 | 阅读器设置与评论顶条 |
| `packages/nb-workflow-ui` | 2 | 2 | 工作流运行视图 |
| `packages/nb-form` | 1 | 1 | 通用表单单选控件（`widget="segmented"`） |
| **NeuroBook 改造面小计** | **108** | **161** | 去测量副本后为 **160** 处界面功能点 |
| `packages/cosmos`（只列不改） | 3 | 3 | 独立项目，仅作清点记录 |
| **全仓合计** | **111** | **164** | 去测量副本后为 **163** 处界面功能点 |

按四种语义用途划分（163 处功能点，不含测量副本）：

- **1 · 切换页或内容**：23 处（主分页、抽屉分页、范围层、视图主体切换）
- **2 · 切换看法**：49 处（模式、排布、粒度、时间刻度、排序、预览方式）
- **3 · 筛选**：27 处（分类、状态、来源、域过滤，常带“全部”与条数，多选项需换行）
- **4 · 表单取值**：64 处（设置项、弹窗字段、偏好档位、评分量表与表单意图）

## 三套方案替换对照速查

| 用途 | 方案 A · 浮纸直排 | 方案 B · 按责分治 | 方案 C · 墨印轻染 |
|---|---|---|---|
| **1 · 切换页或内容** | 无槽浮纸片（范围切双幅浮纸卡） | 底部墨线页签 `Tabs`（范围切书封卡+轻下拉） | 青黛轻染页签（范围切轻染双幅卡） |
| **2 · 切换看法** | 无槽浮纸键组（紧凑工具条用图标浮纸键） | 模式/视图轻选单 `Dropdown`（或轻量双态切换） | 青黛轻染钮组（带轻图标） |
| **3 · 筛选** | 贴底透明 + 选中浮纸流式签（可换行） | 细边圆角轻标签 Outlined Chips（可换行） | 无框青黛轻染流（可换行） |
| **4 · 表单取值** | 独立浮纸表单组（有序档位用浮纸阶） | 横排/竖排 `RadioGroup`（有序档位用分步刻度轨） | 平贴轻染选块（有序档位用递进墨染档） |

---

## 一、`packages/neuro-book`（71 文件 / 106 处）

### agent（2 文件 / 2 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/agent/web/ConversationHost.vue` L276 | 1 · 切换页或内容 | 2 项：对话 / 分身（带待办条数） | 无槽浮纸片（带轻数字） | 底部墨线页签 `Tabs` | 青黛轻染页签 |
| `src/plugins/agent/web/ExternalChatsHost.vue` L112 | 4 · 表单取值 | 2 项：Codex / Antigravity（带图标，新对话引擎） | 独立浮纸表单组（带图标） | 横排 `RadioGroup`（带引擎图标） | 平贴轻染选块（带图标） |

### book-opening（2 文件 / 2 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/book-opening/web/components/BookOpening.vue` L174 | 4 · 表单取值 | 2 项：一起构思 / 自己填（开书方式） | 独立浮纸双键 | 底部墨线页签或双态开关 | 青黛轻染双钮 |
| `src/plugins/book-opening/web/components/WorldSheet.vue` L37 | 4 · 表单取值 | 5 项：云屿 / 潮雾 / 夜塔 / 琥珀沙海 / 霜玉（地貌，可换行） | 独立浮纸流式选卡（可换行） | 细边圆角单选轻标签（可换行） | 平贴轻染选块流（可换行） |

### bots（1 文件 / 1 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/bots/web/components/BotStrip.vue` L38 | 1 · 切换页或内容 | 动态 N 项：各 Bot 头像与名字（可换行，触控尺寸） | 浮纸人名片（选中浮起，可换行） | 底部墨线页签（带头像，可换行） | 青黛轻染人名片（可换行） |

### canon（11 文件 / 16 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/canon/web/components/calendar/CalendarEditor.vue` L309 | 2 · 切换看法 | 2 项：表单 / 源文字（历法编辑模式，可禁用） | 无槽浮纸双键 | 底部墨线双页签 | 青黛轻染双钮 |
| `src/plugins/canon/web/components/editing/ConfirmBar.vue` L160 | 4 · 表单取值 | 2 项：从最初起 / 从第 N 章起（bar 形态编辑意图） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |
| `src/plugins/canon/web/components/editing/ConfirmBar.vue` L169 | 4 · 表单取值 | 2 项：从最初起 / 从第 N 章起（drawer 形态，满宽） | 独立浮纸满宽双选 | 横排 `RadioGroup` | 平贴轻染满宽双选 |
| `src/plugins/canon/web/components/editing/ConfirmBar.vue` L245 | 4 · 表单取值 | 2 项：从最初起 / 从第 N 章起（inline 紧凑形态） | 紧凑无槽浮纸双选 | 紧凑横排 `RadioGroup` | 紧凑轻染双选 |
| `src/plugins/canon/web/components/editing/ElementDialog.vue` L96 | 4 · 表单取值 | 2 项：修改初始 / 记为剧情变更（列表元素编辑意图） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |
| `src/plugins/canon/web/components/entries/EntriesPanel.vue` L101 | 2 · 切换看法 | 2 项：按树 / 按种类（侧栏条目组织方式） | 无槽浮纸双键 | 顶条轻选单或双态图标钮 | 青黛轻染双钮 |
| `src/plugins/canon/web/components/entries/EntriesPanel.vue` L119 | 3 · 筛选 | 动态 1+N 项：不限 + 各种类（带条数，可换行） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签（可换行） | 无框青黛轻染流（可换行） |
| `src/plugins/canon/web/components/entries/EntriesPanel.vue` L123 | 3 · 筛选 | 动态 1+N 项：不限 + 各分卷（可换行） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签（可换行） | 无框青黛轻染流（可换行） |
| `src/plugins/canon/web/components/entries/EntriesPanel.vue` L127 | 3 · 筛选 | 3 项：不限 / 已出场 / 未出场 | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |
| `src/plugins/canon/web/components/entry-page/EntryPage.vue` L412 | 2 · 切换看法 | 动态 1+N 项：跟随 + 主线/各世界线（读取视角） | 紧凑浮纸线签 | 轻选单 `Dropdown`（世界线切换） | 紧凑青黛轻染签 |
| `src/plugins/canon/web/components/entry-page/EntryPageHost.vue` L2474 | 4 · 表单取值 | 2 项：修改初始 / 记为剧情变更（删除列表元素意图） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |
| `src/plugins/canon/web/components/entry-page/EntryPropertiesDialog.vue` L137 | 1 · 切换页或内容 | 2 项：基本信息 / 模块（属性对话框两页） | 无槽浮纸片 | 底部墨线页签 `Tabs` | 青黛轻染页签 |
| `src/plugins/canon/web/components/entry-page/EntryRail.vue` L73 | 2 · 切换看法 | 3 项：整理 / 给 Agent 看 / 原文（模块页三种看法） | 紧凑浮纸三键 | 视图轻选单 `Dropdown` | 紧凑青黛轻染三钮 |
| `src/plugins/canon/web/components/gallery/GalleryPage.vue` L96 | 3 · 筛选 | 动态 1+N 项（通常 8 项）：全部 + 人物/势力/地点/器物等（带条数，可换行） | 贴底透明 + 选中浮纸流式签（见 `#a-canon`） | 细边圆角轻标签（见 `#b-canon`） | 无框青黛轻染流（见 `#c-canon`） |
| `src/plugins/canon/web/components/groups/PanelView.vue` L113 | 1 · 切换页或内容 | 2 项：当前数值本体 / 上限（流水对象切换） | 无槽浮纸双片 | 底部墨线双页签 | 青黛轻染双片 |
| `src/plugins/canon/web/components/text/EntryTextEditor.vue` L317 | 2 · 切换看法 | 2 项：富文本 / 源文字 | 无槽浮纸双键 | 底部墨线双页签或轻量双态切换 | 青黛轻染双钮 |

### editor（2 文件 / 2 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/editor/web/components/settings/TypographyPage.vue` L77 | 4 · 表单取值 | 4 项：跟随主题 / 宋体 / 楷体 / 黑体（正文字体） | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |
| `src/plugins/editor/web/components/settings/WritingPage.vue` L108 | 4 · 表单取值 | 4 项：停顿后 / 失焦时 / 切窗时 / 关闭（自动保存） | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |

### export（1 文件 / 2 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/export/web/components/ExportDialog.vue` L763 | 4 · 表单取值 | 3 项：全书 / 自选章节 / 当前章（无当前章时禁用） | 独立浮纸满宽表单组 | 横排 `RadioGroup` | 平贴轻染满宽选块 |
| `src/plugins/export/web/components/ExportDialog.vue` L879 | 4 · 表单取值 | 2 项：由导出格式声明的二选一版式项（满宽） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |

### feedback（3 文件 / 3 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/feedback/web/components/ComposeStep.vue` L64 | 4 · 表单取值 | 3 项：问题 / 建议 / 其他（反馈类别） | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |
| `src/plugins/feedback/web/components/IssueSettingRow.vue` L54 | 4 · 表单取值 | 2 项：自动附带 / 从不（支持未选态 `null`） | 独立浮纸双选（支持空选） | 横排 `RadioGroup`（支持空选） | 平贴轻染双选（支持空选） |
| `src/plugins/feedback/web/components/SurveyQuestion.vue` L136 | 4 · 表单取值 | 5 项：1–5 评分（原 `variant="keys"`） | 独立浮纸评分键 1–5 | 分步刻度轨 / 5 档量表 | 递进墨染评分键 1–5 |

### history（1 文件 / 1 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/history/web/components/VersionWindow.vue` L135 | 2 · 切换看法 | 2 项：与现在对照 / 读全文 | 无槽浮纸双键 | 底部墨线双页签 | 青黛轻染双钮 |

### mcp-server（1 文件 / 1 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/mcp-server/web/components/McpServerPage.vue` L174 | 4 · 表单取值 | 2 项：地址接入 / 命令接入 | 独立浮纸双选 | 横排 `RadioGroup` 或双页签 | 平贴轻染双选 |

### models（3 文件 / 4 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/models/web/components/CompactionPage.vue` L52 | 4 · 表单取值 | 3 项：留出余量 / 按比例 / 按 Token 数（对话压缩触发方式） | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |
| `src/plugins/models/web/components/connect/ProviderKeyForm.vue` L109 | 4 · 表单取值 | 3 项：Ollama / LM Studio / vLLM（本机软件） | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |
| `src/plugins/models/web/components/connect/ProviderKeyForm.vue` L112 | 4 · 表单取值 | 2 项：国内 / 国际（或服务商地区列表） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |
| `src/plugins/models/web/components/ProviderHeader.vue` L154 | 1 · 切换页或内容 | 3 项：内置图标 / 上传 / 首字（换图标弹窗分页） | 无槽浮纸片 | 底部墨线页签 `Tabs` | 青黛轻染页签 |

### network（1 文件 / 1 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/network/web/components/NetworkPage.vue` L233 | 4 · 表单取值 | 3 项：跟随系统 / 自定义代理 / 直连 | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |

### onboarding（1 文件 / 2 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/onboarding/web/components/StepAppearance.vue` L123 | 4 · 表单取值 | 3 项：亮 / 暗 / 跟随系统 | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |
| `src/plugins/onboarding/web/components/StepAppearance.vue` L133 | 4 · 表单取值 | 2 项：简体中文 / English（界面语言） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |

### plot（20 文件 / 35 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/plot/web/components/beats/ArrangeStrands.vue` L221 | 2 · 切换看法 | 2 项：同轴 / 全书压缩（跨章伏笔比例尺） | 无槽浮纸双键 | 工具条轻选单或双态轻钮 | 青黛轻染双钮 |
| `src/plugins/plot/web/components/beats/CausalHubPage.vue` L236 | 1 · 切换页或内容 | 5 项：因果网 / 伏笔账 / 秘密矩阵 / 待定目标 / 时间轴 | 无槽浮纸片 | 底部墨线页签 `Tabs` | 青黛轻染页签 |
| `src/plugins/plot/web/components/beats/StoryBeatArrange.vue` L3823 | 2 · 切换看法 | 3 项：自动 / 横排 / 纵排（宽顶栏排布方向） | 无槽浮纸三键 | 视图轻选单 `Dropdown` | 青黛轻染三钮 |
| `src/plugins/plot/web/components/beats/StoryBeatArrange.vue` L3825 | 2 · 切换看法 | 2 项：单列 / 按视角（宽顶栏横向版式） | 无槽浮纸双键 | 视图轻选单或轻切换钮 | 青黛轻染双钮 |
| `src/plugins/plot/web/components/beats/StoryBeatArrange.vue` L3916 | 2 · 切换看法 | 3 项：自动 / 横排 / 纵排（窄屏视图浮层内） | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |
| `src/plugins/plot/web/components/beats/StoryBeatArrange.vue` L3920 | 2 · 切换看法 | 2 项：单列 / 按视角（窄屏视图浮层内） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |
| `src/plugins/plot/web/components/beats/StoryBeatArrangePovEdit.vue` L273 | 4 · 表单取值 | 3 项：人物 / 地点 / 主题（视角关联类型） | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |
| `src/plugins/plot/web/components/beats/StoryBeatArrangeSide.vue` L287 | 3 · 筛选 | 2 项：全部 / 只看定了（未讲之拍筛选） | 贴底透明 + 选中浮纸双签 | 细边圆角轻标签 | 无框青黛轻染双签 |
| `src/plugins/plot/web/components/beats/StoryBeatNet.vue` L5997 | 2 · 切换看法 | 2 项：横向 / 纵向（因果景岛头方向） | 无槽浮纸双键 | 视图轻选单 `Dropdown` | 青黛轻染双钮 |
| `src/plugins/plot/web/components/beats/StoryBeatNet.vue` L6106 | 2 · 切换看法 | 3 项：自动 / 横向 / 纵向（独立网图工具条） | 紧凑浮纸三键 | 视图轻选单 `Dropdown` | 紧凑青黛轻染三钮 |
| `src/plugins/plot/web/components/beats/StoryBeatNet.vue` L6591 | 2 · 切换看法 | 3 项：直接 / 上游 / 下游（点亮关系范围） | 紧凑浮纸三键 | 细边圆角轻标签或轻选单 | 紧凑青黛轻染三钮 |
| `src/plugins/plot/web/components/beats/StoryBeatNet.vue` L6593 | 2 · 切换看法 | 3 项：1 层 / 2 层 / 3 层（追溯层数） | 紧凑浮纸阶 1–3 | 分步刻度轨（1–3 层） | 递进墨染三档 |
| `src/plugins/plot/web/components/beats/StoryBeatNetEdit.vue` L411 | 4 · 表单取值 | 2 项：定了 / 设想（一拍确定度） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |
| `src/plugins/plot/web/components/beats/StoryBeatNetSide.vue` L309 | 2 · 切换看法 | 3 项：标亮 / 淡化其余 / 只看这些（命中展示方式） | 紧凑浮纸三键 | 细边圆角轻标签或轻选单 | 紧凑青黛轻染三钮 |
| `src/plugins/plot/web/components/beats/StoryBeatNetSide.vue` L558 | 2 · 切换看法 | 3 项：直接 / 上游 / 下游（侧栏选中拍关系范围） | 紧凑浮纸三键 | 细边圆角轻标签或轻选单 | 紧凑青黛轻染三钮 |
| `src/plugins/plot/web/components/beats/StoryBeatNetSide.vue` L560 | 2 · 切换看法 | 3 项：1 层 / 2 层 / 3 层（侧栏追溯层数） | 紧凑浮纸阶 1–3 | 分步刻度轨（1–3 层） | 递进墨染三档 |
| `src/plugins/plot/web/components/beats/StoryBeatNetTimeField.vue` L152 | 4 · 表单取值 | 2 项：开始 / 结束（已有相对时间锚点） | 紧凑浮纸双选 | 紧凑横排 `RadioGroup` | 紧凑轻染双选 |
| `src/plugins/plot/web/components/beats/StoryBeatNetTimeField.vue` L218 | 4 · 表单取值 | 2 项：开始 / 结束（新建相对时间锚点） | 紧凑浮纸双选 | 紧凑横排 `RadioGroup` | 紧凑轻染双选 |
| `src/plugins/plot/web/components/DecisionPopover.vue` L311 | 1 · 切换页或内容 | 2–3 项：定案/编辑/放弃，或编辑/取代/重开（按状态） | 无槽浮纸片 | 底部墨线页签 `Tabs` | 青黛轻染页签 |
| `src/plugins/plot/web/components/DecisionsPage.vue` L269 | 3 · 筛选 | 4 项：待定 / 已定 / 已结束 / 全部（带条数，可换行） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |
| `src/plugins/plot/web/components/ForeshadowCreateWindow.vue` L98 | 4 · 表单取值 | 3 项：主线 / 支线 / 细节（重要程度，满宽） | 独立浮纸满宽表单组 | 横排 `RadioGroup` | 平贴轻染满宽选块 |
| `src/plugins/plot/web/components/ForeshadowCreateWindow.vue` L103 | 4 · 表单取值 | 2 项：排进章节 / 先放待排（无章时前者禁用） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |
| `src/plugins/plot/web/components/ForeshadowDrawer.vue` L322 | 1 · 切换页或内容 | 2 项：伏笔属性 / 节点编排（带节点数，满宽） | 无槽浮纸片 | 底部墨线页签 `Tabs` | 青黛轻染页签 |
| `src/plugins/plot/web/components/ForeshadowDrawer.vue` L339 | 4 · 表单取值 | 3 项：主线 / 支线 / 细节（重要程度，满宽） | 独立浮纸满宽表单组 | 横排 `RadioGroup` | 平贴轻染满宽选块 |
| `src/plugins/plot/web/components/ForeshadowDrawer.vue` L344 | 4 · 表单取值 | 2 项：持续追踪 / 放弃追踪（满宽） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |
| `src/plugins/plot/web/components/ForeshadowDrawer.vue` L425 | 4 · 表单取值 | 2 项：挂在章纲 / 挂在一拍（无拍时禁用，满宽） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |
| `src/plugins/plot/web/components/ForeshadowToolbar.vue` L60 | 2 · 切换看法 | 3 项：按卷 / 按人物 / 按物件（脉络轴透视维度，可换行） | 无槽浮纸三键 | 视图轻选单或细边轻标签 | 青黛轻染三钮 |
| `src/plugins/plot/web/components/KnowingCellPopover.vue` L503 | 1 · 切换页或内容 | 2 项：计划揭示 / 关联待定（揭示格浮层两页） | 无槽浮纸双片 | 底部墨线双页签 | 青黛轻染双片 |
| `src/plugins/plot/web/components/SecretsPage.vue` L416 | 3 · 筛选 | 4 项：全部 / 仅读者知 / 读者不知 / 尚无计划（带条数，可换行） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |
| `src/plugins/plot/web/components/timeline/ForkWindow.vue` L220 | 4 · 表单取值 | 4 项：回溯 / 支线 / 梦境 / 假想（带图标，满宽） | 独立浮纸表单组（带图标） | 横排 `RadioGroup`（带图标） | 平贴轻染选块（带图标） |
| `src/plugins/plot/web/components/timeline/ForkWindow.vue` L255 | 4 · 表单取值 | 3 项：继续并行 / 回到母线 / 终止（分叉去向，满宽） | 独立浮纸满宽表单组 | 横排 `RadioGroup` | 平贴轻染满宽选块 |
| `src/plugins/plot/web/components/timeline/TimelineSide.vue` L57 | 1 · 切换页或内容 | 3 项：这一拍 / 未落格（带数）/ 对不上（带数，满宽） | 无槽浮纸片（带轻数字） | 底部墨线页签 `Tabs` | 青黛轻染页签 |
| `src/plugins/plot/web/components/timeline/TimelineToolbar.vue` L88 | 2 · 切换看法 | 最多 5 项：纪元 / 年 / 月 / 日 / 时（窄时已切 `Select`） | 无槽浮纸刻度键 | 分步刻度轨或轻选单 `Dropdown` | 青黛轻染刻度钮 |
| `src/plugins/plot/web/components/timeline/TimelineToolbar.vue` L90 | 2 · 切换看法 | 2 项：历法日期 / 第 N 天（无第 1 天时禁用） | 无槽浮纸双键 | 视图轻选单或双态轻钮 | 青黛轻染双钮 |
| `src/plugins/plot/web/components/timeline/TimelineWhen.vue` L133 | 2 · 切换看法 | 2 项：打一句中文 / 逐格填表单（满宽） | 无槽浮纸双片 | 底部墨线双页签 | 青黛轻染双片 |

### projects（3 文件 / 3 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/projects/web/components/BookshelfPage.vue` L177 | 2 · 切换看法 | 2 项：卡片 / 列表（书架视图） | 无槽浮纸双键 | 视图轻选单或图标双钮 | 青黛轻染双钮 |
| `src/plugins/projects/web/components/TemplateStudioDialog.vue` L373 | 3 · 筛选 | 3–4 项：全部 / 小说 / 样例 / 扩展（建书模板分类） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |
| `src/plugins/projects/web/components/WorksSettingsPage.vue` L135 | 4 · 表单取值 | 2 项：上次的作品 / 书架（启动时打开） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |

### radar（4 文件 / 8 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/radar/web/components/RadarDialogs.vue` L180 | 4 · 表单取值 | 3 项：男频 / 女频 / 综合（手工录入榜单频道） | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |
| `src/plugins/radar/web/components/RadarDialogs.vue` L194 | 4 · 表单取值 | 2 项：整榜 / 摘录（手工录入覆盖范围） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |
| `src/plugins/radar/web/components/RadarDialogs.vue` L459 | 4 · 表单取值 | 3 项：Markdown 简报 / CSV / JSON（导出格式） | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |
| `src/plugins/radar/web/components/RadarDialogs.vue` L466 | 4 · 表单取值 | 2 项：当前第 N 页 / 全部匹配（导出范围） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |
| `src/plugins/radar/web/components/RadarMasthead.vue` L257 | 3 · 筛选 | 3 项：全部 / 男频 / 女频（扫榜频道） | 贴底透明 + 选中浮纸签 | 细边圆角轻标签 | 无框青黛轻染签 |
| `src/plugins/radar/web/components/RadarMasthead.vue` L275 | 2 · 切换看法 | 3 项：1 天 / 7 天 / 30 天（涨跌对比窗口） | 紧凑浮纸三键 | 时间范围轻选单 `Dropdown` | 紧凑青黛轻染三钮 |
| `src/plugins/radar/web/components/RadarTriptychDialog.vue` L378 | 4 · 表单取值 | 3 项：我的判断 / 反例 / 待核实（三栏拆书批注类型） | 独立浮纸表单组 | 细边圆角单选轻标签 | 平贴轻染选块 |
| `src/plugins/radar/web/components/RadarWorksTable.vue` L444 | 3 · 筛选 | 4 项：全部字数 / 幼苗 / 连载中段 / 长篇 | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |

### roleplay（3 文件 / 3 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/roleplay/web/components/PlayMode.vue` L17 | 4 · 表单取值 | 2 项：写正文 / 先推演（满宽，带提示） | 独立浮纸满宽双选 | 横排 `RadioGroup` | 平贴轻染满宽双选 |
| `src/plugins/roleplay/web/components/RulesDialog.vue` L166 | 4 · 表单取值 | 3 项：回复 / 输入 / 显示（正则规则生效阶段） | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |
| `src/plugins/roleplay/web/components/StageComposer.vue` L55 | 4 · 表单取值 | 2 项：角色发言 / 导演指令 | 紧凑浮纸双选 | 轻量发言身份选单 | 紧凑轻染双选 |

### search（1 文件 / 2 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/search/web/components/SearchPanel.vue` L864 | 3 · 筛选 | 4 项：全部 / 章节 / 设定 / 拍（带命中条数，可换行） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |
| `src/plugins/search/web/components/SearchPanel.vue` L875 | 3 · 筛选 | 3 项：不限 / 引号内 / 引号外（可换行） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |

### settings（1 文件 / 1 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/settings/web/components/SettingsSide.vue` L179 | 1 · 切换页或内容 | 2 项：所有作品 / 当前书名（满宽，可带变更提示） | 双幅浮纸卡（见 `#a-scope`） | 范围选择卡 + 轻下拉（见 `#b-scope`） | 轻染双幅卡（见 `#c-scope`） |

### stats（1 文件 / 3 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/stats/web/components/StatsPage.vue` L344 | 2 · 切换看法 | 4 项：近 7 天 / 近 30 天 / 近 1 年 / 全部 | 无槽浮纸四键 | 时间范围轻选单 `Dropdown` | 青黛轻染四钮 |
| `src/plugins/stats/web/components/StatsPage.vue` L423 | 2 · 切换看法 | 3 项：Token / 费用 / 请求数（图表指标） | 紧凑浮纸三键 | 细边圆角轻标签或轻选单 | 紧凑青黛轻染三钮 |
| `src/plugins/stats/web/components/StatsPage.vue` L424 | 2 · 切换看法 | 2 项：折线 / 柱状（图表类型） | 紧凑浮纸双键 | 图标双态轻钮 | 紧凑青黛轻染双钮 |

### web-tools（1 文件 / 2 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/web-tools/web/components/SearchSettingsPage.vue` L260 | 4 · 表单取值 | 2 项：DeepSeek / Tavily（联网搜索服务商，可换行） | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |
| `src/plugins/web-tools/web/components/SearchSettingsPage.vue` L313 | 4 · 表单取值 | 2 项：基础 / 深度（Tavily 搜索深度） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |

### workbench（5 文件 / 9 处，含 1 处测量副本）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/workbench/web/components/theme-editor/ThemeEditor.vue` L285 | 2 · 切换看法 | 2 项：亮色 / 暗色（带日/月图标，编辑预览外观） | 无槽浮纸双键（带图标） | 双态图标轻钮 | 青黛轻染双钮（带图标） |
| `src/plugins/workbench/web/components/theme-editor/ThemeEditor.vue` L355 | 4 · 表单取值 | 2 项：NeuroBook / macOS（主题基底） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |
| `src/plugins/workbench/web/components/theme-editor/ThemeEditorScene.vue` L118 | 4 · 表单取值 | 4 项：进度条 / 三点 / 脉冲 / 翻页（载入指示样式） | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |
| `src/plugins/workbench/web/components/theme-editor/ThemeEditorScene.vue` L127 | 2 · 切换看法 | 3 项：跟随 / 空闲 / 工作中（场景图预览状态） | 无槽浮纸三键 | 视图轻选单或细边轻标签 | 青黛轻染三钮 |
| `src/plugins/workbench/web/components/theme-editor/ThemeSettingsPage.vue` L74 | 4 · 表单取值 | 3 项：亮 / 暗 / 跟随系统（设置“外观”主题行） | 独立浮纸表单组（见 `#a-theme`） | 横排 `RadioGroup`（见 `#b-theme`） | 平贴轻染选块（见 `#c-theme`） |
| `src/plugins/workbench/web/components/WorkbenchSceneBar.vue` L186 | 1 · 切换页或内容 | 最多 5 项：五景带图标（超出自动收进更多菜单） | 无槽浮纸景签（带图标，见 `#a-titlebar`） | 底部墨线景签（带图标，见 `#b-titlebar`） | 青黛轻染景签（带图标，见 `#c-titlebar`） |
| `src/plugins/workbench/web/components/WorkbenchSceneBar.vue` L235 | 2 · 切换看法 | 2 项：场景 / IDE（场景模式顶栏右端） | 无槽浮纸双键（见 `#a-titlebar`） | 顶栏模式轻选单（见 `#b-titlebar`） | 青黛轻染双钮（见 `#c-titlebar`） |
| `src/plugins/workbench/web/components/WorkbenchTitleBar.vue` L554 | 2 · 切换看法 | 2 项：场景 / IDE（IDE 模式顶栏右端，窄屏已收单钮） | 无槽浮纸双键（见 `#a-titlebar`） | 顶栏模式轻选单（见 `#b-titlebar`） | 青黛轻染双钮（见 `#c-titlebar`） |
| `src/plugins/workbench/web/components/WorkbenchTitleBar.vue` L596 | *测量副本* | 同上 L554，隐藏在测量层计算顶栏宽度 | 同步替换为 L554 控件 | 同步替换为 L554 控件 | 同步替换为 L554 控件 |

### writing & ui（3 文件 / 3 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/plugins/writing/web/components/DraftArtifact.vue` L84 | 1 · 切换页或内容 | 动态 N 项：初稿 / 各修订版本（含回退态） | 无槽浮纸版本片 | 底部墨线页签（多版可滚） | 青黛轻染版本片 |
| `src/plugins/writing/web/components/StartDraftDialog.vue` L118 | 4 · 表单取值 | 2 项：快速直出 / 精修审稿（写作档位） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |
| `src/ui/JsonViewer.vue` L182 | 2 · 切换看法 | 3 项：文本 / 树形 / 表格（仅图标，`NbSegmentedControl`） | 紧凑图标浮纸三键 | 图标轻选单或轻钮组 | 紧凑图标青黛轻染组 |

---

## 二、`packages/nb-agent-ui`（4 文件 / 6 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/vue/composer/AgentRoleModelPicker.vue` L415 | 1 · 切换页或内容 | 2 项：按角色 / 按模型（选模型浮层顶分页） | 无槽浮纸双片（见 `#a-effort`） | 底部墨线双页签（见 `#b-effort`） | 青黛轻染双片（见 `#c-effort`） |
| `src/vue/composer/AgentRoleModelPicker.vue` L420 | 4 · 表单取值 | 3–6 项：关 / 低 / 中 / 高 / 极高（思考档，含继承态） | 独立浮纸阶（见 `#a-effort`） | 分步刻度轨（见 `#b-effort`） | 递进墨染档（见 `#c-effort`） |
| `src/vue/panels/AgentSessionTree.vue` L213 | 2 · 切换看法 | 2 项：列表 / 图（分支树呈现方式） | 紧凑浮纸双键 | 视图轻选单或双态轻钮 | 紧凑青黛轻染双钮 |
| `src/vue/panels/AgentSessionTree.vue` L217 | 3 · 筛选 | 4 项：默认 / 隐藏工具 / 仅用户 / 全部（分支树节点筛选） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |
| `src/vue/wizard/AgentDiffView.vue` L66 | 2 · 切换看法 | 2 项：行内 / 并排（审批 Diff 视图） | 紧凑浮纸双键 | 底部墨线双页签或双态轻钮 | 紧凑青黛轻染双钮 |
| `src/vue/wizard/AgentModeSwitchWizard.vue` L71 | 4 · 表单取值 | 动态 2–4 项：审批模式选项（含危险态提示） | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |

---

## 三、`packages/nb-form`（1 文件 / 1 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/vue/controls/ChoiceControl.vue` L41 | 4 · 表单取值 | 动态 2–5 项：声明式表单单选字段（`widget="segmented"`） | 独立浮纸表单组（支持校验/只读） | 直接合并至横排 `RadioGroup`（撤销 `segmented` 形态） | 平贴轻染选块（支持校验/只读） |

---

## 四、`packages/nb-reader`（2 文件 / 8 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/vue/ReaderSettings.vue` L177 | 4 · 表单取值 | 2–3 项：滚动 / 单页翻页 / 双页对开（满宽） | 独立浮纸满宽表单组 | 横排 `RadioGroup` | 平贴轻染满宽选块 |
| `src/vue/ReaderSettings.vue` L209 | 4 · 表单取值 | 4 项：16 / 17 / 19 / 21（字号档位，满宽） | 独立浮纸阶（4 档） | 分步刻度轨（4 档） | 递进墨染档（4 档） |
| `src/vue/ReaderSettings.vue` L239 | 4 · 表单取值 | 4 项：1.65 / 1.85 / 2.05 / 2.20（行距档位，满宽） | 独立浮纸阶（4 档） | 分步刻度轨（4 档） | 递进墨染档（4 档） |
| `src/vue/ReaderSettings.vue` L254 | 4 · 表单取值 | 3 项：紧凑 / 适中 / 宽松（段距档位，满宽） | 独立浮纸阶（3 档） | 分步刻度轨（3 档） | 递进墨染档（3 档） |
| `src/vue/ReaderSettings.vue` L269 | 4 · 表单取值 | 3 项：窄 / 适中 / 宽（桌面正文列宽，满宽） | 独立浮纸阶（3 档） | 分步刻度轨（3 档） | 递进墨染档（3 档） |
| `src/vue/ReaderSettings.vue` L284 | 4 · 表单取值 | 3 项：宋体 / 楷体 / 黑体（阅读字体，满宽） | 独立浮纸满宽表单组 | 横排 `RadioGroup` | 平贴轻染满宽选块 |
| `src/vue/ReaderSettings.vue` L326 | 4 · 表单取值 | 2 项：居中 / 居左（章扉版式，满宽） | 独立浮纸满宽双选 | 横排 `RadioGroup` | 平贴轻染满宽双选 |
| `src/vue/shell/ShellCommentTabs.vue` L35 | 1 · 切换页或内容 | 2 项：段评 N / 章评 N（无段评时前者禁用，满宽） | 无槽浮纸双片 | 底部墨线页签 `Tabs` | 青黛轻染双片 |

---

## 五、`packages/nb-workflow-ui`（2 文件 / 2 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/vue/WorkflowNodeInspector.vue` L113 | 3 · 筛选 | 2 项：全部 / 已标记（批处理子项，带条数） | 贴底透明 + 选中浮纸双签 | 细边圆角轻标签 | 无框青黛轻染双签 |
| `src/vue/WorkflowRunShell.vue` L161 | 2 · 切换看法 | 2 项：拓扑图 / 时间线（运行主视图） | 无槽浮纸双键 | 底部墨线双页签或视图轻选单 | 青黛轻染双钮 |

---

## 六、`packages/nb-story`（11 文件 / 18 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/web/pages/BookGraphPage.vue` L87 | 2 · 切换看法 | 2 项：按章节 / 按关联（全书图排布） | 紧凑浮纸双键 | 视图轻选单 `Dropdown` | 紧凑青黛轻染双钮 |
| `src/web/pages/BookGraphPage.vue` L89 | 2 · 切换看法 | 2 项：按主线 / 逐段情节（情节粒度） | 紧凑浮纸双键 | 视图轻选单 `Dropdown` | 紧凑青黛轻染双钮 |
| `src/web/pages/LedgerPage.vue` L46 | 1 · 切换页或内容 | 动态 N 项：角色 · 资源名（选一项数值流水） | 无槽浮纸流式片 | 底部墨线页签或轻选单 | 青黛轻染流式片 |
| `src/web/pages/LedgerPage.vue` L72 | 3 · 筛选 | 2 项：进行中 / 已完成（任务状态筛选） | 贴底透明 + 选中浮纸双签 | 细边圆角轻标签 | 无框青黛轻染双签 |
| `src/web/pages/LedgerPage.vue` L80 | 1 · 切换页或内容 | 动态 N 项：角色 · 道具名（选一项道具流水） | 无槽浮纸流式片 | 底部墨线页签或轻选单 | 青黛轻染流式片 |
| `src/web/pages/QuestionsPage.vue` L88 | 3 · 筛选 | 5 项：没解开 / 未解 / 有进展 / 已解 / 全部（带条数） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |
| `src/web/pages/QuestionsPage.vue` L89 | 2 · 切换看法 | 2 项：最近有进展 / 按提出顺序（排序） | 紧凑浮纸双键 | 排序轻选单 `Dropdown` | 紧凑青黛轻染双钮 |
| `src/web/pages/RelationsPage.vue` L134 | 2 · 切换看法 | 4 项：力导向 / 同心 / 环形 / 应力（关系图排版） | 紧凑浮纸四键 | 视图轻选单 `Dropdown` | 紧凑青黛轻染四钮 |
| `src/web/pages/RevisionsPage.vue` L68 | 3 · 筛选 | 4 项：全部 / 马甲核对 / 抽取候选 / 我的（来源筛选） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |
| `src/web/pages/TimelinePage.vue` L45 | 2 · 切换看法 | 2 项：按故事时间 / 按章节（时间线排法） | 紧凑浮纸双键 | 视图轻选单或双态轻钮 | 紧凑青黛轻染双钮 |
| `src/web/shell/CardRelations.vue` L62 | 3 · 筛选 | 5 项：人物 / 组织 / 物品 / 地点 / 其他（带条数） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |
| `src/web/shell/DrawerCard.vue` L182 | 1 · 切换页或内容 | 2 项：他知道的 N / 关于他的 N（记录视角） | 无槽浮纸双片 | 底部墨线双页签 | 青黛轻染双片 |
| `src/web/shell/DrawerCard.vue` L183 | 3 · 筛选 | 6 项：全部 / 知道 / 认为 / 怀疑 / 听说 / 不知道 | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |
| `src/web/shell/RecordsTable.vue` L42 | 1 · 切换页或内容 | 2 项：他知道的 / 关于他的（主区宽表） | 无槽浮纸双片 | 底部墨线双页签 | 青黛轻染双片 |
| `src/web/shell/RecordsTable.vue` L43 | 3 · 筛选 | 6 项：全部 / 知道 / 认为 / 怀疑 / 听说 / 不知道 | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |
| `src/web/shell/RelationDetail.vue` L65 | 3 · 筛选 | 4 项：全部 / 关系 / 态度 / 其他（带条数） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |
| `src/web/shell/ReviseDialog.vue` L118 | 4 · 表单取值 | 7 项：其余 7 种实体种类（改类别弹窗，宜换行） | 独立浮纸流式选卡（可换行） | 细边圆角单选轻标签（可换行） | 平贴轻染选块流（可换行） |
| `src/web/shell/ReviseDialog.vue` L130 | 4 · 表单取值 | 2 项：可能是（候选）/ 就是（确定） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |

---

## 七、`packages/nb-site-novels-web`（6 文件 / 8 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/components/discover/DiscoverFilters.vue` L90 | 2 · 切换看法 | 3 项：最近更新 / 最新上架 / 字数最多（书库排序，满宽） | 独立浮纸三键 | 排序轻选单或细边轻标签 | 青黛轻染三钮 |
| `src/components/discover/DiscoverFilters.vue` L94 | 3 · 筛选 | 5 项：全部 / 连载中 / 已完结 / 暂停 / 弃坑（满宽） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签（可换行） | 无框青黛轻染流（可换行） |
| `src/components/discover/DiscoverFilters.vue` L98 | 3 · 筛选 | 4 项：全部 / 人工创作 / AI 辅助 / AI 生成（满宽） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签（可换行） | 无框青黛轻染流（可换行） |
| `src/components/ImportDialog.vue` L641 | 4 · 表单取值 | 2 项：先存草稿 / 直接发布（超 200 章时后者禁用） | 独立浮纸双选 | 横排 `RadioGroup` | 平贴轻染双选 |
| `src/components/studio/StudioEditorOverlays.vue` L405 | 4 · 表单取值 | 4 项：左 / 中 / 右 / 两端对齐（仅图标，触控自适应） | 独立图标浮纸四键 | 细边图标单选钮组 | 青黛轻染图标四钮 |
| `src/pages/AuthorPage.vue` L197 | 2 · 切换看法 | 2 项：最近更新 / 按字数（作者主页作品排序） | 无槽浮纸双键 | 排序轻选单 `Dropdown` | 青黛轻染双钮 |
| `src/pages/StudioHomePage.vue` L551 | 4 · 表单取值 | 3 项：人工创作 / AI 辅助 / AI 生成（作品 AI 声明） | 独立浮纸表单组 | 横排 `RadioGroup` | 平贴轻染选块 |
| `src/pages/WorkDetailPage.vue` L553 | 2 · 切换看法 | 2 项：正序 / 倒序（作品目录排序） | 紧凑浮纸双键 | 排序轻钮或双态切换 | 紧凑青黛轻染双钮 |

---

## 八、`packages/nb-site-web`（6 文件 / 7 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/pages/admin/CodesPage.vue` L204 | 3 · 筛选 | 4 项：全部 / 可用 / 用完或过期 / 已停用（带条数） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |
| `src/pages/admin/DashboardPage.vue` L277 | 2 · 切换看法 | 3 项：7 天 / 28 天 / 90 天（看板统计天数） | 紧凑浮纸三键 | 时间范围轻选单 `Dropdown` | 紧凑青黛轻染三钮 |
| `src/pages/admin/MessagesPage.vue` L232 | 3 · 筛选 | 4 项：全部 / 问题 / 建议 / 其他（反馈类别） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |
| `src/pages/admin/SurveyEditPage.vue` L615 | 1 · 切换页或内容 | 2 项：作答步 / 发送步（宽屏右栏预览切换） | 无槽浮纸双片 | 底部墨线双页签 | 青黛轻染双片 |
| `src/pages/admin/SurveyEditPage.vue` L623 | 1 · 切换页或内容 | 2 项：作答步 / 发送步（窄屏抽屉内预览切换） | 无槽浮纸双片 | 底部墨线双页签 | 青黛轻染双片 |
| `src/pages/admin/surveys/SurveyPreview.vue` L76 | 4 · 表单取值 | 5 项：1–5 评分预览（原 `variant="keys"`） | 独立浮纸评分键 1–5 | 分步刻度轨 / 5 档量表 | 递进墨染评分键 1–5 |
| `src/pages/admin/UsersPage.vue` L175 | 3 · 筛选 | 4 项：全部 / 管理员 / 已封禁 / 邮箱待验（带条数） | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |

---

## 九、`packages/dev-panel`（5 文件 / 5 处）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换 | 方案 B 替换 | 方案 C 替换 |
|---|---|---|---|---|---|
| `src/web/pages/ArtifactPage.vue` L821 | 2 · 切换看法 | 3 项：自适应 / 1440px / 390px（仅图标，评审视口） | 紧凑图标浮纸三键 | 视口轻选单或图标轻钮组 | 紧凑图标青黛轻染组 |
| `src/web/pages/DocsPage.vue` L107 | 2 · 切换看法 | 2 项：渲染 / 与 master 的差异（仅差异文件时前者禁用） | 无槽浮纸双键 | 底部墨线双页签 | 青黛轻染双钮 |
| `src/web/pages/NewPage.vue` L143 | 1 · 切换页或内容 | 2 项：新建 Work / 新建 Task（提交在途禁用未选项） | 无槽浮纸双片 | 底部墨线双页签 | 青黛轻染双片 |
| `src/web/parts/ArtifactLightbox.vue` L563 | 2 · 切换看法 | 3 项：单图 / 并排 / 叠图（带图标，放大预览对比） | 紧凑浮纸三键（带图标） | 视图轻选单 `Dropdown` | 紧凑青黛轻染三钮（带图标） |
| `src/web/parts/FileEditor.vue` L29 | 2 · 切换看法 | 2 项：编辑 / 预览（Markdown 编辑器） | 无槽浮纸双键 | 底部墨线双页签 | 青黛轻染双钮 |

---

## 十、`packages/cosmos`（3 文件 / 3 处 · 独立项目，只列不改）

| 页面 / 组件（行号） | 用途 | 选项数与内容 | 方案 A 替换（参考） | 方案 B 替换（参考） | 方案 C 替换（参考） |
|---|---|---|---|---|---|
| `src/plugins/workbench-shell/web/components/panels/ResearchPanel.vue` L86 | 1 · 切换页或内容 | 2 项：对话 / 记忆（脏状态带圆点，满宽） | 无槽浮纸双片（带红点） | 底部墨线双页签（带红点） | 青黛轻染双片（带红点） |
| `src/plugins/workbench-shell/web/components/reading/ReadingSheet.vue` L341 | 2 · 切换看法 | 3 项：窄 / 中 / 宽（阅读页宽度） | 紧凑浮纸三键 | 分步刻度轨或宽度轻选单 | 紧凑青黛轻染三钮 |
| `src/plugins/workbench-shell/web/components/reading/TopicReader.vue` L47 | 3 · 筛选 | 动态 1+N 项：全部 + 各来源分组 | 贴底透明 + 选中浮纸流式签 | 细边圆角轻标签 | 无框青黛轻染流 |

---

## 附：删除 `SegmentedControl` 时需同步处理的支撑与待合入项

1. **组件与导出**：`packages/nb-ui/src/components/controls/SegmentedControl.vue`、`packages/nb-ui/src/components/index.ts`、`packages/neuro-book/src/sdk/components.ts`（删除前需处理 `packages/cosmos` 的引用或将依赖解耦）；另 `packages/nb-ui/src/utils/roving.ts` 等基础工具被 `Tabs` / `RadioGroup` / 新控件共用，保留即可。
2. **关联类型引用**：`packages/nb-site-novels-web/src/components/discover/model.ts`、`packages/neuro-book/src/plugins/export/web/components/export-specimen.ts`、`packages/nb-ui/src/components/controls/{Button,Tabs}.vue` 与 `NumberInput.vue` 中的注释或辅助类型随组件替换同步清理。
3. **表单合同（`nb-form`）**：`ChoiceControl.vue` 的 `widget="segmented"` 若废弃，在方案 A / C 中可改名并指向新表单单选控件；在方案 B 中直接折叠到 `radio-row`。
4. **评审中尚未合入 `master` 的 1 处**：`w00076 t14` 设置“服务商与模型”页头（3 项：服务商 / 谁来做 / 保护与压缩，用途 1 · 切换页），本任务交互稿已将其作为 1 号场景（`#a-settings` / `#b-settings` / `#c-settings`）直接给出三套替代写法，定稿后按选定方案一步落地，不再引入 `SegmentedControl`。
