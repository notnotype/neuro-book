---
标签: [state:inject]
标题: bot 的人设与记忆一行
别名: ["人设与记忆", "Bot persona and memory"]
---

# BotMemoryGroup

“Bot”页详情卡里“人设与记忆”一行（[`bots/bots.md`](../../../../../../../docs/specs/bots/bots.md) 输出 18）：“改人设”与“在目录里看”只发事件，命令由页面执行（`memory-actions.ts`）。只在绑定作品的窗口里摆出来，摆不摆由页面定。

## 布局

一行 `SettingsActionRow`：标题在左，右边先是轻按钮“在目录里看”，再是“改人设”，没有说明与状态行。容器窄于 600px 时用它的窄排法（`stackNarrow`）：按钮换到标题下面、左缘对标题。

## 交互

- “改人设”发 `open-persona`。
- “在目录里看”发 `reveal-memory`。
- 按钮执行完不改这里的样子：成功时编辑器或资源管理器那边有变化，失败时由页面发工作台通知。

## 数据

没有 props：对着哪个 bot 由页面记着，这里不需要知道。

```ts
type Emits = {
    (event: "open-persona"): void;
    (event: "reveal-memory"): void;
};
```

没有 slots、expose；不声明的属性落到根元素。可观察的属性：根 `data-bot-memory-group`；“改人设” `data-bot-open-persona`；“在目录里看” `data-bot-reveal-memory`。两个按钮的 `aria-describedby` 指向行名。

## 状态

只有一种样子：两条命令都很快，执行中不另画进行中；没有自己的加载、空与失败。这一行在一个窗口里要么一直在、要么一直不在（窗口绑不绑作品在打开时就定了），所以不加动效。

## 不支持

- 不判断窗口绑没绑作品，不执行命令。
- 不列出人设与记忆的内容，不写记得几件事，不在这里编辑。

## 隐藏通道理由

- `state:inject`：经 `useBotsPageText()` 取行名与按钮文字。
