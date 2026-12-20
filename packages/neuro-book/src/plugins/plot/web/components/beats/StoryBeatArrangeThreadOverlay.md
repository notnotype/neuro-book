---
标签: [state:local, env:global]
---

# StoryBeatArrangeThreadOverlay

章节编排的按标签“穿线”覆盖层，承袭旧版穿线覆盖层并切换为按标签驱动；纯叠加绘制在卡片之上，不修改卡片和列的内边距与文档流布局。

## 布局

- 覆盖层绝对定位贴在编排舞台之上（`pointer-events: none`），自动裁切多视角左侧吸顶行头与顶部吸顶章头、底部因果浮条占高。
- 第一层为按阅读顺序串联带该标签卡片的细正交圆角线，颜色与卡片的标签圆点共用 `resolveTagHue`。
- 第二层为同标签卡片之间的因果边（`因` / `倒因` / `跨因`），经 `story-beat-arrange-thread-routing.ts` 走卡间空隙、分轨防叠并放置完全不透明的 `--text-xs` 标签胶囊。
- 存在视窗外带该标签的卡片时，在边缘显示带章号与数量的跳转胶囊，点击后滚过去并记入宿主往返跳转栈。

## 交互

- 支持横向单轴、横向多视角与纵向单轴三种排法；容器滚动、尺寸变化或卡片展开收起时经 `requestAnimationFrame` 节流重算。
- 选中某张卡时淡化非高亮连线与阅读序层，高亮关联因果边与标签保持完全不透明。

## 数据

```ts
interface StoryBeatArrangeThreadOverlayProps {
    thread: TagThreadData | null;
    chapters: readonly BeatChapter[];
    cardsByChapter: ReadonlyMap<string, readonly TellCard[]>;
    scrollEl: HTMLElement | null;
    direction: "horizontal" | "vertical";
    layout: "single" | "lanes";
    selectedCardKey: string | null;
    measureKey: string;
    dockReservePx: number;
    stickyLeftPx?: number;
    stickyTopPx?: number;
    suspendMeasure?: boolean;
}
```

## 状态与边界

- `thread` 为 `null` 时清空路径并不渲染覆盖层。
- 在 200 章长书虚拟化视野下只测量当前已挂载卡片并自动以边缘跳转胶囊指向未挂载的更早/更晚章节。

## 隐藏通道理由

`state:local`：持有计算出的 SVG 路径集合、视窗裁切矩形与边缘跳转对象。

`env:dom` / `perf:raf`：通过 `getBoundingClientRect`、`ResizeObserver` 和捕获阶段 `scroll` 监听测量卡片位置，并用 `requestAnimationFrame` 合并同帧重算。
