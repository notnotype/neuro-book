---
标签: [state:inject, env:responsive]
---

# StudioPaper

写作稿面：一张纸，里面从上到下是章节类型、标题、分隔线、编辑器（插槽）与作者的话。只画状态、发事件；正文由页面放进 `editor` 插槽的 `StudioEditor`。行为合同是 [`site.novels`](../../../../../docs/specs/site/novels.md) 输出 26e。

## 布局

- 桌面稿面宽 720，专注态平滑加宽到 760（只动宽度，减弱动效偏好下无过渡）；手机满宽，内边距与圆角收小。
- 加载新章期间叠一层骨架（`data-studio-skeleton`），稿面 `aria-busy`。

## 交互

- 类型、标题、作者的话三个字段各自发 `update:*`；只读或加载中三个字段都禁用。
- 作者的话有字数计数（`data-studio-author-note-count`），上限见合同常量。

## 数据

```ts
type StudioPaperProps = {kind: ChapterKind; title: string; authorNote: string; focus: boolean; compact: boolean; readonly: boolean; loading: boolean};
```

挂的 `data-*`：`data-studio-paper`、`data-studio-chapter-kind`、`data-studio-chapter-title`、`data-editor-title`、`data-studio-author-note`、`data-studio-author-note-count`、`data-studio-skeleton`。

## 隐藏通道理由

- `state:inject`：经 `useNovelsText()` 取界面文案。
- `env:responsive`：宽度与内边距随 `compact`、`focus` 变。
