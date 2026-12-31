---
标签: []
别名: ["标记样例", "Marked Sample"]
---

# MarkedSample

一行样例，画成正文里标记的样子（[`workbench/prose-marks.md`](../../../../../../../../docs/specs/workbench/prose-marks.md) 输出 44）：弹层的小卡、设置页的样张都用它，元素与类名同正文，换画法、换配色时和正文一起变。

## 布局

行内元素，字体、字号与行高由外面定。颜色从最近一层写着 `--nb-mark-*` 变量的祖先取，没有就取页面根上作者正在用的那一套。行下的小字悬在划线的那几个字下面、左边对齐，不占行高，外面要留出行距；划线的几个字不拆行，写得短一些。

## 交互

给了 `slotOf` 时，有颜色可改的几截点了交出它用的是哪个颜色与点到的元素。只给指针用；键盘在旁边的颜色按钮上改。

## 数据

```ts
type Props = {
    /**
     * 小标记写法：`“……”` 里是对话，`[person:星瑾]` 是名字（冒号前是颜色名，见 `AnnotationTone`），`[quiet:那张卡|第 9 章再用]`
     * 是行下的线与小字。
     */
    text: string;
    /** 这一截用的是哪个颜色；返回 null 的不能点。不给就都不能点。 */
    slotOf?: (run: SampleRun) => MarkSlot | null;
};

type Emits = {
    (event: "pick", slot: MarkSlot, target: HTMLElement): void;
};
```

没有插槽与外露方法。能点的那几截带 `data-mark-pick`（颜色名）。
