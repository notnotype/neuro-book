---
标签: [state:inject]
别名: ["没拆成的说明", "还没接模型"]
---

# ChapterSplitStrip

纸卡标题下面的一块说明，合同见 [`plot.split`](../../../../../../../../docs/specs/plot/split.md) 输出 10 与“失败与恢复”。

- 没拆成：淡红底，`role="alert"`。写出了什么事、粗纲动没动、怎么办，右上角可点收起；要换密钥、换模型的给“去设置”，看着节拍时给“回到粗纲修改”。重试在底栏，这里不重复。
- 还没接模型（`isNoModel(code)`）：暖底，`role="status"`。写现在照常能做什么，给“去设置”“自己记节拍”，右上角与底栏均可收起。

## 数据

```ts
type Props = {
    code: string; // 失败码
    onDraft: boolean; // 眼前就是粗纲，不给“回到粗纲修改”
    noteless?: boolean; // 这里没有节拍可记，不给“自己记节拍”
};
type Emits = {back: []; note: []; models: []; dismiss: []};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
