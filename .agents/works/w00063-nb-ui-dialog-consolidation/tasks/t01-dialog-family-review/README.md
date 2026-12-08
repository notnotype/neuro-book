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
| 2026-12-08 | 开发者在会话里答“全都同意，记得改文档和规范，重点是要防止今后的 agent 犯错”，同意的是主会话的这些推荐：（1）`AlertDialog`、`DetailDialog`、`ImagePreviewDialog` 都保留，作为在 `Dialog` 上包的成品，不删 `AlertDialog`；`AlertDialog` 成品要能等结果、写失败、放第三个按钮。（2）`SidePanel` 与 `Drawer` 都保留，去掉重叠：`Drawer` 只给窄屏与触屏、一律挡页面，删掉 `modal=false`；`SidePanel` 给桌面。（3）官方站这类给访客看的网页，表单照旧用居中、挡页面的框，分工规则管的是应用里的工作界面。（4）拿不准的 9 处：绑定第三方账号前输密码、选服务器目录、保存冲突逐项选、裁头像用挡页面；对话的上下文检查器与会话树用浮动窗口；“检测全部模型”的确认、新建 Profile、重命名表情包用小浮层；新建表情包用浮动窗口。（5）剧情工坊“新建剧情线”多出一颗“确认”、官方站发邀请码第二步点外面会丢码，这两处放进迁移任务一起修。 |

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

- **调用处清单**（Sonnet 子代理只读整理，主会话抽查；全文在本地 `inventory.txt`）：共 77 处，分布在 58 个文件。按组件分：`Dialog` 58、`AlertDialog` 17、`FloatingWindow` 2。
  - 按归类分：

    | 归类 | 处数 |
    |---|---|
    | 收不回的确认 | 35（其中 19 处是用 `Dialog` 搭的，13 处确认后在框里等结果） |
    | 浮动窗口 | 25 |
    | 小浮层 | 4 |
    | 完成前页面用不了 | 3 |
    | 只看 | 1 |
    | 拿不准 | 9 |

  - 失败原因的写法有三种：官方站写进 `Dialog` 的 `status`，canon 写进框里的 `role=alert` 段落，插件页交给页面的报告。
  - 4 处确认框有第三个出口：`FilesExplorerView:235`、`EditorHost:45`、`EditorHost:60`、`ImportConflictDialog:35`。
  - 31 处有表单或选择状态、点外面就关；另有 16 处只写了 `close-on-request=!saving`，只拦“正在保存”。
  - 官方站的五个表单按分工规则会归浮动窗口，但“填的时候对照页面”在账号页基本不成立，要开发者定。
  - 子代理报“5 处删除类 `AlertDialog` 没标 danger”，不成立：`tone` 缺省就是 `danger`，主会话核对过其中 3 处。
- **顺带发现的现存问题**（从代码推断，没在页面上看过）：
  - `plot/web/components/workshop/StoryWorkshopPage.vue:1229` 的“新建剧情线”对话框：正文里自己放了取消、保存两个按钮，却没关默认页脚，所以会多出一颗没接事件、叫“确认”的按钮。同一处还用了裸 `<textarea>`。
  - 官方站 `IssueCodeDialog` 的第二步显示一次性码，点外面仍会关框，码就丢了。

## 下一步

1. 规范与组件文档按上面的决定改（防止新代码继续用错），再建实现 Task、写计划交开发者确认。
2. 按答复写方案（接口与迁移步骤），再出调用处归类清单（挡页面、浮动窗口、小浮层）。
3. 方案定了以后另建实现 Task。
