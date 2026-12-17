---
标签: ["state:local", "env:global"]
---

# WatchdogCapsule

顶栏 Watchdog 活体值守信号胶囊，展示后台采集/存储/调度链路健康态，点击展开状态面板查看各通道详情与 RPC 连接态。

## 布局

- 胶囊按钮横向排布：状态圆点 + 摘要文字 + 展开箭头；
- 下拉面板右对齐浮于顶栏下方，宽度 `min(340px, 90vw)`，列示最近心跳时间、下次巡检间隔（秒，来自快照，不倒计时）与各通道状态行；
- `390×844` 窄屏下摘要文字截断不挤压顶栏。

## 交互

- 点击胶囊切换面板展开/收起；点面板外或按 `Escape` 也收起。

## 数据

```ts
export interface Props {
    status: WatchdogStatus;
    connectionState: "online" | "offline";
}
```

- **emits / slots / expose / attrs**：无 emits，无 slots，无 expose，不透传额外 attrs。

## 状态

- `watching` 显示绿色活体圆点，`idle` 显示中性青色，`degraded` 或 `offline` 显示告警色。

## 隐藏通道理由

- `env:global`：面板展开期间在 `document` 上监听 `pointerdown`（点面板外收起）与 `keydown`（Escape 收起），收起或卸载时解除。

## 不支持

- Phase 1 不在胶囊内直接启停采集任务，仅展示实时值守状态。
