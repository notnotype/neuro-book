---
标签: [state:inject]
别名: ["粗纲底栏", "草稿底栏"]
---

# ChapterDraftDock

粗纲的底栏内容。左边一句此刻怎样，右边是接着做的那一步（“拆出节拍”“停下”“重试”“接模型来拆节拍”）。存不上、读不出来先说，并能再存、再读；然后才说拆到哪了。拆分的规则见 [`plot.split`](../../../../../../../../docs/specs/plot/split.md)。面板里与单独摆着的粗纲共用。外框是 `chapter-plot.css` 的 `.cp-dock`，由放它的一方画。

存得快（半秒以内）不写“正在存”，写上以后停下来片刻才换回“已自动保存”：一直写着时不来回换字。没存上、读不出来马上写。

一个字都没写时：这一章也没有节拍写“这一章还是空白”，有节拍（`hasBeats`）写“粗纲还没写”。

粗纲在别处也改过时这里只写“还没存”，选留哪一份在它上面的 [`ChapterDraftClash`](ChapterDraftClash.md)。拆完那一句是 [`ChapterSplitNote`](ChapterSplitNote.md)，由宿主换上。普通拆失败只在纸卡里的 [`ChapterSplitStrip`](ChapterSplitStrip.md) 报一遍（带重试与收起），底栏不再重复报失败，回到正常状态与主按钮；仅没接模型时这里留“未接模型”与“收起提示”/“接模型来拆节拍”（已有节拍时在节拍页传 `stepless` 只留左边提示，右边照常留给写正文/对上正文）。看着节拍、粗纲又有新内容时宿主也用它画“更新节拍”。

## 数据

```ts
type Props = {
    drafts: Pick<ChapterDrafts, "slot" | "flush" | "open">;
    chapterId: string;
    hasBeats?: boolean; // 这一章已经有节拍：空着时写“粗纲还没写”
    reason: (failure: CanonFailure) => string;
    split: ChapterSplitUi; // useChapterSplit() 的返回值
    blocked?: string | null; // 此刻不能写的原因：不能开拆
    outline?: boolean; // 节拍跟上以后右边给“去看细纲”，点了报 `outline`
    counted?: boolean; // 拆到第几条已经画在纸卡里，这里不再数
    replied?: boolean; // 左边那句由宿主画（“已撤销”），这里只画右边那一步
    stepless?: boolean; // 反过来：只画左边那句，右边由宿主给
};
```

再存、再读与拆分直接叫 `drafts`、`split`。双击的第二下（`detail` 大于 1）不算：第一下已经把按钮换成“停下”。按了以后换成下一枚时，焦点跟着换过去。

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
