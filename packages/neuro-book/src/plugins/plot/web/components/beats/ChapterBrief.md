---
标签: [state:local, state:inject, env:clipboard, env:timer]
别名: ["写前简报", "Pre-draft Brief"]
---

# ChapterBrief

写前简报：动笔之前这一章的秘密、在场的人、场景条件、称谓、伏笔、决策与读者已知。点一下拼好，整份能复制给写手。取数与“是不是最新的”由 [`ChapterLoop`](ChapterLoop.md) 给，内容怎么来的见 [`plot/brief.md`](../../../../../../../../docs/specs/plot/brief.md)。

## 布局与交互

一行（[`ChapterLoopRow`](ChapterLoopRow.md)），展开在原处往下推，不开浮层、不套卡片。

- **行尾动作**一次只有一个：没有、不是最新的或没拼成时是“生成”“重新生成”；拼好了是“复制全文”。生成以后由宿主展开。
- **没拼过时展开**：本章细纲（缺省是各拍连起来的一句话）与目标字数，不改也能直接生成。
- **拼好以后**自上而下：要留意的（缺在人前的表现、缺场景条件、回收方式没写进去、补叙对不上、篇幅不够省掉的）；各段，标题在上，每项先写名字、下面写内容，空的段不列；末尾“调整细纲与字数”展开上面那两项。
- 写给写手的通则、允许新增什么、自陈格式不在这里列，复制的全文里有。

## 数据

```ts
type Props = {
    view: BriefView | null;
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

- 没有、正在整理、已整理、不是最新的、没拼成，都写在行的第二行，换字不挪动下面的内容；失败时留着上一份。
- 复制成了或没成，按钮上的字与图标换 1.8 秒，外框高度不变。
- 开合的过渡见 `ChapterLoopRow`。“调整”是同一块里的开关，直接出现：它紧挨着按钮，不必交代从哪来。

## 隐藏通道理由

- `state:local`：调整有没有展开、正在打的字数、复制的结果。
- `state:inject`：经 `usePlotText()` 取翻译端口。
- `env:clipboard`：写剪贴板要在点击里直接调，绕一圈宿主会丢掉用户手势。
- `env:timer`：复制的结果过一会儿换回来，卸载时清掉。
