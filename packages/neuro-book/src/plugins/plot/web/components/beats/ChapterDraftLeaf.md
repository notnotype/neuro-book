---
标签: [state:inject]
别名: ["草稿", "本章草稿"]
---

# ChapterDraftLeaf

“写这章”的另一面：一整块草稿，下面列出写到的人物、物品、地点、秘密与伏笔。只管字与名字，存取归 `web/beats/chapter-draft-store.ts`。

## 布局与交互

- 文字框占满纸卡、按行有横格；不分条、不改作者的字。
- 名字至多列 7 枚，按写到的先后；点一枚报 `open-name`。
- `highlight` 换成新的一个对象时聚焦并选中那几个字，字相同也再选一次；草稿里没有了就不动。
- `caret` 是上次离开时的选区：出现时摆回去、不抢焦点；拆掉前经 `leave` 报此刻的，换一种摆法后接着用。

## 数据

```ts
type Props = {modelValue: string; names: readonly KnownName[]; people: ReadonlyMap<string, PlotPerson>; disabled?: boolean; highlight?: {readonly text: string} | null; caret?: DraftCaret | null};
type Emits = {"update:modelValue": [text: string]; "open-name": [name: KnownName]; blur: []; leave: [caret: DraftCaret]};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
