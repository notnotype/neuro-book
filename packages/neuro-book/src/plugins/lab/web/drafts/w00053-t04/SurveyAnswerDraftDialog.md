---
标签: [state:local]
---

# SurveyAnswerDraftDialog

w00053 t04 第 1 轮静态稿：作答一份问卷。同一份内容（`SurveyAnswerBody`）放进两种外壳比较：A 对话框，B 工作台编辑区里的标签页（按钮行贴底常驻）。两步：作答、看将要发送的内容；最后是结果（已提交，或已保存、稍后自动发送）。必答题没答完时，原因写在状态行（对话框的状态位，标签页的底栏左侧）。

```ts
type Props = {
    placement?: "dialog" | "tab";                    // 默认 "dialog"
    step?: "answer" | "preview" | "done" | "pending"; // 默认 "answer"
    filled?: boolean;                                // 默认 false
    invalid?: boolean;                               // 默认 false
    withEnvironment?: boolean;                       // 默认 false
};
```

没有 emits、slots、expose。
