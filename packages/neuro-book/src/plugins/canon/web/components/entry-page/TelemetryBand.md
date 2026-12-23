---
标签: [state:inject]
别名: ["仪带", "Telemetry Band"]
---

# TelemetryBand

页头下沿的仪带（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 6、65）：至多四格，把模块里最要紧的几项摆在一行。格子由 `telemetry.ts` 的 `telemetryCells` 从这个位置上的模块数据里挑好，本组件只画。它不替代“数值”分页：全部字段还在那里。

## 布局与交互

- 一格三行：标签、值、第三行。`gauge` 是大数字加上限，第三行一根刻度条；`pips` 是大数字加上限，第三行一排次数点（至多十个，更多的由 `telemetry.ts` 换成 `gauge`）；`number` 是大数字加单位；`text` 是一句话，至多两行，全文在悬停提示里。数字等宽。
- 有字段的格（`path`）是按钮，点了发 `pick(path)`：宿主在右侧抽屉里打开它。算出来的格（在场人物）不是按钮。`open` 是抽屉里开着的字段，那一格描出来。
- 双章对比时给 `changes`：标签右端写差额，旧值划掉写在新值前面；刻度条下面叠一根基准的幽灵条；次数点里用掉的是镂空的朱红圈，新得的是苔绿。
- 格与格之间一条竖发丝线，上下留边。容器窄于 520 像素时排成两列，行间一条直的横发丝线；单数格时最后一格占满一行。

## 数据

```ts
interface TelemetryBandProps {
    /** 几格；空时宿主不画本组件。 */
    cells: readonly TelemetryCell[];
    /** 各格与基准的差别，按格的 `key`；默认空。 */
    changes?: Readonly<Record<string, TelemetryChange>>;
    open?: string | null;
}
type TelemetryBandEmits = {(event: "pick", path: string): void};
```

每格 `data-telemetry-cell`（字段的完整路径，没有时是 `key`）、`data-telemetry-kind`；对比时变了的带 `data-changed`；次数点 `data-pip` 是 `filled`、`gained`、`lost`、`empty`。

## 状态

换位置时刻度条的宽度过渡（`--motion-base`），减弱动效时直接到位；数字直接换。读屏名是“标签，值，基准是多少”，条与点不念。

## 隐藏通道理由

`state:inject`：经 `useCanonText()` 取宿主注入的翻译端口。
