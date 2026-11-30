# t04 调查问卷：实施计划

## 1. Context

- **要做的**：应用里的调查问卷，开发者 2026-11-24 提出。分三块：官方站新加的“反馈”模块，负责出题、发布、收件、汇总；管理面板里的问卷三页；应用里的插件 `nbook.feedback`，负责取清单、邀请、作答、确认、发送与重发。
- **合同**（都是 planned）：
  - [`feedback.protocol`](../../../../../docs/specs/feedback/protocol.md)：应用与官方站之间的两个地址；
  - [`feedback.surveys`](../../../../../docs/specs/feedback/surveys.md)：应用一侧；
  - [`site.feedback`](../../../../../docs/specs/site/feedback.md)：服务端与管理接口；
  - [`site.operations`](../../../../../docs/specs/site/operations.md)：模块的库、锁、备份与路由。
- **已定的决定**：见 [Task README](README.md) 的决定 1 到 11。
  - 决定 1 到 8 是范围与隐私方面的；
  - 决定 9 到 11 是三轮界面评审，静态稿在 Lab 草稿区 `packages/neuro-book/src/plugins/lab/web/drafts/w00053-t04/`；
  - 两份设计审查（Opus、omp）的处理表也在 README 里。
- **工作方式**：
  - 代码在 worktree `.worktree/w00053-t04`（分支 `t04/surveys`）里写；Spec 与 Task 记录只在 master 上改。
  - 按切片提交；每片自己跑完验证再进下一片；收口时合入 master。
  - 大型任务，按“测试与业务并行”：主会话写业务代码与纯逻辑单测，黑盒的合同测试与 e2e 交 Sonnet 子代理（见第 8 节）。
- **部署前置**（不在本 Task 内做，写进 w00037 t13）：
  - 隐私政策“主动反馈与问卷”一节先上线，再发第一份问卷（决定 7、8）；
  - 收件主机就是遥测写入口的主机；
  - `PRODUCTION_INGEST_ORIGIN` 在 t13 填上。

## 2. 技术选型

| 问题 | 选用 | 理由；否决了什么 |
|---|---|---|
| 服务端框架、库 | Hono 子应用 + bun:sqlite + 纯 SQL 迁移 | 同账号、统计两个模块（ADR 0059）；不另选 |
| 格式校验 | TypeBox（合同包里）+ 手写的跨字段规则 | 字段形状用 TypeBox，跨字段的规则（码点计数、选项 id 不重复、文字上限合计 6000、答案对题型）TypeBox 表达不了，写成合同包里的纯函数，两端共用；否决“两端各写一份” |
| 限流 | 把统计模块的 `rate-limit.ts` 挪进进程入口，经 `ModuleContext.rateLimiter(...)` 交给模块 | 两个模块要同一种按来源、按 10 分钟窗、IPv6 按 /64 与 /48 的计数；模块包之间不能互相导入（ADR 0059 决策 2），入口本来就提供时钟、任务、来源地址这类跨模块设施。否决：复制一份（两份行为漂移）；新建小包（多一个包与发布登记，只有两个使用者，都在同一进程） |
| “问身份” | 入口给模块一个 `ModuleContext.whoami(request)`：在本进程里把请求转给账号模块的 `whoami` 端点（`app.request`），回原样的 `Response` | 账号实例的 `whoami` 不能记成模块级变量（`modules.ts` 里的注释）；转给端点与以后拆成两个进程时的 `fetch` 同形，统计看板（w00037 t11）也照用。否决：在适配器里按创建顺序把账号实例递给反馈模块（模块之间出现创建先后依赖） |
| 应用的网络出口 | 沿用遥测的 `backend/egress.ts` 的做法（`networkKey.fetchFor()`、`redirect: "manual"`、超时、读上限、`Retry-After` 解析） | 问卷的规则在 surveys 输出 11 里写成了同一套；把遥测的 `Retry-After` 解析与读上限抽成插件间共用的 `src/shared/egress.ts`（两个插件都用），超时与上限由调用方给 |
| 作答界面的选项框与评分键 | 给 nb-ui `RadioGroup`、`CheckboxGroup` 加 `appearance: "tile"`（整块可点的选项框）；`RadioGroup` 再加 `appearance: "keys"`（等宽按键、藏起圆钮） | 决定 10：在 nb-ui 里加外观，不在业务里另写控件 |
| 邀请的外观 | nb-ui `Notification` 加 `tone: "neutral"`（不带色调图标、不染底，动作取强调色）；工作台通知的 `tone` 同样加 `neutral` | 决定 10 |

## 3. 关键设计

### 3.1 合同包 `packages/nb-site-feedback-contract`（新）

照 `nb-site-telemetry-contract` 的形状。只依赖 TypeBox；子路径 `./constants` 不带 TypeBox 运行时，给前端用。

- **`path-constants.ts`**：
  - `FEEDBACK_API_PREFIX = "/api/feedback/v1"`，管理接口在它下面的 `admin/`；
  - `FEEDBACK_INGEST_PREFIX = "/feedback/v1"`；
  - `FEEDBACK_PATHS = {surveys: "/feedback/v1/surveys", responses: "/feedback/v1/responses"}`。
- **`limits.ts`**：协议里的全部上限，例如 `RESPONSE_MAX_BYTES = 65536`、`SURVEY_MAX_QUESTIONS = 20`、`TEXT_BUDGET = 6000`、`MAX_PUBLISHED = 5`、`CLOSES_WITHIN_DAYS = 90`。
- **`codes.ts`**：失败码，分两组：
  - 协议的：`invalid_response`、`survey_not_found`、`survey_closed`、`survey_full`、`payload_too_large`、`rate_limited`、`unavailable`；
  - 管理接口的：`not_draft`、`not_published`、`stale_revision`、`too_many_published`、`validation_failed`、`not_found`、`forbidden_origin`，加上 `site.admin` 共用的码。
- **`survey.ts`**：
  - TypeBox 的 `SurveySchema`、`QuestionSchema`（按 `kind` 分的联合）、`AudienceSchema`；
  - `checkSurvey(value): {ok: true; survey} | {ok: false; field}`：先 TypeBox，再跨字段规则（码点计数、合格的 Unicode、id 不重复、`maxChoices` 不超过选项数、文字上限合计、紧凑 UTF-8 至多 64 KiB）；
  - `parseSurveyList(body)`：逐份检查，不合格的只跳过那一份（protocol 边界与兼容）；
  - 认不出的 `kind` 与 `audience` 条件单独返回“不认识”，与“不合格”分开：应用对两者都跳过，服务端对两者都拒收。
- **`response.ts`**：`ResponseSchema`，`EnvironmentSchema`；`checkResponse(survey, body)` 对着一份问卷判答卷，返回出问题的点分路径（`answers.q3`、`environment.os`）。
- **`admin.ts`**：管理接口请求与响应的 schema。
  - 列表项、详情（含 `revision`）、`PUT` 与发布的请求体（带 `revision`）、`PATCH` 体、汇总、逐份答卷的分页响应；
  - 分页参数与 `anchor` 同 `site.admin`，复用账号合同包导出的写法定义：只依赖 schema 形状，不导入账号包，形状在本包另写一份，由合同测试对齐。
- **测试**：`*.test.ts` 表驱动，每条规则各一格合格、一格不合格，包括码点、代理码点、紧凑写法刚好 64 KiB 与多 1 字节。

### 3.2 进程入口 `packages/nb-site-server`（改）

- **`module.ts`**：`ModuleContext` 加两样，`CommandContext` 不加（命令不需要）。
  - `rateLimiter(options: {limit: number; windowMs: number}): RateLimiter`。`RateLimiter` 就是现在统计模块里的 `take(source)` 加 `sweep()`。
  - `whoami(request: Request): Promise<Response>`：拿原请求的 Cookie 头，在本进程里对账号模块的问身份端点发一个站点内请求，原样交回响应。
    - 账号模块没在本进程里时回 503，模块按 `unavailable` 处理（`site.feedback` 输出 1）。
    - 实现放在入口装配 Hono 应用之后：建模块时只记下一个“应用还没装好就回 503”的转接函数，装好以后指向站点应用。只有请求期间才会调用它，那时应用已经装好。
- **`rate-limit.ts`**：从统计模块挪过来，代码与测试一起挪。统计模块改成调用 `context.rateLimiter`，行为不变；它的限流测试照旧要过。
- **`modules.ts`**：
  - 加 `feedback` 条目：`surfaces: ["site", "ingest"]`，mount 站点上的 `FEEDBACK_API_PREFIX` 与写入口主机上的 `FEEDBACK_INGEST_PREFIX`，`prepareBackupCopy: prepareFeedbackBackupCopy`；
  - `SITE_MODULES` 改成 `[identity, telemetry, feedback]`。
- 锁文件 `feedback.lock`、库文件 `feedback.db`：沿用 `lock.ts` 与 `openModuleDb`，按模块名得出，不用另写。

### 3.3 反馈模块 `packages/nb-site-feedback`（新）

照 `nb-site-telemetry` 的形状：`index.ts` 里的 `createFeedbackModule(options)`，以及 `migrations.ts`、`config.ts`、`store.ts`、`ingest.ts`、`admin.ts`、`purge.ts`、`backup.ts`。

- **库**：
  - `busy_timeout = 0`，撞锁立即回 503，同统计模块；`secure_delete = ON`。
  - 迁移 `0001_init.sql` 建四张表：
    - `survey`：`id` 主键、`state`（`draft`、`published`、`closed`）、`body`（问卷格式的 JSON，不含 `id`）、`revision`、`max_responses`、`response_count`、`created_at`、`published_at`、`closed_at`、`closes_at`；
    - `survey_id_used`：用过的 `id`，删除问卷后这里留着，id 永不复用；
    - `response`：`(survey_id, response_id)` 主键、`day`、`answers`、`environment`；
    - `tally`：`(survey_id, question_id, choice)` 主键加 `count`。单选、多选的 `choice` 是选项 id，评分是 `"1"` 到 `"5"`，文字题是 `""`。
- **写入**：同统计模块，每次写都是同步的 `BEGIN IMMEDIATE`，中间没有 `await`；记入答卷、更新 `tally`、`response_count` 加一在同一个事务里（`site.feedback` 的时序与寿命）。
  - 份数上限在事务里按当时的份数判，所以同时争最后一个名额时只有一份记入（`site.feedback` 验收 6）；
  - 删除一份答卷时，在同一个事务里把它的计数从 `tally` 减掉。
- **状态的判定**：
  - “已结束”现算，不靠定时任务翻状态：`state = closed`，或者 `closes_at` 不晚于时钟的此刻；
  - 列表、管理接口与应用的地址都经同一个 `effectiveState(row, now)`；
  - “已发布且没结束”的份数也用它算，所以过了截止时刻的问卷不占 5 份的名额。
- **应用用的两个地址**（`ingest.ts`）：校验先后照 protocol 输出 12 一条条排。
  - 请求体上限用 `hono/body-limit`，64 KiB；
  - 取清单与交答卷各用一个 `rateLimiter`，另有“每小时新答卷”的第三个，只在确定要记入时才扣（重发与拒收都不扣）；
  - 失败的回应体只有 `{"code"}`，加上 `field`；日志不带来源地址。
- **管理接口**（`admin.ts`）：
  - 每个请求先 `context.whoami(c.req.raw)`，按回答里的状态与角色判 `unauthenticated`、`forbidden`、`unavailable`。改状态的请求在写入事务开始前再问一次（`site.feedback` 输出 1），并检查来源头，规则同账号模块；
  - 响应带 `Cache-Control: no-store`；请求体上限 128 KiB；
  - 草稿的 `PUT` 与发布带 `revision`，对不上回 `stale_revision`。
- **`purge`**：每 10 分钟一次，启动后立即先跑一次。三件事：
  - 删掉问卷结束超过保留天数的逐份答卷，按批删；
  - 限流计数的 `sweep`；
  - 做一次截断式 WAL 检查点。
  - 结束了的问卷到期删掉答卷后，`tally` 不动。
- **备份**：`prepareFeedbackBackupCopy(copy)` 在副本上清空 `response` 表（`secure_delete`），问卷与 `tally` 留着，同统计模块。
- **配置**：`parseFeedbackConfig` 管五个 `NB_SITE_FEEDBACK_*` 变量，问题词只用 operations 已有的几个（`not_integer`、`out_of_range`）。

### 3.4 管理面板 `packages/nb-site-web`（改）

- **路由**：`/admin/surveys`（列表）、`/admin/surveys/:id/edit`（只给草稿）、`/admin/surveys/:id`（结果）三页，各自懒加载；`AdminShell` 的 `NAV` 在“看板”后面加一项“问卷”。
- **http**：新文件 `src/http/feedback-admin.ts`，经 `ApiCore` 调用 `FEEDBACK_API_PREFIX/admin/...`。只从 `@notnotype/nb-site-feedback-contract/constants` 导入，`tests/boundary.test.ts` 加这个包。
- **列表页**：`DataTable`、`use-admin-list.ts`，同 `CodesPage`。工具条左边写“已发布 n / 5”，右边主按钮“新建问卷”，点了先新建草稿再进出题页（设计语言“能替人做的直接做”）。
- **出题页**（决定 11，草稿 `SiteSurveyEditorDraft`）：
  - 左边编辑，右边预览。预览要用应用里的作答界面，但官方站不能依赖应用的包，所以把作答内容抽成 nb-ui 外的一个小组件包不划算（只有这两个使用者，应用一侧还要接存储与服务）。做法是：官方站里另写一份只读的预览组件 `SurveyPreview.vue`，用同样的 nb-ui 组件与第 2 轮定稿的样式；两边的样式由 Lab 截图对照，不共享代码。见第 9 节风险 3。
  - 自动保存：停顿 1.2 秒、失焦时、按 Ctrl+S 时，发整份 `PUT`。页头的一格依次显示 `已保存 HH:MM`、`保存中`、`保存失败` 加重试、`别人改过这份草稿` 加“重新读出”，并有发布前的校验摘要。版本冲突后暂停自动保存，“发布”不可用，编辑区仍能选中复制；
  - 发布前在页面上按合同包的 `checkSurvey` 校验，出错的字段在控件下预留的那一行写原因；发布前弹确认框（标题、题数、截止、上限、邀请条件、“发布后不能改题目”）；
  - 已发布满 5 份时，“发布”不可用，旁边写原因；题目只有上移、下移。
- **结果页**（草稿 `SiteSurveyResultsDraft`）：
  - 概览、每题汇总卡、逐份答卷，逐份答卷默认收起，展开后才请求第一页；
  - 删除单份、关闭、删除问卷都要确认，用现有的 `AdminConfirmDialog`；“改截止与上限”用一个小对话框；
  - 文字一律当纯文字显示。
- **文案**：进 `pages/admin/locales/zh-CN.json`，键放 `admin.surveys.*` 下。

### 3.5 nb-ui（改）

- **`Notification`**：加 `tone: "neutral"`，不画色调图标，面同浮层，动作用 `--accent-main`。
  - `useNotification.ts` 的类型与时长表加上它，时长同 info；
  - `NotificationStack` 与 `Notification.md` 同步改；
  - 工作台：`workbench/shared/contracts.ts` 的 `tone` 加 `"neutral"`，`queueTone` 映射过去，Spec `workbench.notifications` 的 tone 列表加一项（planned）。
- **`RadioGroup` 与 `CheckboxGroup`**：加 `appearance?: "plain" | "tile"`（缺省 `plain`），`RadioGroup` 另有 `"keys"`。
  - `tile`：整块可点的选项框，选中时描强调色、加 7% 的底；`columns?: 1 | 2` 控制排几列，组件不替调用方判断选项长短；
  - `keys`：横排等宽按键，圆钮视觉上藏起但仍可聚焦，焦点环画在按键上，选中时数字取强调色；
  - 尺寸与状态（禁用、出错、只读）照原有规则；同名 `.md`、Lab 场景、dom 测试一起改。

### 3.6 应用插件 `packages/neuro-book/src/plugins/feedback`（新，`nbook.feedback`）

结构照遥测插件：`plugin.ts`、`backend/`、`web/`、`shared/`、`locales/`、`testing/`。

- **`shared/contracts.ts`**：
  - 设置 `feedbackSettings = defineSettings("nbook.feedback", {invites})`；
  - 记录 `FEEDBACK_STATE = defineRecord({key: "feedback.state", scope: "user", locality: "local", version: 1, schema})`，存 surveys“副作用与数据”一节列的全部字段；
  - 远程合同：窗口取状态、交作答、取消发送、手动取清单。
- **`backend/`**：
  - **`state.ts`**：读写那条记录，每次改动都用一次 `handle.update` 写完。
    - 写入时清理：问卷离开本机清单满 30 天后只留 `id` 与状态，至多 200 份。
    - 安装日：`stateRootPredates` 现在在遥测插件里，先挪到 `src/shared/install-day.ts` 给两个插件共用。
  - **`audience.ts`**：纯函数 `eligible(survey, local, now)`，处理版本三段比较、去掉预发布后缀、认不出的取值、按服务端时间差判截止。
  - **`fetcher.ts`**：
    - 自动取：每个本机日一次，启动后随机延迟 1 到 10 分钟，前提运行中才成立时从成立起算。随机数与时钟由装配时注入；
    - 手动取：距上次成功超过 1 小时。
    - 读遥测的“基础统计”设置与告知记录，只经设置服务与存储服务，不调用遥测插件。
  - **`inviter.ts`**：
    - 判断邀请条件：14 天、本次运行、最早发布的那份，交出前再查一遍；
    - 先写“邀请过”再交给窗口，交给最近 15 分钟内有操作、在前台的窗口；
    - 前台判断：窗口端用 `document.visibilityState` 加 `hasFocus` 报给服务端插件，服务端按最近一次报告挑窗口。
  - **`sender.ts`**：
    - 确认时生成答卷编号，把组好的请求体原文与编号存进记录，存好才发；连点去重；每份问卷只有一份待发；
    - 结果按 protocol 的失败表分支：HTTP 状态与 `code` 都要对得上；
    - 退避、`Retry-After` 存下来、满 7 天的两种结局；“有没有请求发出过”在 `fetch` 调用前先写进记录。
  - 联网前提：`RELEASE_BUILD`、`PRODUCTION_INGEST_ORIGIN`、`NBOOK_TELEMETRY`，取法同遥测的 `backend/plugin.ts`。
- **`web/`**：
  - **`invite.ts`**：收到服务端插件交来的邀请，就发工作台通知（`tone: "neutral"`、`sticky`、动作“参加”）；同时报告窗口的前台状态，可以与遥测的 presence 合并成一个工作台级的服务，见第 9 节风险 4。
  - **`SurveyDialog.vue`**：第 2 轮定稿。
    - 作答一步：`RadioGroup` 与 `CheckboxGroup` 用 `tile`，评分用 `keys`，状态行写“已答 n / 共”，漏答时原地换成原因；
    - 发送一步：对照板，单独一块的环境勾选与展开，去向一行加隐私政策链接，限高的原文；
    - 结果圆章；换步有过渡动效。
    - 原文由 `shared/compose.ts` 的纯函数组出（答案、勾不勾环境、服务端插件交来的环境取值）。窗口显示它，提交时把这段原文原样交给服务端插件；服务端插件用合同包的 `checkResponse` 核对后原样存下，加上编号再发出。显示的、存的、发出的是同一段文字，只差答卷编号（surveys 输出 8、9）。
  - **`SurveySettingsPage.vue`**：设置里的“问卷”页，同第 2 轮。
  - Lab 场景登记在 `web/lab/fixtures.ts`。
- **登记**：
  - `src/manifest.ts`、`src/web/plugins.ts`（窗口插件与文案目录）、`builtin-names.ts`；
  - `server.test.ts` 里写死的插件名单（记忆里的坑：按目录挑测试碰不到，这一片要跑 `test:affected --since master`）；
  - `architecture.test.ts` 的 `PACKAGE_SIDES` 加上：合同包算 backend，它的 `/constants` 算 neutral，`nb-site-feedback` 只给测试用。
- **测试用的收件端**：`testing/ingest.ts` 照遥测的同名文件写：真实的 `createFeedbackModule` 子应用，加上 HTTP 边界上的故障点，例如回执丢失、脚本化回应。

### 3.7 隐私政策

`packages/nb-site-web/src/legal/zh-CN/privacy.md` 加“主动反馈与问卷”一节，写清：
- 收什么；
- 存在美国洛杉矶；
- 逐份答卷在问卷结束后 180 天删除，汇总长期保留；
- 可以写信要求删除，但只能按内容找；
- 备份不带逐份答卷。

改版本号，`NB_SITE_IDENTITY_TERMS_VERSION` 随之改。决定 7 说这一节与别的改动合成一版发，所以这一片只写好文件；什么时候发版由部署（w00037 t13）决定，t13 的记录里注明。

## 4. Spec 与文档改动（实施前在 master 上改）

- **`feedback/surveys.md`**：
  - 输出 5：邀请通知用中性色调（决定 10）；
  - 输出 7：作答在对话框里（决定 9）；
  - 输出 8：环境的几项在勾选框下面展开，全文同时变化；
  - 加一条：状态行平时写已答几题。
- **`site/feedback.md`**：加“管理面板”几条（planned）：
  - 三页与注意力排序；
  - 自动保存与版本冲突的显示；
  - 发布前校验；
  - 满 5 份时“发布”不可用；
  - 逐份答卷收起、展开后才取。
- **`site/operations.md`**：
  - 模块列表加反馈（库与锁 planned 已写）；
  - `ModuleContext` 的 `whoami` 转接不是公开合同，只写进 `module.ts` 的注释。
- **`workbench/notifications.md`**：tone 加 `neutral`（条目级 planned）。
- **`docs/modules/monorepo-boundaries.md`**：登记两个新包。
- 实施完成后补实现合同与证据，晋升 implemented：逐条核对，按 writing-specs 第 6 步。

## 5. 切片

| 片 | 内容（第 3 节） | 提交边界 | 自跑验证 |
|---|---|---|---|
| S1 | 合同包（3.1） | 新包、`bun install` | 包的 `bun test`、`typecheck` |
| S2 | 入口的 `rateLimiter`、`whoami`（3.2），统计模块改用 | 入口与统计模块 | `nb-site-server`、`nb-site-telemetry` 的测试；合同测试里统计与账号的用例 |
| S3 | 反馈模块：库、迁移、记入、两个地址、`purge`、备份、配置、装配（3.3） | 新包加 `modules.ts` | 包的单测（store 的事务、份数上限、去重、`effectiveState`）；合同测试 `feedback-ingest.test.ts`（子代理写，第 8 节） |
| S4 | 反馈模块：管理接口（3.3） | `admin.ts` | 合同测试 `feedback-admin.test.ts`（子代理）；`site.feedback` 验收 1 到 6 |
| S5 | nb-ui：`neutral`、`tile`、`keys`（3.5），工作台的 tone | nb-ui 与工作台 | nb-ui 的 dom 测试与 Lab 场景；工作台通知的测试 |
| S6 | 应用插件后端（3.6 的 `backend/`、`shared/`、登记） | 插件后端 | 纯逻辑单测（`audience`、`state` 的清理、`sender` 的结果分支）；服务端插件级 smoke（surveys 验收 1）；`test:affected --since master` |
| S7 | 应用插件窗口（3.6 的 `web/`） | 插件窗口 | dom 测试；Lab 场景；e2e（子代理，surveys 验收 2 到 4）；开发服务上点一遍 |
| S8 | 管理面板三页（3.4） | nb-site-web | dom 测试；`e2e/surveys.e2e.ts`（子代理，用 `fake-api`）；`build.test.ts`、`boundary.test.ts` |
| S9 | 隐私政策（3.7）、Spec 晋升、证据 | 文档 | `docs:check`；`NB_SITE_RELEASE=1` 构建 |

S5 与 S1 到 S4 互不依赖，可以穿插着做；S6 依赖 S1 与 S3（测试收件端），S7 依赖 S5 与 S6，S8 依赖 S1、S4、S5。

## 6. 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| `feedback.protocol` 输出 1 到 12、验收 1、2 | `nb-site-contract-tests/src/feedback-ingest.test.ts`（逐条输出，校验先后一张表）；合同包的表驱动单测覆盖格式规则 |
| `site.feedback` 输出 1 到 15、验收 1 到 6 | `feedback-admin.test.ts`、`feedback-ingest.test.ts`；验收 2 用测试控制入口拨时钟并触发 `purge`；验收 4 检查进程输出里没有来源地址；验收 5 把库的目录改成只读 |
| `site.feedback` 管理面板（新加的几条） | `nb-site-web/e2e/surveys.e2e.ts` |
| `site.operations` 模块列表、备份去掉答卷 | `operations.test.ts` 补一格：备份副本里没有逐份答卷 |
| `feedback.surveys` 输出 1 到 4、11 到 13 | 服务端插件级测试 `plugins/feedback/backend/*.test.ts`，用真实收件端加手动时钟 |
| `feedback.surveys` 输出 5（邀请的条件与交出） | `inviter.test.ts` 加验收 3、4 的 e2e |
| `feedback.surveys` 输出 6 到 10 | e2e `feedback-surveys.e2e.ts`（验收 2）；dom 测试管状态行、漏答只标题干、环境勾选的联动 |
| `feedback.surveys` 验收 1 | `backend/smoke.test.ts`（回执丢失、重启后用同一编号重发、服务端只记一份） |
| `workbench.notifications` 的 `neutral` | 工作台通知的现有测试加一格 |

## 7. 验证

- **端到端**：
  - S3 之后在本机起 `nb-site serve`（临时数据目录），用 curl 取清单、交答卷；
  - S7 之后在开发服务上走一遍：起一个本地反馈模块当收件端，用开发构建配的地址收到邀请、作答、提交；断开收件端看到“已保存，稍后自动发送”，恢复后自动交上；
  - S8 之后在 nb-site 的开发服务上走一遍出题、发布、看结果。
- **合入前跑一次的 e2e**：
  - 应用：`feedback-surveys.e2e.ts`、`telemetry-notice.e2e.ts`、`telemetry-settings.e2e.ts`。后两个是因为 S6 挪了安装日与出口的共用代码，S5 改了通知；
  - 官方站：`surveys.e2e.ts`、`admin-lists.e2e.ts`。后者是因为加了导航项。
  - 共 5 个文件，不超过 8 个。
- **实施中改动后**：只重跑覆盖改动的那个文件。
- **开工前基线**：在分支起点把上面 5 个文件里已有的 3 个各跑一遍，记作基线。
- **未验证的边界**：
  - 真实的生产收件地址：t13 才有；
  - 收件端前面反向代理的行为：部署前置；
  - Windows 上的安装日取法：遥测已有同样的做法，没有单独验。

## 8. 测试分工

- **主会话写**：业务代码；合同包的表驱动单测；store 的事务与份数上限；`audience`、`state` 清理、`sender` 结果分支的纯逻辑单测；服务端插件级的 smoke。
- **Sonnet 子代理**：在自己的 worktree 里，从 Work 分支开，只改测试、辅助函数与 Lab 场景；不读主会话的实现，只照 Spec 与本节约定写。分三段派：
  1. S1 交付后：`feedback-ingest.test.ts`、`feedback-admin.test.ts` 与 `testing/feedback.ts` 辅助函数，S3、S4 做完后跑；
  2. S6 交付后：应用的 `feedback-surveys.e2e.ts` 与 `e2e/support/feedback.ts`；
  3. S8 开工时：官方站的 `surveys.e2e.ts` 与 `fake-api.ts` 的反馈部分。
- **e2e 要用的属性**（两边照同一份写）：
  - 应用：
    - `data-feedback-invite`：邀请通知；
    - `data-feedback-dialog="answer|preview|done|pending|closed|full|failed"`：作答对话框与它的步骤或结果；
    - `data-feedback-question="<题 id>"`，漏答时加 `data-missing`；
    - `data-feedback-env-toggle`、`data-feedback-raw`：发送一步的环境勾选与原文；
    - `data-feedback-status`：状态行；
    - `data-feedback-settings`：设置页；
    - `data-feedback-survey="<id>"`、`data-state="open|pending|done|ended|unconfirmed"`：设置页里的一份问卷；
    - `data-feedback-cancel`：取消发送。
  - 官方站：
    - `data-site-page="surveys|survey-edit|survey-results"`；
    - `data-survey-save-state="saved|saving|failed|stale|invalid"`；
    - `data-survey-question-card="<序号>"`；
    - `data-survey-publish`；
    - `data-survey-quota`；
    - `data-survey-responses="collapsed|open|purged"`；
    - `data-survey-response="<编号>"`。

## 9. 不做与风险

- **不做**：
  - 主动反馈与诊断报告（决定 1）；
  - 按答案跳题；
  - 题目的拖动排序与复制；
  - 管理操作写审计；
  - 英文的管理面板文案（站点目前只有中文）。
- **风险 1：`whoami` 转接的时序**。模块建好时站点应用还没装好；转接函数在请求期间才被调用。用一条入口测试兜底：反馈模块的管理接口在真实进程里经转接得到 `unauthenticated` 与 `forbidden`，用的是真实账号模块，不是替身。
- **风险 2：挪动限流代码**。统计模块的限流行为不能变：统计的限流单测与合同测试里 429 的用例照旧要过，挪动单独一个提交。
- **风险 3：出题页的预览与应用的对话框分开实现，可能走样**。两边都按第 2 轮定稿画。S8 收口时把出题页预览与应用对话框各截一张图，放在一起对照；差得多就把预览改成只给结构，不追求像素一致。
- **风险 4：“前台且最近有操作”的窗口判断**。遥测的 presence 只报有没有操作，不报前台。如果放进工作台级的服务，遥测与问卷可以共用，但要改遥测；第一版只在问卷插件里报前台加操作，与遥测不合并，记成后续。
- **风险 5：应用记录的大小**。本机清单至多 5 份，每份至多 64 KiB；待发答卷每份至多 64 KiB；清理后的状态至多 200 份。记录有上限，写进 schema 的注释。

## 10. 待确认

1. 限流与“问身份”放进 `ModuleContext`，并让统计模块改用（第 2 节）。统计看板（t11）以后直接用这条转接。
2. 出题页的预览在官方站里另写一份，不与应用共享组件代码（3.4、风险 3）。
3. 窗口的前台判断第一版只在问卷插件里做，不与遥测的 presence 合并（风险 4）。
4. 隐私政策这一片只写好文件、改版本号，发版时机交给 t13（3.7）。
