---
标签: [state:inject, env:portal]
别名: ["编排右岛", "Arrange side panel"]
---

# ArrangeIsland

编排景的右岛（[`plot/chapter-arrange.md`](../../../../../../../../docs/specs/plot/chapter-arrange.md) 输出 29）：“本章剧情”“未讲拍”“伏笔构想”三个页签。它占着“本章剧情”视图（`nbook.plot.chapter-cheat`）的位置，离开编排景时那个视图画回 `ChapterCheatView` 自己。

## 布局与交互

- 页签（nb-ui `Tabs`）带数，放进面板头给的位置（`headSlots.title`）；没有面板头时画在自己顶上。
- “本章剧情”由缺省插槽给；另两页是空容器，编排页把内容 `Teleport` 进来。三页一直挂着、切换显隐，换页签不丢滚动位置与筛选。
- 换页签时内容从那一侧挪进来（`playContentEnter`），减弱动效时直接换上。

## 数据

```ts
type ArrangeIslandProps = {
    /** `beats/arrange-island.ts` 的 `createArrangeIsland`，窗口里一份。 */
    island: ArrangeIslandController;
    headSlots?: {title: HTMLElement; end: HTMLElement} | null;
};
```

没有事件与 expose。停在哪一页记在 `island.tab`；两个容器挂上后写进 `island.poolHost`、`island.ideasHost`，卸载时撤掉。

## 状态

编排页关着时页签不带数，后两页没有内容。

## 隐藏通道理由

- `env:portal`：页签传送到面板头。
- `state:inject`：界面文字经注入的文字端口取。
