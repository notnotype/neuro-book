---
标签: ["state:local"]
---

# WatchdogCapsule

顶栏 Watchdog 活体值守信号胶囊，展示后台采集/存储/调度链路健康态，点击展开状态下拉面板查看各通道详情与 RPC 连接态。

## 布局

- 胶囊按钮横向排布：脉冲指示点 + 摘要文字 + 展开箭头；
- 下拉面板右对齐浮于顶栏下方，宽度 `min(340px, 90vw)`，列示心跳时间、下次巡检倒计时与各通道状态行；
- `390×844` 窄屏下摘要文字截断不挤压顶栏。

## 交互

- 点击胶囊切换下拉面板展开/收起；点击面板内关闭按钮或再次点击胶囊收起。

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

## 不支持

- Phase 1 不在胶囊内直接启停采集任务，仅展示实时值守状态。
