---
标签: [state:inject]
别名: ["耗时时间线", "Timeline"]
---

# WorkflowTimeline

同一次运行按时间看：一行一个节点，条的位置与长短是它什么时候开始、跑了多久。循环的每一轮各成一组，所以能看出哪一轮最慢，这是拓扑图看不出来的。

## 布局

三列：名字与角色、时间轴、耗时。刻度四等分，含头尾。条里写模型名，条太窄时不写。循环之前的步骤归“准备阶段”，之后的归“收尾与去向”。窄于 520 像素时名字与耗时一行，条占满下一行。

## 数据

```ts
interface WorkflowTimelineProps {
    graph: WorkflowGraphSnapshot;
    /** 选中的节点，受控 */
    selected?: string | null;
    now?: number;
    /** 工序 id 到名字；没有名字的步骤归在“步骤”一组，不把 id 露给用户 */
    stageLabels?: Readonly<Record<string, string>>;
}

interface WorkflowTimelineEmits {
    (event: "select", nodeId: string | null): void;
}
```

没有插槽与 expose；attrs 落在根元素。

## 注意事项

轴的刻度是累计的运行时间。等人裁定可能比干活长几个数量级，没有步骤在跑的长空档缩短成一截，轨道上留一道缺口、下面写等了多久。

## 隐藏通道理由

`state:inject`：读注入的翻译端口。
