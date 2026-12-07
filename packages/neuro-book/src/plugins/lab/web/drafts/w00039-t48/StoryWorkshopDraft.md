---
标签: [state:local]
别名: ["故事编排双树工作台"]
---

# StoryWorkshopDraft

w00039 t48 第 3 轮静态稿：承载树 ↔ 情节 ↔ 因果树双核编排工作台。以《星瑕》为例展示“一物两坐标”（唯一承载位置 + `0..N` 条因果前因 + 独立日常标记）的日常写章与因果梳理手感：

- `r3-write-chapter`：模式 1 写章编排默认态——左承载树（前史 / 卷→章 / 未排章） + 中第 4 章三层减噪纸面（含待承接下游、正常因果锚点与 1 条自然游离「未接因」拍） + 右可收起三段局部因果小窗。
- `r3-causal-outline`：模式 2 因果梳理（缩进大纲树）——左「待收编」（未接因 / 悬尾未接 / 无源缺因）与「承载树」双切抽屉，右自由缩进因果树 + 定宽右对齐章标轨 + `↳ 另源于` 双因汇合次行 + 1 处跨章「早于前因」倒置警示。
- `r3-causal-canvas`：模式 2 因果梳理（纸面 SVG 画布）——同一份数据切为透出底纹的纸片节点与平滑三次贝塞尔连线（主实线、双因汇合虚线、倒置红线+菱形感叹标），底部停靠细编条。
- `r3-attach-and-fix`：收编与修复微交互定格——定格第 4 章「未接因」拍点开锚定搜索接前因/一键标日常，以及点击「早于前因」展开原地修复浮层。

## 数据

```ts
type Props = {
    initialMode?: "chapter" | "causal";
    initialCausalView?: "outline" | "canvas";
    initialDrawer?: "inbox" | "carrier";
    initialChapterId?: string;
    initialSelectedBeatId?: string;
    initialLine?: string;
    showLocalCausal?: boolean;
    simulateInversion?: boolean;
    openAttachFor?: string;
    openFixFor?: string;
};
```

## 隐藏通道理由

- `state:local`：本地试玩状态（新增情节、接前因、标日常、排入章节、长后果/补前因、视图模式与浮层开关）。
