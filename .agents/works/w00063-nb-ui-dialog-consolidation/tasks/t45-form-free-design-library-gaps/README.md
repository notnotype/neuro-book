---
schema: nbook.task/v2
taskId: t45-form-free-design-library-gaps
status: in-progress
updated: 2026-12-15
---

# nb-ui：表单自由设计对出的十一处库改动（Popover 头身脚、SuggestionMenu 行结构、Select 行内与空值、Kbd、禁用主按钮、标签圆角与分类色、对象窗口抬头、行内警示、Popover 里嵌菜单的 Esc）

## 目标与范围

w00039 t54 的因果网图与章节编排原型里，表单是照现有组件直接搭的，开发者 2026-12-15 说“实在是有点丑”，要求表单以后先走自由设计。第 25 轮请 Opus 在仓库外只用 HTML 加 Tailwind 自由设计了七种表单，再派 Sonnet 拿它的零件清单逐项对 nb-ui，找出现版画不出来的地方。开发者在第 25 轮评审板（w00039 t54 的 `review v26`，题 `r25-lib`）选了前九项；第 10、11 项是 t54 第十一段交回后 Gemini 的组件复盘报的两个问题，2026-12-15 并进来。合入后，t54 的两个界面照选定的样子改表单。

| # | 组件 | 改什么 | 为什么 | 影响面（对照时数的调用方文件） |
|---|---|---|---|---|
| 1 | `Popover` | 加头、身、脚：标题与右侧概况、脚左的次要入口、右对齐的按钮；不给时仍是现在的盒子。小尖（`arrow` 属性已有、零调用方，填色与 72% 玻璃外框不同，接缝可能露线）先在 Lab 出验证稿再定 | 小浮层只有固定内边距的盒子，头脚都要手写 | 43，只加不改 |
| 2 | `SuggestionMenu` | 项加第二行（`description`）、当前行才显示的键帽、行内插槽 | 时间栏的候选行画不出，草稿只好写成在流里展开、把下面的字段往下推 | 9，另 `TagInput`、`SearchSelect`、`QuickPick` 间接用；只加不改 |
| 3 | `Select` | 加没有外框的行内外观（`variant="inline"`），能嵌进一格字段 | “之后 ▾「某拍」”要把小选择嵌进字段外框 | 77，只加不改 |
| 4 | `Kbd`、`Button` | `Kbd` 跟随所在按钮的颜色；`Button` 带按键位 | 键帽放进主按钮是一块亮白 | `Kbd` 4 |
| 5 | `Button` 禁用态 | 主按钮（与危险按钮）禁用改成中性底加次要字色，其它变体不动 | 现在所有变体禁用都是 40% 透明，主按钮成了浅蓝，看着还能点 | 写了 `disabled` 的主按钮约 125 个文件（粗数），外观会变，亮暗两个主题都要在 Lab 走一遍 |
| 6 | 标签类小块的圆角 | 新增一个圆角变量（nbook 取 5 像素），`TagInput` 的项与 `Chip` 改用 | `TagInput` 2、`Chip` 3、`Badge` 4 到 6 像素，互不相干，22 高的小块读成直角 | 6，圆角差几像素 |
| 7 | `Badge`、`Chip`、`TagInput` | `Badge`、`Chip` 能给分类色（写进合同），`Chip` 加全圆；`TagInput` 的项可以带颜色 | 分类色现在只能覆盖三个没写进合同的变量，标签都是同色灰块 | `Badge` 137（只加不改）、`Chip` 1、`TagInput` 5 |
| 8 | 对象窗口的抬头 | 把 `FloatingWindow` 里的对象窗口抬头（种类行、标题、副标题）单独导出，`FloatingWindow` 内部改用它 | 停靠在侧边（`Splitter` 面板）的编辑面板画不出同样的窗头 | 28 个文件不变，新增导出 |
| 9 | 行内警示（新组件） | 图标加状态色字的一行，放在它说的那一行下面 | “比前因早”这类一行内的警示没有零件，`Banner` 又要退役 | 新组件；`Banner` 迁移的 13 个文件以后可用 |
| 10 | `Select` 空值 | 选项值可以是空字符串（“不限”“未退役”）：封装层映射成内部哨兵，值为空且有空值选项时触发器显示它的名称 | reka 的 `SelectItem` 拒绝空值、挂载时抛错，t54 第十一段只好在业务里用 `"__none__"` 绕 | 77 个文件，只加不改（现在传空值会抛错，没有调用方在用） |
| 11 | `Popover` 里套 `DropdownMenu` | 复现“选完一项后按 Esc 有时关不掉”，复现出来再改，复现不了记未复现 | t54 第十一段 Gemini 的组件复盘报的，没人复现过 | 先不改代码 |

不做：`SegmentedControl` 选中项的中性档（开发者没选，先用 `raised` 原样）；`Badge` 高度不是整数像素（差不到 0.1 像素）。

合同：nb-ui 是库，行为写在各组件同名 `.md`；第 5、6 项改现有调用方的外观，其余只加可选项、缺省不变。主题变量（纸色画布、实心白浮层、强调色、灰阶）不在本 Task，w00039 t54 记成搁置的主题比较。

依据（本地，不入库）：自由设计的页面、截图与零件清单在 `.local/agent/works/w00039-novel-writing-plugins/tasks/t54-plot-ui-redesign/designer/r24-free/`（`report.md` 第 2 节、`shots/`）；对照报告 `designer/r24-free/compare.txt`（45 条，数值来自读源码与看图，没在浏览器里量）。

## 当前状态

2026-12-15 新建；同日按 `autonomous-delivery` 写好 [`plan.md`](plan.md)（计划不等开发者确认，要定的点记在 [待确认清单](../../pending-confirmations.md)），开 worktree `.worktree/w00063-t45-form-library-gaps`（分支 `feat/w00063-t45-form-library-gaps`）。计划设计审查（Sonnet，18 条：重要 14、建议 4，证据 [`evidences/design-review.txt`](evidences/design-review.txt)）已处理并改进计划：第 5 项禁用态改成落到次按钮的禁用外观（仓库有 114 处用 `disabled` 表示进行中），第 8 项 `ObjectHeader` 补全接口，第 10 项补 `name` 路径与哨兵前缀，第 11 项复现改成延时扫描，第 6 项给出各主题缺省，新增 `Badge` 缺省 `soft`、`InlineNotice` 的 `visible`、sdk 登记按片。下一步按切片 S1 起实施。

## 下一步

1. 按 `plan.md` 的切片 S1 到 S11 在 worktree 实施，每项一个提交；前端实现审查派 Sonnet。第 1 项的小尖先在 Lab 出验证稿；第 5、6、8 项改前后在 Lab 截亮暗对照。
2. 合入 master 后告诉 w00039 t54：草稿分支并 master，第十一段照选定的样子改表单。
