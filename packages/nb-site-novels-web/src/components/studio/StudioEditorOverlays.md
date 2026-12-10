---
标签: [state:local, state:inject, env:portal]
---

# StudioEditorOverlays

写作台编辑器的非模态锚定浮层：斜杠块菜单、方言块微条、注音微条、私有批注卡、链接卡。只画状态、发事件；状态与处理在 `use-editor-tools.ts`，由 `StudioEditorTools` 装配。行为合同是 [`site.novels`](../../../../../docs/specs/site/novels.md) 输出 26b。

## 布局

- 浮层都由 nb-ui 的 `AnchoredPopover`、`SuggestionMenu` 传送到 `body`，锚点是编辑器给的虚拟锚点（`editor-anchors.ts`），已夹进稿面安全区。
- 桌面：方言与注音微条在锚点上方，批注卡与链接卡在下方、左对齐；触控：卡片居中、在上方，宽至多 358 像素，控件用触控尺寸（nb-ui 的输入没有触控档，用 `md`；对齐用四个 `touch` 档图标按钮代替分段控件）。
- 所有浮层最宽不超过稿面容器宽减两侧边（`overlayCapPx`）。
- 批注卡头：锁图标加“私有批注”徽标，同一处有多条时显示“第几条 / 共几条”与上下翻；正文区是被批注的引文与意见。

## 交互

- 方言微条：提示块可改类型与标题；双语对照可改译文；对齐块改对齐值；每一种都有“转为正文”。微条里的输入框按 `Enter`、`Esc` 回到稿面。
- 注音微条：输入读音，`Enter` 应用，`Esc` 关；读音留空再应用等于移除。
- 批注卡：查看态可翻、编辑、删除（只读时编辑与删除禁用并说明原因）；写作态 `Ctrl/⌘+Enter` 保存，`Esc` 关；意见为空不能保存。
- 链接卡：`Enter` 应用，`Esc` 关；地址协议不在 `http`、`https`、`mailto` 里时显示提示且禁用应用；编辑器拒收时显示“链接未能应用”，改地址后消失（发出 `link-input`）。
- 斜杠菜单的高亮与确认事件都要接：`slash-highlight` 与 `slash-select`。

## 数据

```ts
type StudioEditorOverlaysProps = {
    touch: boolean; readonly: boolean; overlayCapPx: number;
    slashMenuId: string; slashGroups: readonly SuggestionMenuGroup[]; slashActiveId: string | null;
    slashAnchor: VirtualAnchor | null; slashSide: "auto" | "top" | "bottom";
    dialectBlock: ActiveDialectBlock | null; dialectAnchor: VirtualAnchor | null; dialectFocusRequest: number;
    rubyOpen: boolean; rubyAnchor: VirtualAnchor | null; rubyInitial: string; rubyCanRemove: boolean;
    commentOpen: boolean; commentAnchor: VirtualAnchor | null; commentMode: "view" | "write";
    commentItems: readonly CommentInfo[]; commentCursorIndex: number; commentIsNew: boolean;
    commentInitialBody: string; commentQuote: string;
    linkOpen: boolean; linkAnchor: VirtualAnchor | null; linkNeedLabel: boolean;
    linkInitialLabel: string; linkInitialHref: string; linkCanRemove: boolean; linkFailure: "rejected" | null;
};
```

事件名见组件的 `defineEmits`；暴露 `contains(node)`，判断一个节点是否在这些浮层里（含浮层里再打开的下拉）。挂的 `data-*`：`data-editor-comment-card`、`data-comment-prev|next|edit|delete|close|input|cancel|save|body|counter`、`data-editor-link-card`、`data-link-label-input|href-input|error|save|remove|close`、`data-studio-dialect-bar`、`data-dialect-callout-type|callout-title|bilingual-text|unwrap|align-control`、`data-dialect-editor="ruby"`、`data-ruby-input|save|remove`；斜杠菜单外框的 `data-studio-slash` 由本组件在菜单打开后补上（`SuggestionMenu` 不转发属性）。

打开后输入框自动聚焦由元素挂载驱动：卡片内容要等 `AnchoredPopover` 打开后的那次渲染才挂载，所以触发时只记“要聚焦”，元素出现再聚焦；批注卡从查看切到写不重新挂载，按 `commentMode` 变化再聚焦。

## 不支持

选区浮动菜单；图片、表情与 HTML 嵌入的块。

## 隐藏通道理由

- `state:local`：各卡片里输入框的草稿自己持有，打开或初始值变化时重置。
- `state:inject`：经 `useNovelsText()` 取界面文案。
- `env:portal`：浮层内容由 nb-ui 传送到 `body` 下；`contains` 另识别浮层里再打开的下拉。
