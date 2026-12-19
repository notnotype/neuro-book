---
标签: [state:local, state:inject, env:portal]
别名: ["发送哪些数据", "向导的遥测一步", "Telemetry wizard step"]
---

# TelemetryWizardStep

首次引导最后一步里“发送哪些数据”那一块的内容（[`telemetry.client`](../../../../../../../docs/specs/telemetry/client.md) 输出 3，[`onboarding.first-run`](../../../../../../../docs/specs/onboarding/first-run.md) 输出 8）。引导 [`OnboardingWizard`](../../../onboarding/web/components/OnboardingWizard.md) 经具名插槽 `telemetry` 放它，只管前后、Esc 与写入的时机；这里画标题、说明、两行开关与“会发送什么”。它是受控零件：两个开关的值经 props 进来，拨了发事件，宿主（`web/wizard-step.ts`）记在途值、按“开始写作”时写。

## 布局

版式同向导的其它几步，居中排：

- 标题“发送哪些数据”（展示字体 24px）。
- 一段说明：开启即表示同意发送统计数据、用于改善产品体验；不含作品内容、账号与设备标识。
- 一块圆角面上的两行，每行图标、名字、一句说明、`Switch`：基础统计（`i-lucide-chart-no-axes-column`）、使用统计（`i-lucide-bug`）。说明是向导自己的短句（设置页的说明更详细）。
- 下面一个次要按钮“会发送什么”。

## 交互

- 拨开关发 `update:basic`、`update:usage`；点行里任意处等于点开关（行是 `<label>`）。
- 基础统计关着时（`basic` 为 false），使用统计那一行停用：开关停用、名字淡下去，说明换成原因“基础统计关着时不发送”（同一行、不加行，键盘与触屏都看得到）。宿主这时给的 `usage` 是 false。
- 两个开关的 `aria-describedby` 指向各自那一行的说明；使用统计停用时那段说明就是原因，读屏念得到为什么停用。
- “会发送什么”打开二级对话框 [`TelemetryDetailsDialog`](TelemetryDetailsDialog.md)（与设置页“查看完整说明”同一份）。Esc、“知道了”关上它，焦点回到“会发送什么”；它开着时 Esc 只关它，向导不收到。

## 动效

- 开关：nb-ui `Switch` 自己的过渡。
- 使用统计一行停用、恢复：名字的透明度过渡（`--motion-fast`）；说明换成原因时淡出淡入（`--motion-fast`，`out-in`）。
- 二级对话框：`ModalDialog` 自己的入场与关闭。

## 数据

```ts
defineProps<{
    basic: boolean;
    /** 显示的值：基础统计关着时宿主给 false。 */
    usage: boolean;
}>();

defineEmits<{
    (event: "update:basic", value: boolean): void;
    (event: "update:usage", value: boolean): void;
}>();
```

没有 slots 与 expose；attrs 落在根元素上。根带 `data-telemetry-wizard-step`；两行带 `data-telemetry-option="basic|usage"`，开关是行里的 `[role=switch]`；“会发送什么”按钮 `data-telemetry-details`，对话框面板 `data-telemetry-details-dialog`。

## 状态

- 两个开关各开、关；基础统计关时使用统计停用（见“交互”）。
- 二级对话框开、关。
- 没有加载中与出错：写入在宿主，失败的说法在向导的状态行。

## 不支持

- 不支持在这里关在线心跳：它跟着基础统计，单独关到设置页“隐私”里（第 1 轮评审板的决定）。
- 不支持自己写设置：拨开关只发事件。

## 隐藏通道理由

- `state:local`：二级对话框开没开，卸载即丢。
- `state:inject`：文字经宿主注入的翻译端口取，键在 `nbook.telemetry` 的目录里。
- `env:portal`：二级对话框 `TelemetryDetailsDialog` 是 nb-ui `ModalDialog`，渲染到宿主提供的传送目标。
