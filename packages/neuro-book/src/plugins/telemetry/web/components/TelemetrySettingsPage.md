---
标签: [state:inject]
别名: ["隐私", "遥测设置", "Privacy settings"]
---

# TelemetrySettingsPage

设置窗口“通用”分组下的“隐私”页（[`telemetry.client`](../../../../../../../docs/specs/telemetry/client.md) 输出 5、13、15）：`nbook.telemetry` 贡献的 column 页面，只在“用户”标签下可用。一组“数据发送”：基础统计、在线心跳、使用统计三个开关，和一行“最近一次发送”。它是页面，不是宿主：开关经传入的配置服务读写用户层；“最近一次发送”取宿主读到的状态（`web/privacy-page.ts` 在页面挂上、窗口拿到焦点、收到 `changed` 时重读）。

“下一份将要发送的内容”那一组、完整说明与隐私政策的链接在 w00053 t07 第 6 片加。

## 布局

单列，内容列由设置窗口封顶，页面标题与说明由设置窗口画。一个带分隔线的小组标题“数据发送”（同“网络”页），下面三行 [`SettingsRow`](../../../../ui/settings/SettingsRow.md)，每行右边一个 `Switch`；最后一行 [`SettingsActionRow`](../../../../ui/settings/SettingsActionRow.md)“最近一次发送”，右边是只读的值：日期（等宽数字），或“还没有发送过”“已关闭”“此构建不上报”“已关闭（环境变量 NBOOK_TELEMETRY=off）”，不是日期时淡色。还没读到时写“读不到”。

## 交互

- 拨开关：写用户层；写失败交给设置窗口的 `reportWriteFailure`（窗口通知），开关回到配置服务的值。
- 基础统计关着时，在线心跳与使用统计的开关停用，标题后有原因“基础统计关着时不发送”（行的状态原因）；存下的值不动，打开基础统计后回到原来的样子。
- 行的恢复默认、已修改圆点同其它设置页（`SettingsRow` 自己的）。

## 动效

- 开关：nb-ui `Switch` 自己的过渡。
- “最近一次发送”的值换了：淡出淡入（`--motion-fast`，`out-in`）。

## 数据

```ts
type LastSent =
    | {state: "date"; day: string}  // 最近一次成功回应里的服务端日
    | {state: "never" | "off" | "not-release" | "env-off"};

defineProps<{
    settings: SettingsService;
    writable: boolean;
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];
    /** 宿主读到的最近一次发送；还没读到或读不到为 null。 */
    lastSent: LastSent | null;
}>();
```

没有 emits、slots 与 expose；attrs 落在根元素上。根带 `data-telemetry-settings`；三个开关带 `data-telemetry-setting="basic|heartbeat|usage"`（在 `[role=switch]` 上）；“最近一次发送”的值带 `data-telemetry-last-sent="date|never|off|not-release|env-off"`，没读到时没有这个属性。

## 状态

- 开关：开、关、停用（基础统计关着、设置窗口不可写、配置服务挡住这一层）。
- 最近一次发送：没读到、日期、四种不发的原因。

## 不支持

- 本作品标签下编辑（三项都只在用户层）。

## 隐藏通道理由

- `state:inject`：文字经宿主注入的翻译端口取（遥测自己的目录与设置行的目录）。

开关读写走传入的配置服务，状态经属性传入，所以页面没有 `io:*` 标签，能在 Lab 里用内存里的替身摆出来。
