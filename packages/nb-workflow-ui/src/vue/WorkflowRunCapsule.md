---
标签: [state:inject]
别名: ["运行胶囊", "Run Capsule"]
---

# WorkflowRunCapsule

一次运行收成一行精装书签条：状态徽点、名字、状态、进度链、缓存次数、耗时，末尾是停止与展开。单步运行收起态与宿主浮在界面上缘的提示条都用它。

名字最先让位（截断），其余不缩；所在的容器（宿主设 `container-type`）窄于 420 像素时收起缓存次数。读秒的一格宽度固定，数字变长时右边的按钮不挪。

```ts
interface WorkflowRunCapsuleProps {
    title: string;
    tone: WorkflowRunTone;
    statusText?: string;
    /** 没有图时不画进度链 */
    graph?: WorkflowGraphSnapshot | null;
    durationMs?: number | null;
    selected?: string | null;
    /** 为真才画“停止” */
    stoppable?: boolean;
    stopping?: boolean;
    stopLabel?: string;
    /** 展开按钮的状态；为 null（缺省）时没有这个按钮 */
    expanded?: boolean | null;
}

interface WorkflowRunCapsuleEmits {
    (event: "select", nodeId: string): void;
    (event: "stop" | "toggle"): void;
}

interface WorkflowRunCapsuleSlots {
    /** 停止按钮前面，宿主自己的动作 */
    default?: () => unknown;
}
```

没有 expose；attrs 落在根元素。

## 隐藏通道理由

`state:inject`：读注入的翻译端口。
