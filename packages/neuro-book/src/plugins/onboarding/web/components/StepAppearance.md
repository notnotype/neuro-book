---
标签: [state:inject]
验证入口: OnboardingWizard
别名: ["引导第一步", "外观与语言", "Step Appearance"]
---

# StepAppearance

[`OnboardingWizard`](OnboardingWizard.md) 的第一步：主题、明暗与界面语言。点选即写（经宿主的切换命令），页面当场换样子；组件本身只画 `view` 并发 `change`。

## 布局

居中一列：标题；主题卡片一排（每张一张书架缩略图加名字；没有缩略图的只写名字），下面一行左边三张明暗卡片与它同一套列、同样的间隔：每列至少 96px、间隔 12px，向导正文宽时七列，390 宽时三列（亮色、暗色、跟随系统，跟随系统的一半亮一半暗，缩略图取所选主题的），右边语言的分段控件，底边对齐卡片的名字，放不下时落到下一行。缩略图按当前明暗取亮色或暗色那张。选中的卡片缩略图外圈用强调色。

## 交互

主题与明暗卡片各是一组 `role="radiogroup"`，卡片是 `role="radio"`、`aria-checked`；方向键在组内移动并选中，Home、End 到头尾；Tab 只停在选中的那张（都没选中时停在第一张）。选中发 `change`（`theme`、`appearance`）；语言分段控件发 `change`（`locale`）。

## 数据

```ts
type Props = {view: Omit<OnboardingView, "message">};
type Emits = {change: [OnboardingChange]};
```

## 隐藏通道理由

- `state:inject`：经 `useOnboardingText()` 取文字，同 `OnboardingWizard`。
