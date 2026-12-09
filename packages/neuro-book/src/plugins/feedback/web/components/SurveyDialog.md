---
标签: [state:local, state:inject, env:portal]
别名: ["作答对话框", "问卷对话框", "作答窗口", "Survey dialog"]
---

# SurveyDialog

作答一份问卷的窗口（[`feedback.surveys`](../../../../../../../docs/specs/feedback/surveys.md) 输出 7 到 10）：两步，作答、看将要发送的内容；提交后换成结果。工作台页面的浮层宿主（`web/invite.ts`，邀请的“参加”）与设置窗口“问卷”页的宿主（`web/settings-page.ts`，问卷行的“参加”）挂的是这同一个组件；作答中的草稿只在组件里，关掉就丢，不存到本机、不跨窗口。

## 布局

nb-ui `FloatingWindow`（`md`，宽 560），不挡页面：作答时可能要对照页面。

- **作答、发送一步、提交中**：外框高 680px（容器矮时由 `FloatingWindow` 收矮，正文在框里滚动）。标题是问卷标题，标题行右端淡色小字“步骤 1 / 2”“步骤 2 / 2”。
  - 作答：问卷说明（次要色，最宽 34em；没有说明时不画），下面逐题排 [`SurveyQuestion`](SurveyQuestion.md)，题与题之间 28px。
  - 发送一步、提交中：[`SurveyPreview`](SurveyPreview.md)。
- **结果**：外框收矮到 280px，不画标题行；正文是 [`SurveyResult`](SurveyResult.md)。
- **页脚**：左边是状态行（只在作答一步有内容），右边是按钮，按状态见下表。状态行平时写“已答 n / 共”（淡色、等宽数字，放在 `FloatingWindow` 的 `status` 插槽）；被拦下时由 `FloatingWindow` 的 `status` 属性原地换成危险色的原因（带图标）：“还有 n 道必答题没答”，或没有漏答时“第 n 题超出字数上限”“第 n 题有不能发送的字符”。一行放不下时截断、悬停看全文（`FloatingWindow` 的状态行）。按钮与正文都不因此移动。

| 状态 | 正文 | 按钮 | 焦点 |
|---|---|---|---|
| 作答 | 题目 | 关闭、下一步 | 第一题；被拦下时到第一道有问题的题 |
| 发送一步 | 对照板、环境勾选块、去向、原文 | 上一步、提交 | 这一步的开头（对照板之前） |
| 提交中 | 同发送一步，勾选框停用 | 上一步（停用）、提交（加载态） | 不动 |
| 已提交 | 圆章（成功色、勾）、“已提交，谢谢”、问卷名 | 完成 | 完成 |
| 待发送 | 圆章（警告色、钟）、“已保存，稍后自动发送” | 完成 | 完成 |
| 已结束、已收满 | 圆章（淡色、减号）、“这份问卷已经结束”或“这份问卷已经收满” | 完成 | 完成 |
| 提交失败 | 圆章（危险色、感叹号）、“提交失败” | 关闭、重新作答 | 重新作答 |

## 交互

- **下一步**：必答题都答了、文字题都在上限以内且没有不能发送的字符时进发送一步；否则留在作答一步，漏答的题标出（题号与题干变成危险色，题干右端换成带图标的“必答”，组上 `aria-invalid`；见 `SurveyQuestion`），状态行换成原因，焦点到第一道有问题的题。之后每答上一道，它的标记随之撤掉；都改好后状态行回到“已答 n / 共”。题目不推动、不滚动跳转以外的位移。
- **上一步**：回作答一步，答案都在。
- **附上应用版本与环境**：在发送一步勾、不勾，展开的几项与原文同时变化（见 `SurveyPreview`）。每次打开窗口时重置为不勾。
- **提交**：把发送一步显示的那份原文原样交给 `submit`，等它 settle：提交中状态，“上一步”与关闭都不可用（Esc 不响应），“提交”显示加载态。`submit` 回什么结果就换成对应的结果状态；`submit` reject 时（宿主约定不 reject）按“提交失败”处理，并发 `submit-error` 交宿主记诊断。
- **重新作答**（提交失败）：回作答一步，答案都在。
- **关闭**：页脚的“关闭”、关闭按钮、Esc；点窗口外面不关。作答一步、发送一步与提交失败里写过文字题时（去掉首尾空白后不空，`dirty` 为真），窗口自带的确认先问“放弃没保存的修改？”（按钮“放弃”“继续编辑”）：“放弃”才关，“继续编辑”回到原处；确认由 nb-ui 给，这里不另写。提交中关不掉。没写文字、在其它结果状态时直接关。关掉即丢弃草稿：下一次打开从空白的作答一步开始。
- **完成**：关掉窗口。

## 数据

```ts
type SubmitOutcome = "submitted" | "pending" | "ended" | "full" | "failed";   // shared/contracts.ts

defineProps<{
    /** 要作答的问卷；为 null 时窗口没有内容（宿主只在有问卷时打开）。宿主在 `closed` 之前不要清掉它：关闭的过渡里还在画。 */
    survey: StoredSurvey | null;
    /** 此刻的环境（`../environment.ts`），勾上“附上应用版本与环境”时进原文。 */
    environment: Environment;
    /** 交出原文（`shared/compose.ts` 组出的那一份），回提交的结果；宿主把远程调用的失败折成 `failed`。 */
    submit: (rawBody: string) => Promise<SubmitOutcome>;
}>();

defineModel<boolean>("open", {required: true});   // 受控：开合；变成 true 时草稿重置

defineEmits<{
    /** 关闭的过渡走完、内容卸载之后（`FloatingWindow` 的 `closed`）。 */
    (event: "closed"): void;
    /** `submit` reject 了：窗口已按提交失败处理，宿主据此记诊断。 */
    (event: "submit-error", error: unknown): void;
}>();
```

没有 slots 与 expose；attrs 落在 `FloatingWindow` 的面板上。

- 面板带 `data-feedback-dialog="answer|preview|submitting|done|pending|ended|full|failed"`（`submitted` 写作 `done`）。
- 状态行就是 `FloatingWindow` 画的那一行（`data-dialog-status`，e2e 在 `[data-feedback-dialog]` 里按它找）：作答一步写“已答 n / 共”，漏答时原因经 `status` 属性画；别的步骤空着。“已答 n / 共”那一段设 `aria-live="off"`：状态行本身是 `FloatingWindow` 的礼貌播报区，只有原因会被念出。
- 提交的结果由 `SurveyResult` 播报（`role="status"`，失败为 `role="alert"`）；焦点落到“完成”“重新作答”时按钮只念自己的名字，结果那一句不重复。
- 各题、对照板、环境块与原文的属性见 `SurveyQuestion`、`SurveyPreview`；结果见 `SurveyResult`。

## 状态

- 换步（作答与发送一步互换、换成结果、重新作答）：正文淡出，新内容横移 12px 淡入（`--motion-base`、`--ease-layout`，`out-in`）；减弱动效时只淡变。
- 外框高度：从 680px 到结果的 280px（以及重新作答时回去）按 `--motion-dialog`、`--ease-layout` 过渡，不跳变。
- 状态行换原因、换回：`FloatingWindow` 的状态行原地换内容，不另加过渡。
- 打开、关闭：`FloatingWindow` 自己的入场与关闭过渡；放弃确认是 nb-ui 自带的。

## 不支持

- 存下没提交的草稿、跨窗口接着答（surveys.md 输出 7：关掉即丢）。
- 隐私政策的链接（见 `SurveyPreview` 的“不支持”）。

## 隐藏通道理由

- `state:local`：作答中的草稿、步骤、是否附上环境、提交的结果只属于这一次打开，关掉即丢，不是宿主要知道的数据；结果由 `submit` 的回应定下，提交本身经传入的 `submit` 走宿主。
- `state:inject`：文字经宿主注入的翻译端口取（`nbook.feedback` 的目录 `dialog.*`）。
- `env:portal`：nb-ui `FloatingWindow` 渲染到宿主提供的传送目标；规则同 `FloatingWindow`。
