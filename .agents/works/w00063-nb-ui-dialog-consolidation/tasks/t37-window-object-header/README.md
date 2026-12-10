---
schema: nbook.task/v2
taskId: t37-window-object-header
status: done
updated: 2026-12-10
---

# FloatingWindow 提供对象窗口的抬头

## 目标与范围

编辑一个对象的窗口（场景、剧情线、视角、待定决策）用同一套抬头：拖动条写对象种类、右端放控件与关闭按钮，下面是名字一档大字与名字下的一句话；由 FloatingWindow 画，调用方不再各抄一份、不再靠约定的 CSS 变量拼。来源 w00039 t54 第 16 轮 `r16-lib`（开发者 2026-12-10 选了这条）。

合同：组件文档 `FloatingWindow.md` 的“对象窗口的抬头”、`DialogSurface.md`；没有 Spec 条目。

## 当前状态

2026-12-10 完成，分支 `feat/w00063-t37-t39-r16-lib` 合入 master（`3b94d264d`；`5df507af3`）。

- `FloatingWindow` 加 `kind`（对象种类）：非空时标题区画成对象窗口的抬头。拖动条左边是种类小字（`--text-xs`、`--text-muted`），右端依次是 `header-extra` 与关闭按钮；下面是 `heading` 插槽（名字一档，`--text-xl`、`--weight-strong`，`Input variant="inline"` 从这里继承字号字重）与 `subheading` 插槽（名字下的一句话，`--text-sm`、`--text-secondary`）。`title` 仍是读屏名字，不画出来。不给 `kind` 时是普通标题区，两个新插槽不画。
- 与 `flush` 同用时外框给 `--nb-dialog-pad-inline` 缺省值：宽的框 `--panel-p` 加 `--space-4`（名字是 inline 输入框，左右各借出一截），窄的框（页脚按钮平分整行那档）退回 `--panel-p`；宿主写了这个变量时以宿主为准。关闭按钮停在原来角上的位置（离右、上各 `--space-4`），不再要正文用 `--nb-dialog-close-room` 让位。
- 自己定的取舍：草稿里拖动条左侧悬着的抓手图标没有搬进库，拖动条整条显示移动光标，与普通标题栏一致；名字的字距不另收（草稿是 -0.02em）。
- Lab 加 `FloatingWindow` 的 `object`、`object-narrow` 两个场景（属性带里有带名字的色板与横排的 `Field`）。

## 证据

- 真实浏览器实测（Lab，1600 宽）：种类小字、名字、一句话、属性带标签、页脚状态的左边线宽框都在 25 像素、400 宽的窄框都在 17 像素；关闭按钮离右、上各 9 像素（与原来角上的位置相同）；按住种类小字拖动 60、40 像素窗口跟着走，点名字输入框不拖、能聚焦；名字一档 20 像素、600。
- 新加用例 `FloatingWindow.test.ts` 两条；把 `subheading` 插槽的转交删掉时失败，已恢复。
- nb-ui 对话框与表单两个目录 20 个文件 228 条、组件总测（components、default-text、token-consumption）3 个文件 210 条过；nb-ui 与应用 web、browser-test 的类型检查过。
- e2e：`lab-nb-ui.e2e.ts -g 窗口` 4 条过（含新加的对象窗口一条）。`lab-scenes` 挂在原有失败上（ThemeEditor 四条 404、BotAvatar 404、HomepageSanctum 换幕），版面比对没跑到；改过与新加的场景（FloatingWindow 的 object、object-narrow、flush，ColorSwatches 的 named、book、row-small，ProjectInfoDialog 的 create、create-filled、edit 与 390 宽）用 `nbdev shot` 的测量代替，problems 都为 0。

## 下一步

无。w00039 t54 草稿里对应的绕法在合入后去掉。
