---
标签: [state:local]
---

# StoryBeatArrangeDock

章节编排画布底部的因果浮条：选中一拍（讲述行或侧栏未讲拍）时浮在画布底端，左边列前因、中间列当前这一拍、右边列后果，帮助作者核对前因后果落在哪几章并往返跳转，不点亮也不压暗画布上任何卡片。

## 布局

- 贴在画布容器底部（`left: 14px; right: 14px; bottom: 10px;`），使用 `nb-ui-popover-surface` 浮层材质，不越过侧栏宽度；选中章头或整张卡时不显示。
- 宽画布（`!compact`）单行三段：左列前因（最多 3 个胶囊 + 超出进 `+N` 浮层）、箭头、中段当前拍（章号或“未讲”+ 宋体一句话 + “编辑”按钮）、箭头、右列后果（最多 3 个 + `+N` 浮层）、关闭按钮。
- 窄画布（`compact`）折成两行：第一行当前拍与关闭按钮，第二行前因与后果。
- 已讲的条目画浅底实线胶囊（前因用 info 色系、后果用 success 色系），写“第 N 章 · 一句话”；没讲的条目画**虚线边框**，写“未讲 · 一句话”。

## 交互

- 点前因或后果条目发出 `jump`：已讲的跳到该章对应讲述并记入返回栈，没讲的打开侧栏并选中该拍。
- 超出 3 个时点 `+N` 打开 `Popover` 列出其余条目，点击同样发出 `jump` 并关闭浮层。
- 点“编辑”打开当前拍的编辑窗口；点 `×` 暂时关闭浮条，直到选中另一拍时重新出现。

## 数据

```ts
interface StoryBeatArrangeDockProps {
    dock: CausalDockData | null;
    compact?: boolean;
}

interface StoryBeatArrangeDockEmits {
    (event: "jump", item: CausalDockItem): void;
    (event: "edit"): void;
    (event: "close"): void;
}
```

## 状态与边界

- `dock` 为 `null` 时浮条收起（带平滑过渡）。
- 无前因或无后果时在对应侧显示“无前因”/“无后果”。

## 隐藏通道理由

`state:local`：超出 3 项时展开的 `+N` `Popover` 开关状态属于浮条内部的临时交互态，点击条目或切换选中拍后自动重置。
