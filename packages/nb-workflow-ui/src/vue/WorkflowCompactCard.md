---
标签: [state:inject]
别名: ["紧凑运行卡", "Workflow Card"]
---

# WorkflowCompactCard

对话气泡这类窄处用的运行卡，至多 320 像素宽，固定两行：左边名字、右边状态与耗时；左边进度链、右边“查看运行图”。气泡里画不下拓扑图，硬塞只会得到一张要横着滚的图，所以这里只给入口。

```ts
interface WorkflowCompactCardProps {
    title: string;
    tone: WorkflowRunTone;
    statusText?: string;
    graph?: WorkflowGraphSnapshot | null;
    durationMs?: number | null;
    /** 图还没读到时第二行写什么 */
    note?: string;
    /** 宿主没有地方放图时关掉“查看运行图” */
    openable?: boolean;
}

interface WorkflowCompactCardEmits {
    /** 打开完整的运行图；点进度链上的点时带上那个节点 */
    (event: "open", nodeId: string | null): void;
}
```

没有插槽与 expose；attrs 落在根元素。图从没有到有时第二行高度不变。

## 隐藏通道理由

`state:inject`：读注入的翻译端口。
