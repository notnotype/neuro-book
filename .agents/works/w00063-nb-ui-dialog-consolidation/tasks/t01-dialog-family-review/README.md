---
schema: nbook.task/v2
taskId: t01-dialog-family-review
status: active
updated: 2026-12-08
---

# 弹窗组件现状、合并方案与调用处归类

## 目标与范围

起因：w00039 t54 讨论章节编排原型的编辑弹窗时，开发者认为大部分弹窗都可以不是模态的（2026-12-08）。主会话据此把浮起窗口的分工写进 [`ui-development-spec.md`](../../../../../packages/nb-ui/docs/ui-development-spec.md) 的“同类零件的分工”：缺省不挡页面，小事用 `Popover`，表单与工作面板用 `FloatingWindow`；只有做了收不回的确认、完成前页面用不了的、只看一样东西的才用模态。开发者接着问：Dialog 类组件是不是太多，`AlertDialog` 是不是 `Dialog` 的快捷方式，哪些能合并或删除，哪些用法不该当缺省。开发者要求另开这个任务，先把现有组件发到评审板看。

范围：

- nb-ui 的弹窗类组件：`Dialog`、`FloatingWindow`、`AlertDialog`、`DetailDialog`、`ImagePreviewDialog`、`QuickPick`、`Drawer`、`SidePanel`，以及贴触发点的 `Popover`、`AnchoredPopover`。
- 这些组件的现状，合并与缺省值的方案。
- 把现有调用处按新分工归类成清单。

非目标：本 Task 不改代码。方案定了以后，接口改动与调用处迁移另建 Task。

合同：各组件的行为合同在同名 `.md`（`packages/nb-ui/src/components/feedback/`、`popup/`）；分工规则在 UI 开发规范的“同类零件的分工”。

## 决定

| 日期 | 决定 |
|---|---|
| 2026-12-08 | 开发者答评审板第 1 轮：（1）`merge-window` 选合并：`Dialog` 与 `FloatingWindow` 合成一个组件，名字留 `Dialog`，用 `modal` 开关区分，缺省不挡页面，删掉 `FloatingWindow`；（2）`alert-preset` 同意：`AlertDialog` 改成在 `Dialog` 上包的成品，能等结果、能写失败；（3）`defaults` 三条都改：缺省不挡页面，有没保存的改动时点外面不关、先问，用默认页脚时按钮必须写名字。整板附言另问两件：`AlertDialog`、`DetailDialog`、`ImagePreviewDialog` 能不能也合并，或者干脆删掉 `AlertDialog`；`SidePanel` 与右侧的 `Drawer` 是不是冲突、有没有用。主会话在会话里答复并给推荐，等开发者回复。 |

## 当前状态

主会话 2026-12-08 读代码得到的现状：

- **`AlertDialog`**：建在 Reka 的 AlertDialog 原语上，外框与页脚自己写了一份，没用 `DialogSurface`。点“确认”由 Reka 直接关掉，没有“进行中”，也没有失败状态行。下面三处因此改用 `Dialog` 自己搭确认框：
  - 官方站后台的 `pages/admin/AdminConfirmDialog.vue`；
  - 官方站后台的 `pages/admin/users/UserActionDialog.vue`（这两处的注释写明了原因）；
  - canon 的 `revisions/BreakExclusiveDialog.vue`。
- **`Dialog` 与 `FloatingWindow`**：共用 `DialogSurface`、`dialog-frame`、`dialog-close`、`dialog-origin`。差别在遮罩、焦点锁、拖动缩放与叠放顺序。
- **`DetailDialog`、`ImagePreviewDialog`**：在 `Dialog` 上包的成品。
- **产品里的用量**：按文件数统计，范围是新应用、nb-agent-ui、nb-markdown、nb-form 与官方站前端，不算 Lab 与测试。

  | 组件 | 用到它的文件数 |
  |---|---|
  | `Dialog` | 46 |
  | `Popover` | 19 |
  | `AlertDialog` | 15 |
  | `AnchoredPopover` | 7 |
  | `ImagePreviewDialog` | 3 |
  | `DetailDialog` | 2 |
  | `FloatingWindow` | 2 |
  | `Drawer` | 1（官方站问卷编辑页的窄屏预览） |
  | `SidePanel` | 1（书房聊天） |
  | `QuickPick` | 1 |

- **`Dialog` 的缺省值**：点遮罩就关，只有 3 处显式关掉了；默认页脚的确认按钮缺省叫“确认”。
- **截图**：用 w00039 t54 草稿 worktree 的开发服务截。草稿分支分出（2026-12-07）以后，master 上这几个组件和它们的 Lab 场景没有改动。主工作区那份开发服务（2026-12-02 起）解析不到新加的 `@notnotype/nb-markdown-core`，Lab 起不来；它是别的会话的，没有动。

## 下一步

1. 等开发者回复附言两问的推荐（见会话）；同时整理调用处清单：`Dialog`、`FloatingWindow`、`AlertDialog` 的每处调用按新分工归到挡页面、浮动窗口、小浮层。
2. 按答复写方案（接口与迁移步骤），再出调用处归类清单（挡页面、浮动窗口、小浮层）。
3. 方案定了以后另建实现 Task。
