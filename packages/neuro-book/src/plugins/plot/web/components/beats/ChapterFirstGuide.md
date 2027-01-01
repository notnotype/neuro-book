---
标签: [state:inject]
别名: ["第一次用时的指引", "空章指引"]
---

# ChapterFirstGuide

卡片下面空白处的指引：第一次写一章时带“粗纲 → 节拍 → 细纲 → 正文”先后条、说现在做什么与下一步；老作者打开空节拍页时关掉先后条（`flow: false`），只说怎么来（去写粗纲，或自己记第一条）。

- 只说做得到的事：`split` 为真（这个窗口拆得了粗纲）时引到“拆出节拍”，否则引到手记节拍那条路。
- 首次写章时由宿主按用户记录（`web/beats/first-chapter-record.ts`）决定是否显示先后条；空节拍页在任何时候都把指引画在卡片下面空白处，不写进卡片。

## 数据

```ts
type Props = {
    at: "rough" | "drafted" | "beats" | "beats-drafted" | "people" | "seeds";
    split?: boolean;
    /** 是否显示顶部写作先后条，默认 true。 */
    flow?: boolean;
};
type Emits = {go: [to: "draft" | "beats" | "note"]};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
