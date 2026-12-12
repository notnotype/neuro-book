# w00065 t05 插件页界面重做：实施计划

逐元素细节、文案、测试清单与 Lab 场景见 [plan/appendix.md](plan/appendix.md)（下文“附录 A 到 D”指它）；派子代理时只给本文和它那一片的附录。

## Context

- **为什么做**：插件页（左栏、详情、市场页、确认框）层级乱、同一件事写几遍、一个颜色几种意思，另有两处实测缺陷（市场页 640 宽时源名字宽 0、刷新失败句压在插件数上）。诊断见顾问报告 `reports/ia-opus.md`。
- **已定设计**：Task README 两轮评审的答复与“按推荐处理”全部照做：以方向 A（`artifacts/review/r2/direction-a.html`）为骨架，取 B 的四处（状态区主状态行放大与问题按入口分条、需处理组行尾读数、市场源摘要状态点、待生效时底部淡底），确认框用 B 的分层提案（`r2/b-p2.webp`）。不取：左栏底部收成一行、虚线安装框、搜索框加高、宋体标题、选中行连纸面。
- **合同**：[`runtime/plugin-install`](../../../../../docs/specs/runtime/plugin-install.md)、[`runtime/plugin-sources`](../../../../../docs/specs/runtime/plugin-sources.md)、[`runtime/plugin-marketplace`](../../../../../docs/specs/runtime/plugin-marketplace.md)。行为不变，只改界面措辞的句子。
- **工作位置**：Work 分支 `feat/w00065-official-plugin-market`，worktree `.worktree/w00065-official-plugin-market`（现落后 master 17 个提交、领先 0 个）。开工先快进到 master 并 `bun install`。t04 等若同时在这条分支上做且碰 nb-ui，改开 `.worktree/w00065-t05-plugin-page-ui`。
- **约束**：nb-ui 的三处改动不在本 Task 里做：按 ui-development 第 3 条“另开库所属 Work 的 Task”，开在 w00063 的 t44（nb-ui 先合入 master，t05 从 master 开分支）；其它使用方外观不变；组件改动同步同名 `.md` 与 Lab 场景；Spec 在主工作区 master 上改。

## 技术选型

| 问题 | 选用 | 否决 |
|---|---|---|
| 左栏条目跨组移动 | 一个 `TransitionGroup`，组标题与行压平 | 每组一个（现状，跨组只能淡出淡入）；手写 FLIP |
| 状态区出现与消失 | nb-ui `Collapsible`（受控、无 trigger） | 自写高度过渡 |
| 属性清单 | nb-ui `DescriptionList`，补值插槽 | 手写表格 |
| 市场源展开 | `Collapsible`（带 trigger） | — |
| 源行“更多” | `DropdownMenu` + `IconButton` | — |

理由：`TransitionGroup` 自带 FLIP，时长取 `--motion-move`，减弱动效时它已归零（nb-ui `tokens.css` 第 344 行）；`Collapsible.md` 写明“不给 trigger 时按受控 open 做随状态出现与消失的内容”。Reka 的 `CollapsibleRoot` 缺省 `unmountOnHide: true`（`node_modules/reka-ui/dist/Collapsible/CollapsibleRoot.js` 第 26 行），nb-ui 没改它：收起时内容不在 DOM 里，测试要先展开再定位。

## 关键设计

### nb-ui（`packages/nb-ui/src/components/`；由 w00063 t44 实现，本节是它的计划）

1. **`display/Badge.vue` 加 `info`**：`BadgeTone` 加 `"info"`，`.nb-badge--info` 照 `--success` 的写法取 `--status-info`。nbook 与 macos 主题都有 `--status-info`（`themes/nbook/colorways.ts` 第 61、109 行），不补 token。`CornerBadge.vue` 用同一个类型、透传给 `Badge`，随之可用。
2. **`feedback/AlertDialog.vue` 开尺寸档**：`size?: "default" | "wide"`，缺省 `"default"`（420）；`"wide"` 给 `ModalDialog` 传 `:width="480"`。
   - 约束：`DialogSurface` 按量到的宽排页脚（`dialog-frame.ts` 的 `footerFillsRow`，`NARROW_FOOTER_MAX_PX = 420`），超过 420 就右对齐、在按钮左边常驻一条状态行（`DialogSurface.vue` 第 228 行起），480 档的按钮就不再平分整行。所以 `ModalDialog` 加 `footerFill?: boolean`（缺省 `false` 照旧按宽判断；`true` 时不论宽窄按窄框排），传到 `DialogSurface`，`footerFillsRow(size, widthPx, force)`。`AlertDialog` 总传它，与它 `.md` 写的“按钮平分整行、没有状态行”一致；缺省 420 本来就按窄框排，外观不变。
3. **`display/DescriptionList.vue` 加值插槽**：`DescriptionItem` 加 `key?: string`（`v-for` 用 `item.key ?? item.label`）；作用域插槽 `value: (props: {item: DescriptionItem; index: number}) => unknown`，缺省内容仍是 `item.value`。调用方 `feedback/web/components/PreviewStep.vue`、`nb-site-web/src/pages/admin/MessagesPage.vue` 与插件 SDK 再导出（`neuro-book/src/sdk/components.ts`）只多一个可选插槽；跑 `src/sdk/sdk.test.ts` 确认 SDK 面没变。
4. `.md` 四份（Badge、AlertDialog、ModalDialog、DescriptionList）、nb-ui CHANGELOG 的 Unreleased、Lab 场景（附录 D）。

### 状态模型与颜色（`neuro-book/src/plugins/plugins/web/plugin-status.ts`）

- 本地 `BadgeTone` 加 `info`；`BADGE` 的 `update` 改 `info`，`check-failed` 改 `neutral`。分工：info 只表示可更新；warning 表示待生效、市场旧副本、确认框的权限扩大与受阻；danger 表示问题、封禁、刷新失败、确认框里会丢东西的；accent 只留给选中、主按钮与链接。
- **“已固定”不再是状态**：`statusKindsOf` 去掉 `pinned`（`ORDER`、`PluginStatusKind` 同步），头部徽标、左栏行尾、窄屏下拉都不再写它，只在属性清单写（见“需要开发者确认的点”第 1 条）。
- `primaryText` 对 `update` 写短键 `status.updatableShort`（“可更新”）；`longText` 改由 `statusText` 给完整句；窄屏下拉选项的 `description` 改取 `longText`。
- `StatusView` 加 `readonly disabled: boolean`（现在 `secondary` 里“已禁用”那条的条件），头部第二行只写它；`secondary` 留给左栏 `title`。
- `PluginsPage.vue` 的 `PICKER_TONE` 加 `info`（`Select` 的 `Tone` 已含 info）。

### 左栏（`web/components/PluginsRail.vue`、`PluginsPage.vue`）

- **分组**：页面传 `attention` 与新的 `rest`（`thirdParty` 去掉 `attention`；`needsAttention` 不变）。标题“需处理 / 其余第三方 / 内置”，没有需处理时“第三方 / 内置”。组个数与“市场”计数为 0（或 `null`）不画。
- **压平**：滚动区只有一个 `TransitionGroup`，子项依次是组标题（key `title:<组>`，`data-plugin-group-title`）、空态行、插件行（key 是 id）。`data-plugin-group` 从祖先容器变成**行自己的属性**（值仍是 `attention`、`third-party`、`builtin`）。定位规则：要限定组时写复合选择器 `[data-plugin-row="…"][data-plugin-group="…"]`，不限定时写 `[data-plugins-rail] [data-plugin-row="…"]`；“祖先 + 后代”的旧写法全部失效（清单见附录 C）。
- **移动**：插件换组时位置变了的行与组标题滑过去（`.plugins-rail-row-move` 用 `--motion-move`、`--ease-layout`），位置没变的不动；离开的行 `position: absolute` 再淡出，免得后面的行先跳。不变量：一个 id 在左栏只出现一次（`attention` 与 `rest` 不相交），否则 key 重复。
- **行尾**：需处理组画图标加读数（`data-plugin-readout`）：可更新写 `updatableVersion`，有问题写条数（`problemsOf` 的条数，没登记的原因算 1），封禁只画图标；读数格约 44px、`tabular-nums`，名字先截断。其余组仍是 22px 图标格，加 `--info` 颜色类。
- **键盘**：序列改成 市场 → 需处理 → 其余第三方 → 内置；所有行“当前项 `tabindex=0`、其余 -1”；`focusCurrent()` 用 `[data-plugins-rail] [data-plugin-row][aria-current='true']`。
- **底部四个动作**：保留四项与原有 `data-*`；改成与列表同一条左缘与图标列（左对齐的 ghost 按钮、不居中），“上次检查”缩进到按钮文字起点挂在“检查更新”下，“全部更新”的个数用 `Badge tone="info" size="sm"`。
- **窄于 600px**：下拉（`data-plugins-narrow-picker`）保留；选项按 需处理 → 其余第三方 → 内置 排，需处理项带色点。

### 详情（`web/components/PluginDetail.vue`、`PluginsPage.vue`）

三块：头、状态区、属性清单（逐元素见附录 A）。

- **头**：40px 图标格、16px 名称、一枚徽标；第二行 id、版本与“已禁用”，`align-items: baseline`、同字号（修基线）。开关与“更多”菜单不变（菜单里的固定与取消固定照留，plugin-sources 输出 19）。
- **状态区**（`data-plugin-status-area`）：把要画的种类按主徽标顺序画成行，第一行是主状态行（32px 圆底图标、15px 标题、这块里唯一的实底主按钮），其余是 40px 的次要行。**要画的种类**不直接照搬 `status.kinds`：封禁与卸载中的屏蔽已经在 `statusKindsOf` 里（`updatableVersion` 等），照用；但 `statusKindsOf` 不互斥，而现状详情的 `v-else-if` 让“可更新、检查失败、不兼容”同一时刻只画一行（plugin-sources 输出 19：只有不兼容的新版本时才写不兼容）。状态区沿用这条互斥与先后（以 `PluginDetail.vue` 现有分支为准，实现时先读），不要同时画“可更新 1.1.0”与“2.0.0 要求更新的 NeuroBook”；封禁行在卸载中时不画按钮、三种加载状态的说法照现状（附录 A 补）。
- **问题按入口分条**：`ProblemLine`（`PluginDetail.vue` 导出）改成 `{group: "entries" | "contributions" | "catalogs"; tag: string; what: string; why: string; fromServer: boolean}`，页面的 `problemLine()` 按它拼。
- **快照时刻**：删右栏顶部的 `data-plugins-snapshot` 一句。`refresh()` 读到列表时记 `listedAt = Date.now()`；有来自服务端（`item.problems`）的问题时，问题主行的副句写“服务端的问题截至 时刻”，只有本窗口的问题时不写。
- **高度过渡**：状态区包在 `Collapsible` 里，`open` = 有要画的种类。换插件是整块换（`:key="current.id"`），不过渡；同一插件的状态出现或消失时高度过渡。收起期间保留上一次的行（同确认框缓存 `preview`），否则先变空再收。
- **属性清单**（`data-plugin-props`）：`DescriptionList` 一列，来源、代码仓库、发布者、贡献，用值插槽画链接与 `data-*`；固定时多一行“版本：固定在 x.y.z”带“取消固定”；缺省值（“未固定，跟随兼容更新”）不写。
- 不变量：版本号在头与状态区各写一次；状态区实底主按钮至多一个。

### 市场页（`web/components/PluginMarketPage.vue`）

- 仍是“市场源 / 浏览”两节（输出 15），节标题保留给读屏。市场源一节平时只剩一行摘要（`data-plugin-market-sources-toggle`，`aria-expanded`）：每个源一枚状态点、“市场源 N · N 个旧副本 · N 个刷新失败”（N 是 `sources.length`，与页头已有的“N 个可用市场 · N 个插件”各管各的：页头是可用的，摘要是全部的），计数 0 的段不写，`aria-live` 从各行移到摘要上。
- 展开后是各源行与“添加市场…”（`data-plugin-market-add` 也在折叠区里）。每行两行等高：名字不缩、地址先缩；第二行是状态文字的固定两行槽位，与插件数不同行（修两处缺陷）。“移除”“停用/启用”进“更多”菜单，`data-*` 落在 `#item` 插槽的文字上。
- **开合规则**：默认收起；**列表读完之后**（不在加载中）可用市场为 0 时自动展开，**只自动展开、不自动收起**，且自动展开只在“读完且为 0”这一次判断（加载中可用数也是 0，不能触发，否则列表没读完就打开页面会永久展开）（官方上线前去添加市场时，可用数从 0 变 1，正在看的那一行不能消失）。开合状态在组件内，换页后回到默认。
- **结果行**：第一行按优先级让位（名称、id 有下限；市场名先缩到 0）；右端同宽一格（132px，结果区窄于 480 时 112px），安装、更新到 x、已安装、需要新版应用四种形态同框居中，待生效是 warning 徽标。

### 确认框（`web/components/PluginConfirmDialog.vue`）

- `AlertDialog` 传 `size="wide"`；标题与按钮文字不变。
- 来源与仓库变了：在原行上划掉原值（`data-plugin-confirm-origin-was`）、行尾“变了”徽标（`data-plugin-confirm-origin-changed`、`-repository-changed` 落在徽标上）。原值是市场时写市场名：新增可选属性 `originMarket?: (url: string) => MarketIdentity | null`，页面传 `market.sourceOfUrl`。
- 提醒分三层（`data-plugin-confirm-layer`）：`danger` 会丢东西的（本地改动、降级）在前；`scope` 能做的事变多了（服务端代码、Agent 工具合成一组小标签）；`blocked` 受阻明细与没核对的插件常驻在最后。信任句常驻。哪几条仍由 `remindersOf`（`src/plugin-platform/shared/update-reminders.ts`，命令行共用）判断，不改。

### 底部生效时机句（`PluginsPage.vue` 的 `data-plugins-restart`）

常驻、高度固定。有待生效变化时整行铺 `--status-warning-bg`、换 `page.pendingNote`，底色与字色用 `--motion-move` 过渡，行上加 `data-plugins-restart-pending`。为了高度不变，文字改单行省略、全文进 `title`（现在可折行，接上 `liveNote` 会长高），窄于 600px 也不再 `flex-wrap`。

## Spec 与文档改动

在主工作区 master 上改（先读 `writing-specs`），与代码合入同一天提交。

| 文件与条目 | 改什么 |
|---|---|
| plugin-sources 输出 11 | 提醒的写法（见下 1） |
| plugin-sources 输出 19 | 主徽标的说法、“已固定”的位置（见下 2） |
| plugin-sources 输出 20 | 不改 |
| plugin-marketplace 输出 13、5 | 不改 |
| plugin-marketplace 输出 15 | 市场源摘要、更多菜单、需要新版应用（见下 3） |
| plugin-install 输出 2、8、9 | 不改 |
| plugin-install 输出 10 | 加快照时刻（见下 4） |

1. “各有一行提醒；来源与代码仓库的提醒写出原来的与这次的”改为“各有一条提醒；来源与代码仓库的变化写出原来的与这次的”。命令行（输出 20）打印的条目不变。
2. “每行一枚主徽标”改“每行行尾一格主状态”；“固定的写‘已固定’”改“固定的在属性里写‘固定在 <版本>’并给‘取消固定’”。详情里的“<版本> 要求更新的 NeuroBook”不改（评审只定了市场结果尾格）。
3. 市场源一节改为“平时收成一行摘要（几个市场、几个旧副本、几个刷新失败，每个市场一枚状态点），展开后每个源一行，有名字、地址、状态、插件数与‘刷新’；第三方源的‘移除’与官方源的‘停用/启用’在这一行的更多操作里；还有‘添加市场…’；没有可用市场时自动展开”；“要求更新的 NeuroBook”改“需要新版应用”。“两节”“左栏顶部的市场”不改。
4. “服务端的是打开页面时的快照，本窗口的随变化更新”后加“，界面写出服务端快照的时刻”。

组件说明：`PluginsPage.md`（布局、状态与徽标的顺序去掉已固定、`data-*`、删注意事项最后一条“同一插件在两组各一行”）、`PluginsRail.md`（删“快捷入口”的句子）、`PluginDetail.md`、`PluginMarketPage.md`、`PluginConfirmDialog.md`。`packages/neuro-book/CHANGELOG.md` 的 Unreleased 记一条用户可见的改动。文案见附录 B。

## 切片

每片改代码、同片改 dom 测试、组件 `.md` 与 Lab 场景，自跑验证，看过结果再路径限定提交。包名 `@notnotype/nb-ui`、`@notnotype/neuro-book`。

| 片 | 内容 | 自跑 |
|---|---|---|
| S0 准备 | 快进、`bun install`；“验证”里 8 份 e2e 在起点各跑一遍作基线 | — |
| S1 nb-ui（= w00063 t44，前置） | 三处改动、`.md`（含 `DialogSurface.md`）、Lab、CHANGELOG；在 t44 的 worktree 里做、单独合入 master，t05 的 S0 从它之后的 master 起 | 见下，另加 `bun run governance:check` |
| S2 状态与左栏 | 状态模型与颜色、左栏；同片改 e2e 的 `railItem` 五处与 `plugin-authoring.e2e.ts:176` | 见下 |
| S3 详情 | 头、状态区、问题结构、快照时刻、属性清单 | 见下 |
| S4 市场页 | 摘要、展开、更多菜单、结果行、两处缺陷 | 见下；Lab 640 宽量名字 |
| S5 确认框 | 分层、480、`originMarket` | 见下 |
| S6 收尾 | 底部淡底；删旧键；CHANGELOG；Spec（主工作区单独提交） | `governance:check`、`docs:check`；合入前 e2e |

- S1 自跑：`bun run test:affected --package @notnotype/nb-ui`；`bun run test:affected --package @notnotype/neuro-book`（SDK 与 Lab 索引）；nb-ui `typecheck`；nb-ui 自己的 `e2e/dialog-surfaces.spec.ts`（第 110 行起测确认框长按钮折行）；`AlertDialog.test.ts` 补“wide 档外框 480、按钮等宽、没有 `[data-dialog-status]`”与“缺省档不变”。
- S2 到 S5 自跑：`bun run test:affected --package @notnotype/neuro-book`；最后一次改测试或 e2e 后跑 neuro-book `typecheck`（负载高时 vue-tsc 加 `NODE_OPTIONS=--max-old-space-size=6144`）；改到的 e2e 文件单独跑。

## 验收映射

| Spec 条目 | 覆盖 |
|---|---|
| plugin-sources 输出 11 | dom“确认框的提醒行”改写；`plugin-sources.e2e` 一键更新的确认框 |
| plugin-sources 输出 19 | dom“检查到可更新”“检查失败”“固定”“详情的来源区”“左栏收成下拉”改写；新增“封禁且有新版本时没有更新按钮”；`plugin-sources.e2e` 固定用例 |
| plugin-marketplace 输出 13 | 市场 dom“已封禁进需处理”加“不在其余第三方”；`plugin-marketplace.e2e` 封禁用例 |
| plugin-marketplace 输出 15 | 市场 dom 源与结果的一组改写；新增“摘要计数与状态点”“没有可用市场时自动展开、之后不自动收起”；`plugin-marketplace.e2e`、`plugin-links.e2e` |
| plugin-install 输出 2、8 | dom“降级”“确认框的提醒行”：信任句与受阻明细常驻；`plugins.e2e` 安装确认 |
| plugin-install 输出 9 | dom“立即重启”一组加待生效时的 `data-plugins-restart-pending` 与单行 |
| plugin-install 输出 10 | dom“显示名与问题”“顶层声明被拒”改写；`plugins.e2e` 第 199 到 206 行 |

必改的现有测试、要先变异的否定断言、新增与去掉的 `data-*` 见附录 C。

## 验证

- **合入前跑一次的 e2e（8 份）**：`plugins`、`plugin-sources`、`plugin-marketplace`、`plugin-links`、`plugin-code`、`plugin-authoring`、`lab-scenes`（改了 Lab 场景）、`app-package`（点底部 `data-plugins-restart-now`，要 `prox`）。正好 8 份。跑前停掉多余的开发服务、`loadavg` 低于 14。
- **实施中只重跑**：改到哪份跑哪份；S4 后 `plugin-marketplace`、`plugin-links`；S5 后 `plugin-sources`、`plugins`；失败项单独重跑。
- **Lab**：`nbdev shot` 截改过与新增的场景，加 `--cw light`；nb-ui 三个组件按“UI 验收分档”截 nbook、macos × light、dark 与 390；插件页截 900、640、390，英文场景截 390。量值：640 宽 `[data-plugin-market-name]` 宽大于 0、状态文字与插件数不相交；确认框外框 480、两个按钮等宽；底部一行待生效前后高度相同；AlertDialog 现有六个场景重截对照。
- **开发服务上点一遍**（`nbdev dev start` 后台起，浏览器不减弱动效）：点“更新”看条目从需处理滑到其余第三方；“检查更新”后状态区的高度过渡；市场源展开与收起；确认框；底部换底色。交付前结束开发服务。
- 收口：`bun run governance:check`、`bun run docs:check`。
- **未验证边界**：移动与高度过渡没有自动测试（dom 测试换掉了 `Transition`，e2e 减弱动效），只在 Lab 与开发服务上目测；超长版本号的读数截断只看 Lab `long` 场景。

## 测试分工

主会话写业务代码与 dom 测试（与状态区、问题结构的设计绑在一起），S2 的 `railItem` 改写也由主会话做。其余 e2e 改动机械（先展开、先开菜单、改定位），S4、S5 完成后派一个 `coder`（Sonnet），在另开的 worktree 里按附录 C 改、按本计划的 `data-*` 写、不读实现，跑对应文件，把失败按“产品缺陷、用例写错、环境”归类交回。

## 计划审查后的修订（Sonnet，2026-12-12：阻断 0、重要 9、建议 9，全部采纳或写明处理）

| 条 | 处理 |
|---|---|
| 1、2、3 附录 C 漏项 | 实现时不靠起始行：先按选择器全仓 grep 出清单再改（`data-plugin-group`、`data-plugin-status` 取值 `pinned`、`data-plugin-section`、`data-plugin-secondary-status`、旧文案“更新到”“要求更新的 NeuroBook”“已固定”）。已知要加的：`plugin-sources.e2e.ts:447、456`（`data-plugin-status="pinned"`，用例名“详情写已固定”也改）、`plugin-marketplace.e2e.ts:434`（复合选择器 `[data-plugin-row][data-plugin-group="attention"]`）、市场 dom 的 `data-plugin-group` 共 7 处（927、936、939、945、969、977、1006）；市场页 dom 打开页面的共用辅助函数缺省展开市场源（只有“默认收起”一例不展开），约 19 例（401–451、516–615、1097–1250）随之；Lab 夹具 `STEPS` 里 `market-add` 先点摘要展开再点添加；`locales.test.ts` 的 `LEGACY` 表逐字固定了 `page.problemsSnapshot`、`groups.thirdParty`、`groups.builtin`、`problems.entryFailed` 等四条、`preview.blockedTitle`，S6 删改键时同步改该表；孤键 `confirm.repositoryRemoved`、`detail.pinStateBanned*` 一并处理 |
| 4 版面门禁 | S1（t44）、S4、S5 自跑加 `lab-scenes` 的版面检查（基线为空，越界或被裁光晕即失败），不等合入前 |
| 5 摘要口径 | 摘要“市场源 N”取全部源数，页头的可用数不变，见“市场页” |
| 6 自动展开 | 绑定加载完成，见“市场页”；dom 加用例：加载中不展开、读完为 0 才展开、之后可用数变 1 不收起 |
| 7 问题条数 | `StatusView` 加 `problemCount: number`（`problemsOf` 的条数，没登记的原因另算 1，与现状详情节标题同一口径）；头部徽标、状态区标题、左栏读数都读它；`PluginsRail` 经 `statuses` 取得 |
| 8 互斥 | 见“详情” |
| 9 已固定残留 | `BADGE`、`statusText`、`status.pinned` 键、dom 906/920（变成同义）一并改：固定且被封禁时，封禁行的副句仍写“已封禁，不检查更新”；dom 加“封禁而未固定”的断言 |
| 10 左栏压平 | 组标题 `role="presentation"` 不进读屏树，每行加 `aria-describedby` 指向所属组标题；被搬动的行焦点保持（按 key 复用节点，换组不重建）；离开的行绝对定位时固定宽度；组间 gap 用组标题上边距，不用行间 gap；Lab `move` 场景点一遍并用键盘走一遍 |
| 11 nb-ui e2e | t44 给 `wide` 档在 nb-ui 的 e2e playground 加 fixture 与用例（外框 480、两个按钮等宽、没有 `[data-dialog-status]`），`dialog-surfaces` 同时重跑 default 档 |
| 12 文档 | t44 同步 `DialogSurface.md`（页脚判据）、`DescriptionList.md`（值插槽、`pre-wrap`、必填 `value`）、`PreviewStep.md:59` 过时句；SDK 面用 `sdk.test.ts` 加导出名与类型的快照核对 |
| 13 底部生效句 | 单行省略；`liveNote` 的全文放进 `role="status"` 的视觉隐藏副本，视觉那份省略并带 `title`；与现有 `plugins-page__footer--pending` 合并为同一个类 |
| 14 Spec 措辞 | plugin-install 输出 10“写出快照时刻”、plugin-sources 输出 19 固定入口属界面写法变动，不改行为；提交时在说明里单列，开发者可否决 |
| 15 确认框 | 三层各给 `aria-label`（替代被删的 `confirm.warningsLabel`）；仓库行在新版本没写地址时仍画（划掉原值、写“新版本没写地址”，附录 A）；`plugin-sources.e2e.ts:304–306` 的 `toHaveCount(0)` 加入变异清单 |
| 16 组内顺序 | 需处理组内：有问题的在前、可更新的其后，同类按名字排（设计稿 A） |
| 17 切片独立性 | S2 只给 `StatusView` 加字段、不删旧字段，S3 再删；`primaryText`/`longText` 的改动同片改详情的读取；每片自跑加 `governance:check` |
| 18 待确认四项 | 1、3、4 照推荐；2 按 ui-development 第 3 条原文另开 Task（w00063 t44），不再是本 Task 的 S1，待确认清单第 19 项同步 |

## 不做与风险

不做：左栏底部收成一行、虚线安装框；搜索框加高、范围收进搜索框；宋体标题；选中行连纸面；属性清单窄屏改“键在上”；结果行与已装行做成同一种行；侧栏改 `Splitter`；改行为合同。

风险：
1. **dom 测试与 e2e 大面积改写**：按附录 C 逐条改；否定断言先变异；e2e 有起点基线对照。
2. **移动过渡**：组标题也是 `TransitionGroup` 的子项，离开的行不 `position: absolute` 时后面的行会先跳；Lab 的 `move` 场景在开发服务上点。减弱动效时 `--motion-move` 为 0，直接到位。
3. **窄于 600px 收成下拉退化**：dom“左栏收成下拉”保留原断言，只改选项顺序与色点；Lab 390 截图。
4. **AlertDialog 尺寸档与 `footerFill` 影响其它调用方**：缺省值都不变；仓库里用 `<AlertDialog` 的 43 个 `.vue`（草稿区除外）都不传新属性；`AlertDialog.test.ts` 加缺省档回归，nb-ui `dialog-surfaces` e2e 与 Lab 六个场景对照。
5. **状态区改成按种类画行后漏掉屏蔽规则**：封禁或卸载中冒出“更新”是行为变化；用“封禁且有新版本时没有 `[data-plugin-update-run]`”这条否定断言兜底，先变异。
6. **收起时内容先变空**：缓存上一次的行。

## 需要开发者确认的点（自主推进：1、3、4 按推荐处理并记入待确认清单第 18、19 项；2 沿用单独切片、单独提交）

1. **“已固定”从状态里整个拿掉**（头部徽标、左栏图标、窄屏下拉都不写，只在属性清单写“固定在 x”）。评审原话是“不算一种状态，从状态区拿掉”，没说头部与左栏；我推荐一并拿掉（否则“徽标写已固定、状态区没有”），代价是 plugin-sources 输出 19 一处措辞与 dom“固定”用例。
2. **nb-ui 三处改动放在本 Task 的 S1**。ui-development 的“库做不到就改库”写的是“另开库所属 Work 的 Task”；Task README 写“另开小改”，我理解为单独切片与提交。若要另开 Task，S1 原样搬过去。
3. **状态区不加卡片外框**：取 B 的主状态行画法，外形沿用 A 的上下分隔线。
4. **plugin-marketplace 输出 15 的“可更新到 <版本>”**：结果行现状写“更新到 x”，与 Spec 不一致，评审没定。推荐顺手把 Spec 改成“更新到 <版本>”对齐现状；不同意就两边都不动。

## 我没有核对的地方

- `footerFill` 打开后，`AlertDialog` 自己的 `.nb-alert-dialog__actions`（`flex: 1`）在 480 宽下按钮等宽：从代码推断成立，没实测。
- `listedAt` 是浏览器收到列表的时刻，比服务端算出快照晚一次往返（推断可以接受）。
- 要删的文案键是否还被 Lab 草稿区（例如 `lab/web/drafts/w00038-t03/`）引用；有没有“目录里多出未用的键”的检查。
- 8 份 e2e 在起点上的基线（S0 才跑）。
- 英文文案在 132px 尾格与 196px 左栏里的宽度。
