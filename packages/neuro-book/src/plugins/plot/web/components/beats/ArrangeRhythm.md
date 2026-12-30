---
标签: [state:inject, env:dom]
别名: ["结构节奏带", "Structure rhythm"]
---

# ArrangeRhythm

章节编排的结构节奏带（[`plot/chapter-arrange.md`](../../../../../../../../docs/specs/plot/chapter-arrange.md) 输出 27）：章列上面 36 像素高的一条，每章一格，与章列左右对齐。

## 布局与交互

- 一格三段：左边右对齐的菱形（伏笔节点，警告色）与短线（拍，写了正文的深、没写的浅），正中 14 像素宽的字数柱，右边字数。柱以全书字数最多的一章为满格；拍与伏笔合起来多于 18 个时改写拍数。
- 写到的那一章，柱用朱砂色。没读到字数、没有正文的章只留柱的底槽。
- 悬停一格出 `Tooltip`：章号，下面照图形逐项写已写几拍、未写几拍、多少字、几处伏笔；读屏读同样的内容。没有点击。
- 横向平移按 `axis.scrollX` 直接写在平移层的 `transform` 上（`beats/axis-planes.ts`）。只画视野附近的章：两侧至少多画 360 像素，横滚满 360 像素换一次窗口。

## 数据

```ts
type ArrangeRhythmProps = {
    axis: ArrangeAxis;
    /** 其中写了正文的拍数。 */
    written: (chapter: string) => number;
    /** 正文字数；没读到或没有文件时为 null。 */
    words: (chapter: string) => number | null;
    beats: (chapter: string) => number;
    nodes: (chapter: string) => number;
    /** 写到哪一章（章 id）；还没到第一章时为 null。 */
    now: string | null;
};
```

没有事件、插槽与 expose。

## 状态

开合的高度过渡归画布（`StoryBeatArrange`）。字数到了直接换上，柱高走 `--motion-move`；减弱动效时直接换上。

## 隐藏通道理由

- `env:dom`：平移层的 `transform` 直接写在元素上，横滚时不重画组件。
- `state:inject`：界面文字经注入的文字端口取。
