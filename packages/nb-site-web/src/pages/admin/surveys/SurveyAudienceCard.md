---
标签: [state:inject]
别名: ["邀请条件", "Survey Audience Card"]
---

# SurveyAudienceCard

出题页的“邀请条件”（w00053 t04 决定 11 第 3 轮定稿 `SiteSurveyEditorDraft`；条件的含义见 docs/specs/feedback/protocol.md 的 `audience` 表）：哪些应用会收到邀请。收起时一行摘要，展开后两列的表单。

## 布局

一张面板色的卡片：

- 头是一整行按钮：转动的小箭头、“邀请条件”、右端的摘要（例如“0.16.0 起，Windows、macOS，安装满 7 天”；什么都没限时写“不限”）。
- 展开后两列：应用版本（两个小输入框，中间“到”）、安装满几天、系统（三个勾选框）、界面语言、发行渠道（下拉，第一项“不限”）。
- 最下面横跨两列预留一行，写邀请条件的第一处问题（危险色）。

展开与收起：高度从 0 长到内容高（`grid-template-rows` 过渡），箭头转 90 度。

## 交互

- 点头切换展开（`update:open`）；有问题时由出题页展开，免得原因藏在收起的卡片里。
- 版本两端空着表示不限；安装天数空着表示不限；系统一个都不勾表示不限；下拉选“不限”表示不限。不限的条件在草稿里没有这个键（`model.ts` 的 `withAudience`）。
- 读出的草稿里界面语言或发行渠道有几个取值时，下拉里多一项写着这几个取值，选中它；改成别的就只剩一个。
- 出问题的控件标红：版本两端、安装天数。

## 数据

```ts
defineProps<{
    audience: Audience;
    open: boolean;
    /** 邀请条件的全部问题（路径以 `audience` 开头），用来标红控件。 */
    issues: readonly Issue[];
    /** 底下那一行要写的：路径与文字；没有时空着。 */
    error?: {readonly path: string; readonly text: string};
}>();

defineEmits<{
    (event: "update:audience", audience: Audience): void;
    (event: "update:open", open: boolean): void;
}>();

// slots、expose：没有。attrs：透传到根元素 `section`。
```

出错的那一行带 `data-survey-error="<问题的路径>"`（只在有问题时）。

## 状态

- 收起：只有头一行。
- 展开：两列表单。
- 有问题：底下一行写原因，对应控件标红。

## 不支持

- 界面语言与发行渠道不支持在这里多选：第一版一次只限一个取值（读出的多个取值照样保留、照样显示）。
- 不判条件合不合规则：问题由出题页判好传进来。
