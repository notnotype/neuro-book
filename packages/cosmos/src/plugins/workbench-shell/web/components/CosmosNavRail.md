---
标签: [state:inject]
---

# CosmosNavRail

左侧导航浮岛（20px 四角真圆角，`overflow: hidden`）：品牌徽标、原地锚定的展开/收起切换按钮、频道切换列表、渠道探针与开箱入口。宽度由外层分栏决定（收起 56px 锁定不可拖拽，展开 228px 且可在 196–320px 间拖拽）；所有图标固定在相同的 36px 左轴线，展开与收起时切换按钮的视口坐标保持 0px 零跳位。

选中的频道底下有一块垂直滑动的松烟绿柔胶囊，没有左边框指示条。

## 数据

```ts
interface Props {
    expanded: boolean;
    channel: Channel;
    /** 每个频道里没被收起的卡片数。 */
    counts: Readonly<Record<Channel, number>>;
    /** 存在通道异常时点亮暖陶色提示点。 */
    channelDegraded?: boolean;
}
type Emits = {
    toggle: [];
    select: [channel: Channel];
    channels: [];
    onboarding: [];
};
```

根元素带 `data-cosmos-rail` 与 `data-expanded`，切换按钮带 `data-cosmos-rail-toggle` 与 `aria-expanded`，频道按钮带 `data-cosmos-nav="<频道>"` 且当前频道有 `aria-current="page"`。

## 隐藏通道理由

`state:inject`：读翻译端口。
