---
标签: [state:inject]
---

# CosmosMasthead

画布顶栏：当前频道名与日期、按类型筛选、值守胶囊、研究 Bot、渠道面板与昼夜切换。和正文之间没有横线，正文滚离顶部后顶栏才浮起一层阴影。同步中时顶上走一道微光。

## 数据

```ts
interface Props {
    channel: Channel;
    counts: Readonly<Record<Channel, number>>;
    status: WatchdogStatusView | null;
    tickets: ReadonlyArray<Ticket>;
    appearance: CosmosAppearance;
    /** 正文已经滚离顶部。 */
    scrolled: boolean;
    syncing: boolean;
    offline: boolean;
    now: number;
}
type Emits = {
    select: [channel: Channel];
    resolve: [ids: string[] | "all"];
    refreshWatchdog: [];
    watchdogOpened: [];
    research: [];
    channels: [];
    toggleAppearance: [];
};
```

根元素带 `data-cosmos-masthead`；昼夜按钮带 `data-cosmos-theme-toggle`。

## 隐藏通道理由

`state:inject`：读翻译端口。
