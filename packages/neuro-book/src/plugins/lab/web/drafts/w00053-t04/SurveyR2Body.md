---
标签: [state:local]
---

# SurveyR2Body

w00053 t04 第 2 轮静态稿：作答对话框的内容。作答一步：说明，带编号的题目；题号单独一列，单选、多选是整块可点的选项框（选项都短且至少 4 个时排两列），多选的上限写在题干行右端、选了以后变成“已选 n / 上限”，评分是五个等宽按键，文字题下面是提醒与字数。漏答只把题号与题干标成危险色。发送一步：浅底的“题目与你的答案”对照板；单独一块的“附上应用版本与环境”，勾上后环境在它下面展开；去向一行与“隐私政策”链接；限高的原文，环境那几行按新增标出。作答状态由本组件持有，换步不丢。

```ts
type Props = {
    step?: "answer" | "preview"; // 默认 "answer"
    filled?: boolean;            // 默认 false
    invalid?: boolean;           // 默认 false
    withEnvironment?: boolean;   // 默认 false
};
```

没有 emits、slots。expose `missing`（漏答的必答题 id）与 `answeredCount`（已答题数）。
