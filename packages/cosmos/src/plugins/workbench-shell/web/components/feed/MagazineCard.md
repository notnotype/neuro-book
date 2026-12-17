---
标签: [state:inject]
---

# MagazineCard

双栏期刊流里的一张卡：长文、B 站视频、X 推文、简报或群聊研报。有真实媒体图时渲染封面或多图网格（全部经 `cosmos.media` 本机代理）；无图时克制退回纯排版卡，不画占位图、不画左边框彩条。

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
};
```

slots：无；expose：无；attrs：透传至根 `<article>`。根元素带 `data-cosmos-card="<卡片身份>"`；封面或多图节点带 `data-cosmos-cover`。

## 隐藏通道理由

`state:inject`：读翻译端口。
