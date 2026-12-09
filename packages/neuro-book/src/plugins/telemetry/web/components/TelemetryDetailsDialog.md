---
标签: [state:inject, env:portal]
别名: ["会发送什么", "完整说明", "Telemetry details"]
---

# TelemetryDetailsDialog

遥测的完整说明“会发送什么”（[`telemetry.client`](../../../../../../../docs/specs/telemetry/client.md) 输出 3、13）：首次启动向导那一步的“会发送什么”（[`TelemetryWizardStep`](TelemetryWizardStep.md)）与设置页“隐私”页底的“查看完整说明”（[`TelemetrySettingsPage`](TelemetrySettingsPage.md)）打开的是这同一个对话框，文字只在这里一处，两处不会说得不一样。

## 布局

nb-ui `ModalDialog`（`md`，宽 560）：标题“会发送什么”；正文五段，依次是基础统计、在线心跳、使用统计各发什么，都不带什么、从不发送什么，服务器在哪、单份保存多久；页脚一个主按钮“知道了”。窄屏由 `ModalDialog` 自己收窄，正文换行，不横向滚动。

## 交互

- Esc、“知道了”、点遮罩关上它，焦点回到打开它的那个按钮（`ModalDialog` 自己的焦点归还）。
- 开着时焦点困在对话框里；嵌在向导里时 Esc 只关它，向导不收到。

## 数据

```ts
defineModel<boolean>("open", {required: true});   // 受控：开合
```

没有别的 props、emits 与 expose；没有 slots。attrs 落在 `ModalDialog` 上，面板带 `data-telemetry-details-dialog`。

## 状态

- 开、关：`ModalDialog` 自己的入场与关闭过渡。
- 没有加载、空与出错：文字是目录里的固定文案。

## 不支持

- 不带隐私政策的链接（地址待定）。
- 不按设置显示哪一档开着：说明讲的是会发什么，此刻开着哪些看设置页的开关。

## 隐藏通道理由

- `state:inject`：文字经宿主注入的翻译端口取，键在 `nbook.telemetry` 的目录里（`notice.full.*`）。
- `env:portal`：nb-ui `ModalDialog` 渲染到宿主提供的传送目标；目标的规则同 `ModalDialog`。
