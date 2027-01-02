---
标签: [state:inject, state:controlled]
别名: ["稿子", "几版正文", "Drafts"]
验证入口: ChapterCheatView
---

# ChapterProsePane

“本章剧情”里“稿子”页的那张卡：一版一行，点一行稿纸上就画那一版；没写出来时在这里说为什么、能怎么办。行为合同见 [`plot/author-ui`](../../../../../../../../docs/specs/plot/author-ui.md) 输出 41，底栏是 [`ChapterProseDock`](ChapterProseDock.md)，换之前问的那句是 [`ChapterSwapAsk`](ChapterSwapAsk.md)。

## 布局与交互

- 卡头是 [`ChapterSheetHead`](ChapterSheetHead.md)：“稿子”与“共 N 版”，写着时是“写作中”。
- 每行三层、高度都一样：第几版、字数、状态标签，右端是这一行能做的一件事（停下、换成这版、正在看）；开头一句用楷体，一行截断；怎么来的与时间。正在写的那一版也是这三层，写完只换字、不换地方，所以它排在末尾而不是顶上。
- 整行可点，是铺在下面的一颗按钮；右端的动作浮在它上面，点动作不算翻看。
- 标签最多的一行也不折行：字数先让，时间一直在。
- 打开这一页、换了一版、开始写时，把那一行滚进来。
- 一版都没有又没写成：整张卡只说这件事，主按钮是能解决它的那一步。已经有别的版时在列表上面展开一条。

## 数据

```ts
type Props = {
    /** `useChapterProse` 的结果；画什么、点了做什么都在它里面。 */
    prose: ChapterProseUi;
    /** 分屏开着两章时写在页名后面；平时为 null。 */
    chapter?: string | null;
    /** 这部作品此刻只读的原因：换版停用，翻看照常。 */
    blocked?: string | null;
    /** 这一页正画着；藏着时不滚。 */
    shown?: boolean;
};
type Emits = {
    /** 一版都没写出来，回节拍。 */
    (event: "back"): void;
    /** 去设置里选写作用的模型，或看模型服务。 */
    (event: "settings", which: "roles" | "providers"): void;
};
```

没有插槽与 expose。

## 不支持

写两版差在哪、给版打分、删掉某一版、挑一段拼过来。

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
- `state:controlled`：看着哪一版、哪一版在用都在 `prose` 里，组件自己不记。
