---
name: ui-development
description: NeuroBook 与 nb-ui 的本地 UI 适配层：指导组件复用与做薄演进、L1–L3 架构、Token 与圆角分层、本地验收与回写位置。
---

# UI 开发指南（NeuroBook 本地适配层）

> **全机通用真相源（必先遵循，本文件不复述）**：
> - 通用两阶段流程、三道卡口、审美与文案铁律、10 项工程检查清单：`~/.agents/skills/ui-design-workflow/SKILL.md`、`~/.agents/skills/ui-design-workflow/checklist.md`、`~/.agents/skills/ui-design-workflow/fusion-and-fidelity.md`
> - 全机唯一选模与动态席位配额：`~/.agents/MODELS.md`
>
> 本文件只承载 `neuro-book` 独有的本地适配：`nb-ui` 定位与三层架构、本仓组件与圆角规则、本地验证及回写位置。

## 一、本仓核心真相源

| 关注事项 | 唯一真相源 | 说明 |
|---|---|---|
| **开发者点过头的样子** | [`design-review/house-style.md`](../design-review/house-style.md) | 通过稿索引、常见打回项、交稿前并排看与 `check-ui-layout.mjs` 机检。先读这份。 |
| **视觉判据与设计哲学** | [`packages/nb-ui/docs/design-language.md`](../../../packages/nb-ui/docs/design-language.md) | 纸墨材质、排版刻度、颜色角色、动效判据与踩过的坑。 |
| **工程标准** | [`packages/nb-ui/docs/ui-development-spec.md`](../../../packages/nb-ui/docs/ui-development-spec.md) | Token 消费、浮层外框、弹出列表、滚动条与开发后自检清单；单组件参数看同名 `.md`。 |
| **组件连接与契约约束** | [`docs/standards/code/components.md`](../../../docs/standards/code/components.md) | 明面/隐藏通道划分、frontmatter 标签、同名 `.md` 规范、5 配方与 4 禁止规则。 |
| **前端工程与存储边界** | [`docs/standards/code/frontend.md`](../../../docs/standards/code/frontend.md) | 客户端存储分层（严禁裸写 `localStorage`）、Tailwind/CSS 变量、390px 窄屏适配。 |
| **基础控件组件池** | [`packages/nb-ui/README.md`](../../../packages/nb-ui/README.md) 与 `packages/nb-ui/src/components/index.ts` | 基础控件导出清单（含 `@deprecated` 标记）。 |

## 二、`nb-ui` 核心定位与三层克制 shadcn 架构

**核心策略（主人 2026-12-29 拍板）：`nb-ui` 绝不丢弃，但持续做薄。** 它只承担两项不可替代的职责：

1. **任意换主题系统**：保证 4 套内置主题、自定义配色与未来 `nb-pet` 等插件实现原子级同步换肤与明暗双态一致。
2. **全站规范化与归一化**：保证全站弹窗、菜单、浮层、焦点环、键盘无障碍与交互节奏统一，不因页面各自发挥而散乱。

在持续的「自由设计 → 还原 → 融合」循环中，把经开发者拍板的高分交互原语与 **Visual Recipes（高分视觉配方本）** 反哺沉淀回 `nb-ui` 及其文档，让基础库越薄、越顺手、越用越好用。

### L1 · 主题令牌与光学表面基座（强制）

- 主题色（33 色配色契约）、光学毛玻璃表面（`.nb-surface-glass-elevated` / `.nb-surface-glass-subtle`）、宣纸稿面（`.nb-surface-paper`）、焦点环（`.nb-focus-ring` / `.nb-ui-focus-ring`）、立体浮层投影（`--shadow-float` / `--shadow-float-dragging`）、动效令牌（`--ease-spring` / `--ease-layout` / `--motion-*`）与写作 Diff 语义色（`--diff-del-*` / `--diff-add-*`）**一律消费 `nb-ui` 令牌**，业务代码不硬编码 hex 或非黑白光学叠层 rgba。
- **圆角分层规范（2026-12-27 定）**：按控件高度与角色分层设圆角（矮行/小控件 7px、按钮 7–10px、菜单 10px、面板 12px、对话框 14px；局部页面需要更圆润时仅在该页面作用域覆盖）。严禁通过拉大全局 `--radius-control` 让矮行、Tooltip 或菜单胶囊化；**每次改动圆角或形状 Token 后，必拍全族控件同屏回归图确认无连带变形**。

### L2 · 核心交互原语（薄原语复用 + `cn()` 外观覆写）

- 高难交互、无障碍、浮层定位与指针手势原语复用 `@notnotype/nb-ui/components`：`Select`、`DropdownMenu`、`ContextMenu`、`Tooltip`、`ModalDialog`、`Popover`、`ViewSwitch`、`FilterBar`、`ChoiceGroup`、`Button`、`IconButton`、`Switch`、`Input`、`FloatingShell`、`FloatingWindow`、`SidePanel`、`OverlayScrollbar`、`Collapsible`、`AnchoredPopover`、`SuggestionMenu`、`QuickPick`、`Menubar`、`Tabs`、`Field`、`Checkbox`、`CheckboxGroup`、`RadioGroup`、`Slider`、`Textarea`、`NumberInput`、`DateInput`、`TagInput`、`SearchSelect`、`AlertDialog`、`Drawer`、`NotificationStack`、`Separator`。
- **视图切换、筛选与表单选值**：用 `ViewSwitch`（无底槽浮起选块）、`FilterBar`（单行带图标筛选 + 超出收进“更多”）、`ChoiceGroup`（表单独立选块）替代已停用的 `SegmentedControl`；新界面严禁再使用灰底槽分段条。
- **开放外观覆写**：通过 `class`（经 `cn()` / `tailwind-merge` 合并）及组件开放的外观属性（如 `contentClass`、`indicatorClass`、`itemClass`、`activeItemClass`、`floating`）微调圆角、高度、内边距与密度。
- **浮层选型**：轻浮窗（FA-1）、右缘呼吸停靠（FA-2）与收起态插件挂载位（`nb-pet`）用 `FloatingShell`；标准设置与对象编辑弹窗用 `FloatingWindow`。

### L3 · 自由排版与页面创作（完全解禁）

- 页面骨架、目录、卡片、信息头、空态、提示条、徽章、表格、代码块与浮窗内部层次直接用 **Tailwind 原子类 + L1 令牌** 自由创作，并结合 `nb-ui` Visual Recipes 复用高分视觉做法。
- 新页面不再套用 `@deprecated` 封闭展示壳（`Badge`、`EmptyState`、`Kbd`、`Progress`、`Skeleton`、`Spinner`、`Table`、`DataTable`、`CodeBlock`、`CopyButton`、`InfoTip`、`Notification`、`CollapsibleCard`、`CollapsibleRow`、`Link` 等）。
- 视觉与文案底线以 `~/.agents/skills/ui-design-workflow/SKILL.md` 与 [house-style.md](../design-review/house-style.md) 为准：不用左侧粗边框色条（`border-left`）与中文斜体（强调与引文用楷体 `--font-emphasis`）；**文案坚持 Apple 级直白专业（2026-12-29 定）**——按钮写明动作、标签写出对象或结果，不用晦涩生造词、含糊词或故作幽默的叫法。

### 组件复用与伴生文档纪律

1. **完整能力组件本体复用铁律（2026-12-29 定）**：已有成熟领域能力组件时直接复用本体，不在业务页另写简配克隆（例如 Bot 聊天与 Composer 直接复用 `@notnotype/nb-agent-ui` 本体）；复杂专业工具页（如历法、时间轴、世界引擎编辑）先锚定用户熟悉的通用心智组件，再突出本产品的领域差异。
2. **扩展与反哺（库做不到就改库）**：通用变体经 props / slots / `cn()` 扩展，不把业务模型写死进基础库；当 `nb-ui` 或 `nb-layout` 缺能力、行为别扭或动效缺一半时，在库所属 Work 开 Task 直接改库、补测试与同名 `.md`，不在调用方或草稿绕开（依据 2026-12-09：`w00039 t54` 草稿为绕开 `Splitter` 收起写成固定高度，丢了收起动画；`Checkbox` 无文字显示 `true/false` 用插槽绕过）。
3. **业务复合零件**：归属拥有该能力的插件前端目录（约定见 [`packages/neuro-book/AGENTS.md`](../../../packages/neuro-book/AGENTS.md)；旧包 `packages/neuro-book-legacy/app/components/<domain>/` 只作参照）。
4. **伴生同名 `.md` 契约**：查组件先读同名 `.md`；改组件同步更新；新建组件先写 `.md` 再写 `.vue`。

## 三、NeuroBook 本地 UI 专属检查

通用验证门禁见 [验证门禁](../../../docs/testing/README.md#验证门禁)，Gate 3 双重审查（视觉还原度 + 10 项工程清单）正文见 `~/.agents/skills/ui-design-workflow/checklist.md#gate-3-pre-delivery-dual-review`。本节只列 NeuroBook 本地补充项：

1. **宿主机低负载验证纪律（2026-12-29 定）**：15 GiB 宿主机上，开发返修与只读审查阶段仅跑 **1–3 个秒级定向单测** 或只读源码核验；重型 `vue-tsc`、全量单测、全量构建与 E2E 一律留给收口阶段单任务错峰执行。
2. **多宽度与明暗核验**：确认桌面、宽窗口（≥1400px 内容列封顶、随内容宽度元素不拉满整行）与 390px 窄屏均无水平溢出；组件自身是滚动容器时 Lab 自动化量不到内部溢出，390px 必看实机画面；涉及主题 token 时核对明暗双态。
3. **固定尺寸组件英文场景**：固定高度、定宽列或单行截断的组件，在 Lab 至少登记一个英文场景并按 390px 核验，防止英文长词裁切。
4. **Lab 撑满登记**：对话框组件名不以 `Dialog` 结尾时，在 `component-index-model.ts` 撑满列表登记，否则 Lab 画布没有高度。
5. **真实开发服务手点动效**：交付前在 `nbdev dev start` 真实页面（浏览器不减弱动效）走一遍主路径与状态切换：e2e 跑生产构建且减弱动效，dom 测试替换了 `Transition`，开发态过渡卡顿只有真机手点能发现（[UI 验收分档](../../../docs/testing/README.md#ui-验收分档)）。
6. **前端审查重点与 10 项清单落地**：派独立审查（经 Orca 原生 Chat，按 `~/.agents/MODELS.md` 选模；单份审查说明最多附 4 张截图并注明每张只读一次，避免超视窗上限被截停，依据 `w00039 t43`）时，将本次特有风险置顶，并要求按 `~/.agents/skills/ui-design-workflow/checklist.md` 的 10 项清单逐条给出 `过 / 不过 / 不适用`，结合本仓同名 `.md`、Lab 四态场景、`lab:shot` 可点区域报告与 `check-ui-layout.mjs` 复核。
7. **评审稿留档与原码交接**：大面积盲评 HTML 在裁决前经 `nbdev artifact publish` 入库；实装直接对照定案原码，不照压缩截图凭印象重写。
8. **壳层席位总账**：往工作台左栏、右轨、底栏或顶栏加常驻入口前，先盘点全工作台已有入口；同一功能只留一个入口，页内不再套一层与 IDE 底部面板重复的底栏，长时后台任务接进底部面板。
9. **布局与持久化往返核验**：改动工作台布局、视图开关或持久化状态时，在真实服务上走一遍模式/场景往返切换、含已废弃视图 ID 的旧布局恢复，以及同一开关连点两次对称开合。

## 反思回写

按根 `AGENTS.md` 与 [技能索引](../README.md#反思回写) 约定，对照 `~/.agents/skills/task-reflection/` 直接回写并在交付末尾列出写了什么：

- 浏览器怪异行为与判据失误 → [`design-language.md` 的“踩过的坑”](../../../packages/nb-ui/docs/design-language.md#八踩过的坑)（现象 → 根因 → 判据）。
- 控件参数、交互合同、用户纠正的工程规范与自检项 → [`ui-development-spec.md`](../../../packages/nb-ui/docs/ui-development-spec.md) 对应小节及[开发后自检与易错清单](../../../packages/nb-ui/docs/ui-development-spec.md#8-开发后自检与易错清单)。
- 视觉判据、设计取舍与高分 Visual Recipes → [`design-language.md`](../../../packages/nb-ui/docs/design-language.md) 或对应组件同名 `.md`。
