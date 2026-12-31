---
标签: [state:inject]
别名: ["拆完的清单", "节拍留不留"]
---

# ChapterSplitPanel

底栏上面那一块，画两样东西里的一样：

- 粗纲里去掉的话还有节拍时，列出它们，问“留着”还是“移出本章”。
- 没有要问的时，列出这次拆分多了、改了哪几条；每处设定变化后面有“去掉”。

两样都有时先画要问的：清单从 [`ChapterSplitNote`](ChapterSplitNote.md) 随时点得开，这一问只在这里。长了在块里滚。

## 数据

```ts
type Props = {
    done: SplitDone | null;
    gone: SplitPlan["gone"];
    textOf: (beat: string) => string | null; // 已经不在了为 null，不列
    nameOf: (entry: string) => string | null;
    failure?: string | null; // 没写成的原因
    working?: boolean;
    blocked?: string | null;
};
type Emits = {drop: [beat: string, patch: ChapterPatch]; settle: [choice: "keep" | "remove"]};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
