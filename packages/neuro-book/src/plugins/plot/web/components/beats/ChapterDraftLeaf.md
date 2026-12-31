---
标签: [state:inject]
别名: ["草稿", "本章草稿"]
---

# ChapterDraftLeaf

“写这章”的另一面：一整块草稿，下面列出写到的人物、物品、地点、秘密与伏笔。只管字与名字，存取归 `web/beats/chapter-draft-store.ts`。

## 布局与交互

- 文字框占满纸卡、按行有横格；不分条、不改作者的字。
- 名字至多列 7 枚，按写到的先后；点一枚报 `open-name`。
- `highlight` 变成某几个字时聚焦并选中那几个字；草稿里没有了就不动。

## 数据

```ts
type Props = {modelValue: string; names: readonly KnownName[]; people: ReadonlyMap<string, PlotPerson>; disabled?: boolean; highlight?: string | null};
type Emits = {"update:modelValue": [text: string]; "open-name": [name: KnownName]; blur: []};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
