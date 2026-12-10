# t20 实施计划：阅读与详情页暴露的 nb-ui 缺口

## Context

w00062 t02、t03 的页面遇到一批 nb-ui 缺口，开发者 2026-12-09、12-10 定合并成本 Task 一次改完（见 [README](README.md)）。2026-12-10 对着 master 逐项核对，报告在本地 `.local/agent/works/w00063-nb-ui-dialog-consolidation/tasks/t20-touch-target-hairline-kbd/reports/survey.md`（各项的证据、候选与受影响调用方，实施者先读对应小节）。开发者 2026-12-10 说“接下来做剩下的这些”，以下取舍由主会话按核对结果定，低风险细节沿用现有模式，有异议再改。

## 取舍

| 项 | 决定 | 要点 |
|---|---|---|
| 1 触控档 | 做 | `ControlSize` 加 `touch`；`Button`、`IconButton` 加 `touch`，定值 44px（IconButton 44×44，Button 高 44），圆角 `--radius-button-lg`，Button 字号 `--text-md`。不取主题令牌：44px 是手指的约束，不是密度偏好。`SegmentedControl` 不加（没有调用方） |
| 2 Progress 发丝档 | 做 | `ProgressSize` 加 `xs`，定值 2px；轨道与填充仍是胶囊 |
| 3 Kbd | 做 | 加 `family?: "mono" \| "ui"`，缺省 `mono`；`ui` 取 `--font-ui` |
| 4 危险色透明底 | 做 | `Button` 加变体 `danger-ghost`：透明底、字色往正文色混一截（照 `Badge` 的 `color-mix(… 65%, var(--text-main))`，在 Lab 里量对比度 4.5:1），悬停铺 12% 危险色淡底。命名与 `IconButton` 的 `danger` 对齐：`IconButton` 本来就是透明底，不动。评论治理的删除、管理员下架改用它；“隐藏”可恢复，不用红；管理员表格行的实底 `danger` 不动 |
| 5 最小档对齐 | 删 | xs 已有（t18），行内链接另说（见“不做”） |
| 6 SegmentedControl 前缀 | 做库，不迁调用方 | 加具名作用域插槽 `option-prefix`（参数 `{option, selected}`），缺省退回 `iconClass`。阅读器主题三选一的预览卡片是 w00062 t02 定稿的画法，不换回 |
| 7 Switch 说明行 | 做 | 加 `description?: string`，同 `Checkbox` 的画法与 `aria-describedby`；`StudioWorkPage` 的评论开关改用 |
| 8 链接外观的 Button | 做 | `Button`、`IconButton` 加 `as?: string \| Component`（缺省 `button`），用 reka 的 `Primitive`；非 button 时不写 `type`，`disabled`、`loading` 改成 `aria-disabled` 加 `tabindex=-1` 加禁点；库不依赖 router，调用方写 `:as="RouterLink" :to`。三份手抄的链接外观（`.nd-back-link`、`.ns-back-link`、`.novels-header__link`）与 14 处 `router.push` 的导航按钮迁过去 |
| 9 小圆角 | 做 | 新令牌 `--radius-inline`（缺省 3px，各主题不覆盖）；登记进 `nbRadiusTokens`，并把 `--radius-button-*` 一起登记；设计语言的几何表与开发规范第 3 节补一行。库内已有的临时推法不改 |
| 10 可移除芯片 | 做 | 新组件 `Chip`（`display/Chip.vue` 加 `.md`、Lab 场景、导出）：整枚是一个 `<button>`，`removable`、`removeLabel`、`size` xs 或 sm、`tone` neutral 或 accent、事件 `remove`；圆角取 `--radius-inline`。`DiscoverSummaryRow` 迁过去 |
| 11 菜单两行项 | 做 | `DropdownMenu` 项类型加 `description?: string`（第二行单行省略，`--text-xs`、`--text-muted`；与 `title` 分开），有它的项自动用多行几何，不要求开整菜单 `wrap`；说明并入读屏名称外的描述（`aria-describedby`）；`MenuNodes` 是三个菜单共用的，先只开 `DropdownMenu` 的项类型。`DiscoverResume` 迁过去 |

## 不做

- 行内文字链接组件 `Link`（无内边距、继承字号的链接）：不在本 Task，记进 Work 的“后续”；5 处 3px 焦点环改用 `--radius-inline` 即可。
- 触控的令牌级方案（`pointer: coarse` 抬高 `--control-h-*`）、`ApprovalModeControl` 等库外已有绕法的迁移、其它包里自拼的开关说明。

## 切片

1. **库 A（Button 家族）**：项 1、4、8（`Button`、`IconButton`）、项 9 令牌与登记。同一个提交改 `Button.vue`、`IconButton.vue`、两份 `.md`、`Button.test.ts`、`shared-types.ts`、令牌与文档。Lab 场景补 `touch`、`danger-ghost`、`as` 三个。分支 `feat/w00063-t20-lib-a`。
2. **库 B（其余）**：项 2、3、6、7、10、11。分支 `feat/w00063-t20-lib-b`。
3. **迁调用方**（库 A、B 合入 master 后，从 w00062 Work 分支并 master 再做）：nb-reader 的 `ReaderChrome`、`ReaderListenBar`（触控档、发丝进度、快捷键 Kbd）；nb-site-novels-web 的详情页、底部页签、顶栏、评论治理、芯片、继续阅读下拉、工作室评论开关、5 处焦点环圆角。删除各处的覆写与“依赖 w00063 t20”的注释。这一片归 w00062，不在本 Task 提交。

## 验收映射

没有 Spec 条目（库的组件合同在同名 `.md`）。每项在 `.md` 里写清状态与不支持，`*.test.ts` 覆盖：`touch` 的高度、`as` 渲染成 `<a>` 且不写 `type`、禁用时 `aria-disabled` 且点击不触发、`danger-ghost` 悬停与禁用、Progress `xs` 条高、Kbd `family`、Switch `description` 与 `aria-describedby`、Chip 移除事件与读屏名称、DropdownMenu 项 `description` 渲染。令牌登记表与 `:root` 的一致测试（`tokens.test.ts`）补 `--radius-inline`。

## 验证

- 每片：`bun run typecheck`、nb-ui 受影响的单测、`governance:check`、`docs:check`；Lab 里逐个新状态点一遍，登记英文场景并按 390 宽截图。
- 迁调用方片：nb-reader 与 nb-site-novels-web 的 vitest、typecheck，e2e 跑 reader、shell、discover、me、author、work-detail 这几个文件（低负载，导航按钮改成链接后按 role 找按钮的断言要改成 link）。
- 未验证边界：触控档在真机上的手感。

## 风险

- `as` 为组件时 `disabled` 不是原生属性，要保证禁用的链接不可点、不可聚焦，测试用真实 `<a>` 与 `RouterLink` 各一例。
- 几个 `.md` 与 `Lab` 场景登记是机检项（`governance:check`），实施者自己跑。
