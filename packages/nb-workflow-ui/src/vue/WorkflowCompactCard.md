---
标签: [state:inject]
别名: ["紧凑运行卡", "Workflow Card"]
---

# WorkflowCompactCard

对话气泡与窄右栏（320–360px）用的两行纸墨书签笺运行卡：第 1 行是状态圆点、清晰完整标题与右侧等宽耗时；第 2 行是简明步骤进度/待裁摘要与右侧柔声直达文字钮（`去裁定 ↗` / `查看 ↗`）。不堆砌拥挤圆点链，标题在窄栏保持零不必要截断；整卡或直达钮点击均交由宿主聚焦对应主画布工作流。

```ts
interface WorkflowCompactCardProps {
    title: string;
    tone: WorkflowRunTone;
    statusText?: string;
    graph?: WorkflowGraphSnapshot | null;
    durationMs?: number | null;
    /** 图还没读到或附加说明时第二行显示的文本 */
    note?: string;
    /** 宿主显式给定的第二行进度摘要；未给时由 graph 与 statusText 自动推导 */
    summaryText?: string;
    /** 宿主没有地方放图时关掉直达入口 */
    openable?: boolean;
    /** 该运行当前是否已在主画布激活 */
    active?: boolean;
}

interface WorkflowCompactCardEmits {
    /** 打开或聚焦完整的运行图 */
    (event: "open", nodeId: string | null): void;
}
```

没有插槽与 expose；attrs 落在根元素。图从没有到有时第二行高度不变。

## 隐藏通道理由

`state:inject`：读注入的翻译端口。
