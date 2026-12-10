# 应用服务端 `nbook.feedback`（S4、S7 到 S11）

调研（2026-12-10，Explore）：`packages/neuro-book/src/plugins/feedback/backend/plugin.ts`（`createFeedbackBackendPlugin(params)`、`feedbackRemote`、`WindowSlot`）、`sender.ts`（`ResponseSender`）、`inviter.ts`、`request.ts`、`state.ts`；`shared/contracts.ts`（`defineSettings`、`defineRecord`、`defineRemoteService`）。

## S4 `outbox.ts`、`window-slot.ts`、反馈的记录与发送

1. **`backend/outbox.ts`**：从 `sender.ts` 抽出与答卷无关的部分：`#enqueue`、`#attempt`（认领、发、结算）、`#noteFailure`（1 分钟起逐次加倍、上限 1 小时）、`#reschedule`、`#wake`、`Retry-After` 的取值范围。构造时给：`load/save`（读写那条记录里的待发项）、`post(item, signal)`、`classify(response)`（把回应换成“记入、不合格、结果不明（带 retryAfter）”三类）、时钟与随机数。`ResponseSender` 改成用它；`sender.test.ts` 全过之后才进下一步，单独提交。
2. **`backend/window-slot.ts`**：把 `inviter.ts` 里的 `WindowSlot`、`windowEligible`、`PRESENCE_TTL_MS`、`INPUT_WITHIN_MS` 移出；`inviter.ts` 改引用。纯移动，单独提交。
3. **记录 `feedback.messages`**（`shared/contracts.ts`，`defineRecord({key:"feedback.messages", scope:"user", locality:"shared", version:1, maxBytes: 2 MiB})`）：`drafts`（至多 20 加 10 加 5 份，每份：编号、来源会话 id、归属、版本、字段、`returnedReason`、更新时刻）、`pending`（至多 5 份：编号、反馈编号、存下的请求体原文、`sentEver`、`attempt`、`nextRetryAt`、入队时刻）、`sent`（至多 50 份：Spec 的字段，含正文前 200 个码点与发送时刻）。大小的上界写进 schema 注释：草稿至多 35 份 × 约 12 KiB（正文 5000 个码点按 3 字节、转义后），待发 5 份 × 约 20 KiB，已发送 50 份 × 约 1 KiB，合计小于 1 MiB，`maxBytes` 给 2 MiB 余量。
4. **`backend/messages.ts`**：草稿与反馈的服务：`newDraft`、`saveDraft(id, version, patch)`（版本不对不覆盖，回 `stale`）、`openDraft`（归用户）、`deleteDraft`、`confirm(id, version)`（版本对得上才定下：生成编号、存请求体、删草稿，一次 `update`）、`cancel`（只在没有请求发出过时）、`abandon`、`deleteSent`；待发由 `outbox` 发，`classify` 按协议失败表，HTTP 状态与 `code` 都对得上才算明确结果；`invalid_message`、`payload_too_large` 把内容连同 `returnedReason` 退回草稿（版本重新开始）。`returnedReason` 在 `saveDraft` 里不清除，只在 `confirm` 与删除时清除（Spec 输出 11）。联网前提不成立时不发、留着。
5. **远程合同**（`defineRemoteService`，id 加方法）：`messages()`（整份状态）、`newDraft`、`saveDraft`、`openDraft`、`deleteDraft`、`confirm`、`cancel`、`abandon`、`deleteSent`；事件 `messagesChanged`；窗口先订阅再读，`onResync` 重读（同问卷的做法）。

测试：`messages.test.ts`（版本冲突、确认即定下、“发出过”的撤回分类、两种退回、上限）；服务端插件级 smoke：确认一份、回执丢失、重启后同编号重发，服务端只记一份（验收 1）；预览期间被改（验收 3）。

## S7 `feedback_draft`

- `backend/tools.ts`：`agentTool(AGENT_TOOL_IDS.draft, {providerName:"feedback_draft", description:<Spec 原文>, parameters:{title, body, draft?}, version:"1", effect:"read", group:"反馈"})`；声明形状参照 `canon/backend/agent-tools.ts`，带结构化结果的参照 `page-agent/backend/tools.ts`（`returns`、`errors`）。不是 `defaultForAll`。
- 实现：`create(context)` 拿到 `sessionId`、`profile`、`owner`；调 `messages.agentDraft(sessionId, args)`：新建（计一个会话 3 份、全部 10 份）、改（只能同一个会话写的、没被打开过的）。失败码 `invalid-draft`、`drafts-full`、`draft-not-found`、`draft-taken`、`storage-failed`，结果是一句可以照着改的话；存储写入完成之后才交回；结构化部分 `{draft: 编号}`。
- **Profile**：`agent/shared/contracts.ts` 的 `MAIN_PROFILE_TOOLS.optional` 加 `feedback_draft` 的工具 id（主创、bot 主对话用的那份）；`agent.builtin-profiles` 的 Spec 条目随晋升。
- `session-host.ts` 的 `AGENT_TOOL_KEYS` 显式登记 `feedback_draft`、`report_issue`，免得 id 末段撞名。

## S8 草稿提醒与通知先后

- `backend/notices.ts`：每窗口一个槽，同一时刻至多交出一条反馈插件的常驻通知；三类请求（询问、草稿提醒、问卷邀请）排队，要交时合格窗口里已有一条就等它被移除（窗口上报，经远程事件 `noticeSettled`），再按各自的条件重判，几条等着时依次是询问、草稿提醒、问卷邀请；遥测的告知记录还没写下时都先不发。状态在服务端插件里，窗口刷新后按服务端状态重判。
- `inviter.ts` 改成通过 `notices` 交邀请；草稿提醒：`messages.agentDraft` 成功后请求交一条“有一份反馈草稿等你审阅”，同一时刻只留最新的一条（新的替换旧的）。
- 测试：`notices.test.ts`（先后、替换、窗口刷新后重判、没有合格窗口不发）；服务端插件级：验收 2；`inviter.test.ts` 照跑。

## S9 `backend/redact.ts`

- 纯函数 `redact(text, known): {text, ok}`，`known` 是已知值（主目录、状态根、系统临时目录、各项目根目录与真实路径、项目名与短名、登录名）。按 Spec 输出 5 的表 1 到 8 的先后实现，每步各一个函数；已换上的占位不被后面的步骤再改；换完截到 500 个码点并以“…”结尾；核对步骤：简述里不应再出现已知值（不分大小写），出现了或读不到时 `ok` 为假。
- **开工第一步（风险 2）**：实测服务端插件能不能读到项目登记表的根目录与名称（`server/projects/registry.ts`）、状态根、主目录；读不到哪一类就在 `known` 里缺哪一类，缺项目登记表时整体算失败（标“不发送”）。
- 测试 `redact.test.ts`：Spec 验收 2 的每一行；Windows 带空格路径、WSL 写法、`file://` 的百分号编码、几个根互相包含时先换最长的、`/home/al` 之于 `/home/alice2` 不算匹配、`ask-form` 与 `nbook.agent.edit-replace` 不变、不分大小写的项目名、第 7 步的词边界、英文撇号不当引号。每步还要有一条“该步被注释掉时变红”的用例（变异检查）。

## S10 `report_issue`

- 记录 `feedback.issues`（用户层、`shared`、2 MiB）：报告至多 100 份（每份简述 500 个码点、环境几项、编号等，小于 2 KiB，合计小于 200 KiB）、上一次询问的时刻、同意时的格式版本、`nextRetryAt`。**发送设置不放在这条记录里**：它是用户设置（`defineSettings`，`feedbackSettings.issueReports`，取值 `auto`、`never`，没设置过即“没问过”），设置页与询问页写的是同一个值。
- 工具：`providerName:"report_issue"`、`effect:"read"`、`defaultForAll:true`；参数 `tool`、`issue`；记下的流程：校验、会话限额与去重（简述脱敏后与已有的相同时不另记）、`tool` 字段归类（工具目录 `toolCatalog` 查内置插件工具名；全局对象方法按已登记对象名；第三方插件工具记 `plugin`；其余 `other`）、环境与 Profile key（内置 Profile 照写，其余 `custom`）、脱敏、存、回“已记下。”；脱敏失败存“不发送”且不存简述原文。本机至多 100 份的删除顺序按 Spec 输出 6。
- 过期：每次读写时丢弃记下满 7 天的待发报告，并设一个定时器；用手动时钟测试。

## S11 同意、询问、发送

- 询问：条件按 Spec 输出 9、11（前提成立、没问过、有待发、距上次询问满 14 天且之后有新报告），时刻在交出时记下；经 `notices` 交一个窗口；回答经远程 `answerIssueSetting(value)` 写设置与同意时的格式版本；设置页改了同样算回答，并撤回已交出的询问（事件 `inquiryWithdrawn`）。
- 发送：设置为 `auto`、前提成立时，记下后 0 到 60 秒随机延迟，把全部待发按记下先后每批至多 16 份用 `outbox` 发出；`classify` 按协议输出 13、14：`recorded`、`duplicate` 标已发送，`invalid` 标被拒，`deferred` 按 `retryAfter` 等；`invalid_batch` 与 413：`field` 为 `format` 时整批留着退避，其余拆成每批一份逐份再发一次；整批限流、`storage_full`、连不上等整批留着。另在设置改为 `auto`、服务端插件启动、前提从不成立变成成立时各发一次。
- 格式版本：应用的版本高于同意时记下的，设置为 `auto` 的回到没问过（清除设置值，按输出 9 再问）。
- 改成 `never`：待发的标“不发送”；改回 `auto`：标“不发送”的不再发。
- 测试：`issues.test.ts` 单测；服务端插件级（验收 1、3）；询问与撤回的 e2e 交子代理（验收 4）。
