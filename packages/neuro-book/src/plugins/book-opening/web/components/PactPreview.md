---
标签: [state:inject]
别名: ["开书契约预览", "Pact Preview"]
---

# PactPreview

“书籍信息”页上的开书契约：一句话故事，下面基调、主角、阻碍各一行，放不下就截断、悬停看全。右上角“打开并修改”进到 [`PactPage`](PactPage.md)。

## 状态

- 没立过：“这本书还没有契约”与“现在立契约”，点了就建好并进到那一页。
- 正在读时占住卡片的高度，下面几行不跳；读不到时写明原因，给“重试”。

## 数据

```ts
type Props = {model: PactModel; host: BookPagePreviewHost};
```

## 隐藏通道理由

- `state:inject`：经 `useBookOpeningText()` 取宿主注入的翻译端口，文字在 `nbook.book-opening` 的 `bookPact.*`。
