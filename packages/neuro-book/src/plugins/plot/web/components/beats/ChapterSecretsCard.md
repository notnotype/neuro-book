---
标签: [state:local, state:inject]
别名: ["要守住的秘密", "本章保密清单"]
验证入口: ChapterCheatView
---

# ChapterSecretsCard

本章要守住的秘密卡片，由「本章剧情」右上“更多”菜单打开，列在节拍卡下面。显示本章涉及的秘密（含读者知情程度）、还要守住的秘密与作者填写的“不能说破”全文，不截断，支持整份复制与收起。

## 数据

```ts
type Props = {
    secrets: readonly LedgerSecret[];
    guarded: readonly string[];
    avoid?: readonly string[];
    loading?: boolean;
    failed?: boolean;
};
type Emits = {close: []};
```

## 隐藏通道理由

- `state:local`：复制按钮反馈状态与定时器。
- `state:inject`：经 `usePlotText()` 取翻译端口。
