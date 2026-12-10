# Spec 晋升草稿（w00053 t11）

状态：未应用。晋升要在 Spec 里加指向新代码的证据链接，代码合入 master 之前提交会让 master 上的 `docs:check` 报链接不存在；合入 master 是停下等开发者的事项，所以这里只列要做的改动，合入后照此一次提交。

晋升前逐条核对已做完（报告 `/tmp/reviews/t11/report-promotion.txt` 的 19 条非 ok 已处理：代码改了 M-1、M-2，补了测试，Spec 改成贴实现，见待确认清单最后一行）。

## 状态翻转与标记

| Spec | 改动 |
|---|---|
| `feedback/messages.md` | `status: planned` 改 `implemented`；在“验收与 Smoke”与“证据”之间加“实现合同”；证据加三行固定标签 |
| `feedback/issue-reports.md` | 同上 |
| `feedback/protocol.md` | 去掉第 21、30、31、82、130 到 141、168 到 170、190、191 行的 `（planned）`；实现合同的关键不变量加报告与反馈两条规则函数（`message-rules.ts`）与 `feedback-issues`、`feedback-messages`、`feedback-admin` 三份合同测试；证据补入口与测试 |
| `site/feedback.md` | 去掉第 57 到 64、76 到 81、107 到 114、137、174、175 行的 `（planned）`；实现合同补 `removeReports` 分块删除与汇总 200 个工具的上限、报告与反馈的 `admin`、`inbox` 入口；证据补测试 |
| `agent/contributions.md` | 输出 28 与表格第 42 行去掉 `（planned）`（`agent.toolCards`） |
| `agent/conversation.md` | 输出 71 去掉 `（planned）` |
| `agent/builtin-profiles.md` | 输出 21 去掉 `（planned）` |
| `feedback/surveys.md` | 第 21 行末句去掉 `（planned）` |

不动：`agent.permissions`、`agent.conversation` 其余、`agent.headActions` 里的 `（planned）` 属于别的 Task。

## 实现合同要写的内容（messages、issue-reports）

- 公开入口：反馈插件 `nbook.feedback` 的后端插件（`createFeedbackBackendPlugin`）、工具 `feedback_draft` 与 `report_issue`、浏览器入口的窗口与设置页、`agent.toolCards` 贡献。
- owner 与依赖方向：合同包 `nb-site-feedback-contract` 的规则函数两端共用；反馈插件依赖 agent 插件的 `toolCatalog()`（只读）与通知中心，不依赖官方站模块。
- 关键不变量：草稿与待发两条记录之间的移动先写接收方再删来源，启动对账；脱敏在发送前集中走 `redact` 一个出口，失败时状态为 never 且不发空报告；每条通知 `noticeSettled` 只回告一次；设置只有 null、auto、never。
- 证据：`feedback/` 下的 `messages.test.ts`、`inquiry.test.ts`、`issues-sender.test.ts`、`redact.test.ts`、`plugin.test.ts`，窗口与卡片的 dom 测试，`e2e/feedback-messages.e2e.ts`、`e2e/feedback-issues.e2e.ts`、`e2e/telemetry-notice.e2e.ts`，官方站 `nb-site-feedback` 的测试与 `nb-site-contract-tests` 的 `feedback-*.test.ts`。
- Smoke：messages 为 e2e 场景 1；issue-reports 为服务端插件级测试。

## 合入后的步骤

1. 并行的 master 变化先并进 Work 分支，重跑 `docs:check` 与 `governance:check`。
2. 按上表一次提交晋升，并在 `docs/specs/registry` 里核对 capability 状态。
3. 在待确认清单里把“Spec 晋升”一行标为已做。
