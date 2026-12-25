---
标签: [state:local, env:portal]
别名: ["建分叉", "Fork window"]
---

# ForkWindow

建一条世界线，或改已有的一条（[`plot/timeline-worldlines-ui.md`](../../../../../../../../docs/specs/plot/timeline-worldlines-ui.md) 输出 35、36）。

- 四种：回溯、分支、梦境、如果。只有回溯要写触发的拍、倒回多久与谁记得。
- 倒回多久写好以后，下面写会落在哪一段日子；落在切口之前、之后时说出来。
- 谁记得选了人以后列出能带过去的几样，缺省照字段的声明。
- 建的时候列出父线上切口之后还没讲的拍，勾了的抄一份成子线的设想，缺省都不勾。
- 改的时候切口与父线只看不改，多出“怎么收场”。
- 没写齐时在那一格下面写；没写成时窗口留着、写原因。改了没存就关会先问。

## 数据

```ts
type ForkWindowProps = {desk: TimelineDesk};
```

开关与建还是改在 `desk.fork`。没有事件。

## 隐藏通道理由

- `state:local`：没存的草稿，关掉就丢。
- `env:portal`：窗口传送到 `body`（nb-ui `FloatingWindow`）。
