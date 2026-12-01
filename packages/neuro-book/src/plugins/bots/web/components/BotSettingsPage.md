---
标签: [state:local, state:inject]
标题: “Bot”设置页
别名: ["Bot 页", "Bot settings"]
---

# BotSettingsPage

设置窗口里的“Bot”页（[`bots/bots.md`](../../../../../../../docs/specs/bots/bots.md) 输出 14–17）：左边一列 bot，右边是选中的那个的身份（头像、名字）与主对话（岗位、审批模式）。数据与提交都在页面模型（`settings-page.ts`）里，这里按模型的状态摆零件、把零件的事件交回模型。版式同 Profile 页：页面撑满设置窗口给的区域，右边自己滚动。

## 布局

四种状态各占满整页：读取中、读失败、还没有 bot 三种都是居中的一列；有 bot 时左右两栏：左边 `BotRail`（164px），右边自己竖向滚动的详情，详情一列封顶 720px，自上而下 `BotIdentity`、`BotMainGroup`，两组之间 `--space-7`。页面是容器查询的容器（`container-type: inline-size`）：窄于 600px 时左列藏起来，详情顶上出现占满一行的下拉（同一份 bot 列表），名字框与控件列占满宽。

## 交互

- 左列与下拉选中一个 bot：详情换成它（模型清掉失败原因一行、重新取主对话）。
- 读失败时“重试”交给模型重新订阅与读取。
- 身份一组与主对话一组的事件交给模型；“在 Profile 中打开”发 `open-profile`，带岗位 Profile 的 key。
- 嵌进来的审批模式控件报的写入失败，经 `reportWriteFailure` 交给设置窗口，项名写“主对话的审批模式”。

## 数据

```ts
type Props = {
    /** 页面模型（settings-page.ts 的 createBotSettingsModel）；由宿主或 Lab 夹具建好、卸载时 dispose。必填。 */
    model: BotSettingsModel;
    /** 一个 bot 的头像地址（带头像版本）；没有图时为 null。必填。 */
    avatarSource: (bot: BotItem) => string | null;
    /** 设置窗口的写入失败通知（SettingsPageContext.reportWriteFailure）。必填。 */
    reportWriteFailure: (subject: string, failure: {reason: string; uncertain?: boolean}) => void;
};

type Emits = {
    /** “岗位”一行的按钮：要打开的 Profile 的 key。 */
    (event: "open-profile", key: string): void;
};
```

没有 slots、expose；不声明的属性落到根节点。可观察的属性：根 `data-bot-settings`，带 `data-state="loading|failed|empty|ready"`；读失败的“重试” `data-bot-settings-retry`；窄布局的下拉 `data-bot-picker`。

## 状态

- **读取中**：转圈与“正在读取 bot…”，`role="status"`、`aria-busy`。
- **读失败**：警示图标、“读不到 bot（码）”与“重试”，`role="alert"`。
- **还没有 bot**：一行“还没有 bot”。
- **有 bot**：见上。四种状态之间不过渡：只在第一次打开或重试时出现一次，换的时候整页换内容。

## 不支持

- 不新建、不删除 bot。
- 人设与记忆一组（输出 18）还没有。

## 隐藏通道理由

- `state:local`：身份一组的引用（裁切对话框关掉之后把焦点放回头像按钮）。
- `state:inject`：经 `useBotsPageText()` 取状态文字与失败原因。
