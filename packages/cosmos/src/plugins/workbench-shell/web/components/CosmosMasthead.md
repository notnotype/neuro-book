---
标签: [state:inject, env:global]
---

# CosmosMasthead

居中悬浮灵动药丸控制岛（粘性悬于主画廊浮岛内部顶部留白，不占满宽、不触碰主浮岛四个大圆角）：主药丸含频道筛选胶囊、可按 `/` 快捷聚焦的即时搜索胶囊、Watchdog 活体信号胶囊、右侧伴读快捷入口、独立研究 Bot 抽屉按钮、松烟绿「设置」快捷入口与昼夜切换；下方居中附轻盈次级推荐控制药丸（排序视图切换「为我推荐 / 最新 / 深度精读 / 跨源热点」、「隐藏已读」与「换一批」），在 1180px 紧凑屏下自动舒展不折行溢出。

## 数据

```ts
interface Props {
    channel: Channel;
    sortMode: FeedSortMode;
    hideRead: boolean;
    feedLoading: boolean;
    searchQuery: string;
    counts: Readonly<Record<Channel, number>>;
    status: WatchdogStatusView | null;
    tickets: ReadonlyArray<Ticket>;
    appearance: CosmosAppearance;
    /** 正文已经滚离顶部。 */
    scrolled: boolean;
    syncing: boolean;
    offline: boolean;
    companionOpen: boolean;
    researchOpen: boolean;
    now: number;
}
type Emits = {
    select: [channel: Channel];
    selectSort: [mode: FeedSortMode];
    toggleHideRead: [];
    shuffle: [];
    search: [query: string];
    resolve: [ids: string[] | "all"];
    refreshWatchdog: [];
    watchdogOpened: [];
    companion: [];
    research: [];
    openSettings: [];
    toggleAppearance: [];
};
```

根元素带 `data-cosmos-masthead`，主药丸带 `data-cosmos-floating-pill`，次级推荐控制条带 `data-cosmos-rec-bar`（排序按钮 `data-cosmos-sort="<mode>"`、隐藏已读 `data-cosmos-hide-read`、换一批 `data-cosmos-shuffle`），搜索输入带 `data-cosmos-search-input`，伴读按钮带 `data-cosmos-companion-toggle`，研究 Bot 按钮带 `data-cosmos-research-toggle`，设置快捷入口带 `data-cosmos-masthead-settings`，昼夜按钮带 `data-cosmos-theme-toggle`。

## 隐藏通道理由

- `state:inject`：读翻译端口。
- `env:global`：监听窗口 `/` 快捷键聚焦搜索胶囊，并在组件卸载时注销监听。
