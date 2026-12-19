---
标签: [state:inject]
验证入口: OnboardingWizard
别名: ["引导第五步", "准备好了", "Step Finish"]
---

# StepFinish

[`OnboardingWizard`](OnboardingWizard.md) 的最后一步：前面几步选择的概况；桌面壳里再加桌面几行与两处目录；遥测给了“发送哪些数据”时放在最后。浏览器里只有概况与一句话，没有桌面几行也没有目录。

## 布局

垂直居中的一列：标题“准备好了”、一句说明；一块圆角面上的三行概况（账号：已登录某某或未登录；AI 帮手：已设好默认写作帮手或稍后在设置里配；工作台：场景模式或 IDE 模式），每行图标、名字、值；桌面里再有一块开关行（`shownOptions` 决定哪几行，每行图标、名字、一句说明、`Switch`）与两行位置（图标、名字、等宽可选中复制的路径、“打开”按钮，作品目录还不存在时路径下一行中性提示）；`hasTelemetry` 时最后一块是 `telemetry` 插槽。内容多了由外框的内容区滚动。

## 交互

开关发 `change`（`desktopShortcut`、`terminalCommand`、`openAtLogin`、`tray`）；“打开”发 `open-place`。终端那一行的写入在按“开始写作”时才发生，由宿主处理。

## 数据

```ts
type Props = {view: Omit<OnboardingView, "message">};
type Emits = {change: [OnboardingChange]; "open-place": ["state-root" | "library"]};
type Slots = {telemetry?(): unknown};
```

## 隐藏通道理由

- `state:inject`：经 `useOnboardingText()` 取文字，同 `OnboardingWizard`。
