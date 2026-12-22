---
标签: [state:local, state:inject]
别名: ["统计设置", "清除统计数据", "Statistics settings"]
---

# StatsSettingsPage

设置窗口“统计与隐私”页的第一张卡片“我写了多少”（[`stats/local.md`](../../../../../../../docs/specs/stats/local.md) 输出 14）：`nbook.stats` 贡献，所有作品共用一份。它是页面，不是宿主：数取宿主读到的日记录，打开经传入的 `open`（浏览器入口：关掉设置窗口、执行“打开统计”），清除经传入的 `clear`（接到 `nbook.stats/admin` 的 `clear`）。

## 布局

组标题右边是次要按钮“打开统计”；没有 `open`（没有工作台的窗口）时不画。卡片里并排三个数，中间一条细线：今天、这个月写了多少字，这个月模型花了多少（估算，美元）。卡片右下角一颗危险色的文字按钮“清除全部统计…”，它左边写“已清除”或“读不到统计数据”。

## 交互

- 点“清除全部统计…”弹确认框（nb-ui 的 `AlertDialog`，危险色调）：说明删掉的是什么、不影响作品、设置与 Agent 会话。它防的是误点删掉找不回的历史统计。
- “取消”、Esc、点遮罩：什么都不做，焦点回到“清除全部统计…”。
- “清除”：调 `clear`（`AlertDialog` 的 `run`），在框里等结果：进行中确认按钮显示进行中、框关不掉、再点不另发；成功关框、写“已清除”，宿主重读后三个数归零；失败框不关，按失败码把原因写在框里，可以再点或取消。结果回来之前离开页面，结果不再显示。

## 数据

```ts
type StatsClearResult = {readonly ok: true} | {readonly ok: false; readonly code: string};

defineProps<{
    open?: () => void;                       // 打开统计视图；没有工作台的窗口不给
    clear: () => Promise<StatsClearResult>;  // 清除全部统计数据；失败码是远程调用或清除接口的码（`stats_unavailable`、`unknown-outcome` 等）
    read: DashboardRead;                     // 宿主读到的日记录，与统计视图同一份
}>();
```

三个数由 `../dashboard.ts` 的 `settingsFigures` 算：这个月从一号算到今天；没打开过作品写“—”；一部分请求没有单价时费用后加“+”，全部没有单价写“—”。

没有 emits、slots 与 expose；attrs 落在根元素上。根带 `data-stats-settings`；三个数 `data-stats-figure="today|month|cost"`；打开按钮 `data-stats-open`；清除按钮 `data-stats-clear`；它那一行带 `data-stats-clear-status="idle|done"`，文字在 `data-stats-state` 上。

## 状态

- 读取中、读不到：三个数写“—”，读不到时另写一句。
- 确认中、清除进行中与失败：都在确认框里。
- 已清除：按钮旁“已清除”。

## 不支持

- 只清除一部分（某段时间、某个指标）。

## 隐藏通道理由

- `state:local`：确认框开没开、上一次清除是否成功，卸载即丢。
- `state:inject`：文字经宿主注入的翻译端口取。
