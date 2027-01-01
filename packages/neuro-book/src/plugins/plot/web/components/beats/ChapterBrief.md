---
标签: [state:local, state:inject, env:clipboard, env:timer]
别名: ["写前简报", "Pre-draft Brief"]
---

# ChapterBrief

发给写手的内容（写前简报）：就是写手拿到的整份文字，按它的标题、列表排好，能整份复制。什么时候拼由 [`ChapterBriefCard`](ChapterBriefCard.md) 定，内容怎么来的见 [`plot/brief.md`](../../../../../../../../docs/specs/plot/brief.md)。

## 布局与交互

- 卡头 44px，写名字，右端一直有“复制”。
- 收着时露出全文开头几行，底下渐隐；点它或“看全文”在原处展开整份，再点收起。
- 不是最新的时写明并给“重新生成”，没拼成时写原因、给“再试一次”，上一份仍在。
- 展开后最上面是要留意的（缺在人前的表现、回收方式没写进去、补叙对不上、原话没给写手的节拍、有几条注释没给、篇幅不够省掉的）；末尾“调整细纲与字数”展开本章细纲与目标字数。

## 数据

```ts
type Props = {
    view: BriefView | null;
    /** 写到了不能给写手的设定、原话没给的那几拍，写的是它们的原话。 */
    withheldBeats?: readonly string[];
    outline: string;
    targetWords: number;
    outdated: boolean;
    busy: boolean;
    failure: CanonFailure | null;
    open: boolean;
};
type Emits = {
    (event: "update:open", open: boolean): void;
    (event: "update:outline", outline: string): void;
    /** 只在是 1 到 100000 的整数时发。 */
    (event: "update:targetWords", words: number): void;
    (event: "generate"): void;
};
```

## 状态

- 第一次拼的时候画几行空的，拼好了换上；再拼时留着上一份。
- 复制成了或没成，按钮上的字与图标换 1.8 秒，外框高度不变。

## 隐藏通道理由

- `state:local`：调整有没有展开、正在打的字数、复制的结果。
- `state:inject`：经 `usePlotText()` 取翻译端口。
- `env:clipboard`：写剪贴板要在点击里直接调，绕一圈宿主会丢掉用户手势。
- `env:timer`：复制的结果过一会儿换回来，卸载时清掉。
