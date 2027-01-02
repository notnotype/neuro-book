---
标签: [state:inject]
别名: ["冒出来的几条"]
验证入口: ChapterCheatView
---

# ChapterSplitLines

模型正写着的几条，接在节拍下面（`ChapterItemList` 的 `tail` 插槽），一条条长出来；还会再来时末尾是占位。合同见 [`plot.split`](../../../../../../../../docs/specs/plot/split.md) 输出 10。

它们还没写进节拍：字淡一档，没有按钮、不能拖。和 [`ChapterItemRow`](ChapterItemRow.md) 同一处起、同一档字，写进去换成真的时不跳。已经有同一句节拍的由宿主先滤掉。

## 数据

```ts
type Props = {
    lines: readonly string[];
    more: boolean; // 还会再来：末尾画占位
};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
