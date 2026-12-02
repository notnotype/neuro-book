---
标签: [state:inject]
标题: bot 的主对话一组
别名: ["岗位与审批模式", "Bot main conversation"]
---

# BotMainGroup

“Bot”页的“主对话”一组（[`bots/bots.md`](../../../../../../../docs/specs/bots/bots.md) 输出 17）：两行，标题在左、控件在右。“岗位”写岗位 Profile 的名字，按钮去 Profile 页；“审批模式”嵌 `nbook.agent` 交出的控件（[`agent/conversation.md`](../../../../../../../docs/specs/agent/conversation.md) 输出 67），本组件只按主对话取没取到摆占位、失败或控件。模型与推理档不在这里。

## 布局

组标题“主对话”下一条分隔线，下面两行 `SettingsActionRow`。“岗位”一行：说明是 Profile 的名字（取到之前说明是空的、仍占着一行高，取到后行不变高），右边一个次要按钮。“审批模式”一行：右边是 240px 宽的控件列；取的过程中这一列是一个停用的占位（转圈加“正在打开主对话”），失败或 bot 不能用时只有“重试”按钮（靠右），取到后是嵌进来的控件；三种内容高度相同，换的时候控件列不跳。失败或不能用的原因写在这一行下的状态行（`SettingsActionRow` 的 `status`，`tone="danger"`）：整行宽、会折行，不截断（带工具 id 的原因放进 240px 的控件列会被截掉要补救的那一半）；状态行出现与收起时这一行按高度展开、收起。页面窄于 600px 时两行都用 `SettingsActionRow` 的窄排法（`stackNarrow`）：按钮与控件列换到标题下面一行、左缘对标题，控件列占满这一行（同 Profile 页窄宽下的下拉），按钮保持自己的宽；“重试”跟着靠左。

## 交互

- “在 Profile 中打开”发 `open-profile`。
- 失败或不能用时“重试”发 `retry`。
- 嵌进来的控件自己处理选择、写入与失败；它报的写入失败经 `report` 交给页面。

## 数据

```ts
type MainView =
    | {state: "loading"}
    | {state: "failed"; code: string}
    | {state: "unavailable"; reason: BotUnavailable}
    | {state: "ready"; sessionId: string};

type Props = {
    /** “岗位”一行的说明；还没取到时为 null。必填。 */
    profileLabel: string | null;
    /** 主对话与审批模式控件取到没有；必填。 */
    main: MainView;
    /** 嵌进来的审批模式控件（`approvalModeControlKey` 交出的组件），收 `sessionId` 与 `report`；`main` 是 `ready` 时才用到。还没取到时不传。 */
    control?: Component;
    /** 交给嵌进来的控件的 `report`（`ApprovalModeControlProps`）。必填。 */
    report: (subject: string, failure: {reason: string; uncertain?: boolean}) => void;
};

type Emits = {
    (event: "open-profile"): void;
    (event: "retry"): void;
};
```

没有 slots、expose；不声明的属性落到根 `section`。可观察的属性：根 `data-bot-main`，带 `data-bot-main-state="loading|ready|failed|unavailable"`；“岗位”一行 `data-bot-profile`（文字含 Profile 的名字）；按钮 `data-bot-profile-open`；“审批模式”一行 `data-bot-approval-row`，原因在它的 `data-settings-action-status` 里；审批模式一列 `data-bot-approval`；重试 `data-bot-main-retry`（`aria-describedby` 指向行标题与原因）。

## 状态

- **取的过程中**：占位停用、转圈。
- **失败**：行下危险色的原因（带感叹号图标，`role="status"`）与控件列里的“重试”。`control-unavailable` 写“审批模式现在用不了”；认得的会话码写原因（“打不开主对话：会话正被另一个进程打开”，连不上写“连不上服务”，见 `failure-text.ts`），认不出的写“打不开主对话（码）”。
- **不能用**（`ensureMain` 得 `bot-unavailable`，或页面开着时推来主对话是 `unavailable`）：样子同失败，原因按 [`bots/view.md`](../../../../../../../docs/specs/bots/view.md) 输出 7 写（`unavailable-text.ts`，同聊天区的盖层），如“找不到岗位 Profile user.helper”。控件已卸下。
- **取到**：嵌进来的控件；它自己的读取中、停用（会话只读、日志损坏）与写入中见它的文档。
- 控件列的几种之间淡入淡出（`opacity`，`--motion-base`，`mode="out-in"`）；原因所在的状态行按高度展开、收起，换字时淡入淡出（`SettingsActionRow` 的动效）。

## 不支持

- 不调 `ensureMain`、不加载控件；这些由页面模型做。

## 隐藏通道理由

- `state:inject`：经 `useBotsPageText()` 取组标题、行标题与按钮文字。
