---
验证入口: EditorGroup
标签: [state:local, state:inject, env:global]
---

# MarkdownToolbar

Markdown 编辑器的固定工具栏（[`workbench/markdown-editing.md`](../../../../../../../../docs/specs/workbench/markdown-editing.md) 输出 1–5）。位置按设置：缺省通栏，在滚动容器之上、面包屑之下，按钮居中，下面一条贯通的分隔线；也可以并入面包屑那一行（`MarkdownControl` 传送到编辑组留的位置），或做成编辑区底部的浮条。

## 数据

```ts
type Props = {
    /** 自己这一组控件的编辑动作：按钮显示它的状态，不读公开键，拆分后互不带偏。 */
    editing: EditorEditing;
    /** 命令、文字与贡献项。 */
    menus: EditorMenus;
    readonly: boolean;
};
```

## 行为

- 按钮的内容照输出 1；点了经 `menus` 执行命令，按下不夺走正文的焦点。下拉菜单（块类型、对齐、“⋯”）选了一项后焦点回正文，不回触发按钮。
- 放不下时从右往左收进“⋯”：按钮宽度是定值，`ResizeObserver` 量容器宽度后按算术决定留几个，不用隐藏的测量层。贡献的 `inline` 项在最后，最先被收。
- 只读时全部置灰，版面不变。

`state:local`：可放下的宽度、颜色弹层的开关。`state:inject`：图标按钮的翻译端口；上次用过的颜色（`markdownColorsKey`，见 `MarkdownColorButton.md`），颜色按钮收进“⋯”时在子菜单里选的颜色也记下。`env:global`：`ResizeObserver`，卸载时断开。

文字选择：工具栏不可选（见 nb-ui 开发规范的“文字能否选中”）。

出现与消失：通栏与并入面包屑时按高度展开、收起（`.nb-ui-expand`：高度 `--motion-move`，透明度 `--motion-fast`，配 `--ease-layout`），正文跟着让开；底部浮条只淡入淡出。过渡由 `MarkdownControl` 包着，换标签时不播，跟着正文直接到位。减弱动效时高度直接到位。

## 不支持

键盘快捷键（在 Tiptap 里）。

链接、图片、表情按钮（输出 1、62）在文字颜色与高亮之后、列表之前，各占一个按钮的宽（“表情”只在注入了表情选择器时出现）：点了不执行命令，发 `prompt`（`link`、`image`、`sticker`），由菜单层开卡片（链接卡片、插图卡片、表情选择器）；放不下时收进“⋯”，在“⋯”里点同样发 `prompt`，菜单关闭后焦点留在卡片里。链接按钮在光标处于链接里时是按下的；只读时两个按钮置灰。
