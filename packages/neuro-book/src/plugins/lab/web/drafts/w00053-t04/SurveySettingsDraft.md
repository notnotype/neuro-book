---
标签: [state:local]
---

# SurveySettingsDraft

w00053 t04 第 1 轮静态稿：设置窗口里的“问卷”页内容区。“邀请”一组只有“邀请我参加问卷”开关；“当前问卷”一组列出合适的问卷，每行写题数与截止日期，行尾是“参加”，或“已提交”，或“待发送”加“取消发送”。取不到新问卷、此构建不取、环境变量关掉时，原因跟在组标题后面，列表照常。

```ts
type Props = {
    invites?: boolean;                  // 默认 true
    list?: "some" | "empty" | "stale";  // 默认 "some"
    offline?: "none" | "dev" | "env";   // 默认 "none"
};
```

没有 emits、slots、expose。
