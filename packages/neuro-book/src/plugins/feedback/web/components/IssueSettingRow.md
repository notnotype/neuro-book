---
标签: [state:inject]
别名: ["发送设置行", "问题报告发送设置", "Issue setting row"]
验证入口: SurveySettingsPage
---

# IssueSettingRow

设置窗口“问卷与反馈”一组里的一行：“Agent 碰到问题时”，右边一个两选一的分段控件“自动发给开发者”“不发”（[`feedback.issue-reports`](../../../../../../../docs/specs/feedback/issue-reports.md) 输出 8、10）。由 [`SurveySettingsPage`](SurveySettingsPage.md) 摆在问卷下面；没回答过时，有待发的报告会另弹询问（同一 Spec 输出 9）。

## 布局

[`SettingsActionRow`](../../../../ui/settings/SettingsActionRow.md) 包一个小号 `SegmentedControl`。还没回答过时两项都不选；选了以后不能回到“没选”，所以没有“恢复默认”，也没有已修改圆点。前提不成立时两项停用，原因（此构建不发送 / 已关闭（环境变量）/ 基础统计已关 / 还没看过发送说明）写在行的说明位置，分段控件的 `aria-describedby` 指向行里的标题与说明。第一次读到状态之前两项也停用，说明位置空着。

## 交互

- 点选项：触发 `answer`，由宿主经 `IssuesStore.answer` 写服务端。控件是受控的：选中的项跟服务端读回的设置走，写失败时控件停在原来的值；宿主在这时经设置窗口的 `reportWriteFailure` 交一条写入失败（项名“Agent 碰到问题时”，原因“没能保存，稍后再试”），用户知道要再试。
- 在“Agent 遇到的问题”页回答询问页、或别处改了设置时，服务端推 `changed`，宿主重读状态，这一行随之更新。

## 数据

```ts
defineProps<{
    /** 发送设置与前提不成立的原因（`IssuesStore.status`）；还没读到为 null。 */
    status: IssueSettingStatus | null;
}>();

defineEmits<{
    /** 用户点了一项；宿主负责写入。 */
    (event: "answer", value: "auto" | "never"): void;
}>();
```

没有 model、slots、expose；attrs 落在行的根元素上。

| 属性 | 在哪 |
|---|---|
| `data-feedback-issue-setting="unasked\|auto\|never"` | 行的根元素；读到状态之前没有 |
| `data-feedback-issue-block="dev\|env\|basic-off\|no-notice"` | 行的根元素，前提不成立时才有 |
| 两个选项 | 分段控件的按钮，值在 `data-value="auto\|never"` |

## 状态

- 没回答、已选自动发送、已选不发送、前提不成立（停用）、还没读到（停用）。
- 选中项的滑块移动由 `SegmentedControl` 自己做。

## 不支持

- 回到“没回答”：服务端没有这个动作。
- 恢复默认、已修改圆点、按层写入：这个设置不走配置服务，只经服务端写一份（Spec 输出 8）。

## 隐藏通道理由

- `state:inject`：状态与动作都由宿主（`settings-page.ts`）的 `IssuesStore` 提供，行不碰远程。
