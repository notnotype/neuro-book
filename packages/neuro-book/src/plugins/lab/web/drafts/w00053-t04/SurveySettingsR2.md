---
标签: [state:local]
---

# SurveySettingsR2

w00053 t04 第 2 轮静态稿：设置窗口里的“问卷”页内容区。结构同第 1 轮（`SurveySettingsDraft`）：“邀请”一组只有“邀请我参加问卷”开关；“当前问卷”一组列出合适的问卷，每行写题数与截止日期，行尾是“参加”，或“已提交”，或“待发送”加“取消发送”。第 2 轮改的是行尾：按钮都是小号，状态徽标带圆点，取消发送是次按钮。

```ts
type Props = {
    invites?: boolean;                  // 默认 true
    list?: "some" | "empty" | "stale";  // 默认 "some"
    offline?: "none" | "dev" | "env";   // 默认 "none"
};
```

没有 emits、slots、expose。
