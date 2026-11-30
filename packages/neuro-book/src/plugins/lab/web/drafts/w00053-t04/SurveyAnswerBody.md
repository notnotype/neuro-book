---
标签: [state:local]
---

# SurveyAnswerBody

w00053 t04 静态稿：作答的内容区，`SurveyAnswerDraftDialog` 的两种外壳共用。作答一步是说明与带编号、加粗题干的题目（选答的题标“选答”；多选写“最多选几项”；评分是拉宽的 1 到 5 分段条与两端说明词；文字题下写不要写能认出身份的信息与字数）。漏答时只把题干换成危险色。发送一步先是“题目与你的答案”对照，再是“附上应用版本与环境”的勾选，最后是一字不改的请求体；勾上时对照与请求体同时多出环境。

```ts
type Props = {
    step?: "answer" | "preview";  // 默认 "answer"
    filled?: boolean;             // 默认 false
    invalid?: boolean;            // 默认 false
    withEnvironment?: boolean;    // 默认 false：“附上应用版本与环境”的初值
};
```

expose：`missing`（漏答的必答题 id）。没有 slots。
