---
标签: [state:inject]
---

# MagazineCard

双栏/三栏期刊流里的一张卡：长文、B 站视频、X 推文、简报或群聊研报。有真实媒体图时渲染封面或多图网格（全部经 `cosmos.media` 本机代理）；无图时克制退回纯排版卡，不画占位图、不画左边框彩条。对文章卡片展示透明推荐理由胶囊（点击展开 `ReasonTuningPopover`）、视野探索徽章、已读柔和降饱和度标记与跨源多视角胶囊。

## 数据

```ts
interface Props {
    card: DeepArticleCard | InteractiveBriefCard | QqTopicCard;
    now: number;
    canRate: boolean;
}
type Emits = {
    open: [event: Event];
    mute: [];
    tune: [payload: {readonly signal: "more" | "less"; readonly scope: FeedbackScope; readonly targetValue?: string}];
    addProfileTopic: [topic: string];
};
```

slots：无；expose：无；attrs：透传至根 `<article>`。根元素带 `data-cosmos-card="<卡片身份>"` 与可选 `data-read="true"`；封面或多图节点带 `data-cosmos-cover`；跨源视角胶囊带 `data-cosmos-cluster-badge`。

## 隐藏通道理由

`state:inject`：读翻译端口。
