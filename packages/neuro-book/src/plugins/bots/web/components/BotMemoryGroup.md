---
标签: [state:inject]
标题: bot 的人设与记忆一组
别名: ["人设与记忆", "Bot persona and memory"]
---

# BotMemoryGroup

“Bot”页的“人设与记忆”一组（[`bots/bots.md`](../../../../../../../docs/specs/bots/bots.md) 输出 18）：两行，标题在左、按钮在右。“人设”一行的“打开”、“记忆”一行的“在资源管理器中显示”只发事件，命令由页面执行（`memory-actions.ts`）。只在绑定作品的窗口里摆出来，摆不摆由页面定。

## 布局

组标题“人设与记忆”下一条分隔线，下面两行 `SettingsActionRow`，只有行名与按钮，没有说明与状态行。组标题、分隔线与行距同 `BotMainGroup`，两组上下排在一起时看起来是同一种组。页面窄于 600px 时两行用 `SettingsActionRow` 的窄排法（`stackNarrow`）：按钮换到行名下面、左缘对行名，按钮保持自己的宽。

## 交互

- “打开”发 `open-persona`。
- “在资源管理器中显示”发 `reveal-memory`。
- 按钮执行完不改这里的样子：成功时编辑器或资源管理器那边有变化，失败时由页面发工作台通知。

## 数据

没有 props：两行对着哪个 bot 由页面记着，这里不需要知道。

```ts
type Emits = {
    (event: "open-persona"): void;
    (event: "reveal-memory"): void;
};
```

没有 slots、expose；不声明的属性落到根 `section`。可观察的属性：根 `data-bot-memory-group`；“打开” `data-bot-open-persona`；“在资源管理器中显示” `data-bot-reveal-memory`。两个按钮的 `aria-describedby` 指向各自那一行的行名。

## 状态

只有一种样子：两条命令都很快，执行中不另画进行中；没有自己的加载、空与失败。不加动效：这一组在一个窗口里要么一直在、要么一直不在（窗口绑不绑作品在打开时就定了），不会在页面开着时出现或消失。

## 不支持

- 不判断窗口绑没绑作品，不执行命令。
- 不列出人设与记忆的内容，不在这里编辑。

## 隐藏通道理由

- `state:inject`：经 `useBotsPageText()` 取组标题、行名与按钮文字。
