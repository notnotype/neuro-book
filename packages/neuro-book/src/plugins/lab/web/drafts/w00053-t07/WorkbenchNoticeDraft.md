---
标签: [state:local]
---

# WorkbenchNoticeDraft

w00053 t07 第 1 轮静态稿：向导被跳过、或在浏览器里打开时工作台里的告知，画在一块假的编辑区右下角。两个候选：nb-ui `Notification`（打开设置、知道了），或带“使用统计”开关的小卡片。

```ts
type Props = {
    variant?: "toast" | "card";   // 默认 "toast"
};
```

没有 emits、slots、expose。
