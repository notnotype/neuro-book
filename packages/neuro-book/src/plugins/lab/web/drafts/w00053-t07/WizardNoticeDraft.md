---
标签: [state:local, env:portal]
---

# WizardNoticeDraft

w00053 t07 第 1 轮静态稿：首次启动向导里新加的第 4 步“发送哪些数据”（共 5 步）。照 `FirstRunWizard` 的外框、进度、看板娘与行的画法；两个候选：两行开关（基础统计、使用统计）或只有使用统计一行。“会发送什么”打开一个对话框列出各档内容。不接遥测插件。

```ts
type Props = {
    usage?: boolean;        // 使用统计的初值，默认 false
    anonymous?: boolean;    // 基础统计的初值，默认 true
    variant?: "both" | "usage-only";
    details?: boolean;      // 打开“会发送什么”，默认 false
};
```

没有 emits、slots、expose。
