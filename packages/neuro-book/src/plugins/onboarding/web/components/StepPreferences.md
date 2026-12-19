---
标签: [state:inject]
验证入口: OnboardingWizard
别名: ["引导第三步", "工作台与 AI 协作", "Step Preferences"]
---

# StepPreferences

[`OnboardingWizard`](OnboardingWizard.md) 的第三步：工作台模式（场景模式推荐、IDE 模式）与 AI 辅助程度（纯手搓、轻量协作、深度共创）。两项都只是新作品打开时的缺省，不锁任何功能，设置里随时可改。每个选项配一幅纸墨线稿，点选即写。

## 布局

标题与一行提示；下面两组。“工作台模式”两张并排的卡片，每张上面一幅线稿（场景模式：三个场景标签加一页稿纸；IDE 模式：目录、编辑区、检查器三栏），下面选项名加徽标（场景模式“推荐”用强调色，IDE 模式“多面板”中性），再一行说明。“AI 辅助程度”三张并排的卡片，线稿是同一页稿纸加不同的 AI 呈现（纯手搓一枚笔徽、轻量协作右下角一枚胶囊、深度共创一个展开的浮窗），名字与一句说明；组下面一行常驻两行高度的说明文字，随选项换，换的时候下面的内容不动。选中的卡片边框与底色用强调色。线稿全用文字色的不同透明度画，亮暗主题自动跟着换；窄屏 AI 三张叠成一列。

## 交互

每张卡片是 `role="radio"`，所在组是 `radiogroup`；点击发 `change`（`defaultMode`、`aiAssist`）。说明文字是 `aria-live="polite"`。根上的 `data-default-mode`、`data-ai-assist` 供 e2e 定位。

## 数据

```ts
type Props = {view: Omit<OnboardingView, "message">};
type Emits = {change: [OnboardingChange]};
```

## 隐藏通道理由

- `state:inject`：经 `useOnboardingText()` 取文字，同 `OnboardingWizard`。
