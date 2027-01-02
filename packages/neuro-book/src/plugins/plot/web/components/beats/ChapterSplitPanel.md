---
标签: [state:inject]
别名: ["拆完的清单", "节拍留不留"]
验证入口: ChapterCheatView
---

# ChapterSplitPanel

底栏上面那一块，两样东西各是一张：

- 粗纲里不再提、节拍还在的几条（`gone`）：列出来，问“留着”还是“移出本章”。
- 拆完的清单（`done`）：多了、改了哪几条，每处设定变化后面有“去掉”。

两样都有时要问的在上面。清单由 [`ChapterSplitNote`](ChapterSplitNote.md) 点开，长了在块里滚。

## 数据

```ts
type Props = {
    done: SplitDone | null; // 没展开时给 null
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
