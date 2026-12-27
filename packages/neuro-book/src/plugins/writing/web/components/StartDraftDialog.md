---
标签: [state:local, state:inject]
别名: ["写这一章", "起草窗口"]
---

# StartDraftDialog

“写这一章”窗口（[`writing/pipeline.md`](../../../../../../../docs/specs/writing/pipeline.md) 的“窗口里的写作”）：这一章写什么、怎么写、写多长。用不挡页面的 `FloatingWindow`：填的时候常要回头看稿子。

## 数据

```ts
type Props = {
    /** 打开的是哪一章在 `session.dialog` 里；为空时窗口关着。 */
    session: WritingSession;
    /** 剧情插件给的本章参考；没装时为 null。 */
    source: InlineChapterSource | null;
};
```

没有事件、插槽与 expose。

## 行为

- 大纲缺省是剧情里这一章还没写进正文的拍，一拍一行；拍可能晚到，作者动过大纲以后就不再替他填。
- 大纲空着、字数不是 100 到 50000 的整数时不能开始。
- 写过大纲再关先问要不要放弃；开着时给另一章开窗口，这一章写到一半的大纲留着，换回来还在。
- 开始后窗口关上，进度看稿面上缘的胶囊；没能开始时窗口留着，写一句原因。等的时候窗口已经切到别的章：不关别人的窗口，原因等换回这一章再写。

## 隐藏通道理由

`state:inject`：读窗口的翻译端口。
