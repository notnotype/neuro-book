---
标签: [state:inject]
别名: ["打开这一章"]
验证入口: WorkflowRunPage
---

# SplitRunOpen

运行页底边的一枚按钮：打开这次拆的那一章和它的“本章剧情”。拆好等着写的在那里写进节拍，没拆成的在那里改粗纲。合同见 [`plot.split`](../../../../../../../../docs/specs/plot/split.md) 输出 1。

## 数据

```ts
type Props = {handle: WorkflowRunHandle};
type Emits = {open: [chapter: string]};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
