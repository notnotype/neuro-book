# t06 本机统计插件：实施计划

## 1. Context

- **为什么做**：用户要在本机看到自己的字数、模型用量与每天的写作情况（日历热力图）；以后的遥测插件（t07）经它的只读接口取数。开发者 2026-11-27 说“先做 t06 统计插件”，同日确认本计划第一稿。
- **依据**：Spec [`stats.local`](../../../../../docs/specs/stats/local.md)（planned）、[`runtime.diagnostics`](../../../../../docs/specs/runtime/diagnostics.md) 输出里的“本机观察（planned）”；提案 [本机统计、遥测与反馈](../../../../../docs/proposals/telemetry-stats-feedback.md) 4.4、4.8；[ADR 0062](../../../../../docs/adr/0062-telemetry-tiers-by-identifiability.md) 决策 7。
- **已定**（提案决策记录）：埋点接口由统计插件提供、遥测只读；记数在发生处、不从请求记录派生；错误码经诊断的本机观察在一处计数；统计插件从不联网（导入图检查，运行期不拦截）；第一阶段只做字数、模型用量、热力图与稳定性一类用得着的形态（提案 4.8）。
- **工作方式**：代码在 Work 分支 `feat/w00053-telemetry-feedback-stats`（worktree `.worktree/w00053-telemetry-feedback-stats`）；切片由 Opus 编码子代理实现，主会话审 diff、跑验证与变异；Spec 与本计划在主工作区 master 上改。碰内核（诊断）与跨进程记数，按高风险后端审（Opus 先审、omp `@review` 后台）；统计视图是界面，先过设计评审（第 5 节 S8）。
- **设计审查**：Opus 一轮 12 条全部成立，处理见第 10 节；本稿是按它改过的第二稿。omp 一份在后台，回来再处理。

## 2. 技术选型

| 问题 | 选用 | 理由；否决 |
|---|---|---|
| 按日存储 | 存储插件的记录（user 分区、`locality: "shared"`、`keyed: true`） | 仓库的插件数据都走它，分区库、事务与清除都现成；服务端 `open` 只是登记、读是单行查询，读一年的代价可以接受（审查核过）；否决插件自带 SQLite 文件 |
| 跨进程送数 | 内核远程服务，送数端按调用方代理（`context.remote.on(consumer)`，入口声明 `remoteDelegates`），照 storage 的浏览器入口 | 代理门面释放期间经代理的调用仍可用（`runtime/plugin-channel.md` 输出 10），所以收口时能送最后一批；服务端从内核填的身份得到插件 id，不信请求体；否决入口自己的远程访问（入口一停就以 `cancelled` 结算，审查第 1 条） |
| 本机日 | `clockKey` 取毫秒，本地日期用一个共享的 `localDate`（从 `projects/backend/shelf.ts` 挪到 `src/shared/`） | 测试换 `ManualClock`；消除项目入口对服务端文件的引用 |
| 图表 | 手写 SVG（热力图与按天的条形） | 只有两种简单的图，应用里没有图表库；否决引入 ECharts。最终由 S8 的设计评审定 |
| 导入图检查 | `src/architecture.test.ts` 里给 `plugins/stats/` 一份导入白名单，另禁网络类全局名 | 照插件平台的白名单写法（`PLATFORM_ALLOWED_PACKAGES`）；黑名单列不全第三方包 |

## 3. 关键设计

### 3.1 诊断的本机观察（`packages/nb-runtime/src/diagnostics/`）

- `DiagnosticsService` 加 `observe(observer, options?: {replay?: boolean}): () => void`。
- 交付形状 `DiagnosticObservation = {sequence, time, level, event, origin: {location, plugin, service}, code?}`：不含 `message`、`data`、`error`、`instanceId`（统计用不到的身份字段不交）。
- `code` 按顺序取第一个合格的，取值都是脱敏之后的：`data.code`；三个机制事件（`lifecycle.failure`、`services.diagnostic`、`plugins.diagnostic`）的 `data.reason`；`error.code`。合格是 1 到 64 个字母、数字或 `.`、`_`、`:`、`-`，字母或数字开头。`serializeDiagnosticError` 加保留合格的 `code`（落盘的错误对象因此多一个字段，同一条正则把关）。
- `origin.plugin` 为空时，机制事件取 `data.plugin`；都没有就不给，由统计记成 `runtime`。
- 挂在 `record()` 里、`#dispatch` 返回之后，不挂进 `#dispatch`（`attach()` 补写挂接前缓冲时也调 `#dispatch`，挂进去会重复交）。遍历观察者列表的快照；正在交付时又进入 `record()`（观察者里间接记了诊断、`console` 桥接）的那一条，照常记录与写出口，但不再交给观察者，只计数。
- 观察者抛错：计入 `status()` 的 `observerFailures`，不写诊断。`stopping`、`closed` 时不交。
- `replay: true`：登记时把有界缓冲里还在的记录按同一形状先补交一遍，再接实时的；`sequence` 让调用方能去重。缺省不补交（Spec 原文）。
- 观察者在记录调用里同步执行，应当只做常数时间的事；统计的观察者只改内存里的计数。

### 3.2 统计插件（`packages/neuro-book/src/plugins/stats/`）

目录照 stickers 与 bots：`plugin.ts`（描述，locations server、project、browser）、`shared/contracts.ts`（贡献点、服务键、远程合同、指标形状、校验）、`backend/`（服务端入口）、`client/`（项目与窗口共用的送数端，各一个入口文件）、`web/`（视图，S8）、`locales/`。登记在 `src/manifest.ts`、`src/server/plugins.ts`、`src/project/plugins.ts`、`src/web/plugins.ts`。

**指标声明**：贡献点 `nbook.stats.metrics`（`implementation: "none"`，`idPrefix: "plugin"`，照 `bots/shared/contracts.ts` 的 `presetsPoint`）。指标一律写在插件描述的顶层 `contributions` 上：只有顶层声明三个位置都看得到（`plugin-platform/shared/definitions.ts` 的 `definitionAt`），写在入口上的服务端看不到；`architecture.test.ts` 拒绝入口上的 `nbook.stats.metrics`。

```ts
type MetricDeclaration = {
    kind: "counter" | "labeled" | "daily";
    title: TextRef; description: TextRef;
    labels?: readonly string[] | "open";   // labeled 与 daily 用；列表至多 50 个
    local?: true;                           // 标签是本机标识（项目 id、服务商与模型名）：以后的遥测清单不许收它
    unit?: "count" | "tokens" | "micro-usd" | "words";
};
```

“声明者被停用”在这里的意思是插件不在当前清单里（被关掉或卸载）：服务端的声明表里没有它，它的记数按“未声明”丢弃，已有数据照样可读。

**记数服务** `statsKey`（`provideServicePerConsumer`，调用方插件 id 由门面带上；同步、不抛错）：

```ts
interface StatsService {
    count(metric: string, by?: number): void;
    countLabeled(metric: string, label: string, by?: number): void;
    daily(metric: string, day: LocalDay, value: number, label?: string): void;
}
```

**校验**（门面与远程合同的 schema 两处）：`by` 是 1 到 1e9 的安全整数，缺省 1；`value` 是 0 到 `Number.MAX_SAFE_INTEGER` 的整数；`day` 合 `YYYY-MM-DD`、是真实日期、在“今天前 400 天”到“今天后 1 天”之间；标签 1 到 128 个字符。不合格的丢弃、计数，不进累加。累加封顶在 `Number.MAX_SAFE_INTEGER`。

**服务端入口**（`backend/`）：
- 攒批：内存里按“本机日、声明者、指标、标签”累加，5 秒写一次、停止时写最后一次；一个写者队列，写、清除、读都排在它上面。
- 存储：每天每个声明者一条记录 `stats.day`（keyed，资源 id `YYYY-MM-DD.<声明者 id 的短哈希>`，`maxBytes` 256 KiB），值 `{v: 1, plugin, counters: {[metric]: {[label]: n}}, daily: {[metric]: {[label]: n}}}`（不带标签的用标签 `""`）；一条 `stats.meta`（不 keyed）`{v: 1, earliest: LocalDay | null, plugins: string[], clearedAt: number | null}`，记最早的日期、写过数的声明者与上次清除的时刻。写入顺序：先 `stats.meta`（需要时），再各条日记录；读时日期范围由 `earliest` 与今天算出，逐日逐声明者读，没有的是缺测。一个声明者超限只影响它自己那一条（`too-large` 按“丢弃”计，记一条诊断）。
- 合并：日记录用 `update` 合并，计数相加、每日数值覆盖；开放标签的上限在合并时对照记录里已有的取值检查，所以重启后照样成立；超出的记到保留标签 `$overflow`，列表模式下没列出的记到 `other`，两者分开。
- 降级：存储打不开或写失败（`too-large` 除外）时进入降级，这一批丢弃，记一条诊断；下一次写成功回到可用。
- 只读服务 `statsReadKey`：`range(from, to, metrics?)`、`day(day)`、`status()`（可用或降级，加丢弃与少计的计数）；只读已落盘的。远程合同 `nbook.stats/read`（provider server、callers browser）给视图用；业务码 `metric_unknown`、`stats_unavailable`。
- 清除：`clear()` 在写者队列上丢掉内存里的批，先把 `stats.meta` 写成 `{earliest: null, plugins: [], clearedAt: <此刻毫秒>}`（中途失败可以重跑），再从原来的 `earliest` 到今天逐日删各声明者的记录。清除屏障：送数端的每一批带它开始攒的时刻 `startedAt`，服务端拒收 `startedAt` 早于 `clearedAt` 的整批（计入丢弃），服务端自己内存里的批同样处理；所以清除后不会冒出清除前的数（omp 审查第 7 条）。远程合同 `nbook.stats/admin`（callers browser）。

**送数端**（项目与窗口的入口，`client/`）：
- 每个调用方一个门面，本地攒批；5 秒或 200 条由计时器送出（不在记数调用的栈里同步发起远程请求）。送经 `context.remote.on(consumer).use(recordContract)`，入口声明 `remoteDelegates: [recordContract]`；服务端从 `consumer.plugin` 得到插件 id 并核对 `via` 是 `nbook.stats`，请求体里不带插件 id。
- 门面的释放函数里送出这个调用方的最后一批并等它结算。送数失败（含 `unknown-outcome`、`unavailable`、`not-provided`）丢掉这一批，计入本地少计，不重试。
- 服务端整体退出时，项目子实例是否先于服务端撤回提供项收口：S3 先用真实进程探针确认；先撤回时最后一批计入少计，Spec 的“正常退出前写入”对项目子进程改成尽力。
- 客户端的门面没有 `status`；可用状态只在服务端的只读服务上查（Spec 输出 11 写明）。

**依赖方向**：内置插件对 `statsKey` 用可选依赖（`required: false`）；统计插件不在或受阻时拿不到服务就不记，业务照常。

### 3.3 错误码计数（统计插件三个入口）

每个入口激活时 `diagnostics.observe(…, {replay: true})`，按 `sequence` 去重；级别为 `error` 或 `fatal`、带 `code` 的，`countLabeled("nbook.stats.error-codes", "<拥有者>:<code>")`，拥有者是 `origin.plugin`，没有就是 `runtime`。指标由统计插件自己声明（开放标签）。撤销在入口收口时。

### 3.4 字数（`packages/neuro-book/src/plugins/projects/project/`）

- `stats-tracker.ts` 加回调 `onDayClosed({date, added, total})`：
  - `rollover()` 换日时交刚结束那一天，值用 rollover 里的 `current`（首扫完成前是 `initial.words`），不用 `total`；跨过不止一个午夜（休眠）时，中间各天交 `added: 0` 与当时的总数（项目那几天开着）。
  - 项目入口激活读到 `initial` 时，若 `initial.today.date` 不是今天，先交那一天 `initial.words - initial.today.baseline` 与 `initial.words`：兜住前一次关闭时最后一批没送出、崩溃与跨日重开（留最后一次，重复交无害）。
  - 项目入口停止时（`plugin.ts` 的 release，`stop()` 拿到最终快照之后）交当天到此刻为止的值；扫描没完成（`final` 为 null）不交。
- 项目入口可选依赖 `statsKey`，指标 `nbook.projects.words-added`、`nbook.projects.words-total`（`daily`，开放标签，`local: true`），标签是项目的内部 id（`randomUUID()`，不由项目名派生，审查核过）。
- 视图：每天的净增是当天交过数的各项目相加；总字数同样只按当天交过数的项目相加，不往后带；没有项目交数的日子是缺测。

### 3.5 模型用量（`packages/neuro-book/src/plugins/models/`）

- 计数放在模型服务的唯一出口：`nbook.models` 的 `port()` 给出的端口，在 `resolve` 的结果上包 `call`（端口上只有这一个调用方法，`complete` 也经它）。Agent 与 plot 都经这里，以后的消费者自动算到。指标由 models 插件声明（开放标签、`local: true`，取值是 `response.model`，即“提供方/模型”）。
- 口径：每次 `call` 记一次请求（内核的重试各算一次，与服务商的账单一致）；`call` 抛错或 `stopReason` 为 `error`、`aborted` 记一次失败；token 与费用照 `response.usage` 加；`usage.complete` 为假的另记 `incomplete-usage-requests`；`cost` 为 null 的另记 `unpriced-requests`，费用乘一百万取整记 `cost-micro-usd`。
- 指标：`model-requests`、`model-failures`、`input-tokens`、`output-tokens`、`cache-read-tokens`、`cache-write-tokens`、`cost-micro-usd`、`unpriced-requests`、`incomplete-usage-requests`。
- 不依赖请求记录的开关（记录包在更外层的 Agent 里）；分叉不重新调用模型，所以不重复。Spec 输出 9 的主语从“Agent 插件”改成“模型服务”；“提供方类别”标签第一阶段不单列。

### 3.6 不联网（`packages/neuro-book/src/architecture.test.ts`）

`plugins/stats/` 下的源码（不含测试）只许导入 `@notnotype/nb-runtime/*`、`typebox`、`vue`、`@notnotype/nb-ui*`、`nbook/shared/*`、别的插件的 `shared/contracts.ts` 与本插件的相对路径；不许出现 `fetch`、`WebSocket`、`XMLHttpRequest`、`EventSource`、`sendBeacon`、`Bun.connect`、`Bun.listen` 与动态 `import(`。每条规则配一个能被拦下的反例（照该文件现有写法）。另一条：`nbook.stats.metrics` 只许出现在插件描述的顶层 `contributions`。

### 3.7 统计视图（`plugins/stats/web/`，S8）

设计已定（Task README 决定 1 到 7，评审板第 1 轮，草稿 `plugins/lab/web/drafts/w00053-t06/`），行为写在 Spec 输出 13、14。实现照草稿的版式与样式改写成产品组件，草稿保留不删。

- **入口**：统计插件的浏览器位置加一个入口（与送数端的 `client/browser.ts` 分开，例如 `web/plugin.ts` 的 `view` 入口，激活事件是页面事件与命令）。贡献编辑页 `nbook.stats.dashboard`（照 plot 的 `GOALS_PAGE`、`OPEN_GOALS_COMMAND` 的写法，`instances: false`、`restore: true`）、命令 `nbook.stats.show`（标题“打开统计”，`expose.agent: "never"`，经 `OPEN_PAGE_COMMAND` 打开）、设置页 `nbook.stats`（照 network 的 `NETWORK_PAGE`：`layers: ["user"]`、`category: "app"`，页面经 `settingsPage(...)` 懒加载）。文字进 `locales/`。
- **读数**：`web/dashboard-store.ts` 经 `nbook.stats/read` 的 `range`，不按指标过滤（停用声明者的指标按过滤会得到 `metric_unknown`，计划第 13 节），一次读今天往前 371 天（热力图与近 30 天、近一年）；切到“全部”时另读 `1970-01-01` 到今天（服务端从 `stats.meta.earliest` 起扫）。“今天”用 `nbook/shared/local-date.ts`。读数在标签显示出来与窗口拿到焦点时重读（输出 13 末条）；读失败显示失败与“重试”。清除用 `nbook.stats/admin` 的 `clear`。
- **纯逻辑**（`web/dashboard.ts`，bun 单测）：一天的净增与总字数是 `nbook.projects.words-added`、`words-total` 各标签之和（只加当天交过数的项目，输出 8）；汇总（今天、本周周一起、近一年）；热力图的周列（周一在上、最后一列是本周、今天之后不画）、四档固定阈值、零与负归“淡底”、缺测归“细框”；条形分组（30 天按天、近一年按周且最后一根是本周、全部按跨度 90 天内按天、730 天内按周、更长按月）；用量行按模型标签汇总九个模型指标（`models/shared/usage.ts` 的 id）、`cost-micro-usd` 换美元、`unpriced-requests` 大于 0 时金额加“+”、请求全没有单价写“—”。数字格式 `Intl.NumberFormat("zh-CN" 或界面语言)`，token 用紧凑记法。
- **组件**（`web/components/`，各带同名 `.md`）：`StatsPage.vue`（受控，吃 store 的状态，草稿的版式）、`StatsHeatmap.vue`（一个共用的悬停提示跟着指针，不给 371 格各挂一个 `Tooltip`；键盘可聚焦网格并用方向键移动当前格）、`StatsBars.vue`（SVG）、`StatsSettingsPage.vue`（`SettingsActionRow` 加 `variant="danger"` 的“清除…”，`AlertDialog` 确认，状态行“已清除”或失败原因）。动效：切范围时条形高度过渡、用量表换内容淡入淡出，取 nb-ui 的时长与缓动令牌；`prefers-reduced-motion` 下不动。
- **Lab**：`web/lab/fixtures.ts` 登记产品组件的场景（常写、刚装上、清除之后、读失败、近一年、全部；设置页三步与清除失败），样本可以搬草稿的 `samples.ts` 改成 `StatsDay[]` 形状。
- **不联网规则**：`architecture.test.ts` 的统计白名单按实际用到的加 `vue`、`@notnotype/nb-ui/*`、`nbook/ui/*`（设置页零件）与要用的别的插件的 `shared/contracts.ts`（editor、settings、commands）；不放宽到用不到的。
- **e2e 用的标记**：页面根 `data-stats-page` 与 `data-stats-state="loading|ready|failed"`；汇总 `data-stats-figure="today|week|year"`；热力图格 `data-stats-day="YYYY-MM-DD"` 与 `data-stats-level="none|zero|1|2|3|4"`；范围 `data-stats-range`（SegmentedControl）；条形 `data-stats-bar="<key>"` 与 `data-stats-bar-kind="none|zero|up|down"`；用量行 `data-stats-model="<模型>"`；重试 `data-stats-retry`；设置页清除按钮 `data-stats-clear`、状态行 `data-stats-clear-status`。

## 4. Spec 与文档改动（主工作区）

第一稿的改动已在 `c8ebde9d0`。按审查再改（S0b，开工 S1 之前）：

- `docs/specs/stats/local.md`：
  - 输入：声明只写在插件描述的顶层；声明可带 `local`（标签是本机标识，不进上报）；记数的取值范围（见 3.2 校验）。
  - 输出 2：开放标签超出上限记到 `$overflow`，与列表模式的 `other` 分开；取值不合格的记数被丢弃。
  - 输出 8：激活时补交前一次打开那天；跨多日时中间各天净增为零；总字数只按当天交过数的项目相加。
  - 输出 9：主语改为模型服务；请求数按每次调用（重试各算一次）；用量不全、单价未知另计。
  - 输出 11：可用状态在只读接口上查。
  - 状态与转换：“声明者被停用”的意思；清除前在途的一小批可能留下；服务端整体退出时项目子进程的最后一批按 S3 的探针结果写成“写入”或“尽力”。
- `docs/specs/runtime/diagnostics.md` 本机观察：错误码的三个来源、`replay` 与 `sequence`、重入不交付、不交 `instanceId`。
- 插件说明：`plugins/stats/` 下的说明文件，写指标怎样声明与记。

## 5. 切片

| 片 | 内容 | 依赖 | 自跑验证 |
|---|---|---|---|
| S0b | Spec 按审查再改（第 4 节） | 本稿 | `bun run docs:check` |
| S1 | 诊断的本机观察与 `error.code` 的保留（3.1） | S0b | `bun run test:affected --package nb-runtime --with-consumers --typecheck` |
| S2 | 统计插件的服务端：贡献点与声明、校验、攒批、记录、只读服务与远程读、清除、降级（3.2 服务端） | S0b | `bun run test:affected --package neuro-book --typecheck` |
| S3 | 送数端：项目与窗口入口、代理送数、收口时送最后一批；先跑“服务端整体退出”的探针（3.2 送数端） | S2 | 同上，加真实项目子进程的用例 |
| S4 | 错误码计数（3.3） | S1、S3 | 同上 |
| S5 | 字数（3.4） | S3 | 同上，加 projects 的既有测试 |
| S6 | 模型用量（3.5） | S2 | 同上，加 models、agent、plot 的既有测试 |
| S7 | 导入白名单与声明位置的规则（3.6） | S2 | `bun test packages/neuro-book/src/architecture.test.ts` |
| S8 | 设计评审 → 统计视图与清除（3.7） | S2；开发者定稿 | vitest dom、Lab 场景、e2e |

每片一个提交，切片编码派 Opus 子代理，主会话审 diff、跑验证与变异。S1、S3 做完各派一次 Opus 实现审查；S1 到 S6 做完合成一个提交范围交 omp `@review` 后台审；S8 前端审查派 Sonnet。

## 6. 验收映射

| Spec | 覆盖 |
|---|---|
| `stats.local` 输出 1、2、4、7、16，失败码 `metric_unknown` | S2 服务端单测（真实存储插件、临时状态根）；含两种 `other`、开放标签重启后仍封顶 |
| 取值校验（输入） | S2：NaN、Infinity、负数、小数、`2026-13-40`、远未来日期都被丢弃，当天别的数照常落盘 |
| 输出 3、验收 1 | 拆成两条：S3 用进程内真实的远程节点（`nb-runtime` 的 remote 测试底座）与 `ManualClock`，23:59 记、拦到 00:00 之后送达，读到在前一天；真实项目子进程里只测“带来的日期原样落到那一天”（子进程的时钟是系统时钟，不加测试接缝） |
| 输出 8、验收 3 | S5：跨午夜交前一天；激活时补交；跨两个午夜中间那天净增为零；某天不开项目，那天缺测、前后不变 |
| 输出 9、验收 2 | S6：关掉 `requestTrace` 后经 Agent 发请求，用量照常增加；plot 的请求也计入；重试各算一次；用量不全另计；分叉后不重复 |
| 输出 10 | S4：让一个插件激活失败，读到 `runtime:activation-threw` 一类的计数（真实运行时）；带 `data.code`、带 `error.code` 的各一条；不带码与非错误级的不计；没有来源的记作 `runtime`；统计入口激活前的记录经补交计到 |
| 输出 11、验收 4，失败码 `stats_unavailable` | S2：用只拦 `nbook.stats` 的存储包装（替身与真实实现对过契约）让统计写失败，同一运行实例里真实的项目保存与模型请求（测试端口）都成功，统计状态降级，只读报 `stats_unavailable` |
| 输出 12 | S3：送数的回应被拦下（`unknown-outcome`），服务端只收到一次 |
| 输出 13 | S8：`web/dashboard.ts` 单测（分档阈值的边界、零与负、缺测、周列周一起、条形三种粒度与“全部”按跨度、多项目相加、用量的“+”与“—”）；`StatsPage` dom 测试（三块按序、切范围只换下两块、读失败与重试）；e2e：真实服务端记一天字数与一次模型请求后打开统计，热力图那天的格子、汇总与用量行可见；窗口拿到焦点重读 |
| 输出 14 | S8：`StatsSettingsPage` dom 测试（确认后清除、取消不清除、失败写原因）；e2e：设置里清除后回到统计视图为空 |
| 清除屏障（状态与转换） | S2：服务端内存里清除前的批被丢弃；S3：送数端清除前开始攒、清除后才送到的批被拒收 |
| 输出 15、验收 5 | S7：导入白名单与全局名规则（每条带反例）；验收 5 的“禁止出网的环境”由它代替，运行期不另测（已知限制） |
| 时序：登记前的记数丢弃；声明者停用后不收、数据可读 | S2 |
| 时序：正常退出前写入 | S2：服务端停止时写最后一批；S3：项目与窗口的门面释放时送最后一批（真实子进程） |
| 时序：两个窗口与一个项目子进程同时记 | S3：两个送数端加一个项目子进程，和等于三者之和 |
| `runtime.diagnostics` 本机观察 | S1：nb-runtime 单测（登记前不补交、`replay` 补交且 `sequence` 可去重、`attach` 补写不触发、重入不交付、撤销后不收、抛错不影响记录与出口、只交约定的字段、三种错误码来源） |
| Smoke | S2：应用的合同测试里“记数后在只读接口读到” |

## 7. 验证

- 每片：表里的命令；收口：`bun run test:affected --package nb-runtime --package neuro-book --with-consumers --typecheck --since master`、`bun run governance:check`。
- e2e：只在 S8 跑统计视图自己的文件与 Lab 场景；开工前在起点上先跑一遍基线。
- 真实进程：S3、S5 用真实的项目子进程（照 projects 现有的进程测试），不用替身。
- 未验证的边界：浏览器窗口被直接关掉时最后 5 秒的数（Spec 已允许少计）；“禁止出网的环境”只靠导入规则。

## 8. 测试分工

本 Task 的 e2e 只在 S8，量不大，由编码子代理连同视图一起写；S1 到 S7 是后端与纯逻辑，用例随实现写。

## 9. 不做与风险

- 不做：耗时分布、里程碑、提供方类别标签、遥测与上报、第三方插件的自定义卡片。
- 风险：服务端整体退出时项目子进程的最后一批，S3 先跑探针。
- 风险：错误码的覆盖取决于各处记录带不带码；这次只做三个来源，没带码的错误记录不计（不在各处补码，那是各插件自己的事）。拥有者是记录自报的来源，诊断不核实（Spec 输出 10 写明）。
- 风险：一个声明者一天的数超过 256 KiB 时，它那一天写不进去（`too-large`），别的声明者不受影响；第一阶段的指标量远小于这个数，不再细分。

## 10. 设计审查的处理（Opus 第一轮，2026-11-27）

报告：`/tmp/review-w00053-t06-design/report-opus.txt`（存为 `evidences/design-review-opus.txt`）。12 条全部成立，均按“成立，要改”处理：

| 条 | 处理 |
|---|---|
| 1 收口时送最后一批必然 `cancelled` | 核实属实（`host.ts` 入口远程访问绑本作用域停止信号）。改走代理（3.2 送数端）；服务端整体退出的顺序 S3 先探 |
| 2 错误码几乎数不到 | 三个来源、`replay` 与 `sequence`、拥有者回退（3.1、3.3）；S4 用真实的激活失败测 |
| 3 模型用量漏 plot、口径未定 | 核实 plot 直接调端口。计数挪到 models 的端口（3.5），口径写定；Spec 输出 9 主语随之改 |
| 4 子进程里换不了时钟 | 归日拆成进程内真实远程节点的用例加子进程端到端（第 6 节） |
| 5 入口上的声明服务端看不到 | 核实属实（`definitionAt`）。指标一律写顶层，规则拦入口上的（3.2、3.6） |
| 6 字数的缺口 | 激活补交、跨多日补零、用 `current`、总字数不往后带（3.4） |
| 7 两条记录非原子、单日共用上限、上限重启失效 | 去掉日期列表改 `earliest`，先写 meta；按声明者分记录；上限在合并时对照记录（3.2） |
| 8 观察者挂接点、重入、同步送数 | 挂在 `record()`、快照遍历、重入不交、计时器送数、去掉 `instanceId`（3.1、3.2） |
| 9 清除与在途、请求体插件 id、客户端 status | Spec 写明在途一小批会留下；插件 id 取内核身份；客户端门面不给 `status`（3.2） |
| 10 两种 `other`、本机标识标签 | `$overflow` 与 `other` 分开；声明加 `local`（3.2） |
| 11 验收映射的缺口、故障注入、黑名单 | 补映射；只拦统计的存储包装；导入改白名单（第 6 节、3.6） |
| 12 输入不校验 | 门面与合同两处校验、封顶（3.2） |

## 11. omp 设计审查的处理（审的是第一稿，2026-11-27）

报告：`evidences/design-review-omp.txt`。13 条按第二稿核对：

| 条 | 处理 |
|---|---|
| 1 到 6、8、10、11 | 与 Opus 第 1 到 7 条重合，第二稿已处理（日期列表已去掉，第 8 条不再适用） |
| 7 清除后旧批重现 | 成立，改：清除屏障（`clearedAt` 与每批的 `startedAt`），Spec 状态一节改成拒收（3.2） |
| 9 单日记录总量 | 第二稿已按声明者分记录；剩下“一个声明者自己超限”记为风险（第 9 节） |
| 12 来源自报 | 成立，Spec 输出 10 写明是记录声明的来源；S4 补一条缺来源与一条机制事件的用例 |
| 13 声明可见性 | 证实第二稿的做法，不是问题 |

## 12. S1 实现审查的处理（Opus，2026-11-27）

报告：`evidences/impl-s1-review-opus.txt`。7 条（重要 3、建议 4）：

| 条 | 处理 |
|---|---|
| 1 `lifecycle.failure` 取不到码 | 改：`summarizeFailure` 保留合格的 `code` |
| 2 `data.plugin` 回退对真实记录不生效 | 改：`services.diagnostic` 从 `data.key` 的插件前缀取 |
| 3 六个变异存活 | 改：逐个补用例 |
| 4 async 观察者的拒绝逃出 | 改：thenable 的失败也计入 `observerFailures` |
| 5 登记不随调用方收口 | 不改：统计插件收口时自己撤销；按调用方给门面是改上游，收益小 |
| 6 紧急记录不带码 | 有现成的种类就带上，没有记为 Spec 的已知限制 |
| 7 空串插件 | 改：空串当没有 |

## 13. S2 交回时对不上的几处（2026-11-27）

S2 提交 `4877aee7d`。编码子代理报了 5 处计划或 Spec 与实现机制对不上，主会话定：

| 处 | 定法 |
|---|---|
| 同一个指标 id 声明两次 | 内核两条都拒；Spec 输出 1 改成“两条都不生效” |
| 清除中途失败后重启，旧数复活 | 改：`stats.meta` 加 `clearing: {earliest, plugins}`，写空时一并写上，删完再去掉；激活时看到它，先在写者队列上把删除做完，再受理写入 |
| 远程送来格式对、日期不存在 | 记数路径照坏值丢弃并计数；读路径（`range`、`day`）加业务码 `invalid_day`，不抛 `RangeError` |
| 停用声明者的指标按过滤读得到 `metric_unknown` | 不改；S8 的视图读旧数时不按指标过滤（记给 S8） |
| 按 `startedAt` 拒收 | 留给 S3（S2 只丢服务端内存里的批） |

## 14. S1、S2 修正交回后的定法（2026-11-27）

提交 `33ff87740`（S1 修正）、`1bd385eac`（S2 修正）、`a92b288bf`（主会话）。

- S1 第 1 条：编码子代理按说明停下（lifecycle Spec 写“失败记录只含 name/message”）。主会话定改合同：那句防的是资源值，受字符规则约束的短码不是资源值；生命周期的失败摘要保留合格的 `code`（`a92b288bf`，lifecycle 目录只许同目录导入，规则另写一份并注明两边一起改）。真实运行时探针里 `lifecycle.failure` 现在带 `ELOCKED`、`EACCES`。
- S1 第 2 条：接受子代理的改法，用 `data.entryId` 的 `plugin:<插件 id>/` 前缀而不是 `data.key`：本地能力的键（`nbook/clock`）会被误认成插件。
- S1 第 6 条：紧急报告没有机器可读的种类，记为诊断 Spec 的已知限制。
- S2：接受“写一批之前看到未完成的清除先删完”（补同一进程里清除失败后接着记数的洞）。
- Spec 已按两份汇报给的句子改（diagnostics、stats.local、lifecycle）。

## 15. S3 交回（2026-11-27）

提交 `8bc10d33e`。探针：整个服务端正常退出时项目子进程的最后一批送到（5/5），已改成正式用例；Spec 状态一节写成“照样写入”。对不上的几处：

- 每条必带日期：接受（计数也按记录时的日期归日，服务端没有别的来源）。
- 送数超时 10 秒、指标 id 最长 256、`push` 回 `null` 不回拒收原因：接受（送数端不重试，回了也没人处理）。
- 送数失败的诊断把失败码放 `data.failure` 不放 `data.code`：接受，不让它算进错误码统计。
- 送数端的少计只留诊断、不对外暴露：接受，Spec 输出 12 写明留诊断。
- 统计插件自己在项目与窗口里没有可代理的调用方：留给 S4 定。

## 16. S3 实现审查的处理（Opus，2026-11-27）

报告：`evidences/impl-s3-review-opus.txt`。4 条（重要 2、建议 2）：

| 条 | 处理 |
|---|---|
| 1 同步记超过 1000 次整批被拒 | 改：送数端本地按“日、指标、标签”合并（内存有界），合并后仍超 1000 条就切批 |
| 2 屏障持久化、时钟回拨悄悄丢数 | 改：屏障只放内存（服务端重启后旧批本来送不到新进程），拒收留诊断；`stats.meta.clearedAt` 只作“上次清除”的记录；Spec 写明按同机时钟比较 |
| 3 测试缺口 | 改：补 `startedAt` 只在第一笔记下、一批超 1000、`not-provided` 与 `unavailable` 的用例 |
| 4 送数端的本地计数没人看、警告刷屏 | 改：本地丢弃与少计随下一批带给服务端，计入 `status()`；同一失败码在恢复前只留一条诊断；删掉到不了的分支 |

## 17. S6 交回（2026-11-27）

提交 `c90932512`：计数包在 models 服务端入口交出的 `modelsKey` 上（拿到 `statsKey` 才换成带计数的服务），Agent 的请求记录在外层。定法：

- 设置页“检测连接”不经端口、不计入：每次几个 token，不为它改 models 核心；Spec 输出 9 改成“经模型服务端口的调用”，写明这条例外。
- `call` 抛错时不另记用量不全：接受（抛错时没有用量）。
- 留到收口前补的测试缺口：缓存 token 两个指标没有用例（本机端点不回缓存 token）；计数自身出错只写诊断的路径没有用例。

## 18. S3 修正交回（2026-11-27）

提交 `8b247db51`。接受编码子代理的四处偏差：每条加必填的 `calls`（合并后丢弃与少计仍按记数调用计）；失败诊断只在第一次写、不带累计批数（累计数随下一批出现在服务端状态里）；送数端在本地核对声明（开放标签要在本地封顶，服务端照样再核）；只记了坏值就收口时这几次丢弃报不上去（窄场景，README 写明）。

## 19. S4 交回（2026-11-27）

提交 `3f09eb556`。接受三处：项目与窗口的统计入口改为随启动激活（原来只在有插件依赖 `statsKey` 时激活，窗口里没有这样的插件，错误码没人观察）；计划 3.3 与第 6 节举的 `runtime:activation-threw` 实际是 `<插件>:activation-threw`（激活失败记在带来源插件的 `plugins.diagnostic` 上），`runtime:<码>` 只出现在没有来源插件的记录上（例如释放阶段的 `lifecycle.failure`）；测试场地照真实宿主接上 `mechanismObservers`。去重按诊断服务记序号水位，防的是统计入口失败后 `recover` 再激活时补交的重复。Spec 写进已知限制：项目与窗口里统计自己的错误码，收口时最后一批送不出去。

## 20. S5 停下：关闭时交当天被丢（2026-11-27）

编码子代理按规则停下、没提交（改动留在工作区）。原因：插件一开始停止，内核的声明查询（`host.ts` 的 `#isLive`）就查不到它的顶层声明；送数端在记数那一刻核对声明，所以收口时记的数全被丢——凡是在收口时记数的插件都会撞上。

定法：方案 A——送数端（与服务端的本地门面）在给调用方生成门面时，把这个调用方自己的指标声明拍一份快照，门面寿命内按快照核对（顶层声明在门面寿命内不变）；服务端收批照旧按活的声明核对（项目子进程先于服务端收口，那时服务端的声明还在）。否决改内核（高风险）与“运行中每次变化都交当天”（改 Spec 字面与两个交数时机的语义）。

另：项目统计资源与统计门面原在同一作用域、同一波并行释放；子代理把统计资源挪进子作用域，先于门面收口。这条先后由内核保证（`#readyToRelease` 先等子作用域），lifecycle Spec 补了一句。

## 21. S5 完成（2026-11-27）

提交 `c5401098c`（统计门面拍声明快照）、`123a160a9`（字数与每日数值允许负整数）。收口时记数的新用例改动前失败、改后通过；`word-stats.test.ts` 4 条（含真实子进程）全过；变异：激活不补交、关闭不交、门面按活的声明核对、统计资源放回本作用域，各被拦下。接受：`stats/project-child.test.ts` 的服务端照产品做法装上 projects 的字数声明（快照生效后关闭时的两笔第一次真的送到）；第一个提交是从同批改动里切开的，只在两个提交合起来的状态上验证过。

## 22. S7 完成（2026-11-27）

提交 `803a19e41`：`architecture.test.ts` 加统计插件的导入白名单（只列现在用到的，S8 用 `vue`、nb-ui 时登记）与网络入口规则（语法树查，比计划多拦 `Bun.serve`、`Bun.udpSocket`、裸 `require`），声明位置规则扫三张产品定义表；补 S6 的缓存 token 与计数出错只留诊断两条用例。只引类型的导入不查、只查直接导入（传递依赖不追），记为已知限制。S1 到 S7 合成一个提交范围交 omp `@review` 后台审。

## 23. omp 实现审查的处理（S1 到 S7，2026-11-27）

报告：`evidences/impl-review-omp.txt`（静态核实，它的命令被审批层拒绝，没跑测试）。4 条（重要 3、建议 1），都成立：

| 条 | 处理 |
|---|---|
| 1 原型键标签（`constructor`、`__proto__`）让合并得 NaN | 改：合并只读写自有属性（或无原型对象），补用例 |
| 2 错误对象的 `code` 可能是密钥（`AIzaSy…`） | 改：错误码每段（按 `.`、`_`、`:`、`-` 切）至多 24 个字符；诊断与 lifecycle 同一规则，Spec 已改 |
| 3 清除续删按当前时钟算结束日，时钟回拨后旧数复活 | 改：`clearing` 一并存结束日，续删按存下的范围 |
| 4 `Bun` 别名、变量下标绕过不联网检查 | 改：统计源码里出现标识符 `Bun` 即违规（统计用不到它） |

提交 `fded579e1` 修完 4 条，新用例改前都失败、5 个变异都被拦下。接受 `clearing.end` 必填不兼容旧形状（分支没发布过）。剩下的同类缺口（时钟先往后写了数、拨回后再清除，那几天在范围外）记为 Spec 的已知限制，不加机制。后端部分（S1 到 S7）到此完成，剩 S8。

## 24. S8 交回与前端审查的处理（2026-11-29）

提交 `9d3b9dee3`：视图入口（编辑页、命令“打开统计”、设置的“统计”页）、读数（不按指标过滤，挂上与窗口拿到焦点时重读）、四个组件与 Lab 场景、单测与 dom 测试、e2e 一条；7 个单元变异与 1 个 e2e 变异都被拦下。与计划不同的几处：入口用 `onStartup` 激活（运行时没有按页面或命令激活的事件，同 plot）；命令域词表加 `stats`（commands Spec 的词表已同步补上 `agent`、`stats`）；`dashboard.ts` 用绑 `typeof` 的字面量引别的插件的指标 id（白名单只许导别的插件的 `shared/contracts.ts`）。主会话复跑 `test:affected --package neuro-book --typecheck --since master`：只有 `ProvidersPage.dom.test.ts` 一条在负载 8 以上失败，单独重跑通过，归负载；`governance:check` 通过。

Sonnet 前端审查（[报告](evidences/impl-s8-review-sonnet.txt)）：阻断 0、重要 3、建议 10。

| 发现 | 处理 |
|---|---|
| 1 挂撤与清除后重读、读数序号没有用例 | 改：补用例 |
| 2 条形图轴文字随 viewBox 缩小 | 改：按容器实际宽度画 |
| 3 条形图没有键盘与读屏路径；热力图提示兼当播报区 | 改：表格视图或键盘路径二选一；播报区与视觉提示分开 |
| 4 清除时页面没开，下次挂上先画旧数 | 改：清除成功后作废读数 |
| 5 绕 nb-ui `Table` 多根包了一层 | 改上游：nb-ui 里根前有注释的组件改回单根，再去掉这层 |
| 6 范围净增的过渡随数值重播 | 改：`key` 只随范围 |
| 7 暗色下淡底与第 1 档对比 1.33:1 | 改：四种内置配色各算一遍，调混色比例 |
| 8 英文图例在 390 宽被挡 | 改：图例移出横向滚动区 |
| 9 有失败、全无单价时写成“$0.00+” | 改：没有任何有单价的费用时写“—” |
| 10 浏览器与服务端的“今天”可能差一天 | 不改：同一台机器，本机日一致；网页形态跨时区另说 |
| 11 死分支、刻度出现小数、换范围后提示显示旧数 | 改 |
| 12 空态与图、读取中与读完的高度不同 | 改：同高占位 |
| 13 指标 id 用字面量绑类型 | 不改：行为正确、有类型与测试兜底；下一个读这些 id 的视图出现前挪进 projects、models 的 `shared/contracts.ts`（记为后续） |

## 25. S8 审查修正与合入（2026-11-29）

两个提交：nb-ui 里九个模板根前有注释的组件改回单根（只挪注释，开发构建里不再是多根，`out-in` 过渡能直接作用在 `Table` 上），统计按上表改 1 到 9、11、12。与上表不同的两处：

- 11 里的“死分支”（页面挂上时标签停在“全部”就先读一次）保留：编辑器按标签留着页面状态，插件停用再启用后读数重建、“全部”回到没读过，这条分支走得到；只改了注释。
- 7 的目标“淡底对第 1 档 1.5:1”没达到（四种配色最低 1.22）：相邻各档都在 1.5 以上、第 4 档 6.8 以上时亮度范围已用完，淡底与第 1 档靠灰与蓝的色相区分，接受。

热力图的读屏写法（组加 `aria-activedescendant`、视觉隐藏的实时区）没在真实读屏软件上试过。子代理的 6 个变异都被拦下。主会话在变基后的分支上复跑 `test:affected --package nb-ui --package neuro-book --with-consumers --typecheck --since master`、`governance:check --since master`、`e2e/stats-view.e2e.ts`，都通过；合入 master（`a3e673c8d`）。后续：13 的指标 id 挪进 projects、models 的 `shared/contracts.ts`；10 记为已知限制（网页形态跨时区时浏览器与服务端的“今天”可能差一天）。

## 26. 晋升前逐条核对（2026-11-29）

Opus 逐句核对 `stats.local` 与诊断的“本机观察”（[报告](evidences/promote-check-opus.txt)）：本机观察全部对上；统计 19 处对不上（没实现 1、与字面不一致 5、没有测试 11、Spec 写错或写多 6，有重叠），另有 nb-runtime 一处过时注释。

| 清单 | 处理 |
|---|---|
| 1 耗时与里程碑的方法没有 | 改 Spec：术语与输入里这两样标 planned |
| 4 声明的拒收条件写少 | 改 Spec：补上计数带标签、带标签没写标签、列表重复或含 `$overflow`、不带标签的标“本机” |
| 5 第一次数字数没完成就关闭时不交 | 改 Spec：写进输出 8 |
| 7 致命也计入错误码 | 改 Spec：“错误或致命” |
| 12 费用“—”的判据 | 改 Spec：按 S8 审查后的实现写 |
| 14 禁止出网环境没有运行期验证 | 改 Spec：输出 15 写成静态检查加已知限制，验收 5 注明未做 |
| 16、17 存储形状写错、写少 | 改 Spec：每日每声明者一条记录，另存声明者 id 与清除时刻、范围 |
| 18 验收 1 拆成窗口时序与子进程落地两段测 | 接受：两段合起来覆盖，不另写跨子进程的午夜用例 |
| 2、3、6、8、9、10、11、13、15、19 没有测试 | 补用例（派 Sonnet），另补“今天前 400 天”的边界与改那段过时注释 |
