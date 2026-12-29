---
标签: [state:inject, state:local]
验证入口: OnboardingWizard
别名: ["引导第一步", "外观与语言", "Step Appearance"]
---

# StepAppearance

[`OnboardingWizard`](OnboardingWizard.md) 的第一步：主题、明暗与界面语言。点选即写（经宿主的切换命令），页面当场换样子；组件本身只画 `view` 并发 `change`，自己只记“更多主题”开着没有。

## 布局

居中一列，从上到下：

- **标题**。
- **主题卡片**：前四张（`FEATURED_THEME_COUNT`，次序由 `theme-thumbnails.ts` 定：米黄、缃黄、书房、macOS）直接画出来，一行四列，向导正文 796 宽时每张约 190；正文不超过 640 宽时两列。卡片是一块淡底，里面一张 4:3 的写作景预览与一行名字，圆角与预览同心；没有预览图的（插件给的主题）画一个调色板图标。名字单行，放不下时省略。
- **更多主题**：多于四个主题时才有的按钮，展开后其余的卡片接在下面，列与上面对齐，框的尺寸不变，放不下时在向导正文里滚动。选中的主题在里面时一直展开，按钮藏起来、位置留着；打开这一步时把选中的卡片滚进可见区。
- **控制行**：左边“明暗”、右边“界面语言”，各是文字加一组等高 `ChoiceGroup` 独立选块；正文不超过 640 宽时只留控件（名字仍给读屏）、居中，放不下时折成两行。

选中的卡片用强调色的淡底与 55% 强调色的细边，名字加粗、右边出一个强调色的勾（勾的位置一直留着）。

## 交互

主题卡片（含展开的）是一组 `role="radiogroup"`，卡片是 `role="radio"`、`aria-checked`；方向键在画出来的卡片之间移动并选中、首尾相接，Home、End 到头尾；Tab 只停在选中的那张（都没选中时停在第一张）。“更多主题”在这一组之后，带 `aria-expanded`、`aria-controls`，点了只开合，不改选中。改选主推的一张时，已展开的部分留着。

选中发 `change`（`theme`）；两组定值选块发 `change`（`appearance`、`locale`），键盘同 `ChoiceGroup`。

定位用：`data-theme-card`（主题 id）、`data-theme-preview`（`light`、`dark`）、`data-more-themes`、`data-first-run-scheme`、`data-first-run-locale`。

## 状态

- 换明暗：每张卡片的亮、暗两张预览叠着，暗色那张的透明度过渡，`--motion-base`、`--ease-layout`。
- 展开与收起：`Collapsible` 的高度与透明度，`--motion-move`、`--ease-layout`；箭头同时转半圈。
- 选中、悬停：底色、边框与勾的透明度，`--motion-fast`、`--ease-layout`；尺寸不变。
- 第一次画出来时已经展开的不播展开。

## 数据

```ts
type Props = {view: Omit<OnboardingView, "message">};
type Emits = {change: [OnboardingChange]};
```

## 隐藏通道理由

- `state:local`：“更多主题”的开合只影响这一步怎么画，宿主不需要知道。
- `state:inject`：经 `useOnboardingText()` 取文字，同 `OnboardingWizard`。
