---
标签: [state:inject]
---

# PulseDigest

头版右栏的脉络速览：头条之外得分最高的几条，一行一条，点开精读。

## 数据

```ts
interface Props {
    cards: ReadonlyArray<FeedCard>;
}
type Emits = {
    open: [card: FeedCard, event: Event];
};
```

根元素带 `data-cosmos-pulse`。

## 隐藏通道理由

`state:inject`：读翻译端口。
