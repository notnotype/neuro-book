---
标签: [state:inject]
别名: ["没拆成的说明", "还没接模型"]
验证入口: ChapterCheatView
---

# ChapterSplitStrip

纸卡标题下面的一块说明，合同见 [`plot.split`](../../../../../../../../docs/specs/plot/split.md) 输出 10 与“失败与恢复”。

- 没拆成：淡红底，`role="alert"`。写出了什么事、粗纲动没动、怎么办，右上角可点收起；要换密钥、换模型的给“去设置”：写了额外要求而回话认不出来的打开“拆节拍”那一处；“剧情整理”选的模型不可用、额度用完或内容太长要换模型的打开“默认模型”页并停在“剧情整理”那一行；别的发 `models`。看着节拍时并排给“回到粗纲修改”和次按钮“再试一次”（不抢底栏唯一主按钮）。底栏不再重复报失败，回到正常状态与主按钮；节拍卡浮着时由那扇浮窗画。
- 还没接模型（`isNoModel(code)`）：暖底，`role="status"`。写现在照常能做什么，给“去设置”“自己记节拍”，右上角与底栏均可收起。

## 数据

```ts
type Props = {
    code: string; // 失败码
    onDraft: boolean; // 眼前就是粗纲，不给“回到粗纲修改”和卡片内“再试一次”
    noteless?: boolean; // 这里没有节拍可记，不给“自己记节拍”
    retryDisabled?: boolean; // 只读或断线时停用“再试一次”
};
type Emits = {back: []; retry: []; note: []; models: []; dismiss: []};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口；经 `SPLIT_PLACE`（[`split-place.ts`](../../beats/split-place.ts)）读“拆节拍”设置、打开那一处。两个视图都画它，都不用知道这些设置；没给时“去设置”一律发 `models`。
