---
标签: [state:inject]
别名: ["移出前核对"]
验证入口: ChapterCheatView
---

# ChapterAside

移出一条节拍之前，列出它改过的设定会变回什么，等作者确认；没有要核对的时不画。画在要移的那一条里面、句子与小片的下面，展开完滚到看得见。

## 数据

```ts
type Props = {plot: ChapterPlot; beat: string};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
