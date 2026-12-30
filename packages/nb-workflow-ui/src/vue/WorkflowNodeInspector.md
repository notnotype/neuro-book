---
标签: [state:local, state:inject]
别名: ["节点检视器", "Node Inspector"]
---

# WorkflowNodeInspector

看清一个节点：谁做的、第几轮、用了哪个模型、花了多少、进去什么出来什么。批处理的节点就地列出子项，能只看待核的。

## 布局

头部固定（名字、角色细标、轮次、状态、关闭），下面滚动：暖色底的 2 列元信息块（模型、耗时、用量与花费，没有的不画），然后依次是批处理子项（节标题写子项总数，同一行右侧用无底槽浮纸 `ViewSwitch` 切换“全部 / 异常待核”）、发现、失败原因、输入、正在输出、输出。分节之间画细线、节标题加粗；输入与输出摘要放在带 1px 描边的纸面框里。没有内容的节不出现。

`placement` 是 `sheet` 时上面两角圆、多一道把手并带浮层玻璃表面，用在窄处从底边升起；`island` 在宽处与主画布并排成列或独立呈现。放在哪、多大由宿主定。

## 交互

- 批处理有待核的子项时缺省只列“异常待核”（作了标记的与失败的，写出各自的原因），没有时列“全部”。换节点回到缺省。
- Escape 与关闭按钮发出 `close`。`sheet` 挂上时焦点移进来，`island` 不抢焦点。

## 数据

```ts
interface WorkflowNodeInspectorProps {
    /** 图上的这个节点：详情没到时先显示它 */
    node: WorkflowGraphNode;
    /** 不是这个节点的详情不显示 */
    detail?: WorkflowGraphNodeDetail | null;
    state?: "loading" | "ready" | "failed";
    placement?: "island" | "sheet";
    now?: number;
}

interface WorkflowNodeInspectorEmits {
    (event: "close" | "retry"): void;
}

interface WorkflowNodeInspectorSlots {
    /** 接在滚动正文最后，宿主补自己的内容 */
    default?: (props: {node: WorkflowGraphNode; detail: WorkflowGraphNodeDetail | null}) => unknown;
    /** 检视器底边固定动作区（如人工门裁定按钮） */
    foot?: (props: {node: WorkflowGraphNode; detail: WorkflowGraphNodeDetail | null}) => unknown;
}
```

没有 expose；attrs 落在根元素。

## 状态

读取中写一句，读取失败写原因并给“重试”；节点自己的信息这时照样在。花费只知道一部分时写“至少”。

## 隐藏通道理由

`state:inject`：读注入的翻译端口。
