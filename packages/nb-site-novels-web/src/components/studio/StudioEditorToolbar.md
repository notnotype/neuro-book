---
标签: [state:inject]
---

# StudioEditorToolbar

写作台编辑器的格式工具条。它只画状态、发事件；动作的执行与浮层的开合在控制器 `use-editor-tools.ts` 里。行为合同是 [`site.novels`](../../../../../docs/specs/site/novels.md) 输出 26b。放在页面哪里、触控时怎样跟着软键盘，由外壳决定，不在本组件。

## 布局

- 一排：撤销、重做 | 段落与标题级别（带当前级别名的菜单按钮） | 粗体、斜体、删除线、文字与高亮颜色 | 无序列表、有序列表、引用、提示块、对齐方式菜单 | 私有批注、链接、更多菜单（注音、双语对照、高亮、上标、下标、行内代码、任务列表、代码块、分隔线、清除格式）。分组间有竖分隔线。
- 桌面（`touch` 为假）：按钮 `sm` 档，菜单向下展开。
- 触控（`touch` 为真）：按钮 `touch` 档（44 像素），菜单向上展开；一排放不下时条内自己横向滚动，条本身宽度不超过父级。根上 `data-touch` 为 `true`。
- nb-ui 的输入与色板没有触控档，浮层里的输入用 `md`、色块用 `md`，不在本组件。

## 交互

- 每个按钮的 `mousedown` 被拦下，点按钮不让编辑器失焦或丢选区；菜单关闭后焦点不回触发按钮。
- 按下态（强调色加 `aria-pressed`）跟着 `snapshot`：粗体、斜体、删除线、列表、引用、提示块、链接、批注，非左对齐时对齐按钮也是强调；颜色按钮在有文字色或底色时强调；更多按钮在光标处于注音、双语对照或高亮时强调。
- 撤销与重做按 `canUndo`、`canRedo` 禁用；批注按钮在没有选区且不在批注里时禁用，提示“选中正文后添加批注”；链接按钮在 `canLink` 为假时禁用。
- 只读时全部按钮与菜单禁用，提示统一写明原因（作品已下架）；禁用按钮外层容器可聚焦，提示仍能出现。
- 提示文字带快捷键：粗体 Ctrl+B、斜体 Ctrl+I、删除线 Ctrl+Shift+S、链接 Ctrl+K、批注 Ctrl+Alt+M。

## 数据

```ts
type StudioEditorToolbarProps = {
    snapshot: EditorToolbarSnapshot;           // 控制器每次事务后重算（editor-tools-model.ts）
    readonly?: boolean;                        // 默认 false
    touch?: boolean;                           // 默认 false
    textColors: readonly PaletteSwatch[];
    highlightColors: readonly PaletteSwatch[];
};
type StudioEditorToolbarEmits = {
    (event: "action", id: string): void;       // id 是 markdownEditingActions 的键，或 "highlight-toggle"、"comment"、"link"、"ruby"、"bilingual"
    (event: "align", value: AlignOption): void;
    (event: "pick-text-color", color: string | null): void;
    (event: "pick-highlight-color", color: string | null): void;
};
```

无 slots、无 expose。按钮有 `data-editor-action`（`undo`、`redo`、`heading-menu`、`bold`、`italic`、`strike`、`color`、`bullet-list`、`ordered-list`、`quote`、`callout`、`align-menu`、`comment`、`link`、`more-menu`），根有 `data-studio-toolbar`；每个按钮另有 `data-studio-tool`（`undo`、`redo`、`block`、`bold`、`italic`、`strike`、`color`、`bullet`、`ordered`、`quote`、`callout`、`align`、`comment`、`link`、`more`），是 e2e 的定位约定。三个下拉（块类型、对齐、更多）与颜色按钮自己带 `aria-haspopup` 与随展开态变化的 `aria-expanded`（reka 写在外层 `span` 上的那一份读屏听不到；`Tooltip` 嵌进触发器后可去掉这个绕法）。

## 不支持

图片与表情按钮；自定义快捷键；选区浮动菜单（本站只有固定工具条）。

## 隐藏通道理由

`state:inject`：经 `useNovelsText()` 取界面文案。
