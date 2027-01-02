---
标签: [state:local, state:inject, env:portal]
别名: ["换版先问"]
验证入口: ChapterCheatView
---

# ChapterSwapAsk

用某一版之前要作者拿主意时的那一问。全应用只有这里画它，稿纸上不另画。合同见 [`plot/author-ui`](../../../../../../../../docs/specs/plot/author-ui.md) 输出 41，什么时候要问见 [`writing/pipeline`](../../../../../../../../docs/specs/writing/pipeline.md) 输出 16。

| 情形 | 写什么 | 两个按钮 |
|---|---|---|
| 会删掉作者改过的字 | 摆出改过的几处，至多三处、每处两行，其余写个数 | 先不换、换成第 N 版 |
| 会换掉整章 | 写明整章现在有多少字都会换掉 | 先不换、换掉整章 |
| 认不出原来那一段 | 写明可以接到最后，原来的字都留着 | 先不换、接到最后 |

Esc 与点外面算“先不换”。框退场的时候字还留着，不闪空。

## 数据

```ts
type Props = {
    /** 问的是 `prose.asking`，答经 `prose.answer`。 */
    prose: ChapterProseUi;
};
```

没有事件、插槽与 expose。

## 隐藏通道理由

- `state:local`：退场时留着最后问的那一件。
- `state:inject`：经 `usePlotText()` 取翻译端口。
- `env:portal`：nb-ui 的 `AlertDialog` 送到 `body`。
