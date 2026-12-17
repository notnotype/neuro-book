---
标签: [state:inject]
---

# ChannelsPanel

渠道与同步面板：RSS 订阅源与 QQ 监听群的状态、逐个探针结果、全链路探针与立即同步。群只显示别名和掩码号。

## 数据

```ts
interface Props {
    /** 还没读回来时为 null。 */
    snapshot: ChannelsSnapshot | null;
    probes: Readonly<Record<string, ProbeState>>;
    syncing: boolean;
    now: number;
}
type Emits = {
    probe: [];
    sync: [];
    close: [];
};
```

根元素带 `data-cosmos-channels`；探针结果带 `data-cosmos-probe="<id>"` 与 `data-phase`。

## 隐藏通道理由

`state:inject`：读翻译端口。
