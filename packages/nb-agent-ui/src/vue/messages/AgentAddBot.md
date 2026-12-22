---
标签: [state:local, state:inject]
别名: ["添一位 Bot", "Add a bot"]
---

# AgentAddBot

名单顶上加号打开的浮层内容（docs/specs/bots/view.md 输出 10）：列可用的预设，一个一行，点一个用它建一个 bot。外框是 nb-ui 的 `Popover`，由 `AgentMessagesList` 包着；这里只画内容，数据全由宿主经 `state` 给，组件只记自己哪一行被按下过。

## 布局与交互

- 宽 240 像素；每行高 40，行首是名字首字的圆（预设没有头像可交），后面是名字。行是按钮，悬停浅底、按下深一档，焦点用内嵌焦点线。
- 读预设中：一行“正在读可用的 Bot…”，延时 200 毫秒才显示（快的不闪）。读失败：原因一行加“重试”。没有可用的预设：“没有可用的预设”。
- 点一行：发 `create`，宿主把 `creating` 设成这个预设；那一行行尾转圈、写“正在添 <名字>”给读屏，别的行停用。建好、新 bot 出现在名单里时宿主关掉浮层。
- `problem` 指着哪一行，那一行下面一行 `--status-danger` 色的小字写原因（`role="alert"`），行可以再点。

## 数据

```ts
interface AgentAddBotProps {
    state: MessagesAddBot;   // 见 types.ts
    locale?: AgentLocale;
}
interface AgentAddBotEmits {
    create: [presetId: string];
    retry: [];
}
```

## 状态

| 状态 | 画法 | 过渡 |
| --- | --- | --- |
| 读取中 | 一行提示 | 200 毫秒后淡入，`--motion-fast` |
| 读到 | 预设各一行 | 换内容 `--motion-fast` 淡入 |
| 读失败 | 原因与“重试” | 同上 |
| 在建 | 那一行转圈、别的行停用 | 转圈图标淡入 `--motion-fast`；减弱动效时转圈不转 |
| 有问题 | 那一行下面一行原因 | 按高度展开（`nb-ui-expand`） |
