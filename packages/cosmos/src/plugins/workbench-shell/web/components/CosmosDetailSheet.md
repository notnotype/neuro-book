---
标签: ["state:local", "env:global"]
---

# CosmosDetailSheet

R6-A 92vw 宽幅杂志精读大弹层。按主人 R6 拍板，Phase 1 不设 Bot 评论区，阅读面精简为「导读 + 纯原文」两层结构，支持普通文章纯文本原文及嵌入 `<SafeHtmlBriefFrame>` 安全 HTML 简报。

## 布局

- 居中覆盖视口，宽度 `min(92vw, 1320px)`，高度 `min(90vh, 920px)`；
- 顶栏固定显示来源、异动等级、发布时间与关闭按钮；
- 主体滚动区包含：① 杂志风大标题与标签条；② 导读（Guide）高亮摘要卡；③ 纯原文（Original）正文章节及可选安全 HTML 沙箱简报；
- `390×844` 下宽度自适应至 `96vw`，内边距收窄，保持零横向溢出。

## 交互

- 点击遮罩、点击关闭按钮或按 `Escape` 触发 `close` 事件；
- 打开时将焦点移入弹层关闭按钮。

## 数据

```ts
export interface Props {
    /** 当前精读的情报条目；null 时不显示弹层。 */
    item: FeedCardItem | null;
    /** 昼/夜外观，透传给内部 SafeHtmlBriefFrame。 */
    appearance?: "light" | "dark";
}
```

- **emits**：`close()`（用户关闭弹层时发出）。
- **slots / expose / attrs**：无 slots，无 expose，不透传额外 attrs。

## 状态

- `item === null` 时隐藏不挂载内容；有值时渲染 92vw 纸墨杂志大弹层。

## 不支持

- Phase 1 不包含 Bot 评论区或 inline 编辑器。

## 隐藏通道理由

- `env:global`：监听 `window.keydown` 的 `Escape` 快捷键关闭弹层，在 `onUnmounted` 中解除监听。
