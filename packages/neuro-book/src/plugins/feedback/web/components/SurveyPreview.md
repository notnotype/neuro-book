---
标签: [state:inject]
别名: ["看将要发送的内容", "问卷的发送一步", "Survey preview"]
---

# SurveyPreview

作答对话框的第二步“看将要发送的内容”（[`feedback.surveys`](../../../../../../../docs/specs/feedback/surveys.md) 输出 8）：先是题目与答案的对照，再是“附上应用版本与环境”的勾选，再是一行去向，最后是将要发送的原文。由 [`SurveyDialog`](SurveyDialog.md) 在发送一步与提交中摆出；原文由对话框组好传进来，这里只负责显示，显示的与提交时交出的是同一份。

## 布局

一列，块与块之间 16px，块内标签到内容 6px。

1. **对照板**：淡色小标签“题目与你的答案”，下面一块浅底（`--bg-subtle`）圆角的板，逐题一行：左 44% 是题号与题干（次要色），右 56% 是给人读的答案（中粗）：单选、多选写选项的文字（多选用“、”连起来，英文界面用逗号），评分写“4 / 5”，文字题写原文（保留换行），没答的写淡色的“没答”。行与行之间一条分隔线。
2. **环境块**：一块带细框的区域，第一行是勾选框“附上应用版本与环境”（初值不勾）。勾上后在它下面展开几项（放得下时两列，窄窗口里一项一行）：应用版本、发行渠道、运行形态、系统、界面语言，左边淡色的名、右边的值；勾选框原地不动。
3. **去向**：一行次要色的小字“发给 NeuroBook 官方站，服务器在美国洛杉矶，问卷结束 180 天后删除。”，最宽 34em。
4. **原文**：淡色小标签“将要发送的原文”，下面是 nb-ui `CodeBlock`（标题行是收件的路径 `POST /feedback/v1/responses`，字小一号，最高 168px，超出在块里滚动）。原文排成缩进的多行；勾上环境时环境那几行按“新增”标出，看得出勾选多发了什么。

## 交互

- 勾、不勾“附上应用版本与环境”：受控的 `withEnvironment`；对话框据此重组原文传回来，展开的几项与原文同时变化。
- 原文可以选中复制（`CodeBlock` 自己的）。
- 停用（提交中）：勾选框停用，内容照常显示。

## 数据

```ts
defineProps<{
    survey: StoredSurvey;
    /** 作答的草稿（`../answers.ts` 的 `Draft`）；对照板按它写答案。 */
    draft: Draft;
    /** 此刻的环境（`../environment.ts`）；勾上时展开的几项。 */
    environment: Environment;
    /** 对话框组好的原文（`shared/compose.ts`，紧凑写法）；排版后显示。 */
    rawBody: string;
    /** 停用勾选框（提交中）；缺省 false。 */
    disabled?: boolean;
}>();

defineModel<boolean>("withEnvironment", {required: true});   // 受控：附上环境
```

没有别的 emits，没有 slots 与 expose；attrs 落在根上。

- 对照板带 `data-feedback-summary`，每行带 `data-feedback-summary-row="<题 id>"`；勾上环境时，展开的每一项也带 `data-feedback-summary-row="<环境项名>"`（`appVersion`、`channel`、`form`、`os`、`locale`），不勾时没有这个属性。
- 勾选框带 `data-feedback-env-toggle`；环境块带 `data-feedback-env`，勾上时另带 `data-open`。
- 原文的代码块带 `data-feedback-raw`。

可访问性：收起的那几项所在的区域带 `inert`，读屏与 Tab 都碰不到；两个小标签是各自那一块的 `aria-labelledby`。

## 状态

- 不勾：环境的几项收起（高 0、透明）。
- 勾上：几项从勾选框下面展开（`grid-template-rows` 从 0fr 到 1fr 用 `--motion-move`，透明度用 `--motion-base`，都是 `--ease-layout`），原文里的环境那几行出现并标为新增；取消时反过来。减弱动效时主题把 `--motion-move` 置 0，高度直接换、只剩淡变（同对话框外框）。
- 停用：勾选框的停用外观。

## 不支持

- 隐私政策的链接：官方站的地址还没定（`PRODUCTION_INGEST_ORIGIN` 为空），窗口也拿不到服务端入口的收件地址；去向那一行先不带链接。
- 在这一步改答案：回上一步改。

## 隐藏通道理由

- `state:inject`：文字经宿主注入的翻译端口取（`nbook.feedback` 的目录 `dialog.*`、`environment.*`）。
