---
标签: []
---

# 问答页状态行

问答页顶栏下的一行，写这个对话或这份配置此刻有什么不对（[`story/viewer.md`](../../../../../docs/specs/story/viewer.md) 输出 45）：没有配置问答模型（带“去设置”）、这一轮没有保存、别处续问了、过程没有保留、不能续问。

## 布局与交互

- 固定 32 像素高、一直占着：没有要说的时候是空的，所以这些状态出现、消失时对话内容不移动。
- 写第一条：图标（警告或提示色）、一行文字（放不下时省略）、还有别的时“另有 N 条”；右端是第一条的链接。
- 点这一行打开气泡，列出全部几条的全文。
- 文字在一直挂着的 `role="status"` 区里。

## 数据

```typescript
type QaNotice = {key: string; tone: "warning" | "info"; text: string; link?: {to: string; label: string}};
defineProps<{notices: readonly QaNotice[]}>();
```

读不出来的记录不在这里写：那时对话区整块换成原因与“删除”。问答开始、改阅读位置、停止、删除失败是一次性的操作结果，走通知（`NotificationStack`）。
