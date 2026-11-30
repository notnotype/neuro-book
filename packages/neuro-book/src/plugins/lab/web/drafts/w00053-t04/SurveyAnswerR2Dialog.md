---
标签: [state:local]
---

# SurveyAnswerR2Dialog

w00053 t04 第 2 轮静态稿：在对话框里作答一份问卷（开发者第 1 轮选了对话框）。内容是 `SurveyR2Body`。两步：作答、看将要发送的内容；最后是结果（已提交，或已保存、稍后自动发送），对话框收矮，圆章加一句结果与问卷名，按钮“完成”。标题区右边写“步骤 1 / 2”；状态行平时是“已答 n / 共几题”，必答题没答完时原地换成危险色的原因。

```ts
type Props = {
    step?: "answer" | "preview" | "done" | "pending"; // 默认 "answer"
    filled?: boolean;                                // 默认 false
    invalid?: boolean;                               // 默认 false
    withEnvironment?: boolean;                       // 默认 false
};
```

没有 emits、slots、expose。
