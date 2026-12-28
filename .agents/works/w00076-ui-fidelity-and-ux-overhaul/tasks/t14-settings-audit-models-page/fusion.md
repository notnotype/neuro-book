# 设置窗口融合清单

开发者 2026-12-28 已在评审板 v1 拍板：按新原型重排“服务商与模型”、“接一家”允许没测通先保存、其它设置页 4 处一起补，并特别要求**视觉风格与现有设置窗口统一**。这份清单定下来：布局、内容和操作步子以 [新原型](artifacts/review/prototype.html) 为准，颜色、字号、圆角、间距、控件和窗口壳一律用现有设置窗口，不另造第二套控件，也不改全站令牌迁就这一页。

## 一条主线

接服务商 → 选模型 → 绑角色 → 设保护。

三条规矩管住全部画面：

1. **外观只用一套。** 现有设置窗口的左栏、标题区、卡片、按钮、下拉、开关、字号与圆角原样沿用；原型里自绘的样式统统换回现有组件。
2. **平时安静，常用在手边。** 连得上的服务商连接区默认收成一行，出错、缺密钥或刚接上才自动展开；筛选收进单按钮但把选了什么挂在外面；删除和低频操作进更多菜单。
3. **能合就不多设入口。** 全页只留一个“接一家”入口和叫法；服务商、谁来做（模型角色）、保护与压缩在页顶一键切换，不再跨过几十个模型去翻页底。

## 其它设置页要补的 4 处

1. **高级页底部的审批规则**：去掉裸露的英文 `nbook.agent` 标题，归进中文分组“审批与写入保护”，补回审批规则的可读列表（查看、删除、手动添一条），保留现有两档模式。
2. **上网查资料：不切换也能配别家**：保留单卡风格，把“正在用谁搜”与“正在改哪家配置”拆开，两家标出是否已填密钥并提供独立的“设为当前”按钮，先配好并测通备选引擎再切换。
3. **窄窗口自动收起设置左栏**：现有设置窗口的窄窗门槛是 `600px`，720px 分屏时窗口宽约 622px 刚好没触发、左栏死守 236px 把右边挤断；把容器断点放宽到 `740px`，分屏即收成顶部横排。
4. **Bot 页的岗位少推屏**：岗位不再在 Bot 卡下原地展开长手风琴把状态栏和表情包推离屏幕；改成顶部岗位横条（或左栏+右卡，窄窗收成下拉），每次只在固定区域查看当前选中的岗位。

## 分批

| 批 | 做什么 | 碰哪些文件 | 验收看什么 |
| --- | --- | --- | --- |
| 1 | **“服务商与模型”主页面重排**：页顶三分区切换、安静服务商侧栏（窄窗收下拉）、1 行连接摘要与故障自动展开、清除密钥与退出键修复、1 排模型工具条加筛选弹层、单行模型恢复能力图标/窗口/单价与常驻测改按钮、头部 `⋯` 菜单放删除；同步补回“谁来做”顶部规则与放宽思考档 | `packages/neuro-book/src/plugins/models/web/`（`plugin.ts`、`ProvidersPage.vue`、`ProviderDetail.vue`、`ModelRow.vue`、`ProviderHeader.vue`、`RolesPage.vue`、`CompactionPage.vue` 及新增内部子组件）、`models/locales/`、`settings/web/components/SettingsWindow.vue`、`docs/specs/models/settings-pages.md` | 1440 宽灌入 8 家（含 80 模型中转站、401 失效、缺环境变量、ChatGPT 登录、空态），一屏可见 10 行以上且无截断；亮暗两色与“外观/写作”页控件完全同风格；零原生 `<select>`，6 条常用操作步数达标 |
| 2 | **“接一家”合并目录与离线先保存**：空态与顶部留住直连推荐、读 10 万字约 2 毛、代理提醒和“模型是什么？”；一进门可搜全部两列目录，补回模型数、已添与“再添一份”、4 种空白模板；新增“先保存，稍后再配”，测不过不删商不清空输入 | `packages/neuro-book/src/plugins/models/shared/connector.ts`、`plugins/models/web/components/connect/`（`ConnectPanel.vue`、`PickProvider.vue`、`AllProviders.vue`、`ProviderKeyForm.vue`）、`models/locales/`、`docs/specs/models/connect.md` | 0 家空态与已有 8 家点“接一家”都能直达推荐与全目录搜索；断网或填错密钥点连接不清空输入，点“先保存”落进侧栏并自动展开连接区；同一家可“再添一份” |
| 3 | **其它设置页 4 处补齐**：调宽窄窗断点（600→740px）、收拢高级页审批规则、上网查资料支持不切换先配别家、Bot 岗位改单选切换不推屏 | `packages/neuro-book/src/plugins/settings/web/components/{SettingsWindow,SettingsSide,SettingsSectionHeading}.vue`、`plugins/agent/{shared/settings.ts,web/components/ProfileSettingsPage.vue}`（及审批规则视图）、`plugins/web-tools/web/components/SearchSettingsPage.vue`、`docs/specs/settings/settings-window.md`、`docs/specs/web/settings-page.md` | 720px 分屏设置左栏自动收顶且无裁切；高级页底无英文分组且可增删规则；上网查资料配完 Tavily 并测通时 DeepSeek 保持启用；展开 43 工具的岗位不推走状态栏与表情包 |

## 要开发者定的事

1. **“保护与压缩”和内置角色按真实后端口径落，不新造后端没有的项？**
   原型里多画了两样后端没有的：自动压缩的“关闭 / 保留最近轮次”和内置梯度角色“视觉”。现有后端实际是三档压缩（留出余量 / 按比例 / 定死长度）、5 个内置角色（轻量 / 快速 / 主力 / 深度 + 压缩），以及已挂在“服务商与模型”页里的 6 项可靠性设置（重试、首包/流超时、费用提醒/上限、OpenRouter 署名）。
   - **推荐**：直接承接真实后端的 5 个内置角色、三档压缩与 6 项可靠性设置，不做那两项虚构设置。
2. **模型行启用控件用开关（`Switch`）还是保留复选框（`Checkbox`）？**
   改版前和原型用开关，现版改成了复选框。设置窗口里即时生效的开关通常用 `Switch`，挑模型弹窗里的批量勾选才用 `Checkbox`。
   - **推荐**：用现有 `nb-ui` `Switch`（`size="sm"`），一眼区分“列表里立刻启用”与“挑模型弹窗里批量勾选”。
3. **“没测通先保存”只开在设置窗口，还是连聊天旁的新手接入也一起开？**
   设置页的“接一家”与聊天侧/新手引导的“接上模型”共用同一套接入流程。
   - **推荐**：只给设置窗口的“接一家”放“先保存，稍后再配”；聊天侧与新手引导仍默认测通才用（测不过保留输入不清空密钥，但不留半成品污染聊天模型下拉）。

---

## 附表一：逐项择优（现版 vs 改版前 vs 新原型）

### 两边都有、逐项比出来的

| 项目 | 现版 | 改版前 | 新原型 | 融合后用哪个 | 为什么比三者都好 |
| --- | --- | --- | --- | --- | --- |
| 页面分区 | 服务商、谁来做、花钱与重试、对话太长时四段竖排叠在一页 | 服务商、模型角色、运行可靠性拆成左栏 3 个独立页 | 页顶 3 段分段切换（服务商 / 模型角色 / 保护与压缩） | **用新原型**（页顶 3 段，文案沿用现版“服务商 / 谁来做 / 保护与压缩”） | 保持外层左栏 12 页不膨胀，又不用跨过 80 个模型去页底找角色或压缩 |
| 服务商导航 | 单列手风琴就地展开，80 模型推飞别家；没密钥仍写“在用” | 164px 左侧栏 + 顶部“全部模型”总数 + 故障图标 + 右键/键盘；720px 收成下拉 | 184px 安静侧栏（透明底 + 细线）+ 诚实状态标 + 右键/键盘 + 底部唯一“接一家”；窄窗收下拉 | **用新原型布局 + 现有组件外观** | 兼顾多服务商秒切与安静观感，去掉虚假“在用”误导，窄窗不挤 |
| 服务商头部 | 改名、换图标、复制埋进页底“更多”；删除文字钮也在页底 | 头部常驻图标、改名、复制；侧栏悬停露垃圾桶 | 头部常驻图标、行内改名、诚实状态；复制、高级与删除进头部 `⋯` 更多菜单 | **用新原型**（保留现版 `ProviderHeader` 的上传/内置/首字母三类换图标能力） | 高频改名/换图标一步到位，危险删除收进二级菜单防误碰，同时保留右键与 `Delete` 快捷键 |
| 连接区 | 密钥、地址展开占 ~140px，协议/检测/代理/请求头埋在页底“更多” | 全部表单常驻展开，占去半屏 | 健康时收成 1 行摘要（密钥状态、地址、格式），点了展开；故障/缺密钥/刚接上自动展开，报错旁直给“换一把”“重新拉取” | **用新原型**（展开后沿用 `ProviderDetail` 的地区选择、代理模式和 `HeadersEditor`） | 平时把高度让给模型列表，故障时一步直达修错，不丢地区和请求头编辑 |
| 密钥操作与退出键 | 已存密钥时“清除”藏在“换一把”后面；无取消按钮，按 Esc 误关整个窗口 | 常驻密码框 + 红色“清除” | 展开连接区即可直接粘贴替换，“清除”常驻，“取消”明确，Esc 只取消本次输入 | **用新原型**（保留现版 `env:变量名` 输入识别与只存本机提示） | 修掉合同违背与误关窗口缺陷，不丢环境变量写法 |
| 模型上方工具条 | 标题+按钮、搜索两排，来源刷新与自动加入埋在“更多” | 标题+按钮、来源+刷新、自动加入、搜索共 4 排 | 压成 1 排（总数、刷新、行内搜索、`筛选` 弹层、挑模型/手动加/测全部）；有筛选时多 1 条已选芯片条 | **用新原型**（搜索阈值用改版前 `> 8`，保留现版超 20 个测全部小浮层确认与“不测了”） | 高度从 4 排缩到 1 排，筛选不占常驻空间又看得见选了什么 |
| 80 模型分组 | 按模型前缀切出 40+ 个 1–3 条小段，默认全折叠 | 同现版，按前缀切碎 | 按 6 大品牌粗分（Claude / GPT / Gemini / DeepSeek / Qwen / 其他），默认展开可折叠 | **用新原型前端粗分**（搜索时自动平铺直达，不改后端存储字段） | 告别翻字典式逐组点开，扫 80 个模型无阻力 |
| 模型行 | 2 列复选框，丢了看图/推理图标，窗口与单价全藏悬停，测/改按钮默认隐藏 | 单行全列（开关、名称、id、角色、能力图标、窗口、单价、常驻测/改） | 36px 单行（开关、名称+id、角色/状态标、能力图标、窗口、单价、常驻测/改），1440 宽一屏看 ≥10 行 | **用新原型 + 现版文字反馈**（保留现版 `✓ 能用` / `用不了` 弹窗、“缺窗口”就地补钮与停用被角色占用的行内确认） | 可横向扫视窗口、单价与能力，1100px 也不截断 |
| 接一家与空态 | 空态推荐（DeepSeek 读 10 万字约 2 毛、代理提醒、“模型是什么？”）很友好；但常用外全藏二级，丢模型数、再添一份与 3 种空白模板，测不过删商清密钥 | 独立 2 列全目录，有搜索回车、模型数、已添与再添一份、4 种空白模板；但空态干瘪 | 空态留住现版直连推荐与科普；点“接一家”一进门直搜全部两列目录，保留推荐标记、模型数、再添一份、4 种空白模板，支持“先保存，稍后再配” | **两家合并**（空态沿用现版引导，接入窗口按新原型合目录并允许先保存） | 新手看得懂成本与代理，熟手与中转站用户一步直达且离线不怕丢配置 |
| 谁来做（模型角色） | 压在所有服务商下面，0 家时隐藏；删了顶部规则，思考档压窄到 112px | 左栏独立页，有顶部规则、分组副标题、思考档宽 140–180px | 顶部分段直达，0 家也可见；补回 1 行报错规则与梯度/专精分组；带搜索下拉与宽思考档 | **用新原型**（保留现版角色图标选择、自定义专精行内改名与 `SearchSelect`） | 改完模型 1 步切过来绑角色，未绑定报错语义不再误解 |
| 保护与压缩 | 结构化 3 档压缩很清晰，但和重试/超时/费用拆散在页底 | 集中在独立页，但压缩是原始 JSON 文本框 | 合并进第 3 分区 | **结构化内容全用现版，入口用新原型第 3 分区** | 集中好找，告别原始 JSON，不新增无后端支撑的假项 |
| 单作品只读态 | 保留可见值 + 页顶“所有作品共用”横幅与“去改所有作品的”直达钮 | 切到单作品整页灰掉不可点 | 沿用现版横幅 | **用现版 `.settings-window__share` 与 `SettingsPart` 锁定态** | 看得清生效值，1 步跳回全局修改 |

### 原型里有、融合时收掉或换回现版的

- **内置角色里的“视觉”**：后端没有此内置角色，改为真实的 5 个内置角色（轻量 / 快速 / 主力 / 深度 + 压缩）。
- **压缩里的“关闭”和“保留最近轮次”**：后端无此字段，改为真实三档（留出余量 / 按比例 / 定死长度）。
- **演示顶栏（场景切换 / 宽窄切换）**：仅原型评审用，实装不进产品。

### 现版与旧版已有、原型未细画但实装必须留住的细节

- 停用正在被角色绑定的模型时，行内弹出确认条（`ModelRow.vue`）。
- 密钥框支持 `env:变量名` 写法、写失败回滚草稿、等待进行中的写操作完再触发协议检测（`ProvidersPage.vue` 的 `pendingWrites` 与 `resetToken`）。
- ChatGPT 订阅登录流程完整保留：授权页被拦时显示手动打开链接、额度用完提示与用量管理链接、注销未确认提醒（`ProviderDetail.vue`）。
- 超过 20 个模型点“测全部”时的锚定确认浮层、并发进度（`done/total`）、单模型或整批取消（“不测了”）。
- 换图标支持内置 / 上传 PNG 缩放（`scaleIcon`）/ 首字母 / 恢复默认（`ProviderHeader.vue`）。
- “编辑模型”的“恢复来源值”、单模型自定义压缩与单模型请求头；“挑模型”支持非对话/未知类型单列分组（`ModelEditDialog.vue`、`ManageModelsDialog.vue`）。
- 打开设置时的定向聚焦（`focus: "add"`、指定服务商聚焦密钥框、指定角色聚焦模型下拉）与全局设置搜索高亮跳转（`model.spotlight`）。

---

## 附表二：风格统一表（原型样式 → 现有设置窗口实装口径）

原则：**全部 15 处均以现有设置窗口与 `nb-ui` 为准**，不新做只给这一页用的控件，不改全站令牌。

| 序号 | 部位 | 原型里画的 | 现有设置窗口是什么（组件 / 令牌 + 文件） | 实装用哪个 |
| --- | --- | --- | --- | --- |
| 1 | **左栏外框与分组** | 228px 贴边铺满 + 1px 右边框 + 组间横分割线 | `SettingsSide.vue`：236px 内嵌浮岛（`margin: 8px 0 8px 8px`、圆角 `calc(var(--radius-dialog) - 8px)`、底色 `color-mix(in srgb, var(--bg-main) 52%, var(--bg-sidebar))`），无右边框，组间 `margin-top: 14px` 无横线 | **用现有**（完全不动 `SettingsSide` 样式） |
| 2 | **左栏图标与选中色** | 20×20 单色圆角块 + 写死蓝渐变 `#357094→#265470` | `SettingsPlaceTile.vue`：24×24 多层色块 SVG（`border-radius: 7px`，`--settings-tile-*` 声明于 `packages/neuro-book/src/web/styles.css:93-130`）；选中项用 `useActiveSlide` 滑动胶囊（`SettingsSide.vue:346`，`--accent-main` 渐变 + 投影） | **用现有** |
| 3 | **作品切换卡** | 两枚自定义按钮 + 1 字方块封面 | `SettingsSide.vue:156`：`nb-ui` `SegmentedControl`（`full-width`、透明槽、`height: 48px`、`--radius-button-lg`）+ `SettingsScopeCover.vue`（25×35 多书/星空封面 SVG、`--settings-cover-*`） | **用现有** |
| 4 | **页顶标题区与关闭钮** | 46px 矮条 + 1px 底线 + 15.5px 标题 + 内置关闭叉 | `SettingsSectionHeading.vue`：72px 浮动无底线标题区（滚过后渐显 `--settings-window-surface` 淡底），标题 `--text-xl`（20px / 28px 行高、`--weight-strong`），两侧 `--settings-inset: 56px`；关闭钮由 `FloatingWindow` 外框画在右上角 | **用现有**（`SettingsSectionHeading` + `FloatingWindow`） |
| 5 | **页内分段切换** | 手写 `.nb-seg`（24px 项、5px 圆角） | `nb-ui` `SegmentedControl`（`packages/nb-ui/src/components/controls/SegmentedControl.vue`，`size="sm"`，消费 `--radius-control: 7px` 与同心纸片槽 `.nb-ui-trough`） | **用现有 `SegmentedControl`**（见下方壳层说明） |
| 6 | **按钮与图标钮** | 手写 `.nb-btn` / `xs` 24px / 虚线添加钮 + 手写内联 SVG | `nb-ui` `Button`（`size="sm"` 高 28px、`--radius-button-sm: 7px`、`variant="primary\|secondary\|ghost\|danger-ghost"`）与 `IconButton`（`size="xs\|sm"`）；图标一律用 UnoCSS `i-lucide-*`（`packages/nb-ui/src/components/controls/`） | **用现有 `Button` / `IconButton` + `i-lucide-*`**（“接一家”用 `variant="secondary"`，不用虚线边框） |
| 7 | **开关与勾选** | 手写 `.nb-switch`（28×16） | `nb-ui` `Switch`（`controls/Switch.vue`，`size="sm"`）与 `Checkbox`（`form/Checkbox.vue`） | **用现有 `nb-ui` `Switch`（或 `Checkbox`，见待定第 2 条）** |
| 8 | **输入框与数字框** | 手写 `.nb-input`（12.5px）+ 手写搜索清除叉 + 手写步进器 | `nb-ui` `Input`（`form/Input.vue`，`size="sm"`，`icon-class="i-lucide-search"`，`clearable`）与 `NumberInput`（`form/NumberInput.vue`） | **用现有 `Input` / `NumberInput`** |
| 9 | **下拉、搜索选择与弹层** | 自写 `.nb-select-trigger` + `.nb-popover` | `nb-ui` `Select`（`popup/Select.vue`）、`SearchSelect`（`form/SearchSelect.vue`，`RolesPage.vue:280` 已用）、`DropdownMenu`（`popup/DropdownMenu.vue`，用于头部 `⋯`）、`ContextMenu`（`popup/ContextMenu.vue`，用于侧栏右键）、`Popover`（`feedback/Popover.vue`，用于筛选弹层与报错详情）；统一消费 `--glass-bg`、`--glass-lens`、`--radius-menu: 10px`、`--menu-item-h: 30px`、`--elevation-menu`（`vars.css:103-146`） | **全部用现有 `nb-ui` 浮层组件** |
| 10 | **卡片、窗口底色与单作品横幅** | 8–10px 圆角 + 实线 `#dcd6ca` 边框；全宽顶栏式横幅 | `SettingsWindow.vue:467` 窗口底 `--settings-window-surface`；`SettingsGroup.vue:96` 卡片 `--panel-surface`、`--radius-panel: 12px`、外描边 `box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 3px color-mix(in srgb, var(--shadow-color) 9%, transparent)`；单作品横幅用 `.settings-window__share`（`SettingsWindow.vue:517`） | **用现有 `SettingsGroup` 与窗口底色/横幅** |
| 11 | **行高** | 左栏 31px、模型行 35px、设置行 36–40px | 左栏 `36px`（`SettingsSide.vue:305`）；常规设置行 `min-height: 52px`（`SettingsRow.vue:246`），紧凑行 `40px`（`SettingsRow.vue:485`）；`ModelRow` 原来就是 `36px`（`ModelRow.vue:156`） | **左栏与表单行用现有；模型行保持现有 `ModelRow` 的 `36px`**（1440 宽可看 ≥10 行） |
| 12 | **字号与字重** | 13px 正文、12.5px 控件、15.5px 标题、多处 `font-weight: 700` | `packages/nb-ui/themes/nbook/vars.css:62-67`：`--text-xl: 20px` 页标题、`15px` 组标题（`SettingsGroup.vue:67`）、`--text-sm: 14px` 正文与控件、`--text-xs: 12px` 说明与状态、`--text-2xs: 11px` 角标；字重上限 `--weight-strong: 600`（`tokens.css:35` 规定 700 仅许用于 ≥20px 标题） | **全部改回 `nbook` 字号与字重令牌**（模型名 `--text-sm` 14px，id/单价/状态 `--text-xs` 12px） |
| 13 | **状态指示、小角标与能力图标** | 自绘 `.status-pill` 浅底胶囊；看图图标用蓝色 | 现有无胶囊底：`SettingsDisclosureRow.vue:150` 用 7px 状态圆点 + `--text-xs` 次要字；错误条用 `SettingsNotice.vue`；模型行小标用 `ModelRow.vue:179`（`--radius-pill` + `14% --accent-main` + `--text-2xs`）；能力图标直接复用 `CapabilityIcons.vue`（看图 `--status-success`、推理 `--accent-main`）；服务商图标用 `ProviderIcon.vue`（含上传 PNG） | **用现有状态点、`SettingsNotice`、`CapabilityIcons`、`ProviderIcon`**（不新引入已弃用的 `Badge`） |
| 14 | **对话框与弹窗** | 原生 `<dialog>` + 13px 圆角 | 现有 `FloatingWindow`（`ModelEditDialog.vue` 与 `ManageModelsDialog.vue` 已用，非模态可拖可改尺寸）、`ModalDialog`（接一家弹窗）与 `AlertDialog`（删除确认），消费 `--radius-dialog: 14px`、`--elevation-dialog` | **用现有 `FloatingWindow` / `ModalDialog` / `AlertDialog`** |
| 15 | **内侧栏与模型表头** | 内侧栏 1px 实体线；24px 灰底表头 | 现版无内侧栏与表头；遵循 `design-language.md`“浮层内分栏不给面”，服务商侧栏不加外框卡片，透明底 + 单条 `var(--divider)` 竖线；列标签行 26px，只用 `--text-xs` `--text-muted` 与 `var(--divider)` 底细线 | **按现有设计语言轻量化绘制，不叠双层卡片** |

**共享壳层扩展说明（不新造页面私有控件、不改全站令牌）**：
- `SettingsWindow.vue` 目前在 `place: "models"` 挂了 4 个独立分区（`providers`、`roles`、`reliability`、`compaction`），多分区时强制走外层单列滚动（`max-width: 760px`），只有单分区 `layout: "fill"` 才能占满窗口高度做内部双栏独立滚动。
- 实装时在 `SettingsWindow.vue` / `SettingsSectionHeading.vue` 仅做 1 处轻量壳层配合：**支持单页内顶栏分段（如挂在标题区右侧或标题下方的 `SegmentedControl`），把 `models` 页的三个子分区按选定页切换，并在“服务商”子分区启用 `fill` 占满高度，同时保持全局搜索 `model.spotlight` 命中 `nbook.models.roles`、`nbook.agent.reliability`、`nbook.models.compaction` 时自动切到对应子分区并滚到高亮行**。
- 唯一影响全窗口其余 11 页的共享改动是第 3 批的 **`NARROW_MAX` 断点从 `600px` 放宽到 `740px`**（`SettingsWindow.vue`、`SettingsSide.vue`、`SettingsSectionHeading.vue`），让 720px 分屏下全部设置页左栏都能自动收顶、不再挤断内容。

---

## 附表三：原型里的真机数据与后端核对表

结论：**后端远程合同与存储层不需要新增任何接口（0 项）**，全部核心能力后端已经具备；只需补 2 处前端/共享编排逻辑，另有 2 项原型多画而后端没有的字段不做。

| 能力 / 数据 | 核对结果 | 源码依据与实装做法 |
| --- | --- | --- |
| 单价（`$0.3 / $1.2`）与人民币感受（读 10 万字约 2 毛） | **现在就有** | `ModelRow.price` 四元组（`packages/nb-models/src/contract/shapes.ts:69`），前端已有 `priceText`（`models/web/text.ts`）与 `cny.ts`、`PickProvider.vue` |
| 模型能力（看图 / 推理 / 推理档） | **现在就有** | `ModelRow.vision` / `reasoning` / `efforts` / `thinking`（`shapes.ts:64-67`），直接复用现成组件 `models/web/components/CapabilityIcons.vue` |
| 上下文窗口与缺窗口就地补 | **现在就有** | `ModelRow.contextWindow` 与 `status === "incomplete"`（`shapes.ts:62,71`），已有 `ModelEditDialog` 自动聚焦窗口字段 |
| 国内直连 / 要开代理标记 | **现在就有** | `Template.group`（`china / international / gateway / other / custom`，`nb-models/src/core/templates.ts:14-27`）与 `provider-guides.json` 的 `abroad` |
| 每家模型数与跨服务商启用总数 | **现在就有** | `Template.modelCount`、`SnapshotProvider.modelCount` / `enabledCount`（`shapes.ts:138-139,219`） |
| 4 种空白兼容模板（OpenAI / Anthropic / Gemini / 本机） | **现在就有** | `BLANK_TEMPLATES` 全在 `nb-models/src/config/shapes.ts:18` 与 `templates.ts:80`；仅 `AllProviders.vue` 此前隐藏了 Anthropic 与 Gemini 两项 |
| 同家模板“再添一份” | **现在就有** | 后端 `addProvider`（`nb-models/src/core/core.ts:1023`）天然支持同模板多实例并自动加编号；仅 `connector.ts` 的 `existingOf` 此前强行复用了已有那家 |
| 协议检测（4 种协议并行试测 + 一键采纳） | **现在就有** | 远程合同 `detectApi` / `adoptApi`（`nb-models/src/contract/settings-spec.ts`）与 `ApiDetectResults.vue` |
| 按服务商测全部（并发控制、超 20 个确认、进度与取消） | **现在就有** | `models-store.ts:51-53`（`CHECK_CONCURRENCY=4`、`CHECK_CONFIRM_ABOVE=20`、`checkTargets`/`checkAll`/`cancel`） |
| 诚实连接状态（缺密钥 / 环境变量未设 / 登录失效 / 额度用完） | **现在就有** | `SnapshotProvider.key` 五种状态（`shapes.ts:19-35`）；改侧栏与头部展示即可，不再对故障商写“N 个模型在用” |
| 换图标（内置/上传/首字母）、改名、复制一份、自定义请求头、单家代理、ChatGPT 登录 | **现在就有** | 全部已在 `nb-models/src/contract/settings-spec.ts` 与 `ProvidersPage.vue` / `ProviderHeader.vue` 接通 |
| 重试次数、首包/流超时、费用提醒/上限、OpenRouter 署名、自动压缩 | **现在就有** | 分别在 `agent/shared/settings.ts`（`modelRetries`、`warnCost`、`maxCost`）与 `models/shared/settings.ts`（`streamFirstEventTimeoutSeconds`、`streamIdleTimeoutSeconds`、`openRouterAttribution`、`compaction`），且均已声明 `place: "models"` |
| **没测通也能先保存** | **改前端/共享编排层**（后端已有） | 后端 `addProvider` / `updateProvider` / `setKey` 本就不要求先测通，是 `models/shared/connector.ts:218-225` 在失败时主动 `rollback` 删掉了新建服务商；给 `connector.ts` 增加不回滚保存路径，并在 `ProviderKeyForm.vue` 补“先保存，稍后再配”按钮即可 |
| **80 模型按粗粒度品牌筛选/分组** | **补前端展示归类**（不改后端） | 后端 `seriesOf()`（`nb-models/src/config/rules.ts:62`）只裁末尾版本后缀导致 40+ 碎组；前端按模型 id/group 做一层粗品牌映射供筛选弹层与大组折叠用，不改后端存储字段 |
| **其它设置页 4 处**（审批规则 / 上网查资料 / 窄窗 / Bot 岗位） | **全为纯前端改动**（后端已有） | `nbook.agent/permissionRules` 与 `modeWriteAction` 存储和 `agent/shared/permission-rules.ts` 都在；`web-tools` 的 `setKey`/`clearKey`/`check` 本就按 `provider` 独立工作（`SearchSettingsPage.vue:276,294`）；窄窗与 Bot 岗位仅为布局改动 |
| 自动压缩“关闭”档与“保留最近轮次” | **不做** | `CompactionSettingSchema`（`CompactionPage.vue:26`）只有 `reserve / percent / tokens` 三档，无“关闭”与“保留轮次”字段，后端未承诺 |
| 内置梯度角色“视觉” | **不做** | `BUILTIN_ROLES`（`nb-models/src/config/shapes.ts:145`）固定为 `tiny / fast / main / deep` + `compaction` 共 5 档，视觉可由用户自建专精角色 |

---

## 依据

- 开发者答复与备注：`artifacts/review/answers/20261228T033654190Z-d8aee597.json`、[README.md](README.md)、[audit.md](audit.md)。
- 设置窗口与共享设置组件：`packages/neuro-book/src/plugins/settings/web/components/{SettingsWindow,SettingsSide,SettingsPlaceTile,SettingsScopeCover,SettingsSectionHeading,SettingsPart}.vue`、`packages/neuro-book/src/ui/settings/{SettingsGroup,SettingsRow,SettingsFieldRow,SettingsDisclosureRow,SettingsNotice}.vue`、`packages/neuro-book/src/web/styles.css`。
- `nb-ui` 令牌与组件：`packages/nb-ui/src/tokens.css`、`packages/nb-ui/themes/nbook/vars.css`、`packages/nb-ui/src/components/index.ts`。
- 模型插件前后端与合同：`packages/nb-models/src/config/{shapes,rules}.ts`、`packages/nb-models/src/contract/{shapes,settings-spec}.ts`、`packages/nb-models/src/core/{core,templates,members}.ts`、`packages/neuro-book/src/plugins/models/{shared/connector.ts,shared/settings.ts,shared/provider-guides.json,web/plugin.ts,web/models-store.ts,web/components/*.vue,web/components/connect/*.vue}`。
- 其它设置页：`packages/neuro-book/src/plugins/agent/{shared/settings.ts,web/components/ProfileSettingsPage.vue}`、`packages/neuro-book/src/plugins/web-tools/web/components/SearchSettingsPage.vue`、`packages/neuro-book/src/plugins/bots/web/components/BotSettingsPage.vue`。
