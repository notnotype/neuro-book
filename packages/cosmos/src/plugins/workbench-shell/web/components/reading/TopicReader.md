---
标签: [state:local, state:inject]
---

# TopicReader

群聊研报：话题标题、共识摘要、参与规模，下面是脱敏后的原群发言，可逐条摘录；多于一个群时在标题下方展示单行带图标与计数的无底槽浮纸筛选条（`FilterBar`，超出自动收进末端“更多”且前排不挪位），按群筛选原群发言。群名只以别名出现，不显示成员身份。

## 数据

```ts
interface Props {
    view: TopicView;
    now: number;
}
type Emits = {
    excerpt: [quote: string, source: string];
};
```

共识区带 `data-toc-section="consensus"`，原话区是 `chat`；筛选带 `data-cosmos-group-filter`，每条发言带 `data-cosmos-message`。

## 隐藏通道理由

`state:local`：按哪个群筛选只属于这次阅读。`state:inject`：读翻译端口。
