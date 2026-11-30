---
标签: [state:local]
---

# SiteSurveyResultsDraft

w00053 t04 第 3 轮静态稿：官方站后台的结果页（已发布、已关闭）。页头：返回、标题、状态，已发布时有“改截止与上限”“关闭问卷”，删除在更多里。一栏往下：概览（答卷份数与上限、截止或结束、逐份答卷保留到哪天），每题一张汇总卡（单选、多选、评分画同一种颜色的分布条，评分另给均分；文字题只给作答份数），逐份答卷默认收起，展开后一份一块、细线隔开、底下翻页，单份删除在每份的更多里。

```ts
type Props = {
    state?: "published" | "closed";                 // 默认 "published"
    responses?: "collapsed" | "open" | "purged";    // 默认 "collapsed"
};
```

没有 emits、slots、expose。
