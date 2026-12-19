---
标签: [state:inject]
验证入口: OnboardingWizard
别名: ["引导第二步", "登录一步", "Step Account"]
---

# StepAccount

[`OnboardingWizard`](OnboardingWizard.md) 的第二步：可选的登录。面板是账号插件经 `onboarding.account-step` 贡献、放进默认插槽的 `AccountPanel`（`step` 变体）；这一步只画标题与面板的位置。

## 布局

垂直居中的一列：标题“登录 NeuroBook”，下面是面板位（宽 420px 封顶，至少 140px 高，免得登录前后切换时位置跳）。窗口里没有账号插件（`available` 为假）时面板位里是一句“这个版本没有开放账号登录，可以直接跳过。”；有账号插件但面板还在加载时位置先空着。

## 交互

没有自己的交互：登录、取消、退出都在面板里，状态由账号插件持有。离开这一步时没登录算“先不登录”，由宿主记下，不在这里处理。

## 数据

```ts
type Props = {hasPanel: boolean; available: boolean};
type Slots = {default?(): unknown};   // 账号面板
```

## 隐藏通道理由

- `state:inject`：经 `useOnboardingText()` 取文字，同 `OnboardingWizard`。
