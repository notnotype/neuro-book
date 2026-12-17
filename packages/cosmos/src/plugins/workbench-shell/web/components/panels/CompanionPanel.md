---
标签: [state:inject]
---

# CompanionPanel

右侧轻盈可滑出的伴读浮岛面板：聚合 3D 语境词卡复习、Watchdog 实时通道健康与未结告警结单，以及研究 Bot 与渠道探针的一键直达入口。默认收起不挤占主画廊，点击灵动药丸控制岛的「伴读」按钮即可滑出。

## 数据

```ts
interface Props {
    vocab: VocabTodayView | null;
    vocabIndex: number;
    vocabFlipped: boolean;
    vocabSaved: string;
    vocabBusy: boolean;
    status: WatchdogStatusView | null;
    tickets: ReadonlyArray<Ticket>;
    now: number;
}
type Emits = {
    close: [];
    vocabFlip: [flipped: boolean];
    vocabNext: [];
    vocabReload: [];
    vocabReview: [choice: VocabReviewChoice];
    vocabPractice: [event: Event];
    resolve: [ids: string[] | "all"];
    refreshWatchdog: [];
    openResearch: [];
    openChannels: [];
};
```

根元素带 `data-cosmos-companion`，关闭按钮带 `data-cosmos-companion-close`。

## 隐藏通道理由

`state:inject`：读翻译端口。
