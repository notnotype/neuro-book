---
标签: [state:inject]
别名: ["藏书票", "Bookplate"]
---

# Bookplate

条目页页头左侧的藏书票（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 6）：4:5 的一张票，有图画图，没有图时由名字与种类定出样子，同一个条目每次一样。

## 布局与交互

- 外框一圈细线、里面再一圈，四角各一个角标。有图（`portrait`）时画图，铺满里框；没有图时左上竖排“藏书票”小标，中间一个展示字体的大字（名字的最后一个汉字，没有汉字时取头一个字母），右下朱红小印写种类的一个字（人、地、组、物、种；别的种类取头一个字，没有种类时不盖）。
- `action` 定点了做什么：`open`（看图所在的分页）、`add`（加一张）、`none`（不是按钮）。指着或键盘聚焦时票下沿浮出“看图”“上传立绘”。点了发 `pick`。
- `add` 而 `reason` 非空时按钮不可用，悬停写原因。

## 数据

```ts
interface BookplateProps {
    name: string;
    kind?: string;
    portrait?: {readonly path: string; readonly alt: string} | null;
    action?: "open" | "add" | "none";
    reason?: string;
}
```

根上 `data-entry-portrait`：`image` 或 `glyph`。

## 状态

浮出的提示淡入并上移 4 像素（`--motion-fast`），减弱动效时只淡入淡出。图还没读到、读不出来由 `CanonImage` 画。

## 隐藏通道理由

`state:inject`：经 `useCanonText()` 取宿主注入的翻译端口；图经 `CanonImage` 取宿主注入的取图端口。
