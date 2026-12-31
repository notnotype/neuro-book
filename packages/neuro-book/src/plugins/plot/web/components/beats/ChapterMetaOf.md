---
标签: [state:none]
别名: ["作用与字数"]
验证入口: ChapterCheatView
---

# ChapterMetaOf

把 [`ChapterMetaStrip`](ChapterMetaStrip.md) 接到一章的粗纲与写作指示上，粗纲与节拍两张纸各画一次。写给哪一章由外面在画它时定下：换章时旧的那份拆掉还会报一次，不能写进新的一章。

## 数据

```ts
type Props = {plot: ChapterPlot; chapterId: string};
```
