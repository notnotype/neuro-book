---
标签: [state:local, state:inject]
别名: ["统计设置", "清除统计数据", "Statistics settings"]
---

# StatsSettingsPage

设置窗口“通用”分组下的“统计”页（[`stats/local.md`](../../../../../../../docs/specs/stats/local.md) 输出 14）：`nbook.stats` 贡献的 column 页面，只在“用户”标签下可用。一组“查看”，里面一行“打开统计”（t09）；一组“数据”，里面一行“清除全部统计数据”。它是页面，不是宿主：打开经传入的 `open`（浏览器入口：关掉设置窗口、执行“打开统计”），清除经传入的 `clear`（接到 `nbook.stats/admin` 的 `clear`），这里只管确认与结果。

## 布局

单列，内容列由设置窗口封顶，页面标题与说明由设置窗口画。先是小组“查看”：一行标题“统计”，右边次要按钮“打开统计”（带图标）；没有 `open`（没有工作台的窗口）时这一组不画。再隔一段是带分隔线的小组标题“数据”（同“网络”页），下面一行 [`SettingsActionRow`](../../../../ui/settings/SettingsActionRow.md)：标题“清除全部统计数据”、说明“删除本机记下的全部统计，删除后找不回”，右边危险色的“清除…”按钮；行下是状态。

## 交互

- 点“清除…”弹确认框（nb-ui 的 `AlertDialog`，危险色调）：标题“清除全部统计数据？”，说明删掉的是什么、不影响作品、设置与 Agent 会话；按钮“清除”与“取消”。它防的是误点删掉找不回的历史统计。
- “取消”、Esc、点遮罩：什么都不做，焦点回到“清除…”。
- “清除”：确认框里点“清除”调 `clear`（`AlertDialog` 的 `run`），在框里等结果：进行中确认按钮显示进行中、框关不掉、再点不另发；成功关框、行下写“已清除”（成功色）；失败框不关，按失败码把原因与“请再试一次”（危险色）写在框里，可以再点或取消。结果回来之前离开页面，结果不再显示。确认框关上之后焦点回到“清除…”。
- 打开着的统计视图下次重读时为空（同一个窗口里由宿主在清除成功后让它重读）。

## 动效

- 确认框：`AlertDialog` 自己的入场与关闭（关闭立即卸载，焦点交接等 `closed`）。
- 行下状态的出现、换内容：`SettingsActionRow` 自己的展开（`--motion-move`、`--ease-layout`）与淡入淡出（`--motion-fast`）。

## 数据

```ts
type StatsClearResult = {readonly ok: true} | {readonly ok: false; readonly code: string};

defineProps<{
    open?: () => void;                       // 打开统计视图；没有工作台的窗口不给，不画“查看”一组
    clear: () => Promise<StatsClearResult>;  // 清除全部统计数据；失败码是远程调用或清除接口的码（`stats_unavailable`、`unknown-outcome` 等）
}>();
```

没有 emits、slots 与 expose；attrs 落在根元素上。根带 `data-stats-settings`；打开按钮 `data-stats-open`；清除按钮 `data-stats-clear`；动作行带 `data-stats-clear-status="idle|done"`，状态文字在行里的 `data-settings-action-status` 上。

## 状态

- 空闲：没有状态。
- 确认中：确认框开着。
- 进行中与失败：都在确认框里（确认按钮进行中；失败原因写在框里），页面行没有这两个状态。
- 已清除：行下“已清除”（成功色）。
- 状态之间怎么过渡见“动效”。

## 不支持

- 只清除一部分（某段时间、某个指标）。
- 本作品标签下编辑（统计只在用户层）。

## 隐藏通道理由

- `state:local`：确认框开没开、上一次清除是否成功，卸载即丢。
- `state:inject`：文字经宿主注入的翻译端口取。

清除经属性传入，读写走的是这条明面通道，所以页面没有 `io:*` 标签，能在 Lab 里用内存里的替身摆出来。
