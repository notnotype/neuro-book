---
标签: [state:inject]
别名: ["章节体检", "Chapter Check"]
---

# ChapterCheck

章节体检：写完以后让模型对着剧情账查一遍正文，列出可能的穿帮、提前泄底与没记下来的新事。检查做什么、怎么判见 [`plot/checks.md`](../../../../../../../../docs/specs/plot/checks.md)；读取、开始与取消由 [`ChapterLoop`](ChapterLoop.md) 管，这里只画。

## 布局与交互

一行（[`ChapterLoopRow`](ChapterLoopRow.md)），有有效的结果时才能展开。

- **行尾动作**：“体检本章”“重新体检”，跑着时换成“取消体检”；没有可用的模型时前面多一个“去设置”。
- **第二行**：会调用模型计费（还没体检）、体检中、N 项待处理、体检通过、没发现问题但没查全、记录已过期；没跑成时写原因。
- **展开**：按类列发现：穿帮、提前泄底、违反指示、新事实、疑似回溯、动了物件没记。每条先说是什么，下面是正文原句（楷体，没有缩进线）；再是没查全的地方；最后是已按决策处理的条数与这次的用量。
- 过期的结果不展开：正文或剧情变过，旧结论不能当现在的看。

## 数据

```ts
type Props = {
    phase: "loading" | "unread" | "running" | "none" | "stale" | "valid";
    report: CheckReport | null;
    failure: CanonFailure | null;
    cancelling: boolean;
    open: boolean;
};
type Emits = {
    (event: "update:open", open: boolean): void;
    (event: "run"): void;
    (event: "cancel"): void;
    /** 去配模型。 */
    (event: "openModels"): void;
};
```

`report.findings` 是服务给的发现（`recordFindings`），这里只分类与排版，不另判。没归类的新诊断照它登记的名字单列一类。

## 状态

- 各状态同一个高度，换状态只换字与按钮；开合的过渡见 `ChapterLoopRow`。
- 没跑成时上一次的有效结果仍能展开。
- 读不出来（`unread`）时写原因，不能开始：不知道是不是已经在跑。

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
