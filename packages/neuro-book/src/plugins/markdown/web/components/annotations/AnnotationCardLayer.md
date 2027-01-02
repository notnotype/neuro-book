---
验证入口: EditorGroup
标签: [state:props, env:layout]
别名: ["小卡片的位置"]
---

# AnnotationCardLayer

把 [`AnnotationCard`](AnnotationCard.md) 摆到正文上的一层，和正文的滚动容器同级，自己不接指针，只有卡片接。

## 位置

按设置放在名字旁边、稿纸右侧或稿纸左侧（`placeCard`）。稿纸那一侧放不下时放在名字旁边：先下后上，从这一行最高的注音顶上让开，不盖正在写的那一行；哪里都不行时这一次不出。

从行下的小字打开时，放在下面的卡片从小字底下起，不盖住它。

正文滚动、控件变宽时重新量；名字滚出视野就收起。

## 交互

- 指针或焦点进了卡片就不收，离开稍等再收。
- 点“打开条目”先收起卡片，再执行命令。
- 出现 120 毫秒淡入并上移 2 像素，收起 80 毫秒淡出；减弱动效时直接出、直接收。

## 数据

```ts
defineProps<{
    /** 此刻该给哪一处出卡片，由控件建好、喂指针事件。 */
    hover: HoverCard;
    editor: Editor | null;
    scroller: HTMLElement | null;
    place: "beside" | "left" | "right";
}>();
defineEmits<{execute: [command: string, args?: Record<string, unknown>]}>();
/** 指针在名字与卡片之间；放在稿纸一侧时要横着走一段，路上多等一会儿再收。 */
defineExpose<{onTheWay(point: {x: number; y: number}): boolean}>();
```

## 相关

- 时机：`../../parts/annotations/hover-card.ts`；几何：`../../parts/annotations/card-place.ts`
- 行为合同：[正文标记](../../../../../../../../docs/specs/workbench/prose-marks.md)
