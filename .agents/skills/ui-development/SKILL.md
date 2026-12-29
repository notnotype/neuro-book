---
name: ui-development
description: 修改 NeuroBook 或 nb-ui 的组件、样式、主题，或把定稿写进真机时使用。
---

# UI 开发指南（NeuroBook 本地适配层）

> 全机通用工作流与三道卡口位于 `~/.agents/skills/ui-design-workflow/`，唯一选模与动态席位位于 `~/.agents/MODELS.md`。**按下方任务分档只读必要文档**，避免小改通读整套设计规范或把组件先验塞给自由盲评席。

## 任务分档读盘路由

| 任务类型 | 必读文档（不额外堆砌） |
|---|---|
| **小改（1–2 个控件、样式、文案）** | 本文件 + 相关组件同名 `.md`；交付前核对 `~/.agents/skills/ui-design-workflow/checklist.md` 中相关条目 |
| **新页面 / 界面大改（总管）** | `~/.agents/skills/ui-design-workflow/SKILL.md` + [design-review](../design-review/SKILL.md) + `~/.agents/MODELS.md` |
| **路径 A 盲评席（纯 HTML 发散）** | `~/.agents/skills/frontend-design/SKILL.md` + [house-style.md](../design-review/house-style.md) + 派单里的令牌说明与硬禁项（**不读本文件与整份 `design-language.md`**） |
| **路径 B 草稿席（Lab Vue 原型）** | 上一行 + 本文件（L1/L2 与 `nb-ui` 组件同名 `.md`） |
| **定稿实装（写进真机）** | [fidelity.md](../design-review/fidelity.md) + 本文件 + 相关组件同名 `.md` + [`visual-recipes.md`](../../../packages/nb-ui/docs/visual-recipes.md) |
| **独立终审（Gate 3）** | `~/.agents/skills/ui-design-workflow/checklist.md`（Gate 3）+ 本 Task 还原清单与定稿原码 |

## 一、本仓核心真相源

| 关注事项 | 唯一真相源 | 说明 |
|---|---|---|
| **开发者点过头的样子** | [`design-review/house-style.md`](../design-review/house-style.md) | 通过稿索引、本仓雷区、交稿前并排看与 `check-ui-layout.mjs` 机检。 |
| **高分视觉配方本** | [`packages/nb-ui/docs/visual-recipes.md`](../../../packages/nb-ui/docs/visual-recipes.md) | 经开发者点头、跨页面复用的 L1+L2+L3 组合配方唯一索引。 |
| **视觉判据与状态动效总表** | [`packages/nb-ui/docs/design-language.md`](../../../packages/nb-ui/docs/design-language.md) | 纸墨材质、排版刻度、[状态切换总表](../../../packages/nb-ui/docs/design-language.md#状态切换总表)、[动效的行为](../../../packages/nb-ui/docs/design-language.md#动效的行为)与踩过的坑。 |
| **工程标准** | [`packages/nb-ui/docs/ui-development-spec.md`](../../../packages/nb-ui/docs/ui-development-spec.md) | Token 消费、浮层外框、弹出列表、滚动条与自检清单；单组件参数看同名 `.md`。 |
| **组件连接与契约约束** | [`docs/standards/code/components.md`](../../../docs/standards/code/components.md) | 明面/隐藏通道、frontmatter 标签、同名 `.md` 规范、5 配方与 4 禁止规则。 |
| **前端工程与存储边界** | [`docs/standards/code/frontend.md`](../../../docs/standards/code/frontend.md) | 客户端存储分层（严禁裸写 `localStorage`）、Tailwind/CSS 变量、390px 窄屏适配。 |
| **基础控件组件池** | [`packages/nb-ui/README.md`](../../../packages/nb-ui/README.md) 与 `packages/nb-ui/src/components/index.ts` | 基础控件导出清单（含 `@deprecated` 标记）。 |

## 二、`nb-ui` 做薄定位与三层架构

**核心策略（2026-12-29 定）：`nb-ui` 绝不丢弃，但持续做薄。** 它只承担两项不可替代的职责：

1. **任意换主题系统**：保证 4 套内置主题、自定义配色与 `nb-pet` 等插件实现原子级同步换肤与明暗双态一致。
2. **全站规范化与归一化**：保证弹窗、菜单、浮层、焦点环、键盘无障碍与页脚按钮顺序全站统一。

在「自由设计 → 还原 → 融合」循环中，把经开发者拍板且预计第二处复用的组合反哺进 [`visual-recipes.md`](../../../packages/nb-ui/docs/visual-recipes.md)，把基础交互缺口直接修回 `nb-ui`。

### L1 · 主题令牌与光学表面基座（强制）

- 33 色配色契约、光学毛玻璃（`.nb-surface-glass-elevated` / `.nb-surface-glass-subtle`）、宣纸稿面（`.nb-surface-paper`）、焦点环（`.nb-focus-ring` / `.nb-ui-focus-ring`）、立体浮层投影（`--shadow-float` / `--shadow-float-dragging`）、动效令牌（`--ease-spring` / `--ease-layout` / `--motion-*`）与写作 Diff 语义色一律消费 `nb-ui` 令牌，业务代码不硬编码 hex 或非黑白光学叠层 rgba。
- **圆角分层规范（2026-12-27 定）**：按控件高度与角色分层取圆角（`nbook` 默认：矮行/小控件 7px、按钮 7–10px、菜单 10px、面板 12px、对话框 14px；局部更圆仅在该页面作用域覆盖且由令牌推算，不写死裸像素破坏换肤）。严禁拉大全局 `--radius-control` 导致矮行/Tooltip/菜单胶囊化；**改圆角或基础形状 Token 后必拍全族控件同屏回归图**。

### L2 · 核心交互原语与三档覆写边界

- 高难交互、无障碍、浮层定位与指针手势原语复用 `@notnotype/nb-ui/components`：`Select`、`DropdownMenu`、`ContextMenu`、`Tooltip`、`ModalDialog`、`Popover`、`ViewSwitch`、`FilterBar`、`ChoiceGroup`、`Button`、`IconButton`、`Switch`、`Input`、`FloatingShell`、`FloatingWindow`、`SidePanel`、`OverlayScrollbar`、`Collapsible`、`AnchoredPopover`、`SuggestionMenu`、`QuickPick`、`Menubar`、`Tabs`、`Field`、`Checkbox`、`CheckboxGroup`、`RadioGroup`、`Slider`、`Textarea`、`NumberInput`、`DateInput`、`TagInput`、`SearchSelect`、`AlertDialog`、`Drawer`、`NotificationStack`、`Separator`。
- **切换、筛选与表单定值**：用 `ViewSwitch`（无底槽浮起选块）、`FilterBar`（单行带图标 + 超出收进“更多”）、`ChoiceGroup`（表单独立选块）替代已停用的 `SegmentedControl`；新界面严禁再使用灰底槽分段条。
- **浮层选型**：轻浮窗（FA-1）、右缘呼吸停靠（FA-2）与收起态插件位（`nb-pet`）用 `FloatingShell`；标准设置与对象编辑弹窗用 `FloatingWindow`。
- **三档外观覆写边界**（页面调贴合，跨页共享壳只在库里改）：

| 档位 | 范围 | 规则 |
|---|---|---|
| **页面随便改** | 宽度、外边距、栅格位置、内容排版、卡片内部密度 | 直接写 Tailwind 原子类 |
| **页面可改，要登记** | 按钮与输入框的高度、内边距、圆角 | 只经同名 `.md` 写明的入口传参；取值用令牌或由令牌推算；登记进 `fidelity.md`；**同一覆写出现在第二个页面时必须升为库变体** |
| **页面不许改，改库** | 对话框、菜单、提示的圆角、投影、遮罩、入退场；焦点环；键盘行为；页脚按钮顺序 | 与定稿不同就改库或新增变体，并列出受影响调用方 |

- **覆写前必查 `cn()` 支持**：实测仅部分 `nb-ui` 组件直接调用 `cn()`（其余为普通类名拼接，冲突顺序不可控）。调用外观类前必查同名 `.md` 是否声明支持 `cn()`，不支持时先改库，严禁用 `!important` 硬顶或绕开造新件。

### L3 · 自由排版与本仓特例

- 页面骨架、目录、卡片、信息头、空态、提示条、徽章、表格、代码块与浮窗内部排版直接用 Tailwind + L1 令牌，优先复用 [`visual-recipes.md`](../../../packages/nb-ui/docs/visual-recipes.md)。新页面不套用 `@deprecated` 展示包装件（`Badge`、`EmptyState`、`Kbd`、`Progress`、`Skeleton`、`Spinner`、`Table`、`DataTable`、`CodeBlock`、`CopyButton`、`InfoTip`、`Notification`、`CollapsibleCard`、`CollapsibleRow`、`Link` 等）。
- 通用审美与直白专业文案规则见 `~/.agents/skills/ui-design-workflow/SKILL.md` 与 [house-style.md](../design-review/house-style.md)；本仓特例：中文强调与引文一律用楷体 `--font-emphasis`，不用中文斜体；严禁左侧粗边框色条（`border-left`）。

### 组件复用与伴生文档纪律

1. **完整能力组件本体复用铁律（2026-12-29 定）**：已有成熟领域能力组件直接复用本体（如 Bot 聊天与 Composer 直接复用 `@notnotype/nb-agent-ui` 本体），不写简配克隆；复杂工具页（历法、时间轴、世界引擎等）先锚定用户熟悉的通用心智组件再突出领域差异。
2. **库做不到就改库**：`nb-ui` / `nb-layout` 缺能力、行为别扭或动效缺一半时，在库所属 Work 开 Task 改库、补测试与同名 `.md`，不在调用方绕开（`w00039 t54` 教训：绕开 `Splitter` 收起丢动画、`Checkbox` 无文字用插槽绕过）。
3. **业务复合零件**：归属拥有该能力的插件前端目录（约定见 [`packages/neuro-book/AGENTS.md`](../../../packages/neuro-book/AGENTS.md)；旧包只作参照）。
4. **伴生同名 `.md` 契约**：查组件先读同名 `.md`；改组件同步更新；新建组件先写 `.md` 再写 `.vue`。

## 三、NeuroBook 本地 UI 专属检查

通用验证门禁见 [验证门禁](../../../docs/testing/README.md#验证门禁)，Gate 3 双重审查与 10 项工程清单正文见 `~/.agents/skills/ui-design-workflow/checklist.md#gate-3-pre-delivery-dual-review`。本节只列本仓本地补充项：

1. **宿主机低负载验证纪律（2026-12-29 定）**：15 GiB 宿主机上，开发返修与只读审查阶段仅跑 **1–3 个秒级定向单测** 或只读源码核验；重型 `vue-tsc`、全量单测、全量构建与 E2E 留给收口阶段单任务错峰执行。
2. **多宽度与明暗核验**：核对桌面、宽窗口（≥1400px 内容列封顶、随内容宽度元素不拉满整行）与 390px 窄屏均无水平溢出；组件自身是滚动容器时 Lab 自动化量不到内部溢出，390px 必看实机画面；涉及主题 token 时核对明暗双态。
3. **固定尺寸组件英文场景**：固定高度、定宽列或单行截断的组件，在 Lab 至少登记一个英文场景并按 390px 核验，防英文长词裁切。
4. **Lab 撑满登记**：对话框组件名不以 `Dialog` 结尾时，在 `component-index-model.ts` 撑满列表登记，否则 Lab 画布没有高度。
5. **状态动效与真机手点**：新增或修改任何状态动效前，先查 [`design-language.md` 的「状态切换总表」](../../../packages/nb-ui/docs/design-language.md#状态切换总表) 与 [「动效的行为」](../../../packages/nb-ui/docs/design-language.md#动效的行为)（复用已有行、不另发明时长，表里没有先登记）；交付前在 `nbdev dev start` 真实页面（不减弱动效）逐个状态手点并连点折返测试——e2e 跑生产构建且减弱动效，dom 测试替换了 `Transition`，开发态过渡卡顿只有真机手点能发现（[UI 验收分档](../../../docs/testing/README.md#ui-验收分档)）。
6. **前端审查派单落点**：派独立审查时按 `~/.agents/MODELS.md` 选模并遵守其中的读图张数上限（单次读图过多会触发截停，依据 `w00039 t43`），将本次特有风险置顶，并按 `~/.agents/skills/ui-design-workflow/checklist.md` 的 Gate 3 结合本仓同名 `.md`、Lab 四态、`lab:shot` 可点区域报告与 `check-ui-layout.mjs` 复核。
7. **评审稿留档与原码交接**：大面积盲评 HTML 在裁决前经 `nbdev artifact publish` 入库；实装直接对照定案原码，不照压缩截图凭印象重写。
8. **壳层席位总账**：往工作台左栏、右轨、底栏或顶栏加常驻入口前，先盘点全工作台已有入口；同一功能只留一个入口，页内不再套一层与 IDE 底部面板重复的底栏，长时后台任务接进底部面板。
9. **布局与持久化往返核验**：改动工作台布局、视图开关或持久化状态时，在真实服务上走一遍模式/场景往返切换、含已废弃视图 ID 的旧布局恢复，以及同一开关连点两次对称开合。

## 反思回写

按根 `AGENTS.md` 与 [技能索引](../README.md#反思回写) 约定，对照 `~/.agents/skills/task-reflection/` 直接回写并在交付末尾列出写了什么：

- 浏览器怪异行为与判据失误 → [`design-language.md` 的“踩过的坑”](../../../packages/nb-ui/docs/design-language.md#八踩过的坑)（现象 → 根因 → 判据）。
- 控件参数、交互合同、用户纠正的工程规范与自检项 → [`ui-development-spec.md`](../../../packages/nb-ui/docs/ui-development-spec.md) 对应小节及[开发后自检与易错清单](../../../packages/nb-ui/docs/ui-development-spec.md#8-开发后自检与易错清单)。
- 视觉判据、设计取舍与新增状态动效行 → [`design-language.md`](../../../packages/nb-ui/docs/design-language.md) 对应章节。
- 经开发者点头且跨页面复用的高分组合 → [`visual-recipes.md`](../../../packages/nb-ui/docs/visual-recipes.md)（唯一索引）。
