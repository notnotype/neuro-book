---
标签: [state:inject, io:http]
别名: ["改截止与上限", "Survey Limits Dialog"]
---

# SurveyLimitsDialog

结果页“改截止与上限”的对话框（w00053 t04 计划 3.4“改截止与上限”；`site.feedback` 接口表的 `PATCH surveys/:id`）：已发布的问卷改截止时刻与答卷上限。只发改过的那一项。

## 布局

nb-ui `ModalDialog`（中号，官方站的网页表单，居中挡页面），标题“改截止与上限”：

- 截止：日期加“时:分”（`ClosesAtInput`），下面一行“至多发布后 90 天”；不合规则时这一行换成规则（危险色），高度不变。
- 答卷上限：数字框，下面一行“不少于已收的 23 份”；不合规则时同样换成规则。
- 页脚：“取消”在前、“保存”在后；提交之后才知道的失败写在页脚左边的状态行（`ModalDialog` 的 `status`）。

## 交互

- 每次打开都从问卷现在的截止与上限起步。
- 截止要晚于现在、至多在发布后 90 天；上限是整数，在已收的份数（至少 1）到 100,000 之间。不合时“保存”不可用。“现在”在打开、
  改截止与点“保存”时各取一次：对话框开着过了截止时刻，点“保存”时按那一刻判出来，不发请求。
- “保存”只带改过的项；两项都没改时直接关上，不发请求。
- 点遮罩不关。截止或上限改过（与问卷现在的值不同）时，取消、Esc 先问“放弃没保存的修改？”（`ModalDialog` 的 `dirty`）；没改时直接关。
- 成功：关上并发 `done`，结果页重取问卷。
- 失败：写在状态行，对话框留着；`not_found`（问卷已经不在了）另发 `missing`，别的失败另发 `failed`（结果页遇到 `not_published` 时重取问卷）。

## 数据

```ts
defineProps<{
    open: boolean;
    /** 要改的问卷：截止、上限、已收份数、发布时刻。 */
    survey: Pick<SurveyDetail, "id" | "closesAt" | "maxResponses" | "responseCount" | "publishedAt">;
    api: FeedbackAdminApi;
}>();

defineEmits<{
    (event: "update:open", open: boolean): void;
    (event: "done"): void;
    (event: "missing"): void;
    (event: "failed", failure: Failure): void;
}>();

// slots、expose：没有。
```

对话框带 `data-survey-limits`。

## 状态

- 打开：两项是问卷现在的值。
- 改过、合规则：“保存”可用。
- 不合规则：那一项下面一行写规则，“保存”不可用。
- 保存中：按钮转圈，对话框不能关。
- 失败：状态行写原因。

## 不支持

- 不改别的项：题目与邀请条件发布后不能改（`site.feedback`）。
- 不提前关闭问卷：那是页头的“关闭问卷”。
