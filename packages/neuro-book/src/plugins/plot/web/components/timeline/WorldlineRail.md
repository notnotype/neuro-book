---
标签: [state:local]
别名: ["世界线轨", "Worldline rail"]
---

# WorldlineRail

时间轴底下的世界线（[`plot/timeline-worldlines-ui.md`](../../../../../../../../docs/specs/plot/timeline-worldlines-ui.md) 输出 32 到 34）。只有主线时页面不画它。

- 主线一行，子线从切口往下引、各占一行；回溯从触发处绕回来，走到头的线画一个终点。拍太密时只留切口、触发处与选中的那拍。
- 点名字换线，点圆点选中那一拍。种类用图标分，不只靠颜色。
- 头上写在看的那条线：是哪一种、从哪一拍分、倒回多久、带着什么、怎么收场、讲在哪几章。还没有章的给“新建一章”。
- 右端按外壳的 `--workbench-corner-reserve` 让开收着的写作搭子。
- 能收起，收起时只剩头上那一行。

## 数据

```ts
type WorldlineRailProps = {desk: TimelineDesk; narrow: boolean};
```

收没收起在 `desk.state.railOpen`，位置由 `web/timeline/rail-layout.ts` 算。没有事件。

## 隐藏通道理由

- `state:local`：量到的宽度。
