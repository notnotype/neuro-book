# MeasureHandles

稿纸正文两边的拖宽把手。行为见 [`docs/specs/workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 52。由 `MarkdownControl` 放进稿纸里、属性面板之前；自己只管手势与画法，字数存到哪、版心怎么改、正在看的那一行怎么钉住都在控件里。

```ts
type Props = {
    scroller: HTMLElement | null;  // 稿面的滚动容器：量可见高度与标签放得下放不下
    char: number;                  // 正文一个字（含字距）多宽，控件量
    fits: number | null;           // 编辑区此刻放得下几个字，控件量；不到 20 时不画把手
};
type Emits = {
    (event: "start"): void;                                                  // 控件要在这里停住还在走的过渡，紧接着量此刻的文字列宽
    (event: "preview", width: number, done: (cost: number) => void): void; // 文字列宽（像素）；一帧最多一次；done 交回这次折行花的毫秒
    (event: "end", value: number | null): void;                             // null：字数没变、按 Esc 或指针被收走
    (event: "tap", side: "left" | "right", y: number, shift: boolean): void; // 按下又原地松开
    (event: "reset"): void;                                                  // 双击
};
```

- 一条 5 像素宽的命中带在文字外 9 到 14 像素处，左右各一条，从稿面上缘通到下缘；平时不画。指针停上去约 140 毫秒后露出淡竖线与小把手，按着鼠标划过不露，在稿面上打字时收起。贴着正文的地方留给单击与选字。
- 指针横向挪到 6 像素才算拖，起点是那一刻看到的文字列宽。拖动中列宽跟着指针连续走（两边对称，指针挪多少版心变两倍），收在 20 字到 `min(60, fits)` 字之间，拖不出铺满；标签与交出的字数是这个宽度里整字放得下几个（向下取整）。松手交这个字数，与起点的字数相同就交 `null`。收到整字与过渡都在控件里做。
- 拖过上限时标签写“到头了”。标签在正文外侧，放不下时叠成一小条（数字、“字”、到头时再加竖排的“到头”）放在把手上方；挪到上方以后要多出一截余地才挪回去。标签淡入淡出，数字用等宽数字。
- 按下期间在 `window` 捕获阶段接 Esc：取消拖动，并停住这一下按键的后续传播。
- 一次折行超过 14 毫秒时，下一帧空过。

隐藏通道：无。
