---
标签: [state:local, state:inject, env:portal]
别名: ["书籍信息里的开书契约", "Pact Page"]
---

# PactPage

书籍信息窗口的“开书契约”（[星河开书](../../../../../../../docs/specs/writing/book-opening.md#已有作品的契约)）：一句话故事、题材与基调、主角与所求、谁在挡路、失败会失去，加上几条世界规矩。点一行就地改，一次只改一处；和设定里的“开书底稿”是同一份。

## 状态

- 没立过：星璃的头像、一句说明与“现在立契约”，点了就建好、从一句话写起。
- 正在改：那一行换成输入框，焦点落在字的末尾；取消或存好后焦点回到那一行。空着的项写“还没写，点这里补上”。
- 有没保存的字时换到另一行，先由窗口底部的护栏问（`host.settle`）。新添的规矩名字与内容都空时不能保存。
- 存的时候别处先改过：不覆盖，写明原因，输入框里的字留着；再点一次保存才以现在的字为准。
- 读不到世界：写明原因，给“重试”。

## 数据

```ts
type Props = {model: PactModel; host: BookPageHost};
```

`model` 见 [`pact.ts`](../pact.ts)，由插件入口建一份，和 [`PactPreview`](PactPreview.md) 共用。

## 隐藏通道理由

- `state:inject`：经 `useBookOpeningText()` 取宿主注入的翻译端口，文字在 `nbook.book-opening` 的 `bookPact.*`。
- `state:local`：正在改哪一处与改了一半的字。
- `env:portal`：没保存的改动登记给窗口，护栏由窗口画。
