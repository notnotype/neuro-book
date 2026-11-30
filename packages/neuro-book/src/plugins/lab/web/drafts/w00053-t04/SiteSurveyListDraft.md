---
标签: [state:local]
---

# SiteSurveyListDraft

w00053 t04 第 3 轮静态稿：官方站后台的问卷列表。nb-ui `DataTable`：工具条左边“已发布 n / 5”，右边主操作“新建问卷”；列是标题、状态（草稿、已发布带绿点、已关闭）、答卷份数与上限、截止、发布、更多。

```ts
type Props = {
    list?: "some" | "empty"; // 默认 "some"
};
```

没有 emits、slots、expose。
