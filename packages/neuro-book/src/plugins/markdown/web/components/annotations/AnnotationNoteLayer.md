---
验证入口: EditorGroup
标签: [state:inject, state:props, env:layout]
别名: ["行下的小字", "行下提醒"]
---

# AnnotationNoteLayer

把 `note` 这种画法的小字写在正文行的下面。它是正文外面、和正文同一栏的一层，高度为 0，不占地方也不进可编辑的区域：开关小字时正文一行也不动。字下面的细线不在这里，由正文上的装饰画（`annotations.css` 的 `.nb-mark-note`）。

## 位置

- 每条写在那句话最后一行的下面，和那一行里的字左对齐。绝不放在上方。
- 小字 11.5 像素、行高 15 像素，顶在行中线下 12 像素（按正文 17 像素量的，字号变了按比例挪）。行距太紧时先缩小，小到 9.5 像素还放不下就只留线。
- 同一行有几条：从左到右隔 8 像素推开，不出栏；放不下时从后往前换成短的，再放不下从后往前只留线，至少留一条，写不下用省略号。
- 下一行有注音时，读音正伸在这个地方：小字横着挪到最近的空处。

## 什么时候重摆

画着的标记、正文、光标所在的段变了，下一帧摆一次；正文的宽高变了（改栏宽、字号、折行）当场摆。用输入法选字时不摆，除非正文高度变了。

## 交互

- 停 320 毫秒或点一下，出这件事的小卡片（`HoverCard`）。点小字不动光标。
- 正拖着选字时小字不接指针，选区不会被它挡断。
- 不进 Tab 的次序；读屏按一组读出。
- 比正文轻，光标进了它那一段或指针停上去时重一些。新出现的 260 毫秒淡入；禅模式只亮当前段时，跟着它那一段一起变淡，仍看得见。减弱动效时都直接到位。

## 数据

```ts
defineProps<{
    editor: Editor | null;
    scroller: HTMLElement | null;
    /** 画着的标记、正文或光标所在的段变了就加一。 */
    version: number;
}>();
defineEmits<{pick: [note: PaintedNote]}>();
defineExpose<{
    /** 指针底下的那一条。 */
    noteAt(node: Element): PaintedNote | null;
    /** 看得见、写全了的小字说的是哪几件事：名字的小卡片不重复它们。 */
    topics(): ReadonlySet<string>;
}>();
```

黑盒测试按 `data-prose-notes`（这一层）、`data-prose-note`（一条）、`data-note-kind`（哪一类）认。

## 相关

- 排位：`../../parts/annotations/note-layout.ts`；卡片：[`AnnotationCardLayer`](AnnotationCardLayer.md)
- 行为合同：[正文标记](../../../../../../../../docs/specs/workbench/prose-marks.md)
