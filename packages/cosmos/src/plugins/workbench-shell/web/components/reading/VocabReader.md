---
标签: [state:inject]
---

# VocabReader

词卡练习页：放大的翻卡，下面是今天要复习的词和各自的掌握等级。选择之后写回 `memory/vocab.md`。

## 数据

```ts
interface Props {
    today: VocabTodayView;
    index: number;
    flipped: boolean;
    saved: string;
    busy: boolean;
}
type Emits = {
    flip: [flipped: boolean];
    next: [];
    review: [choice: VocabReviewChoice];
};
```

词卡区带 `data-toc-section="card"`，词表是 `list`。

## 隐藏通道理由

`state:inject`：读翻译端口。
