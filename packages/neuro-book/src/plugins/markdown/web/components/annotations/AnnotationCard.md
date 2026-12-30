---
标签: [state:props, state:inject]
别名: ["小卡片", "名字卡片", "Annotation card"]
---

# AnnotationCard

停在一处正文标记上出的小卡片：一眼看完“这是谁、最要紧的一句话”。内容由标记的贡献方给，这里只管摆法；放在哪、什么时候出由 [`AnnotationCardLayer`](AnnotationCardLayer.md) 管。

## 布局

宽 276，高至多 160，圆角 11，内边距 10 12，不滚动、不展开。

- 头一行（20 高）：7 像素的种类色点、名字（13 像素、衬线、加粗）、是什么（11.5 像素、次要色、写不下截断）、右端“打开条目”。
- 一句话：15.5 像素、衬线、加粗，至多两行；卡片上只有这一处醒目。没有就整行不出现。
- 至多三行很轻的补充：11.5 像素，前面是几个字的标题；容易写错的那行标题用提醒色。

同一个名字有几个条目时，头一行写正文里的字与个数，下面一项一行：种类与一句话，点哪项打开哪项；超过三项时列表自己滚。

## 状态

- 正在读：头一行照旧，下面三根骨架条。
- 没读到：一句“没读到”与“重试”。

## 数据

```ts
defineProps<{
    /** 正文里写的那几个字；内容读到以后用条目自己的名字。 */
    title: string;
    tone: AnnotationTone;
    state: "loading" | "ready" | "failed";
    card: AnnotationCard | null;
}>();
defineEmits<{
    /** 点了“打开条目”或同名的某一项，交出命令与参数。 */
    open: [target: {title: Text; command: string; args?: Record<string, unknown>}];
    retry: [];
}>();
```

## 相关

- 行为合同：[正文标记](../../../../../../../../docs/specs/workbench/prose-marks.md)
