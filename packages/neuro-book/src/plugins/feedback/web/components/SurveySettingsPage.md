---
标签: [state:inject]
别名: ["问卷", "问卷入口", "Surveys settings"]
---

# SurveySettingsPage

设置窗口“统计与隐私”页的第三组“问卷与反馈”（[`feedback.surveys`](../../../../../../../docs/specs/feedback/surveys.md) 输出 2、3、6、11、12、13；[`feedback.issue-reports`](../../../../../../../docs/specs/feedback/issue-reports.md) 输出 8）：`nbook.feedback` 贡献，所有作品共用一份。它是页面，不是宿主：开关经传入的配置服务读写用户层；问卷列表取宿主读到的状态（`web/settings-page.ts` 在页面挂上时先读本机的、再手动取一次清单，收到 `changed` 时换成推来的那份）；“参加”“取消发送”发事件给宿主，作答对话框由宿主挂。

## 布局

一个 [`SettingsGroup`](../../../../ui/settings/SettingsGroup.md)，自上而下：

- “有问卷时邀请我”：一行 [`SettingsRow`](../../../../ui/settings/SettingsRow.md)，右边一个 `Switch`。
- “当前问卷”：右边一句话。联网的前提不满足时写原因“此构建不取问卷”或“已关闭（环境变量）”，否则这次运行里取清单失败过时写“暂时取不到新的问卷”，再是一份问卷也没有时写“现在没有问卷”；都不是时没有这一行，还没读到状态时也没有。
- 每份问卷一行 [`SettingsActionRow`](../../../../ui/settings/SettingsActionRow.md)：标题是问卷标题，说明是“n 道题，m 月 d 日截止”（截止日按本机时区；问卷已离开本机清单、只剩待发的答卷时没有说明）。行尾一列：
  - 可以作答：次要小按钮“参加”；
  - 待发送：警告色带圆点的徽标“待发送”，还能取消时后面跟次要小按钮“取消发送”；
  - 已提交：成功色带圆点的徽标“已提交”；
  - 没能确认：中性色带圆点的徽标“没能确认”。
- “Agent 碰到问题时”：[`IssueSettingRow`](IssueSettingRow.md)。
- “记下的问题”：右边写几份、几份没发，和次要小按钮“看看”；“写给开发者”：次要小按钮“写一封”。`canOpen` 为假（没有工作台的窗口）时没有这两行。

## 交互

- 点发送设置的一项：发 `answer-issue-setting`，宿主经 `IssuesStore.answer` 写服务端（不走配置服务）；选中项跟服务端读回的值走；没写到服务端（断开、超时）时宿主交一条 `reportWriteFailure`；所以在反馈窗口的“Agent 遇到的问题”页回答之后，这一行随之更新。
- 拨开关：写用户层；写失败交给设置窗口的 `reportWriteFailure`（窗口通知），开关回到配置服务的值。设置窗口不可写时开关停用。
- “参加”：发 `join`，宿主先读一次状态，还能作答才打开作答对话框；已经不能作答或读不到时不打开，发一条不常驻的工作台通知说明。
- “取消发送”：发 `cancel`，宿主调服务端入口；在途时这个按钮显示加载态。能不能取消由服务端入口判断（已经有请求发出过的回“不能取消”），列表随宿主读到的状态换。
- “看看”“写一封”：发 `open`，宿主先关掉设置窗口、再打开反馈窗口的对应页。

## 数据

```ts
defineProps<{
    settings: SettingsService;
    writable: boolean;
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];
    /** 宿主读到的状态（shared/contracts.ts 的 FeedbackView）；还没读到为 null。 */
    view: FeedbackView | null;
    /** 正在取消发送的问卷 id。 */
    cancelling: ReadonlyArray<string>;
    /** 问题报告的发送设置与前提不成立的原因（shared/issues.ts 的 IssueSettingStatus）；还没读到或没给为 null。 */
    issueStatus?: IssueSettingStatus | null;
    /** 记下了几份问题报告、其中几份还没发；还没读到为 null。 */
    issueCounts?: {readonly total: number; readonly pending: number} | null;
    /** 这个窗口能打开反馈窗口；缺省 false。 */
    canOpen?: boolean;
}>();

defineEmits<{
    (event: "join", surveyId: string): void;
    (event: "cancel", surveyId: string): void;
    (event: "answer-issue-setting", value: "auto" | "never"): void;
    (event: "open", tab: "write" | "issues"): void;
}>();
```

没有 slots 与 expose；attrs 落在根元素上。

- 根带 `data-feedback-settings`；发送设置行的属性见 `IssueSettingRow`。
- 每份问卷的行带 `data-feedback-survey="<问卷 id>"` 与 `data-state="open|pending|done|unconfirmed"`；“取消发送”按钮带 `data-feedback-cancel`。
- “当前问卷”那句话带 `data-feedback-notice="dev|env|stale|empty"`，页面上至多一处。
- 记下的份数带 `data-feedback-recorded`；两个按钮带 `data-feedback-open="issues|write"`。

## 状态

- 开关：开、关、停用（设置窗口不可写、配置服务挡住这一层）；nb-ui `Switch` 自己的过渡。
- 列表：还没读到（空着）、有问卷、没有问卷。行进出淡入淡出（`--motion-fast`）；一行换了状态（待发送变成已提交、取消后回到“参加”），行尾那一列淡出淡入（`--motion-fast`，`out-in`）；空态与提示换的时候淡出淡入。
- 取消发送在途：按钮的加载态。

## 不支持

- 本作品标签下编辑（只在用户层）。
- 列出已结束的问卷（surveys.md 输出 10：已结束的不再列出）。

## 隐藏通道理由

- `state:inject`：文字经宿主注入的翻译端口取（问卷自己的目录与设置行的目录）。

开关读写走传入的配置服务，状态经属性传入，“参加”“取消发送”交给宿主，所以页面没有 `io:*` 标签，能在 Lab 里用内存里的替身摆出来。
