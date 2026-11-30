# t04 调查问卷：实施计划

第 3 稿（2026-11-30）：第 2 稿之后 omp 的后端审查回来，处理见第 12 节。第 2 稿：第 1 稿经开发者确认后，做了设计审查。Opus 审后端，提了 17 条；Sonnet 审前端，提了 19 条，全部成立，按第 11 节的处理表改成这一稿。Spec 的相应修订已提交（c13ce43e3）。omp 的后端审查回来后另处理。

## 1. Context

- **要做的**：应用里的调查问卷，开发者 2026-11-24 提出。分三块：
  - 官方站新加的“反馈”模块：出题、发布、收件、汇总；
  - 管理面板里的问卷三页；
  - 应用里的插件 `nbook.feedback`：取清单、邀请、作答、确认、发送与重发。
- **合同**（planned）：
  - [`feedback.protocol`](../../../../../docs/specs/feedback/protocol.md)：应用与官方站之间的两个地址；
  - [`feedback.surveys`](../../../../../docs/specs/feedback/surveys.md)：应用一侧；
  - [`site.feedback`](../../../../../docs/specs/site/feedback.md)：服务端、管理接口与管理面板；
  - [`site.operations`](../../../../../docs/specs/site/operations.md)：库、锁、备份与路由；
  - [`workbench.notifications`](../../../../../docs/specs/workbench/notifications.md) 输出 19：中性色调。
- **已定的决定**：[Task README](README.md) 的决定 1 到 11。
  - 静态稿在 Lab 草稿区 `packages/neuro-book/src/plugins/lab/web/drafts/w00053-t04/`，`R2` 结尾的组件是应用一侧，`Site` 开头的是管理面板。
  - 第 1 稿第 10 节的四项开发者 2026-11-30 确认了（“可以”）。其中第 1 项（限流的放法）审查后建议改，见第 10 节。
- **工作方式**：
  - 代码在 worktree `.worktree/w00053-t04`（分支 `t04/surveys`）里写；Spec 与 Task 记录只在 master 上改。
  - 按切片提交，每片自己跑完验证；收口时合入 master。
  - 主会话写业务代码与纯逻辑单测，黑盒的合同测试与 e2e 交 Sonnet 子代理（第 8 节）。
- **部署前置**（写进 w00037 t13，不在本 Task 做）：
  - 隐私政策“主动反馈与问卷”一节先上线，再发第一份问卷；
  - 收件主机就是遥测写入口；
  - `PRODUCTION_INGEST_ORIGIN` 在 t13 填上。

## 2. 技术选型

| 问题 | 选用 | 理由；否决了什么 |
|---|---|---|
| 服务端框架、库 | Hono 子应用、bun:sqlite、纯 SQL 迁移 | 同账号与统计模块（ADR 0059） |
| 格式规则 | 合同包分两层：`./rules` 子路径是不依赖 TypeBox 的规则函数，主入口是 TypeBox schema 加“先 schema 再规则”的检查 | 照账号合同包 `field-rules.ts` 的分层。两个前端（管理面板、应用窗口）只能导入不带 TypeBox 的子路径（`nb-site-web/tests/boundary.test.ts`、`build.test.ts`；应用的 `architecture.test.ts`）。否决：两端各写一份 |
| 字符数 | 规则函数按码点数；schema 用带 `u` 标志的 pattern，不用 `minLength`、`maxLength` | TypeBox 的长度关键字数的是字素（账号合同包 `fields.ts` 文件头记过这件事） |
| 限流 | **待确认（第 10 节）**：新的 private 小包 `nb-site-rate-limit`，统计模块与反馈模块都改用它 | 审查指出原方案（挪进入口、经 `ModuleContext` 给出）有两个代价：模块包的测试从此拿不到真的限流器，只能用替身；反馈要“先判后扣”，入口那份只有 `take`。ADR 0059 决策 2 允许模块依赖通用包；private 包不发 npm，代价是一个 `package.json` 与边界文档一行。账号模块自己那份（带 check/commit）本 Task 不动，记为后续 |
| 问身份 | `ModuleInstance` 加一个可选的 `whoami` 出口，只有账号适配器填；`serve` 建完全部实例后，把它接到每个 `ModuleContext.whoami` 背后的转接函数上 | ADR 0059 决策 5 写的是进程内调用同一个处理函数。原方案（用 `app.request` 把请求发进站点应用）要伪造 `c.env`、每次多写一行请求日志，账号模块不在时回 404 而不是 503。转接函数每次运行一份，不是模块级变量；还没接上时回 503 |
| 应用的网络出口 | 把遥测 `backend/egress.ts` 里的 `Retry-After` 解析与有上限的读取抽到 `src/backend/egress.ts`，两个插件共用 | 只由后端引用、用到 `Buffer` 与 `fetch`，按 `packages/neuro-book/AGENTS.md` 放 `src/backend/`，不放 `src/shared/` |
| 作答的选项框 | nb-ui `RadioGroup`、`CheckboxGroup` 加 `variant?: "plain" \| "tile"` | 决定 10。nb-ui 的外观一律叫 `variant`（`appearance` 专指明暗模式） |
| 评分按键 | nb-ui `SegmentedControl` 加 `variant: "keys"`（分开的等宽按键） | 它本来就是单选组，有方向键、等宽、只读、停用的规则；否决给 `RadioGroup` 加藏圆钮的外观（同一件事两套实现）。ui-development-spec 4.2 节的分工补一句：1 到 5 分这类等距刻度也用它 |
| 邀请的外观 | nb-ui `Notification` 与工作台通知加 `tone: "neutral"` | 决定 10 |
| 截止时刻的输入 | nb-ui `DateInput`（日期）加一个“时:分”的 `Input`，按浏览器本地时区输入与显示，提交时转成协议的 UTC 写法 | nb-ui 没有日期时间控件；不为一处引入新控件 |

## 3. 关键设计

### 3.1 合同包 `packages/nb-site-feedback-contract`（新）

照 `nb-site-telemetry-contract` 与 `nb-site-identity-contract` 的形状。三个出口：主入口、`./constants`、`./rules`。后两个不导入 TypeBox；`constants.test.ts` 照统计合同包，检查它们不带 TypeBox。

- **`./constants`**：
  - 路径：`FEEDBACK_API_PREFIX = "/api/feedback/v1"`（管理接口在它下面的 `admin/`）、`FEEDBACK_INGEST_PREFIX = "/feedback/v1"`、`FEEDBACK_PATHS`；
  - 上限：`RESPONSE_MAX_BYTES`、`SURVEY_MAX_BYTES`、`MAX_QUESTIONS`、`TEXT_BUDGET`、`MAX_PUBLISHED`、`CLOSES_WITHIN_DAYS` 等；
  - 失败码；
  - 类型的 `export type`。
- **`./rules`**（纯函数，两个前端与两个后端共用）：
  - `codePointLength`、`isWellFormed`；
  - `surveyIssues(survey, mode)`：返回**全部**出问题的点分路径与原因码，不只第一个。
    - `mode` 分三种：`"draft"` 只查上界与写法（site.feedback 第 58 行修订后）；`"publish"` 查完整格式，带上 `id` 再算 64 KiB，截止时刻要在发布时刻与之后 90 天之间，需要传 `now`；`"client"` 同 `publish`，但不查截止时刻的下界。
    - 认不出的 `kind` 与 `audience` 条件单独返回 `unknown`，与“不合格”分开。
  - `answerIssues(question, answer)`、`responseIssues(survey, response)`：按题型判答案（码点、首尾空白、控制字符、`maxChoices`）。
  - 呈现规则：`choiceColumns(options)`，选项都不超过 8 个字且至少 4 个时排两列；`multiHint(question, chosen)`，生成“最多选 n 项”或“已选 n / 上限”。应用的作答对话框与管理面板的预览都调用这两个函数，规则只有一份。
- **主入口**：
  - TypeBox 的 `SurveySchema`、`ResponseSchema`、管理接口各请求与响应的 schema；
  - `checkSurvey(value, mode, now?)` 与 `checkResponse(survey, body)`：先 schema 再规则。
  - 多余字段：`client` 模式忽略（protocol 前向兼容）；管理接口与答卷拒收（服务端只收它认识的字段）。
- **管理接口的响应形状**（对照 site.feedback 修订后的接口表）：
  - 列表：分页、`anchor`、`counts.publishedActive`；
  - 详情：份数与上限、`revision`、`publishedActive`、`responsesDeletedAt`、`responsesRetainUntil`；
  - `PUT` 回新的 `revision`；
  - 汇总：每题每个取值的次数，加每题作答份数；
  - 逐份答卷：`anchor` 是服务端日。
  - 分页的写法在本包里另写一份（不导入账号合同包），合同测试拿账号的列表接口与本包的列表接口各跑一遍同样的翻页用例，对齐形状。
- **测试**：表驱动，按三种模式各一组，每条规则各一格合格、一格不合格。要包括：码点与代理码点、紧凑写法刚好 64 KiB 与多 1 字节、带上 `id` 后刚好越界、草稿模式下空标题合格而发布模式下不合格。

### 3.2 进程入口 `packages/nb-site-server` 与限流包（改、新）

- **`nb-site-rate-limit`**（新，private；待确认）：
  - 从统计模块的 `rate-limit.ts` 搬来：10 分钟对齐的窗口、IPv6 按 /64 与 /48 合计、来源个数上限、`sweep`；
  - 再加账号那份的两步用法 `check(source) → {allowed, retryAfterSeconds, commit()}`，原来的 `take(source)` 就是 check 加 commit；
  - 窗口长度由调用方给，所以“每小时新答卷”是另一个窗口为 1 小时的实例；
  - 测试跟着代码一起搬。
- **统计模块**：
  - 改用这个包，行为不变；
  - `ingest.ts` 里给“取不到来源地址”的日志节流用的窗口常量，从包里导入；
  - 包内测试与应用的遥测测试收件端照旧用真的限流器。
- **`module.ts`**：
  - `ModuleInstance` 加 `whoami?: (request: Request) => Promise<Response>`；
  - `ModuleContext` 加 `whoami(request): Promise<Response>`。
- **`serve` 的装配**：
  - 每次运行建一个转接对象，起初回 503 `unavailable`；
  - 建完全部实例后，若有实例给了 `whoami`，就把转接指向它；
  - 停止时在 `close()` 之前断开，再回 503。
  - 一个进程里至多一个实例给 `whoami`，多了启动失败。
  - 单测：没有账号模块时回 503；有时回账号的原样回应；停止后回 503。
- **`modules.ts`**：
  - 账号适配器返回 `whoami: module.whoami`；
  - 加 `feedback` 条目：`surfaces: ["site", "ingest"]`；两个 mount，站点上的 `FEEDBACK_API_PREFIX` 与写入口主机上的 `FEEDBACK_INGEST_PREFIX`；`prepareBackupCopy: prepareFeedbackBackupCopy`。
- 锁文件 `feedback.lock`、库 `feedback.db`：照现有做法按模块名得出。

### 3.3 反馈模块 `packages/nb-site-feedback`（新）

文件照统计模块：`index.ts`（`createFeedbackModule`）、`migrations.ts`、`config.ts`、`store.ts`、`ingest.ts`、`admin.ts`、`purge.ts`、`backup.ts`、`testing/module.ts`。

- **库**：`busy_timeout = 0`、`secure_delete = ON`，同统计模块。迁移 `0001_init.sql`：
  - `survey`：`id` 主键、`state`、`body`（问卷格式的 JSON，不含 `id`）、`revision`、`max_responses`、`response_count`、`created_at`、`published_at`、`closed_at`、`closes_at`、`responses_deleted_at`；
  - `survey_id_used`：`id` 永不复用；
  - `response`：`(survey_id, response_id)` 主键、`day`、`answers`、`environment`，声明 `WITHOUT ROWID`，库里不留到达先后（site.feedback 的不承诺）；按 `(survey_id, day DESC, response_id)` 建索引给翻页用；
  - `tally`：`(survey_id, question_id, choice)` 主键加 `count`。`choice` 是选项 id 或 `"1"` 到 `"5"`，另有固定的 `"*"` 行，记这道题的作答份数。
- **记入答卷**：一个同步函数，从 `BEGIN IMMEDIATE` 到 `COMMIT` 中间没有 `await`，顺序与 protocol 输出 12 修订后的一致。
  1. 进事务之前：内容类型、来源地址、10 分钟额度 `take`、请求体上限、JSON 与两个编号的写法；
  2. 进事务后：问卷在不在（404）→ 编号已记入（200 重发）→ 已结束（410）→ 收满（409）→ 其余字段（400）→ 每小时额度 `check`，不过就回滚并回 429，过了就写入，再 `commit()` 计入额度 → `COMMIT`。
  - 写入是：`response` 一行，`tally` 各行加一（含 `"*"`），`response_count` 加一。
  - 撞锁（`SQLITE_BUSY`）回 503，这时还没扣每小时额度。
- **删除一份答卷**：同一事务里删 `response` 行，`tally` 与 `"*"` 各减一，`response_count` 减一。
- **`purge`**：
  - 删到期答卷时只删 `response` 行，`tally` 与 `response_count` 不动，删完一份问卷的答卷就写 `responses_deleted_at`；
  - 两个限流实例的 `sweep`；
  - 一次截断式 WAL 检查点；
  - 每 10 分钟一次，启动后立即先跑。
- **状态的判定**：`effectiveState(row, now)` 现算“已结束”（已关闭，或 `closes_at` 不晚于此刻）；列表、`publishedActive`、两个应用地址、`PATCH` 与关闭都用它。
- **应用的两个地址**：
  - `GET surveys` 带 `Cache-Control: no-store`；
  - 失败体只有 `{"code"}` 加 `field`；日志不带来源地址。
- **管理接口**：
  - 每个请求先 `context.whoami(c.req.raw)`；改状态的请求检查来源头（同账号模块），并在进写入事务前的最后一步再问一次；
  - 响应 `no-store`，请求体上限 128 KiB；
  - `PUT` 与发布带 `revision`，`PUT` 回新的 `revision`；
  - 发布用 `checkSurvey(body, "publish", now)`，`validation_failed` 带全部出问题的字段；
  - 草稿的 `POST` 与 `PUT` 用 `"draft"` 模式。
- **备份**：`prepareFeedbackBackupCopy` 在副本上清空 `response` 表，`survey`（含 `survey_id_used`）与 `tally` 留着。
- **配置**：`parseFeedbackConfig` 管五个变量；保留天数在 7 到 180 之间（site.feedback 第 134 行已改成一致）。

### 3.4 管理面板 `packages/nb-site-web`（改）

- **路由与导航**：
  - 路由名 `admin-surveys`（列表）、`admin-survey-edit`（`/admin/surveys/:id/edit`）、`admin-survey`（`/admin/surveys/:id`），各自懒加载；
  - `data-site-page` 取路由名；
  - `AdminShell` 的 `NAV` 在“看板”后加“问卷”，它的当前项按前缀匹配，两个子页里也亮着；`AdminShell.dom.test.ts` 的 NAV 表跟着改。
- **路由与状态对不上时**：
  - 已发布或已关闭的问卷打开出题页，换成结果页（`replace`）；草稿打开结果页，换成出题页；
  - `not_found` 时回列表，页脚状态行写“这份问卷已经不在了”；
  - 发布成功后换成结果页（`replace`），免得后退回到不能再编辑的出题页。
- **http 与失败文案**：
  - 新文件 `src/http/feedback-admin.ts`；只导入 `@notnotype/nb-site-feedback-contract` 的 `./constants` 与 `./rules`，`boundary.test.ts` 加这两项；
  - `FailureOwner` 加 `feedback`，`errors.feedback.<码>` 进站点目录，`catalog.test.ts` 的 `OWNERS` 加一项；
  - `use-admin-list.ts` 与 `form-feedback.ts` 的拥有者改成参数（缺省 `identity`），问卷各页传 `feedback`。
- **列表页**：`use-admin-list` 加 `DataTable`，同 `CodesPage`。
  - 工具条左边“已发布 n / 5”，取自 `counts.publishedActive`，满 5 份时用警告色；
  - 右边“新建问卷”：点了按钮进入加载态，连点只发一次；新建成功换成出题页，失败写在页脚状态行；
  - 空标题的草稿显示“未命名问卷”。
- **出题页**（决定 11，草稿 `SiteSurveyEditorDraft`）：
  - **保存**：一条保存队列，同一时刻至多一个 `PUT` 在途，期间的改动合进下一次，用上一次回应的 `revision`。触发点：停顿 1.2 秒、失焦、Ctrl+S。
  - **保存状态格**的优先级：`stale_revision` > 保存失败 > 发布前的校验摘要 > 保存中 > 已保存 `HH:MM`。
  - **版本冲突后**：停掉队列；“发布”不可用；编辑区仍能选中复制；“重新读出”在本地有没存上的改动时先确认。
  - **离开**：路由离开前先冲一次队列；冲失败或处于冲突状态时，用路由守卫加 `beforeunload` 拦下。
  - **发布**：先冲队列；再用 `surveyIssues(..., "publish")` 在页面上校验，出错的字段在控件下预留的那一行写原因（`data-survey-error="<路径>"`）；通过后弹确认框，写标题、题数、截止、上限、邀请条件与“发布后不能改题目”。
  - **满 5 份**：详情的 `publishedActive` 达到 5 时，“发布”不可用，旁边写原因。
  - **编号**：题与选项的 id 由页面生成，题是 `q<n>`、选项是 `o<n>`（选项整份草稿共用一个计数），n 取这份草稿里已用过的最大号加一，所以删了再加也不会撞号；上移、下移不改 id。
  - **截止时刻**：见第 2 节；控件下面常驻“至多发布后 90 天”。
  - **右栏预览**：
    - `SurveyPreview.vue` 在官方站另写一份（第 1 稿第 10 节第 2 项）。
    - 版式照第 2 轮定稿，排列与提示用 `./rules` 的 `choiceColumns`、`multiHint`。
    - 根元素加 `inert` 与 `aria-hidden`；按钮画成不可操作的样子；预览里只有一个主按钮的样子，不与页头的“发布”同时成为真按钮。
    - 文案键与应用插件里对应的键同名，加一条测试比对两边的键集合。
  - **窄窗口**：主区窄于 1100 像素时（1024 宽的窗口），预览收进右边的 `Drawer`，页头多一个“预览”按钮；1440 宽时两栏并排。e2e 两个宽度都跑。
- **结果页**（草稿 `SiteSurveyResultsDraft`）：
  - 概览三格：份数与上限，截止或结束，逐份答卷留到哪天（`responsesRetainUntil`）或已删除（`responsesDeletedAt`）；
  - 每题汇总：分母用 `"*"` 的作答份数；
  - 逐份答卷默认收起，展开时才取第一页；已删除时只有一行说明、不能展开；
  - 删除单份、关闭、删除问卷用 `AdminConfirmDialog`，成功后重取详情、汇总与当前页；当前页删空了，就按 `use-admin-list` 的越界规则退一页；
  - “改截止与上限”用一个小对话框；
  - 文字一律当纯文字显示。
- **文案**：键放 `pages/admin/locales/zh-CN.json` 的 `admin.surveys.*` 下。

### 3.5 nb-ui 与工作台通知（改）

- **`Notification` 的 `neutral`**：
  - 不画色调图标；文字顶格，因为它是一条独立的邀请，不与同一叠里别的通知对齐；
  - 不染底，面同浮层；动作取 `--accent-main`；
  - `useNotification.ts` 的类型与时长表加上它，时长同 info；`NotificationStack`、`Notification.md` 跟着改。
- **工作台**：
  - `workbench/shared/contracts.ts` 的 `tone` 加 `"neutral"`，`queueTone`、`durationOf` 跟着改；
  - 通知中心视图 `WorkbenchNotificationsView.vue` 的 `TONE_ICON` 里 neutral 不给图标，图标那一格空着、照样占位（Spec 输出 19）；它的 Lab 夹具加一条 neutral。
- **`RadioGroup`、`CheckboxGroup` 的 `variant: "tile"`**：
  - 整块可点的选项框，选中时描强调色、加 7% 的底；
  - 另有 `columns?: 1 | 2`，只在 `tile` 下有用，类型上用联合类型表达；组件不替调用方判断选项长短。
  - 键盘：两列时 `orientation` 不设，上下左右都按 DOM 顺序线性移动，`.md` 里写明（Reka 的 RovingFocus 在没设方向时两个方向的键都认）。
  - 出错：`tile` 下 `invalid` 只写 `aria-invalid`，不描红，题干由调用方标色（决定 8）。
  - 组名：组根接受 `aria-labelledby`。
- **`SegmentedControl` 的 `variant: "keys"`**：分开的等宽按键，选中时描强调色、数字取强调色；语义、键盘、只读、停用沿用原组件。ui-development-spec 4.2 节与 `SegmentedControl.md` 补上“等距刻度”的用法。
- **验证**：
  - 三个组件的 `.md`、Lab 场景（含英文场景、390 宽）、dom 测试；
  - 收口跑 `test:affected --since master`：`RadioGroup`、`CheckboxGroup` 在 nb-form、nb-agent-ui、dev-panel、models 与 plot 插件、nb-site-web 都有使用方；
  - 外观表照 `SegmentedControl.md` 的做法，三个主题乘亮暗截一张。

### 3.6 应用插件 `packages/neuro-book/src/plugins/feedback`（新，`nbook.feedback`）

结构照遥测插件：`plugin.ts`、`backend/`、`web/`、`shared/`、`locales/`、`testing/`。

- **`shared/contracts.ts`**：
  - 设置 `feedbackSettings`（只有 `invites` 一项）；
  - 记录 `FEEDBACK_STATE = defineRecord({key: "feedback.state", scope: "user", locality: "shared", version: 1, maxBytes: 1 MiB, schema})`。必须是 `shared`，服务端入口才打不开 `local` 的记录。
  - **大小的上界**：清单至多 5 份 × 64 KiB；待发答卷至多 5 份（surveys 已知限制）× 64 KiB，存成原文字符串，按紧凑写法算，转义一层后也小于 70 KiB；离开清单的问卷只留 `id` 与状态，至多 200 份 × 约 80 字节；其余字段不到 1 KiB。合计约 700 KiB，小于 1 MiB。这个算式写进 schema 的注释。
  - 远程合同：
    - `state()`：窗口要画的整份状态；
    - `submit(surveyId, rawBody)`、`cancel(surveyId)`、`refresh()`；
    - `reportPresence(report)`：前台报告；
    - 事件 `changed`，载荷是整份状态。窗口先订阅再读，断开重连后（`onResync`）重读，同遥测的 `notice.ts`。
- **`backend/`**：
  - 插件由 `createFeedbackBackendPlugin(params)` 建出，`params` 里有发行标记、收件地址、随机数、时钟。产品装配传真实值，e2e 的探针服务端传发行标记与测试收件端的地址（surveys 验收 2 修订后）。
  - **`state.ts`**：读写那条记录，每次改动一次写完；写入时清理（离开清单满 30 天只留 `id` 与状态，至多 200 份）。
  - **安装日**：遥测的 `stateRootPredates` 改造成 `src/backend/install-day.ts` 的 `earliestStateRootTime(root): number | null`，返回最早的时刻；遥测改成“最早时刻早于今天就记 older”，行为不变，它的用例照跑。取的时刻是创建与修改时间里较早的那个，同遥测；Spec 写的是“修改日期”，晋升时按实现改成“创建或修改日期里较早的”。
  - **`audience.ts`**：纯函数 `eligible(survey, local, now, skew)`。
  - **`fetcher.ts`**：
    - 自动取：每个本机日一次，启动后随机延迟 1 到 10 分钟；
    - 手动取：距上次成功超过 1 小时；
    - 遥测的“基础统计”设置与告知记录，只经设置服务与存储服务读。
  - **`inviter.ts`**：
    - 判断邀请条件；
    - 等合格窗口：服务端按收到报告的时刻记录每个窗口，报告超过 90 秒（窗口在前台时每 60 秒续报一次）或连接断开就不算；
    - 有合格窗口时，再查一遍条件 → 写“邀请过”与时刻 → 交给那个窗口。
  - **`sender.ts`**：
    - `submit` 用 `checkResponse` 核对原文，不合格回“提交失败”；生成编号，原文加编号存为待发的答卷，存好才发；同一份问卷已有待发的，回现有状态；已有 5 份待发的，回“提交失败”。
    - 发送前，在同一次 `update` 里把这份记成“可能发出过”；`fetch` 以**已知的建立连接之前的失败**结束时，在下一次 `update` 里撤回。
      - 这类失败包括：代理选不出路、DNS 解析失败、连接被拒、打不开套接字。先在 Bun 上实测各自的错误码，以及走代理时的表现，分类表写进注释，每类一格单测。
      - 拿不准的一律算“发出过”。超时、读一半断开、拿到任何回应，都保留“发出过”。
    - 结果按 protocol 的失败表分支，HTTP 状态与 `code` 都要对得上。
    - 其余：`Retry-After` 给出的时刻存下；退避；满 7 天时按两种结局处理；联网前提不满足时不发。
- **`web/`**：入口文件在后端 tsc 的范围里，碰 DOM 时从 `globalThis` 取，同 `presence.ts`。
  - **`invite.ts`**：
    - 收到交来的邀请，发工作台通知：`tone: "neutral"`、`sticky`、动作“参加”；
    - 前台报告：`focus`、`blur`、`visibilitychange`、指针与键盘输入都触发一次报告（输入节流到每分钟一次）；在前台时每 60 秒续报；载荷是窗口 id、是否在前台、最近一次输入的时刻（服务端只当作“有过输入”，时刻按服务端收到的算）。
  - **对话框的宿主**：
    - 工作台页面经 `workbench.overlays` 贡献一个宿主，设置窗口的“问卷”页自己挂一个；两处共用同一个 `SurveyDialog.vue`；
    - “当前作答中的问卷”是窗口内的状态，不跨窗口。
  - **`SurveyDialog.vue`**：第 2 轮定稿。状态与版式：

    | 状态 | 版式 | 按钮 | 焦点 |
    |---|---|---|---|
    | 作答 | 题目；状态行写“已答 n / 共”，漏答时原地换成原因 | 关闭、下一步 | 第一题；被拦下时到第一道漏答的题 |
    | 发送一步 | 对照板、环境勾选块、去向行、原文 | 上一步、提交 | 对照板之前 |
    | 提交中 | 同发送一步，内容不可改 | 提交（加载态），上一步与关闭不可用 | 不动 |
    | 已提交 | 圆章（成功色、勾）、“已提交，谢谢”、问卷名 | 完成 | 完成 |
    | 待发送 | 圆章（警告色、钟）、“已保存，稍后自动发送” | 完成 | 完成 |
    | 已结束、已收满 | 圆章（淡色、减号）、“这份问卷已经结束”或“已经收满” | 完成 | 完成 |
    | 提交失败 | 圆章（危险色、感叹号）、“提交失败” | 重新作答、关闭 | 重新作答 |

    - 外框高度：从作答到结果，按 `--motion-dialog` 过渡到结果的高度，不跳变。
    - 关闭（“关闭”、Esc、遮罩）：丢弃没确认的作答（Spec 输出 7）；有已写的文字回答时先确认“放弃作答？”，那些文字找不回来。
    - 可访问性：
      - 每道题的组用 `aria-labelledby` 指向题干；评分两端的说明词用 `aria-describedby`；
      - 漏答时组上写 `aria-invalid`，同时题干变色；
      - 收起的环境块加 `inert`；
      - “已答 n”那一段设 `aria-live="off"`，只有漏答的原因会播报。
    - 字数按码点算（`./rules`），文字题不设 `maxlength`；超出时计数变成危险色，下面写原因，不能进入下一步。
    - 原文由 `shared/compose.ts` 组出。窗口显示它，提交时原样交给服务端插件；服务端插件核对后原样存、加编号发出（surveys 输出 8、9）。
  - **`SurveySettingsPage.vue`**：第 2 轮定稿。
    - 按 `changed` 重画，所以后台重发成功后“待发送”自己变成“已提交”；
    - “取消发送”在服务端插件那边判断：已经发出过的回“不能取消”，界面刷新；
    - 联网提示、“暂时取不到新的问卷”、“现在没有问卷”都有属性（第 8 节）。
- **登记**：
  - `src/manifest.ts`、`src/web/plugins.ts`、`builtin-names.ts`；
  - `server.test.ts` 写死的插件名单：这一片要跑 `test:affected --since master`；
  - `architecture.test.ts` 的 `PACKAGE_SIDES`：合同包主入口算 backend，`./constants` 与 `./rules` 算 neutral，`nb-site-feedback` 只给测试用。
- **测试用的收件端**：`testing/ingest.ts` 照遥测的同名文件写：真实的 `createFeedbackModule` 子应用，限流用真的限流包、额度放宽；故障点在 HTTP 边界上（回执丢失、脚本化回应、挂住、停开）。

### 3.7 隐私政策

在 `packages/nb-site-web/src/legal/zh-CN/privacy.md` 加“主动反馈与问卷”一节，写清：
- 收什么；
- 存在美国洛杉矶；
- 逐份答卷在问卷结束后 180 天删除，汇总长期保留；
- 可以写信要求删除，但只能按内容找；
- 备份不带逐份答卷。

版本号按合入时 w00037 t13 的情况二选一：
- 新站还没上线：并进现在的 2026-12-01 版，不改版本号；
- 已经上线：隐私政策与条款两份的版本日期一起改（构建要求两份相同，`nb-site-web/build/legal-docs.ts`），并在 t13 的记录里写明 `NB_SITE_IDENTITY_TERMS_VERSION` 要在同一次部署里一起改。

## 4. Spec 与文档改动

- 已改（c13ce43e3）：
  - `site/feedback.md`：草稿只查上界；接口表；汇总加每题作答份数；输出 8 的翻页基准；输出 14 份数；输出 16 到 18 的管理面板；保留天数下限；
  - `feedback/protocol.md`：输出 12 的每小时额度；
  - `feedback/surveys.md`：输出 5、7、8、9；待发至多 5 份；验收 2 的注入；
  - `workbench/notifications.md`：tone 与输出 19。
- 实施时改：
  - `site/operations.md`：模块列表加反馈；`docs/modules/monorepo-boundaries.md`：三个新包；
  - nb-ui 的 `ui-development-spec.md` 4.2 节、三个组件的 `.md`；`docs/specs/ui/forms.md`：变体的输出条目。
- 收口：补实现合同与证据，按 writing-specs 第 6 步逐条核对后晋升。

## 5. 切片

| 片 | 内容 | 自跑验证 |
|---|---|---|
| S1 | 合同包（3.1） | 包的 `bun test`、`typecheck`、`constants.test.ts` |
| S2 | 限流包、统计模块改用、`whoami` 的出口与转接（3.2） | 限流包与入口的单测；统计模块全部测试；合同测试里统计与账号的用例 |
| S3 | 反馈模块：库、记入、两个地址、`purge`、备份、配置、装配（3.3） | store 单测（事务顺序、份数上限、去重、删除时两种减法、`effectiveState`、`WITHOUT ROWID`）；合同测试 `feedback-ingest.test.ts`（子代理） |
| S4 | 反馈模块：管理接口（3.3） | 合同测试 `feedback-admin.test.ts`（子代理）；`operations.test.ts` 的备份一格 |
| S5 | nb-ui 三种外观，工作台通知与通知中心（3.5） | dom 测试、Lab 场景、外观表；`test:affected --since master` |
| S6 | 应用插件后端（3.6 `backend/`、`shared/`、登记、`src/backend/` 的两个共用文件） | `audience`、`state` 清理、`sender` 的结果分支与“发出过”的撤回、`inviter` 的纯逻辑单测；服务端插件级的 smoke 与验收 3、4；遥测的测试照跑；`test:affected --since master` |
| S7 | 应用插件窗口（3.6 `web/`） | dom 测试；Lab 场景；e2e（子代理，surveys 验收 2）；开发服务上点一遍 |
| S8 | 管理面板三页（3.4） | dom 测试；`surveys.e2e.ts`（子代理，fake-api，1440 与 1024 两个宽度）；`e2e/real/` 的真实进程冒烟（主会话）；`build.test.ts`、`boundary.test.ts`、`catalog.test.ts` |
| S9 | 隐私政策、Spec 晋升、证据 | `docs:check`；`NB_SITE_RELEASE=1` 构建 |

依赖：S5 与 S1 到 S4 互不依赖；S6 依赖 S1 到 S3；S7 依赖 S5、S6；S8 依赖 S1、S4、S5。

## 6. 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| `feedback.protocol` 输出 1 到 12、验收 1、2 | `nb-site-contract-tests/src/feedback-ingest.test.ts`（校验先后一张表，包括“额度用完后重发已记入的编号仍得 200”“额度用完后交不合格的答卷得 400”）；合同包的表驱动单测 |
| `site.feedback` 输出 1 到 15、验收 1 到 4、6 | `feedback-admin.test.ts`、`feedback-ingest.test.ts`；验收 2 用测试控制入口拨时钟、触发 `purge`；验收 4 检查进程输出；验收 6 的两个来源用可信代理加 `X-Forwarded-For` |
| `site.feedback` 验收 5 | `holdWriteLock(dataDir, "feedback")`：持锁时两个应用地址回 503、管理接口回 `unavailable`，账号登录与统计写入口正常；磁盘写满只在包内单测里用注入的错误覆盖 |
| `site.feedback` 输出 16 到 18 | `nb-site-web/e2e/surveys.e2e.ts`；真实进程冒烟（`e2e/real/`）：新建、编辑、刷新后内容还在、发布、打开结果页 |
| `site.operations` 的备份去掉答卷 | `operations.test.ts` 加一格 |
| `feedback.surveys` 输出 1 到 4、9 到 13、验收 1 | 服务端插件级测试：真实收件端、手动时钟、真实存储 |
| `feedback.surveys` 输出 5、验收 3、4 | `inviter` 的服务端插件级测试：两次激活模拟两次运行，拨 14 天，窗口一侧用替身记录收到的邀请 |
| `feedback.surveys` 输出 6 到 8、验收 2 | `feedback-surveys.e2e.ts`；dom 测试管状态行、漏答、环境勾选的联动与 `inert`、码点计数 |
| `workbench.notifications` 输出 19 | `notifications.dom.test.ts` 与通知中心视图的测试各加一格 |

## 7. 验证

- **端到端**：
  - S3 之后在本机起 `nb-site serve`，用 curl 取清单、交答卷；
  - S7 之后在开发服务上走一遍，收件端是本机起的 nb-site：断开收件端看到“已保存，稍后自动发送”，恢复后自动交上；
  - S8 之后在 nb-site 的开发服务上走一遍出题、发布、看结果。
- **合入前跑一次的 e2e**（共 5 个文件）：
  - 应用：`feedback-surveys.e2e.ts`；`telemetry-notice.e2e.ts`、`telemetry-settings.e2e.ts`，因为 S5 改了通知、S6 动了遥测的共用代码；
  - 官方站：`surveys.e2e.ts`；`admin-lists.e2e.ts`，因为加了导航项。
- **实施中改动后**：只重跑覆盖改动的那个文件。
- **开工前基线**：在分支起点把已有的 3 个文件各跑一遍，加上 `e2e/real/` 的冒烟。
- **未验证的边界**：
  - 真实的生产收件地址：t13 才有；
  - 收件端前面的反向代理：部署前置；
  - Windows 上安装日的取法：同遥测，没有单独验。

## 8. 测试分工

- **主会话写**：
  - 业务代码；
  - 合同包的表驱动单测；store 的事务；`audience`、`state`、`sender`（含“发出过”的撤回分类）、`inviter` 的单测；
  - 服务端插件级的 smoke 与验收 3、4；
  - 官方站的真实进程冒烟。
- **Sonnet 子代理**：在自己的 worktree 里，从 Work 分支开，只改测试、辅助函数与 Lab 场景；只照 Spec 与本节写，不读实现。分三段派：
  1. S1 之后：写 `feedback-ingest.test.ts`、`feedback-admin.test.ts` 与 `testing/feedback.ts`。除专测限流的进程外，起服务时把三个额度设到碰不到；验收 3 单独起一个用缺省额度的进程。
  2. S6 之后：写 `feedback-surveys.e2e.ts` 与 `e2e/support/feedback.ts`。探针服务端注入发行标记与收件地址；前台条件靠测试里一次真实的点击加 `page.bringToFront()`。
  3. S8 开工时：写 `surveys.e2e.ts` 与 `fake-api.ts` 的反馈部分。fake 的问卷夹具用合同包的 `checkSurvey` 检查每份，同 `e2e-fixtures.test.ts` 的做法。
- **e2e 的判定点与属性**：

  | 判定点 | 属性 |
  |---|---|
  | 邀请通知 | 通知合同不加测试属性：按 `[data-notification-stack] [role='status']` 加问卷标题定位（标题是测试放的数据），同遥测 e2e |
  | 作答对话框与它的状态 | `data-feedback-dialog="answer\|preview\|submitting\|done\|pending\|ended\|full\|failed"` |
  | 一道题、漏答 | `data-feedback-question="<题 id>"`，漏答时加 `data-missing` |
  | 状态行 | nb-ui 对话框自带的 `data-dialog-status`，在 `[data-feedback-dialog]` 里找（第 7 片改：原因走对话框的 `status` 属性时插槽被替下，另加属性只能由组件改 DOM） |
  | 对照板 | `data-feedback-summary`，每行 `data-feedback-summary-row="<题 id 或环境项名>"` |
  | 环境勾选与展开 | `data-feedback-env-toggle`；`data-feedback-env`，展开时加 `data-open` |
  | 原文 | `data-feedback-raw` |
  | 设置页 | `data-feedback-settings`；问卷行 `data-feedback-survey="<id>"` 加 `data-state="open\|pending\|done\|unconfirmed"`；`data-feedback-cancel`；提示 `data-feedback-notice="dev\|env\|stale\|empty"` |
  | 管理面板的页 | `data-site-page="admin-surveys\|admin-survey-edit\|admin-survey"` |
  | 列表 | 新建按钮 `data-survey-new`；行 `data-survey-row="<id>"`（在行的标题链接上：nb-ui 的 `DataTable` 不给行加属性，第 8 片定）；配额 `data-survey-quota="<n>/5"` |
  | 出题 | 保存状态 `data-survey-save-state="saved\|saving\|failed\|stale"`；校验摘要另用 `data-survey-issues="<个数>"`；题卡 `data-survey-question-card="<题 id>"`；错误行 `data-survey-error="<路径>"`；发布 `data-survey-publish` |
  | 结果 | 概览 `data-survey-overview`；每题汇总 `data-survey-tally="<题 id>"`；逐份答卷 `data-survey-responses="collapsed\|open\|deleted"`；一份 `data-survey-response="<编号>"`；它的菜单 `data-survey-response-menu="<编号>"`；改截止与上限的对话框 `data-survey-limits` |

## 9. 不做与风险

- **不做**：
  - 主动反馈与诊断报告；按答案跳题；
  - 题目的拖动排序与复制；
  - 管理操作写审计；
  - 英文的管理面板文案；
  - 账号模块的限流迁到新包（记为后续）；
  - 遥测与问卷的前台判断合并（记为后续）。
- **风险 1：`whoami` 转接**。用入口的单测（没有账号模块、有、停止后）兜底，再加合同测试：管理接口在真实进程里经转接得到 `unauthenticated` 与 `forbidden`，用的是真实账号模块。
- **风险 2：统计模块改用限流包**。行为不能变：限流包的单测跟代码一起搬；统计的 `purge.test.ts`、`ingest.test.ts` 与合同测试里 429 的用例照旧要过；单独一个提交。
- **风险 3：预览与应用对话框的漂移**：
  - 排列与提示规则共用 `./rules`；
  - 两边文案键集合由测试比对；
  - S8 收口时两边各截一张图对照。
- **风险 4：“发出过”的撤回分类**。分错了，离线用户会被记成“没能确认”。先在 Bun 上实测几类失败的错误码，拿不准的按“发出过”算；这样分错只会让问卷不能再答，不会让服务端多记一份。
- **风险 5：应用记录的大小**。见 3.6 的上界算式；单测写入一份按上限构造的最大状态。

## 10. 待确认

1. **限流改放进新的小包 `nb-site-rate-limit`**，不挪进进程入口。这一项改动第 1 稿第 10 节已确认的第 1 项：“问身份”仍按确认的走 `ModuleContext`，只改了接法；限流换地方。理由见第 2 节：模块包与应用的测试能接着用真的限流器；反馈要的“先判后扣”在包里一处实现；代价是多一个 private 包。

## 11. 设计审查的处理

Opus（后端）17 条、Sonnet（前端）19 条，全部成立。报告存 `evidences/plan-review-opus.txt`、`evidences/plan-review-sonnet.txt`。

| 发现 | 处理 |
|---|---|
| O1 `whoami` 走 HTTP 偏离 ADR 0059 | 改成实例出口加每次运行的转接（第 2 节、3.2） |
| O2、S19 逐份答卷的 anchor 与不存先后互相矛盾 | Spec 输出 8 改成按服务端日作基准、同日可能重复；表 `WITHOUT ROWID` |
| O3 记录写成 `local` | 改 `shared` |
| O4 记录大小 | `maxBytes` 1 MiB，待发至多 5 份，上界算式（3.6） |
| O5 “发出过”只写不撤 | 两态加撤回，分类实测（3.6、风险 4） |
| O6 验收 5 的造法 | `holdWriteLock` |
| O7 限流挪进入口的代价 | 改成小包，待确认（第 10 节） |
| O8 每小时额度的位置 | Spec protocol 输出 12 加一句；事务内顺序写死（3.3） |
| O9 `checkSurvey` 三种口径、字素 | `mode` 参数；带 `u` 的 pattern |
| O10 `response_count` 的两种减法 | 3.3 写明 |
| O11 “已删除”没有落库 | `responses_deleted_at` |
| O12 共用代码放错目录、安装日要最早时刻 | `src/backend/`；`earliestStateRootTime` |
| O13 邀请的先后、前台报告过期 | 等到合格窗口再记；90 秒过期、断开即失效 |
| O14 验收 3、4 的落点 | 服务端插件级测试 |
| O15 保留天数下限、取清单的 `no-store` | Spec 改成 7 到 180；3.3 写明 |
| O16 合同测试撞额度 | 第 8 节写明额度放宽与单独进程 |
| O17、S3 规则在带 TypeBox 的入口 | `./rules` 子路径，返回全部出问题的点 |
| S1 草稿的校验宽度 | Spec：草稿只查上界；`draft` 模式 |
| S2 自动保存的时序 | 单条队列、`PUT` 回 `revision`、发布先冲队列、离开守卫、状态优先级 |
| S4 结果页缺数据 | 详情加份数、上限、保留与删除时刻；`tally` 加 `"*"`；删除后重取 |
| S5 列表的形状与配额 | 分页带 `counts.publishedActive`；详情也带 |
| S6 通知中心的图标列 | neutral 那一格空着占位；弹出的文字顶格 |
| S7 对话框宿主、跨窗口同步、前台协议 | `workbench.overlays` 加设置页各一个宿主；`changed` 事件；事件驱动的前台报告 |
| S8 `appearance` 命名、`keys` 与 `SegmentedControl` 重叠 | 改名 `variant`；评分改用 `SegmentedControl` 的 `keys` |
| S9 键盘、读屏、出错外观、`inert`、播报 | 3.5、3.6 逐项写明 |
| S10 对话框的状态集、关闭、外框、码点 | 状态表；关闭时有文字先确认；高度过渡；按码点计数 |
| S11 失败文案的拥有者 | `FailureOwner` 加 `feedback`，两处拥有者参数化 |
| S12 验收 2 与联网前提矛盾 | Spec 验收 2 改成注入发行标记；验收 3、4 归服务端插件级；e2e 造前台的办法 |
| S13 预览的规则漂移 | 规则进 `./rules`；`inert`；文案键比对 |
| S14 截止时刻、编号、新建、路由状态、窄窗口 | 3.4 逐项写明 |
| S15 导航当前项 | 按前缀匹配；改 `AdminShell.dom.test.ts` |
| S16 测试属性 | 第 8 节的判定点表 |
| S17 官方站只对 fake | `e2e/real/` 的真实进程冒烟 |
| S18 S5 的验证范围 | `test:affected --since master` |

## 12. omp 后端审查的处理

omp（@review）审第 1 稿，18 条（阻断 5、重要 13），对照第 2 稿与已写的代码逐条核实，全部成立。报告存 `evidences/plan-review-omp.txt`。

| 发现 | 处理 |
|---|---|
| 1 每小时额度要在提交之后才扣 | S3 已实现：`check` 只判不计，事务提交后调 `countQuota` |
| 2 问身份不能走站点应用 | 第 2 稿已改，S2 已实现 |
| 3 记录打不开、存不下 | 第 2 稿已改；S6 加一条按上界造的最大状态写入一次的单测 |
| 4 反馈插件经存储读不到遥测的告知记录 | 成立：存储按调用方插件归属（`storage/backend/owner.ts` 的 `addressOf`）。改成遥测服务端插件提供只读查询 `noticeWrittenBeforeRun()`，反馈插件软依赖它，没有时按没告知过处理（不自动取、不邀请）。Spec 已改（`feedback.surveys` 术语与边界一节、`telemetry.client` 边界一节 planned）。S6 里遥测加这个查询与它的单测 |
| 5 服务端插件定义表漏登记 | S6 的登记清单加 `src/server/plugins.ts` 的 `serverPluginDefinitions`，经真实产品装配验证激活与停止 |
| 6 只读请求在库被锁时照常 | Spec 已改成只读照常（`site.feedback` 输出 13、验收 5），合同测试照此 |
| 7 计数的两种减法与已删除的标记 | 第 2 稿已改，S3 已实现并有单测 |
| 8 “请求发出过”分历史与本次 | 待发的答卷存两样：`sentEver`（只会从假变真）与 `attempt`（本次尝试在途）。`fetch` 之前写 `attempt`；以已知的建立连接之前的失败结束时只清 `attempt`；拿到任何回应、超时、读一半断开时 `sentEver = true` 并清 `attempt`；启动时遇到没清的 `attempt` 按 `sentEver = true`。能取消要两样都为假；取消与发送都在服务端插件里经同一次 `update` 认领，先到的赢 |
| 9 窗口交的原文没有答卷编号 | 服务端插件的 `submit(surveyId, rawBody)`：解析原文，核对其中的 `surveyId` 与参数相同、没有 `responseId`；补上编号后用 `checkResponse` 与 64 KiB 上限核对；存下最终要发的字节。几个窗口同时确认时只有第一个在 `update` 里认领成功的生成待发答卷，`update` 的回调里不发网络请求 |
| 10 前台报告要绑定窗口身份 | 前台报告的远程调用取 `provideRemote` 给的调用方实例身份；连接断开即清掉它的报告；“最近有操作”只由真实输入更新，前台续报不刷新它；选窗与写“邀请过”由服务端插件串行完成，成功后只交给那一个窗口 |
| 11 草稿不受截止时刻影响 | S3 已实现：`effectiveState` 只对已发布的行看截止时刻 |
| 12 三种口径 | 第 2 稿已改，S1 已实现 |
| 13 列表基准删了最大行后误拒 | 成立，已修：基准取 `sqlite_sequence` 的高水位（5c29688b2），加单测并做过变异 |
| 14 只改隐私政策的版本会让构建失败 | 3.7 改为：要改版本时隐私政策与条款两份一起改（构建要求两份版本相同），并与 `NB_SITE_IDENTITY_TERMS_VERSION` 同一次部署 |
| 15 共用底层、不共用遥测的策略 | 第 2 稿已改。另：`src/backend/egress.ts` 的读上限由调用方给，取清单用 400 KiB（5 份 × 64 KiB 加外壳），交答卷用 64 KiB；`Retry-After` 的夹紧范围由调用方给，问卷不照搬遥测的 1 分钟到 6 小时 |
| 16 第三个模块打破已有门禁 | S3 已改：入口白名单、ATTACH 扫描、前缀两两不包含、运维测试按三个模块 |
| 17 查不到行不等于不留在文件里 | 合同测试已有“purge 后数据文件里找不到答卷文字”（`dataFilesContaining`）与“备份副本里没有逐份答卷”。旧读者持快照时截断受阻的那一格与统计模块是同一段做法，接受不另测 |
| 18 普通开发构建做不了联网验收 | 第 2 稿已改（探针服务端注入发行标记与收件地址）；手动走查的证据只认开发服务能给的，不记作联网验收 |
