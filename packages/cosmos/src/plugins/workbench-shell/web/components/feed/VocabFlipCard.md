---
标签: [state:inject]
---

# VocabFlipCard

每日词卡：正面是词，翻过去是释义、例句和“认识、模糊、不认识”三个选择。选择之后父组件写回 `memory/vocab.md`，写成功后背面亮出“已写入”。翻面是 3D 翻转，减弱动效时直接切换。朝后的一面 `inert`，不进 Tab 顺序。

`wide` 是占满整行的练习版，也用在精读弹层里。

## 数据

```ts
interface Props {
    today: VocabTodayView;
    index: number;
    flipped: boolean;
    /** 最近写回成功的词。 */
    saved: string;
    /** 正在写回。 */
    busy: boolean;
    wide?: boolean;
}
type Emits = {
    flip: [flipped: boolean];
    next: [];
    review: [choice: VocabReviewChoice];
    /** 打开宽幅练习；只有窄版发。 */
    practice: [event: Event];
};
```

根元素带 `data-cosmos-card="vocab"`、`data-flipped`；写成功的提示带 `data-cosmos-vocab-saved`。

## 隐藏通道理由

`state:inject`：读翻译端口。
