---
标签: [state:local]
---

# SiteSurveyEditorDraft

w00053 t04 第 3 轮静态稿：官方站后台的出题页（只给草稿）。页头：返回、标题、“草稿”、一格常驻的保存状态、主按钮“发布”与更多。左边编辑并自己滚动：问卷信息（标题、说明、截止、答卷上限）、邀请条件（收起时一行摘要）、题目卡片（题干、题型、上移下移、更多；选项或两端说明词或字数上限；底栏“必答”与预留的错误位置）。右边是它在应用里的样子（`SurveyR2Body`），可切“作答”“发送一步”，随左边实时变。发布前的校验与“别人改过这份草稿”写在保存状态那一格里，不另加横幅。

```ts
type Props = {
    state?: "editing" | "invalid" | "stale" | "full"; // 默认 "editing"
    audienceOpen?: boolean;                           // 默认 false
};
```

没有 emits、slots、expose。
