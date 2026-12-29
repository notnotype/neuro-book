---
标签: [state:local]
别名: ["写时间", "Write a time"]
---

# TimelineWhen

写一条时间说法（[`plot/timeline-worldlines-ui.md`](../../../../../../../../docs/specs/plot/timeline-worldlines-ui.md) 输出 12 到 16）：顶栏用无底槽 `ViewSwitch` 在“一句话”（打一句中文选读法）与“逐项填”（表单逐格填）之间切换。

- 读法不止一种时逐条列出，上下键换、Enter 写上。读不出来时说一声，可以只存原话。
- 切到表单时已经读出来的内容带过去。
- 写进去之前先写会落在哪、会多出或消掉几处问题；多出问题也能写。
- 没写进去时打过的字留着。Escape 收起。

## 数据

```ts
type TimelineWhenProps = {desk: TimelineDesk; beat: string; from: Statement | null; gone?: boolean};
```

`from` 是要改的那一条，null 是加一条。`gone` 是那一条已经被别处改掉：写一句提示，写上变成另加一条。事件 `close`：写好了或收起。

## 隐藏通道理由

- `state:local`：还没写进去的草稿；收起就丢掉。
