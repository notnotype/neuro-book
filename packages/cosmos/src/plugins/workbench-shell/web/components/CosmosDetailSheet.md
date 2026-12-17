---
标签: ["state:local"]
---

# CosmosDetailSheet

R6-A 宽幅杂志精读弹层。按主人 R6 拍板，Phase 1 不设 Bot 评论区，阅读面精简为「导读 + 原文」两层结构，支持普通文章纯文本原文及嵌入 `<SafeHtmlBriefFrame>` 安全 HTML 简报。外框是 nb-ui 的 `ModalDialog`（挡页面：只看一条情报），焦点锁定、背景不可交互与滚动、Escape 只关最上层、关闭后焦点回到打开前的卡片都由它承担，本组件不再自己处理。

## 布局

- 居中遮罩弹层，宽度 `min(1320px, 容器宽 - 32px)`，高度 `min(920px, 容器高 - 32px)`；
- 标题区显示条目标题与关闭按钮，右侧附来源、异动等级与发布时间；
- 正文区滚动，依次是标签条、导读（Guide）高亮摘要卡、原文（Original）章节及可选安全 HTML 沙箱简报；
- `390×844` 下宽度由 `ModalDialog` 收窄并保留左右各 16px，保持零横向溢出。

## 交互

- 点击遮罩、点击关闭按钮或按 `Escape` 触发 `close` 事件；
- 焦点在安全 HTML 简报的 iframe 里时，按键到不了宿主页面，`SafeHtmlBriefFrame` 把 Escape 转成 `escape` 事件，同样触发 `close`；
- 打开时焦点移入弹层，关闭后回到打开前的元素（`ModalDialog` 保证）。

## 数据

```ts
export interface Props {
    /** 当前精读的情报条目；null 时不显示弹层。 */
    item: FeedCardItem | null;
    /** 昼/夜外观，透传给内部 SafeHtmlBriefFrame；缺省 "light"。 */
    appearance?: "light" | "dark";
}
```

- **emits**：`close()`（用户关闭弹层时发出）。
- **slots / expose / attrs**：无 slots，无 expose，不透传额外 attrs。

## 状态

- `item === null` 时弹层关闭；有值时打开。条目被撤掉（例如切到空态）时由调用方把 `item` 置空，弹层随之关闭。

## 不支持

- Phase 1 不包含 Bot 评论区或 inline 编辑器。
