# MeasureHandles

稿纸正文两边的拖宽把手。行为见 [`docs/specs/workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 52。由 `MarkdownControl` 放进稿纸里、属性面板之前；自己只管手势与画法，字数存到哪、版心怎么改、正在看的那一行怎么钉住都在控件里。

```ts
type Props = {
    chars: LineChars;                 // 稿纸此刻用的字数，拖动中写在把手旁
    scroller: HTMLElement | null;     // 稿面的滚动容器：量可见高度与放得下几个字
    prose: () => HTMLElement | null;  // 正文元素：量一个字（含字距）多宽
};
type Emits = {
    (event: "start"): void;
    (event: "preview", value: LineChars, done: (cost: number) => void): void; // 一帧最多一次；done 交回这次折行花的毫秒
    (event: "end", value: LineChars | null): void;                             // null：没挪动或按 Esc、指针被收走
    (event: "reset"): void;                                                     // 双击
};
```

- 一条 10 像素宽的命中带在文字外 3 到 13 像素处，左右各一条，从稿面上缘通到下缘；平时不画。指针停上去约 140 毫秒后露出淡竖线与小把手，按着鼠标划过不露，在稿面上打字时收起。
- 拖动按指针到中线的距离算字数（两边对称、中线不动），指针挪不到 3 像素不算拖。超过编辑区放得下的字数或 60 字是铺满。
- 拖动中的字数标签放在把手外侧；文字边到编辑区边缘放不下（快到铺满、窄窗口）时改放内侧，松手即消失。
- 一次折行超过 14 毫秒时，下一帧空过。

隐藏通道：无。
