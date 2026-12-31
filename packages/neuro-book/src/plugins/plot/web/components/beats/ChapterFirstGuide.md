---
标签: [state:inject]
别名: ["第一次用时的指引", "空章指引"]
---

# ChapterFirstGuide

第一次写一章时的指引：摆在卡片下面的空白处，写着“粗纲、节拍、细纲、正文”走到哪一步、现在做什么、做完得到什么。

- 只说做得到的事：`split` 为真（这个窗口拆得了粗纲）时引到“拆出节拍”，否则引到手记节拍那条路。
- 什么时候出现由宿主定：这一章没有节拍、这位作者还没记过一章的节拍（`web/beats/first-chapter-record.ts`，按用户记，换作品也算记过）。

## 数据

```ts
type Props = {at: "rough" | "drafted" | "beats" | "outline" | "people" | "seeds"; split?: boolean};
type Emits = {go: [to: "draft" | "beats"]};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
