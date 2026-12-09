---
标签: [state:inject, env:clipboard, env:portal]
别名: ["隐私", "遥测设置", "Privacy settings"]
---

# TelemetrySettingsPage

设置窗口“通用”分组下的“隐私”页（[`telemetry.client`](../../../../../../../docs/specs/telemetry/client.md) 输出 5、13、15、16）：`nbook.telemetry` 贡献的 column 页面，只在“用户”标签下可用。两组：“数据发送”是基础统计、在线心跳、使用统计三个开关和一行“最近一次发送”；“发送内容”是一行“下一份将要发送的内容”，展开看下一份上报的原文。页底一个“查看完整说明”。它是页面，不是宿主：开关经传入的配置服务读写用户层；“最近一次发送”与下一份的内容取宿主读到的状态（`web/privacy-page.ts` 在页面挂上、窗口拿到焦点、收到 `changed` 时重读状态，展开着时连下一份一起重读）。

## 布局

单列，内容列由设置窗口封顶，页面标题与说明由设置窗口画。

- “数据发送”：带分隔线的小组标题（同“网络”页），下面三行 [`SettingsRow`](../../../../ui/settings/SettingsRow.md)，每行右边一个 `Switch`；在线心跳、使用统计两行从属于基础统计，缩进一格。最后一行 [`SettingsActionRow`](../../../../ui/settings/SettingsActionRow.md)“最近一次发送”，右边是只读的值：日期（等宽数字），或“还没有发送过”“已关闭”“此构建不上报”“已关闭（环境变量）”，不是日期时淡色。还没读到时这一格空着（行高由控件区的最小高撑着，不变），读不到时写“读不到”。
- “发送内容”：同样的小组标题，一行 `SettingsActionRow`“下一份将要发送的内容”，右边一个次要按钮“查看”（展开后是“收起”），总在。展开区在这一行下面：有原文时是 nb-ui `CodeBlock`（等宽、排成缩进的多行、可选中，标题是写入口的路径；字段与值和原文一一对应），右上角一个只有图标的 `CopyButton`；没有原文时是一行淡色的状态文字。
- 页底：一个 ghost 小按钮“查看完整说明”，左缘与行文字对齐。

## 交互

- 拨开关：写用户层；写失败交给设置窗口的 `reportWriteFailure`（窗口通知），开关回到配置服务的值。
- 基础统计关着时，在线心跳与使用统计的开关停用，说明原地换成原因“基础统计关着时不发送”；存下的值不动，打开基础统计后开关与说明都回到原来的样子。说明与原因叠在同一格里，格子的高按两段里高的那段，换的时候行高不变、下面的行不动。
- “查看”：展开下一份的内容，再点收起；按钮带 `aria-expanded` 与 `aria-controls`（指向展开区）。展开是受控的 `previewOpen`，宿主据此决定重读时连不连下一份。
- 复制：`CopyButton` 把原文原样（单行、与请求体逐字节相同，不是显示的排版）写进剪贴板，图标短暂换成对勾（`CopyButton` 自己的）。
- “查看完整说明”：打开 [`TelemetryDetailsDialog`](TelemetryDetailsDialog.md)（与首次启动向导里“会发送什么”是同一个）；Esc、“知道了”关上它，焦点回到这个按钮。
- 行的恢复默认、已修改圆点同其它设置页（`SettingsRow` 自己的）。

## 动效

- 开关：nb-ui `Switch` 自己的过渡。
- 说明换成原因、换回：两段交叉淡入淡出（`--motion-fast`）。
- “最近一次发送”的值换了（含从空着到有值）：淡出淡入（`--motion-fast`，`out-in`）。
- 展开、收起：nb-ui `Collapsible` 的高度与透明度过渡；展开着时内容换了（原文变了、状态文字换成原文、换了一种状态）：淡出淡入（`--motion-fast`，`out-in`），展开区的高度从旧的高过渡到新的高（`--motion-move`、`--ease-layout`），下面的页底滑过去、不跳。减弱动效时高度直接换。
- 完整说明：`ModalDialog` 自己的入场与关闭过渡。

## 数据

```ts
type LastSent =
    | {state: "date"; day: string}  // 最近一次成功回应里的服务端日
    | {state: "never" | "off" | "not-release" | "env-off"};

type TelemetryPreview =
    | {state: "pending"; body: string}  // 下一份的原文，与随后发出的请求体逐字节相同
    | {state: "env-off" | "not-release" | "off" | "sent" | "next-run"};

defineProps<{
    settings: SettingsService;
    writable: boolean;
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];
    /** 宿主读到的最近一次发送；还没读到为 null，读不到为 `{state: "unreadable"}`。 */
    lastSent: LastSent | {state: "unreadable"} | null;
    /** 宿主读到的下一份将要发送的内容；还没读到为 null，读不到为 `{state: "unreadable"}`。 */
    preview: TelemetryPreview | {state: "unreadable"} | null;
}>();

defineModel<boolean>("previewOpen", {required: true});   // 受控：“下一份将要发送的内容”展开着
```

没有别的 emits，没有 slots 与 expose；attrs 落在根元素上。

- 根带 `data-telemetry-settings`。
- 三个开关带 `data-telemetry-setting="basic|heartbeat|usage"`（在 `[role=switch]` 上）；说明换成原因时，原因那段带 `data-telemetry-reason`。
- “最近一次发送”的值带 `data-telemetry-last-sent="date|never|off|not-release|env-off|unreadable"`，还没读到时没有这个属性。
- “查看”按钮带 `data-telemetry-preview`；展开区带 `data-telemetry-next="pending|env-off|not-release|off|sent|next-run|unreadable"`，还没读到时没有这个属性；原文的代码块带 `data-telemetry-preview-body`，复制按钮带 `data-telemetry-preview-copy`。
- “查看完整说明”按钮带 `data-telemetry-details`。

## 状态

- 开关：开、关、停用（基础统计关着、设置窗口不可写、配置服务挡住这一层）。
- 最近一次发送：还没读到（空着）、日期、四种不发的原因、读不到。
- 下一份：收着；展开着时有原文，或“今天已发送”“下次启动后才有”“已关闭，不会发送”“此构建不上报”“已关闭（环境变量）”“读不到”。后两种不发的说法与“最近一次发送”那一行共用一份文字。还没读到时展开区是空的。

## 不支持

- 本作品标签下编辑（三项都只在用户层）。
- 隐私政策的链接（地址待定）。

## 隐藏通道理由

- `state:inject`：文字经宿主注入的翻译端口取（遥测自己的目录与设置行的目录）。
- `env:clipboard`：原文的复制按钮（nb-ui `CopyButton`）写系统剪贴板。
- `env:portal`：“查看完整说明”的对话框（`TelemetryDetailsDialog`，nb-ui `ModalDialog`）渲染到宿主提供的传送目标。

开关读写走传入的配置服务，状态经属性传入，所以页面没有 `io:*` 标签，能在 Lab 里用内存里的替身摆出来。
