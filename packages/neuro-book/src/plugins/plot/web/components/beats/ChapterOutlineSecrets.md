---
标签: [state:local, state:inject]
别名: ["细纲里的秘密", "还要守住"]
验证入口: ChapterOutlinePane
---

# ChapterOutlineSecrets

细纲一组里的“秘密”一行：这一组动到的每件写名字和读者知不知道；在场的人各知道多少在“人物”页，这里不写。没动到、但在场的人身上带着的几件收成“还要守住 N 件”，点开列名字。

## 数据

```ts
type Props = {
    secrets: readonly LedgerSecret[]; // {key, name, reader}
    guarded: readonly string[];
};
```

## 隐藏通道理由

- `state:local`：“还要守住”展开着没有。
- `state:inject`：经 `usePlotText()` 取翻译端口。
