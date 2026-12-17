---
标签: [state:inject]
---

# HeroFeature

头版焦点卡：得分最高的长文或简报。长文带封面图时右侧放图，没有图时画版面水印；底部是来源、时间与匹配原因。

## 数据

```ts
interface Props {
    card: DeepArticleCard | InteractiveBriefCard;
    now: number;
    canRate: boolean;
}
type Emits = {
    open: [event: Event];
    mute: [];
};
```

根元素带 `data-cosmos-card="<卡片身份>"` 与 `data-cosmos-hero`。

## 隐藏通道理由

`state:inject`：读翻译端口。
