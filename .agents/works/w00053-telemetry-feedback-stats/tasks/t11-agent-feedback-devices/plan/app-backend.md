# 应用服务端 `nbook.feedback`（S4、S7 到 S11）

调研（2026-12-10，Explore）：`packages/neuro-book/src/plugins/feedback/backend/plugin.ts`（`createFeedbackBackendPlugin(params)`、`feedbackRemote`、`WindowSlot`）、`sender.ts`（`ResponseSender`）、`inviter.ts`、`request.ts`、`state.ts`；`shared/contracts.ts`。设计审查（2026-12-10，两位 Sonnet）的处理见 `evidences/plan-review-r1-triage.txt`。

## S4 共用的重试辅助、窗口槽、反馈的记录与发送

1. **`backend/retry.ts`**（不抽整个发送队列）：从 `sender.ts` 抽出纯辅助：退避（1 分钟起逐次加倍、上限 1 小时）、`Retry-After` 取值夹紧（`RETRY_AFTER_RANGE`，回应体里的 `retryAfter` 也用它夹紧）、定时器（`#wake` 的写法）。`ResponseSender` 改用它，`sender.test.ts` 全过后单独提交。**不抽 outbox**：三种发送的结算与过期不同（答卷满 7 天记“没能确认”、报告满 7 天丢弃、反馈不过期、放弃发送），且都靠 `store.update` 的条件写与冲突重跑保证“取消与发送谁先写下谁赢”，一个带 `load/save` 的通用队列装不下；所以 `MessageSender`、`IssueSender` 各自照 `ResponseSender` 的结构写，共用 `request.ts`（`request`、`failedBeforeConnect`、`parseJson`）与 `retry.ts`。
2. **`backend/window-slot.ts`**：把 `WindowSlot`、`windowEligible`、`PRESENCE_TTL_MS`、`INPUT_WITHIN_MS` 从 `inviter.ts` 移出，纯移动，单独提交。
3. **新错误码对旧发送器的影响**：S1 往 `INGEST_FAILURE_CODES` 加 `invalid_batch`、`invalid_message`、`storage_full` 后，`sender.ts` 的 `classifyResponse` 的穷尽判断会编译失败：S1 里同提交让它把这三个码按“答卷不该收到的码”归结果不明，并加一格测试。
4. **记录**（`shared/contracts.ts`，`maxBytes` 不能超过 `MAX_RECORD_MAX_BYTES` = 1 MiB，`shared/storage.ts:15`，`defineRecord` 会在加载时抛错）拆成两条：
   - `feedback.drafts`：`drafts` 至多 35 份（20 用户加 10 Agent 加 5 退回）。一份最坏：正文 5000 个码点按 4 字节计约 20 KB，标题、联系方式、元数据约 1.5 KB，合计约 21.5 KB，35 份约 750 KB，`maxBytes` 取 1 MiB（上界算式写进 schema 注释）。
   - `feedback.outbox`：`pending` 至多 5 份（存下的请求体原文字符串，转义一层最坏约 44 KB 一份，约 220 KB）、`sent` 至多 50 份（标题、类别、正文前 200 个码点、时刻，约 1.5 KB 一份，约 75 KB），合计约 300 KB，`maxBytes` 1 MiB。
   - 草稿自动保存只重写 `feedback.drafts`；待发与已发送另一条，不被草稿的频繁写拖着。
5. **`backend/messages.ts`**：草稿与反馈的服务：
   - `newDraft`（已有一份没动过的空白用户草稿时直接返回它，Spec 输出 1 的补充）、`saveDraft(id, version, patch)`（版本不对不覆盖，回 `stale`）、`readDraft(id)`、`openDraft`（归用户）、`deleteDraft`；
   - `confirm(id, version, environment | null)`：环境由窗口给（界面语言、运行形态、系统取自窗口，预览显示的就是它），服务端用合同包的 `messageIssues` 再校验一遍，版本对得上才定下：生成编号、存请求体、删草稿，一次 `update`；然后触发第一次发送，等这次尝试结算或最多 8 秒，回 `{outcome:"recorded"|"uncertain"|"returned", reason?}`，窗口据此画结果页（窗口不因等待而不能关，页签不禁用）；
   - `cancel`（只在没有请求发出过时）、`abandon`、`deleteSent`；
   - 待发由 `MessageSender` 发，`classify` 按协议失败表，HTTP 状态与 `code` 都对得上才算明确结果；`invalid_message`、`payload_too_large` 把内容连同 `returnedReason` 退回草稿（版本重新开始）；`returnedReason` 只在 `confirm` 与删除时清除，`saveDraft` 不清（Spec 输出 11）；
   - 联网前提不成立时不发、留着。
6. **远程合同**（`defineRemoteService`）：窗口收的是**摘要**不是整份状态：`messageIndex()` 返回每份草稿、待发、已发送的摘要（编号、类别、标题、来源、更新时刻、`returnedReason`、状态、正文前 200 个码点），一份草稿的全文用 `readDraft(id)` 按需取；事件 `messagesChanged` 只带变化的项的摘要与删除了的编号，不带全文。（整份状态最坏约 1 MB，逼近 RPC 帧上限 1 MiB，`nb-host/src/shared/socket.ts:16`，也让每个自动保存周期给每个窗口推数百 KB。）窗口先订阅再读，`onResync` 重读。反馈窗口用到的 issues 方法（`issueIndex()`、`answerIssueSetting`、`deleteIssue`、`clearIssues`）在本片先声明成返回空列表的桩，S10 与 S11 才填，这样 S5 的窗口可以先带上“Agent 遇到的问题”页。

测试：`messages.test.ts`（版本冲突、确认即定下、环境按窗口给的存、“发出过”的撤回分类、两种退回、返回原因保留、上限、空白草稿复用）；服务端插件级 smoke：确认一份、回执丢失、重启后同编号重发，服务端只记一份（验收 1）；预览期间被改（验收 3）；两个窗口的摘要推送不含全文（断言事件体积）。

## S7 `feedback_draft`

- `backend/tools.ts`：`agentTool(AGENT_TOOL_IDS.draft, {providerName:"feedback_draft", description:<Spec 原文>, parameters:{title, body, draft?}, version:"1", effect:"read", group:"反馈", returns, errors})`；形状参照 `canon/backend/agent-tools.ts` 与 `page-agent/backend/tools.ts`。不是 `defaultForAll`。
- 实现：`create(context)` 拿到 `sessionId`、`profile`、`owner`；调 `messages.agentDraft(sessionId, args)`：新建（一个会话 3 份、全部 10 份）、改（只能同一个会话写的、没被打开过的；fork 与子会话改不了父会话写的，已是 Spec 的已知限制）。失败码 `invalid-draft`、`drafts-full`、`draft-not-found`、`draft-taken`、`storage-failed`，结果是一句可以照着改的话；存储写入完成之后才交回；结构化部分 `{draft: 编号}`。
- **Profile**：`agent/shared/contracts.ts` 的 `MAIN_PROFILE_TOOLS.optional` 加 `feedback_draft` 的工具 id；星璃岗位用同一份工具表（`bots/backend/profile.ts` 的 `MAIN_PROFILE_TOOLS`）；临时帮手不放。`report_issue` 是 `defaultForAll`，临时帮手声明了 `defaultTools: false`，在它的 `optional` 里显式列出 `report_issue`（`agent.builtin-profiles` 输出 21；S10 做）。
- **不登记 `AGENT_TOOL_KEYS`**：id 末段就是视图名，映射成原名等于缺省值，登记既无效，又与 Spec 71“按工具 id 认”矛盾。
- 来源会话标题：从会话头读（经 agent 的远程），会话已删除或读不到时界面写“来自一次已删除的对话”；草稿记录里只存会话 id。

## S8 草稿提醒与通知先后

- `backend/notices.ts`：**由它独占“判条件、选窗口、交出”**：`inviter.ts` 只提供“有没有该邀请的问卷”这个候选判断，不再自己找窗口与写“邀请过”，改成向 `notices` 登记候选，交出前由 `notices` 在一次 `update` 里复判并写入。每窗口一个槽，同一时刻至多交出一条反馈插件的常驻通知；三类请求（询问、草稿提醒、问卷邀请）排队，要交时合格窗口里已有一条就等它被移除，几条等着时依次是询问、草稿提醒、问卷邀请。窗口断开时清掉它的槽（槽不泄漏）。
- “被移除”由窗口回告：远程**方法** `noticeSettled(kind)`（不是事件：窗口到服务端）；前端要在通知被点动作、被关掉、被通知中心挤出三处回告（`onClose` 不覆盖点动作与挤出），见 app-web S8。
- 遥测告知谓词：现有的只有“这次运行开始之前已写下”（问卷用）；Spec 写的通知先后条件是“告知记录还没写下时先不发”，S8 第一步核对两者是不是同一个谓词，不同时按 Spec 另加只读查询，不改遥测的行为。
- 草稿提醒：`messages.agentDraft` 成功后请求交一条“有一份反馈草稿等你审阅”，同一时刻只留最新的一条（新的替换旧的）。
- 测试：`notices.test.ts`（先后、替换、窗口刷新后重判、没有合格窗口不发、槽清理）；`inviter.test.ts`、`feedback-surveys.e2e.ts` 照跑。

## S9 `backend/redact.ts`

- 纯函数 `redact(text, known): {text, ok}`，`known` 是已知值：主目录、状态根、系统临时目录、各项目根目录（含真实路径）、项目名与短名、登录名。来源：项目列表读 `projectsKey`（`shared/projects.ts:142`，核对反馈插件的入口依赖里把它列为 `required`，缺它时整体算失败）；项目标题经 `readMetadata` 读并按项目缓存（读不到记 `ok: false`）；主目录、状态根、临时目录从运行时取。
- 按 Spec 输出 5 的表的先后实现：1、2、3、**3a 邮箱**、4、5、6、7、8，每步一个函数；已换上的占位不被后面的步骤再改；换完截到 500 个码点并以“…”结尾。核对步骤：先去掉所有占位记号（`~`、`<state>`、`<tmp>`、`<project>`、`<user>`、`<email>`、`<path>`、`<url>`、`<secret>`、`<引文>`）再查已知值（不分大小写），避免项目短名恰好叫 `project`、用户名叫 `user` 时被占位词误判；出现了或读不到已知值时 `ok` 为假。
- 测试 `redact.test.ts`：Spec 验收 2 的每一行；Windows 带空格路径、WSL 写法、`file://` 的百分号编码、几个根互相包含先换最长的、`/home/al` 之于 `/home/alice2` 不算匹配、`ask-form` 与 `nbook.agent.edit-replace` 不变、不分大小写的项目名、邮箱、第 7 步的词边界、英文撇号不当引号、项目短名叫 `project` 时核对不误判。每步各一条“该步被拿掉时变红”的用例（变异检查）。

## S10 `report_issue`

- 记录 `feedback.issues`（用户层、`shared`、1 MiB）：报告至多 100 份（每份简述 500 个码点按 4 字节约 2 KB，加环境与元数据约 3 KB，合计约 300 KB）、上一次询问的时刻、同意时的格式版本、`nextRetryAt`。**发送设置不放在记录里**：它是用户设置（`defineSettings`，`feedbackSettings.issueReports`，取值 `auto`、`never`，没设置过即“没问过”），设置页与询问页写同一个值。
- 工具：`providerName:"report_issue"`、`effect:"read"`、`defaultForAll:true`；参数 `tool`、`issue`；流程：校验、会话限额与去重（简述脱敏后与已有的相同时不另记）、`tool` 字段归类、环境与 Profile key（内置照写，其余 `custom`）、脱敏、存、回“已记下。”；脱敏失败存“不发送”且不存简述原文；本机至多 100 份的删除顺序按 Spec 输出 6。
- **`tool` 字段归类的数据来源**：`toolCatalog` 只在 `nbook.agent` 的 `ProfileAdmin` 上，注释写明不进 `agentKey`，反馈插件现在拿不到。第一步：在 agent 的远程合同或服务端导出里加只读 `toolCatalog()`（Spec `agent.contributions` 输出 17 已有此名），反馈插件软依赖它；读不到时一律记 `other`。全局对象方法按 `evalObjects` 的已登记对象名查，同样经 agent 导出。
- 过期：每次读写时丢弃记下满 7 天的待发报告，并设一个定时器；手动时钟测试。
- 临时帮手 Profile 的 `optional` 显式列出 `report_issue`（见 S7）。

## S11 同意、询问、发送

- 询问：条件按 Spec 输出 9、11，时刻在交出时记下；经 `notices` 交一个窗口；回答经远程 `answerIssueSetting(value)` 写设置与同意时的格式版本；设置页改了同样算回答，并撤回已交出的询问（事件 `inquiryWithdrawn`）。
- 发送（`IssueSender`）：设置为 `auto`、前提成立时，记下后 0 到 60 秒随机延迟，把全部待发按记下先后每批至多 16 份发出；记入 `classify` 表（每格一条测试）：

  | 回应 | 处理 |
  |---|---|
  | 200，`recorded`、`duplicate` | 标已发送 |
  | 200，`invalid` | 标被拒，不再发 |
  | 200，`deferred` | 留着；等回应体 `retryAfter`（经 `retry.ts` 夹紧）；**不计入**指数退避的次数 |
  | 整批 429、503 `storage_full` | 整批留着；等 `Retry-After` 头（429 与 503 都读，`storage_full` 是 3600 秒），不计入指数退避 |
  | 400 `invalid_batch`，`field` 是 `format` | 整批留着，指数退避（收件端还不认识这个版本） |
  | 400 `invalid_batch`（其余）、413 | 把这批里的每份各标 `solo`（落进记录里，重启后仍记得），之后每批一份；`solo` 的那份仍被这两种回应拒绝时标被拒，记一条诊断（不含简述） |
  | 连不上、超时、不认识的回应 | 整批留着，指数退避；“发出过”的撤回同问卷 |

  另在设置改为 `auto`、服务端插件启动、前提从不成立变成成立时各按随机延迟发一次。
- 格式版本：应用的版本高于同意时记下的，设置为 `auto` 的回到没问过（清除设置值，按输出 9 再问）。改成 `never`：待发的标“不发送”；改回 `auto`：标“不发送”的不再发。
- 测试：`issues.test.ts` 单测（上表每格）；服务端插件级（验收 1、3）；询问与撤回的 e2e 交子代理（验收 4）。
