---
标签: ["state:local"]
---

# MarkdownView

渲染一段已经清洗、改写过链接并增强了组件引用小芯片（`.nbdev-ref-chip`）的 Markdown HTML（由页面经 `host/markdown.ts` 生成）。它负责排版、把站内链接点击交给宿主，以及把行内组件引用小芯片的悬停/聚焦/点击锁定高亮转发给宿主（例如 TaskPage 右侧并排打开的速览产物画布）。

## 数据

```ts
export interface MarkdownRefHighlightPayload {
    /** 目标引用串（如 `WorkbenchSurface::[data-workbench-aux-header]`）；清除高亮时为 null */
    ref: string | null;
    /** 芯片显示名称 */
    label?: string;
    /** 可选联动切换的页签 ID */
    tab?: string | null;
    /** 是否锁定高亮 */
    pinned?: boolean;
    /** 是否在目标画布内部轻柔滚入视野 */
    scrollIntoView?: boolean;
}

interface MarkdownViewProps {
    /** 清洗过的 HTML；必填。只接受 host/markdown.ts 的输出，不要传未清洗的内容 */
    html: string;
    /** 行内：`renderInlineMarkdown` 的结果放进 span，不带正文排版（表格里一行字的“当前情况”）；可选，默认 false */
    inline?: boolean;
}
interface MarkdownViewEmits {
    /** 点了站内链接（文档页、产物页）；参数是面板内的地址 */
    (event: "navigate", href: string): void;
    /** 鼠标悬停、键盘聚焦或点击锁定 `.nbdev-ref-chip` 时发出，供并排画布联动高亮 */
    (event: "refHighlight", payload: MarkdownRefHighlightPayload): void;
}
interface MarkdownViewExpose {
    /** 清除当前锁定的组件引用小芯片（可选择是否向宿主派发清除高亮） */
    clearPinned(dispatchClear?: boolean): void;
    /** 当前是否有锁定的组件引用小芯片 */
    hasPinned(): boolean;
}
```

没有插槽，不透传额外 attrs 到内部节点。正文样式是 app.css 的 `.nbdev-markdown`（阅读刻度、表格横向滚动）。

## 注意事项

清洗在 `renderMarkdown` 里做（去掉 `style`、表单与控件），本组件用 `v-html` 原样渲染，所以只能接 `renderMarkdown` 的结果。
