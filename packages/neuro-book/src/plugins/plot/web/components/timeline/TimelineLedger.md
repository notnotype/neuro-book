---
标签: [state:local]
别名: ["对账", "Reconcile"]
---

# TimelineLedger

一处对不上时占住画布（[`plot/timeline-worldlines-ui.md`](../../../../../../../../docs/specs/plot/timeline-worldlines-ui.md) 输出 10、11、40）。四种问题各有各的样子：

| 问题 | 画什么 | 能做什么 |
|---|---|---|
| 几句话打架 | 两把尺：照这句话是多长，照别的话只能是多长，中间撕开差的那一段 | 每句写改成多少就解得开，一键改；另有改、只留原话、删掉 |
| 历法里没有那一天 | 那句话与原因 | 改这一句，或去改历法 |
| 先后与时间对不上 | 两拍各在什么时候 | 按时间挪先后，或改时间 |
| 回溯的时间对不上 | 那条线与原因 | 改这条线 |

点一句，两把尺换成量那一句。解开以后回到画布；正在改一句时别处写入，编辑框与字都留着，这一处被别处解开了也等关上编辑才回去。还有别的问题时顶上可以逐条走。Escape 回到画布。

## 数据

```ts
type TimelineLedgerProps = {desk: TimelineDesk};
```

看哪一处在 `desk.problem`，正在改的那一句在 `desk.ledgerDraft`。改法由世界服务试算（`timeRepairs`），尺由 `web/timeline/ledger.ts` 算。没有事件。

## 隐藏通道理由

- `state:local`：量着哪一句。
