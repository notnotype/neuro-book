---
标签: [state:inject]
别名: ["问卷的提交结果", "Survey result"]
---

# SurveyResult

作答对话框的结果（[`feedback.surveys`](../../../../../../../docs/specs/feedback/surveys.md) 输出 10）：一枚圆章、一句结果、问卷名落款。由 [`SurveyDialog`](SurveyDialog.md) 在提交有了结果之后摆出，按钮在对话框的页脚。

## 布局

一列居中：上面一枚 44px 的圆章（结果色 14% 到 16% 的底、结果色的图标），下面一句结果（小号、粗体），再下面一行淡色小字的问卷名。

| 结果 | 圆章 | 文字 |
|---|---|---|
| `submitted` | 成功色、勾 | 已提交，谢谢 |
| `pending` | 警告色、钟 | 已保存，稍后自动发送 |
| `ended` | 淡色、减号 | 这份问卷已经结束 |
| `full` | 淡色、减号 | 这份问卷已经收满 |
| `failed` | 危险色、感叹号 | 提交失败 |

## 交互

没有可操作的部分。

## 数据

```ts
type SubmitOutcome = "submitted" | "pending" | "ended" | "full" | "failed";   // shared/contracts.ts

defineProps<{
    outcome: SubmitOutcome;
    /** 问卷标题，落款用。 */
    title: string;
}>();
```

没有 emits、slots 与 expose；attrs 落在根上，根带 `data-feedback-result="<结果>"`。一句结果是 `<h2>`。

可访问性：根是播报区（`aria-atomic="true"`），出现时读屏念出结果与问卷名：`failed` 是 `role="alert"`（要用户接着做“重新作答”），其余是 `role="status"`。对话框把焦点放到页脚的按钮上，按钮不再引用这一句，免得念两遍。

## 状态

- 出现：圆章从 0.9 倍轻轻落定、淡入（`--motion-dialog`、`--ease-layout`），两行文字稍晚 40ms 上浮 6px 淡入。减弱动效时没有位移与缩放。
- 换一种结果（不会发生：结果出来以后只能关掉或重新作答）：对话框整块换内容。

## 隐藏通道理由

- `state:inject`：文字经宿主注入的翻译端口取（`nbook.feedback` 的目录 `dialog.result.*`）。
