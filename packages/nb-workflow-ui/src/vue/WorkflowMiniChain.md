---
标签: [state:inject]
别名: ["迷你进度链", "Mini Chain"]
---

# WorkflowMiniChain

把整张拓扑图压成一行点：看一眼就知道走到哪、哪里分叉、循环第几轮。圆点是普通步骤，叠着的是并行，方块是批处理，菱形是人工裁定，`↺` 后面写轮次。

步骤超过 `maxSteps` 时只留正在进行的一段，两头用省略号，悬停写省略了几步。点只有 6 到 8 像素，按下去的范围用伪元素撑到 24 像素高。

```ts
interface WorkflowMiniChainProps {
    graph: WorkflowGraphSnapshot;
    selected?: string | null;
    /** 至多画几格，缺省 9 */
    maxSteps?: number;
}

interface WorkflowMiniChainEmits {
    (event: "select", nodeId: string): void;
}
```

没有插槽与 expose；attrs 落在根元素。

## 隐藏通道理由

`state:inject`：读注入的翻译端口。
