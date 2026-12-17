---
标签: [state:inject]
---

# CosmosNavRail

左侧导航轨：频道切换、渠道与开箱入口、展开与收起。宽度由外层分栏决定（收起 56px、展开约 220px，展开时推挤主画布，不浮在上面）；本组件只按 `expanded` 决定画不画文字。

选中的频道底下有一块会垂直滑动的胶囊，没有左边框指示条。

## 数据

```ts
interface Props {
    expanded: boolean;
    channel: Channel;
    /** 每个频道里没被收起的卡片数。 */
    counts: Readonly<Record<Channel, number>>;
}
type Emits = {
    toggle: [];
    select: [channel: Channel];
    channels: [];
    onboarding: [];
};
```

根元素带 `data-cosmos-rail`，频道按钮带 `data-cosmos-nav="<频道>"`，当前频道有 `aria-current="page"`。

## 隐藏通道理由

`state:inject`：读翻译端口。
