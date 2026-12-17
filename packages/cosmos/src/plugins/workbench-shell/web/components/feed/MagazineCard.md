---
标签: [state:inject]
---

# MagazineCard

双栏期刊流里的一张卡：长文、简报或群聊研报。没有左边框、上边框的彩条，分类靠一枚胶囊标签区分。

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

根元素带 `data-cosmos-card="<卡片身份>"`。

## 隐藏通道理由

`state:inject`：读翻译端口。
