---
标签: [state:inject, env:portal]
别名: ["新手引导", "首次引导", "Onboarding Wizard"]
---

# OnboardingWizard

应用第一次打开时的五步引导（[`onboarding.first-run`](../../../../../../../docs/specs/onboarding/first-run.md)）：外观与语言、登录、工作台与 AI 协作偏好、连接 AI、准备好了。桌面版与浏览器版是同一个组件；桌面独有的几行与遥测的“发送哪些数据”经 props 与具名插槽进来。它是受控零件：当前步、各项的值、错误文字都经 `view` 与 `error` 进来，用户的每个动作经事件交给宿主（`web/onboarding.ts`），宿主写配置、写记录、调模型服务；组件不读配置、不发请求。每一步的内容在并列的 `Step*.vue`，外框只管页头、进度、页脚与状态行。

## 布局

nb-ui `ModalDialog`，不显示标题区与页脚，`flush` 让正文贴满面板，尺寸固定为 `min(860px, 92cqw)` 宽、`min(616px, 86cqh)` 高（容器单位，应用里就是视口；与 `ModalDialog` 的预设同一种算法）、不设最大高度：外框在五步与每一步的子状态（三张卡片、六格填写区、纯手搓的收起态、出错）之间宽高零变化。自己在正文里排三块：

- **页头**：品牌小标、“欢迎使用 NeuroBook”、右侧“第几步 / 共几步”，下面每步一段等宽的细条（走过与当前的一段用强调色）；另有一段视觉隐藏、礼貌播报的“第 N 步，共 M 步：步名”。
- **内容**：占剩下的高度，内容多了在这一块里滚动，外框不变；每一步的根撑满这一块，所以想垂直居中的步骤可以居中。
- **页脚**：左边一格常驻的状态行（错误原因，危险色，两行高度，空着也占位）；右边两颗按钮：左 ghost（第一步“跳过引导”，其余“上一步”），右是前进按钮。前进按钮的文字与外观随步变：第一、三步“下一步”（主按钮）；登录一步没登录时“跳过此步”（次按钮）、登录了是“下一步”；连接 AI 一步没连好时“先跳过，以后在设置里配”（次按钮）、连好了“已连好，继续”（主按钮）；最后一步“开始写作”。

框宽不超过 480px 时（`.onboarding` 是尺寸容器，各步按它判断，不按视口）两侧留白收到 `--space-4`，页脚按钮平分整行，各步的多列排布折成一列或两列，不横向溢出。

## 交互

- 打开时焦点在前进按钮（`[data-first-run-primary]`）。前进发 `next`（最后一步发 `finish`），左按钮在第一步发 `skip`、其余发 `back`。
- Esc 发 `postpone`（先收起，不算跳过；`request-close("escape")`，组件不自己关）；点遮罩不关，没有关闭按钮。连接 AI 一步里开着的二级对话框在最上层时，Esc 先关它。
- 宿主写入中（`busy`，收尾写桌面与遥测时）前进按钮是加载态、左按钮停用；结束时焦点若因按钮停用落到了 body，放回前进按钮。
- 换步：内容用 nb-ui 的 `.nb-ui-switch`（`out-in`，淡入加 6px 横移，方向固定）；系统要求减少动态效果时没有位移。
- 根上带 `data-first-run-wizard`、`data-step`（从 1 起）、`data-step-key`（`appearance`、`account`、`preferences`、`ai`、`finish`），e2e 与冒烟脚本按它们定位。

## 数据

```ts
type Props = {
    view: Omit<OnboardingView, "message">;   // 宿主交出的视图（web/onboarding.ts）
    error: string | null;                    // 状态行文字；宿主按当前语言取好
    accountSlot: boolean;                    // 账号插件交来了登录面板
};
type Emits = {
    change: [OnboardingChange];
    "open-place": ["state-root" | "library"];
    next: []; back: []; skip: []; postpone: []; finish: [];
    "reveal-ai": []; "ai-enter": []; "ai-choose": [ProviderId]; "ai-leave": [];
    "ai-set": ["secret" | "name" | "address", string]; "ai-connect": []; "ai-bind-main": [];
};
type Slots = {
    account?(): unknown;     // 登录一步的账号面板（账号插件贡献）
    telemetry?(): unknown;   // 最后一步里的“发送哪些数据”（遥测贡献）
};
```

## 状态

`view.open` 为假时不画。没有加载态或失败态：账号面板、遥测内容没有时对应位置只是没有内容，宿主不做占位。

## 隐藏通道理由

- `state:inject`：经 `useOnboardingText()` 取宿主注入的翻译端口，文字在 `nbook.onboarding` 的目录里；没有宿主注入时只显示键名，测试与 Lab 场景要注入登记了本插件目录的端口。
- `env:portal`：`ModalDialog` 把面板传送到 `body`（或宿主声明的传送目标）。
