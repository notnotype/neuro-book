---
标签: [state:local, state:inject, env:portal]
别名: ["书籍信息里的故事时间", "Story Time Page"]
---

# BookTimePage

书籍信息窗口的“故事时间”（[故事时间](../../../../../../../docs/specs/canon/time.md)）：历法、故事起始日与正文时间词，都只写进这一本书。和设置窗口里的 [`StoryTimePage`](StoryTimePage.md) 是同一份设置，这里把最常做的两件事（换一份历法模板、改几个词的跨度）放到二级页里直接做，逐项改仍进 [`CalendarEditor`](../calendar/CalendarEditor.md)。

## 状态

- 起始日离开输入框或按回车就存；读不出时字留着、说明写怎么填。换页或关窗时还没存的，窗口替它存，存不上才问。
- 历法：单选，四份模板；现在用的不是其中任何一份时，最上面多一项“现在的自定义历法”。换历法会让几处剧情时间失效时，操作栏写几处。
- 时间词：每词最短、最长与单位，单位在这里不改。填反或不是数时那一格标红，“保存”停用。
- 两个二级页都要点“保存”才写；写的时候别处先改过，就写明并不覆盖。
- 设置文件写不进去时全部停用，最上面说明。

## 数据

```ts
type Props = {host: BookPageHost; settings: SettingsService; world: CalendarWorld | null};
```

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口，文字在 `nbook.canon` 的 `bookTime.*` 与 `storyTime.*`。
- `state:local`：没存的起始日、选着的模板与改了一半的词。
- `env:portal`：二级页的操作画进 `host.foot`。
