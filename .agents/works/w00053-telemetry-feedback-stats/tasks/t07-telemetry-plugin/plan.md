# t07 遥测插件：实施计划（第 2 稿，设计审查之后）

## Context

新内置插件 `nbook.telemetry`：告诉用户会发什么、让用户决定发不发，按 [`telemetry.protocol`](../../../../../docs/specs/telemetry/protocol.md) 把匿名档（界面叫“基础统计”）、在线心跳与使用档发给官方站的统计模块。合同是 [`telemetry.client`](../../../../../docs/specs/telemetry/client.md)；数从 [`stats.local`](../../../../../docs/specs/stats/local.md) 的只读接口来（t06 已实现）；告知的界面形式、叫法与设置页由第 1 轮评审定（[Task README](README.md)，开发者 2026-11-29）；向导的第五步登记在 [`runtime.desktop-shell`](../../../../../docs/specs/runtime/desktop-shell.md) 输出 34（planned）。

批准依据：已接受的提案 [本机统计、遥测与反馈](../../../../../docs/proposals/telemetry-stats-feedback.md) 与 [ADR 0062](../../../../../docs/adr/0062-telemetry-tiers-by-identifiability.md)。官方站的写入口已在 w00037 t06 合入（`packages/nb-site-telemetry`）；官方站还没部署（w00037 t13 未开工），收集清单第 1 版还没有任何发行版发过。

工作方式：Opus 子代理按片实现，主会话审 diff、跑验证；e2e 按“测试分工”交 Sonnet 子代理；Work 分支 `feat/w00053-telemetry-feedback-stats`、worktree `.worktree/w00053-telemetry-feedback-stats`。实现审查碰跨进程、数据格式与对外发送，按快速审查。

第 1 稿的设计审查（Opus 后端 19 条、Sonnet 界面 12 条、omp 14 条）与处理见 `evidences/design-review-*.txt` 与本文末“审查处理”。

## 技术选型

| 问题 | 选用 | 理由；否决了什么 |
|---|---|---|
| 字段、取值、清单版本、写入口路径、错误码 | 官方站的合同包 `@notnotype/nb-site-telemetry-contract`（应用新增运行时依赖） | 两边共用一份合同；运行时只依赖 TypeBox、许可相同，`pack-app` 把工作区包打进产物。否决在应用里抄一份 |
| 测试里的写入口 | `@notnotype/nb-site-telemetry` 的公开入口 `createTelemetryModule` 加 `telemetryMigrations`（应用新增开发依赖），在测试进程里用 `bun:sqlite` 临时库与 `Bun.serve` 起；开库与迁移的小函数写在应用的测试支持里 | 依赖用真的；只走公开入口（`createIngestApp` 不在入口里，不深导入）。否决自写替身与起整个 `nb-site-server` 进程 |
| 发 HTTP | 网络出口 `networkKey.fetchFor()`（沿用用户代理设置），`redirect: "manual"`，超时 15 秒 | 同 `web-tools`、`models`。否决直接 `fetch` |
| 计时与随机 | 内核时钟 `clockKey`；随机数经装配参数注入 | 测试用 `ManualClock`；不引库 |
| 是不是发行构建 | 构建期常量：`scripts/pack-app.ts` 的 `Bun.build` 加 `define`，只在发布流水线打开 | 命令行与桌面载荷是同一份产物，一个判据管两者；环境变量会被继承伪造，桌面连到 `nbook start` 的实例时也拿不到壳的变量。否决经壳的环境变量传频道 |
| ISO 周、UTC 日、时区到大区 | 手写纯函数与表 | 仓库没有日期库；为几个函数不引库 |

## 关键设计

### 合同包与官方站一侧（`packages/nb-site-telemetry-contract/`、`packages/nb-site-telemetry/`）

- **使用档第 1 版的 owner 名单直接改**：补上 `nbook.stats`、`nbook.page-agent`、`nbook.telemetry`。v1 还没有发行版发过、官方站没部署，合同包 AGENTS 里“发布之后不改”的前提不成立（写明理由）。应用一侧的核对测试改成双向相等：`productPlugins` 的 id 加 `runtime.diagnostics` 等于名单去掉 `other`。
- **变更种类**：每个清单版本标注“相对上一版的变更种类”（只加取值或改说明、新增字段或改分档表、使用档新增类别）。第 0 片核对合同包现有没有；没有就加，官方站与应用共用。
- 合同包的 `dailyReportSchema` 不查 `errors` 里 owner 与 code 成对唯一（服务端的 `validate` 查）：应用一侧的组装单测自己断言，另外对着真实写入口跑一次。

### `packages/neuro-book/src/plugins/telemetry/`（新插件）

**shared/**

- `contracts.ts`：三个设置 `basic`、`heartbeat`、`usage`（`layers: ["user"]`，指向本插件的 page 分区“隐私”）；用户层记录（见“存储”）；远程合同 `telemetryContract`（`provider: "server"`，`callers: browser`）：
  - `status() → TelemetryStatus`：每条路径的判定（见“关卡”）、最近一次成功的服务端日、下一份的状态；
  - `preview() → {state, body?}`：见“查看将要发送的内容”；
  - `finishNotice({where, basic?, usage?})`：一次 `update` 写告知记录与（向导时）两个设置；
  - `presence()`：窗口里有过用户操作；
  - `upgradeFailed(id)`：窗口收到“更新没有完成”时报一次（带壳给的通知 id 去重）；
  - 事件 `changed`：告知记录写下、设置变化、发送成功时推给所有窗口。
- `facts.ts`（纯函数，不碰 `node:*`）：`osVersionOf(platform, release)`（Windows 内部版本号 22000 起为 11；macOS 按 Darwin 主版本 22→13、23→14、24→15、25→26、26→27，其余 `macos`；Linux 一律 `linux`）、`regionOf(timeZone)`、`localeOf(displayLocale)`、`isoWeek(day)`、`utcDay(ms)`、`countBucket(n)`。输出逐值对合同包的 schema。
- `compose.ts`（纯函数）：
  - `composeDaily(facts, usageDay | null, state) → DailyReport`。`usageDay` 是上一个完整本机日的 `StatsDay`（三个指标）。规则：错误码标签按第一个冒号拆成 owner 与 code，`runtime` 映射为 `runtime.diagnostics`，`$overflow` 与拆不开的记 `{other, other}`；不在清单里的 owner 记 `other`，码不在该 owner 名下的记 `other`；**先按归一后的键相加，再分档**，按次数从大到小取 50 项，其余并进 `{other, other}`。`crashes` 取 `nbook.telemetry.crashes` 的次数分档。`upgrade`：当天有 `failed` 记 `failed`，否则有 `succeeded` 记 `succeeded`，否则 `none`。
  - **什么时候带使用档**：上一个完整本机日晚于 `lastReportedLocalDay`、并且晚于 `usageSince` 时才带 `usage` 段；否则不带（`usageEnabled` 照实写；协议允许开着而不带）。这样一个本机日至多报一次，打开当天整天不报。
  - `recheck(pending, verdict)`：输出 8。

**backend/**

- `gate.ts`，关卡：`decide() → {daily: {anonymous, usage}, heartbeat, event}`，每项是 `{ok: true} | {ok: false, reason}`，`reason` 取 `not-release`、`env-off`、`no-address`、`no-notice`、`notice-this-run`、`basic-off`、`setting-off`、`manifest-paused`、`stats-unavailable`。发送器、预览与设置页都只读它；出口函数 `post()` 在发出前再断言一次对应项放行。“发行构建”与写入口地址是插件的装配参数：产品入口给构建期常量与生产地址常量，测试装配给 `true` 与本地地址；环境变量只能关（`NBOOK_TELEMETRY=off`），不能开、也不能改地址。
- **存储**：发送状态放在一条用户层记录 `sendState = {pending, events, lastServerDay, lastReportedLocalDay, usageSince, installDay, crashMarker, lastHeartbeatSegment}`，每次改动经一次 `update` 写完；拿到 200 时在同一次 `update` 里写 `lastServerDay`、`lastReportedLocalDay` 并删 `pending`。`pending` 存不下（`update` 失败）就不发，记一条诊断。告知记录另一条（窗口会订阅它）。
- **每日上报的时刻**：服务端进程启动、关卡放行后，若本机 UTC 日晚于 `lastServerDay`、又没有 `pending`，**立刻组好并存下** `pending`（编号 22 个字符）；在之后 1 到 10 分钟内均匀随机的时刻发。进程在那之前停止就算没发，下一次启动接着用存下的 `pending`。重试 1 分钟起逐次加倍、至多 6 小时；`pending` 里记“存下时刻”与“已尝试次数”，超过 48 小时或 16 次丢弃（时钟回拨时不会无限延长）。每次尝试前 `recheck`。
- **立即事件**：与每日上报共用“先存编号、退避、过期、尝试前核对”的代码；`events` 至多 4 条；“已发过”就是从 `events` 里删掉。关卡对事件关着时事件留着，按 48 小时过期。
- **心跳**：基础统计与在线心跳都开、最近 15 分钟内有窗口调过 `presence()` 时，每个 UTC 15 分钟段在段内随机一个时刻发一次；失败不重试，等下一段。发之前把这一段写进 `lastHeartbeatSegment`（先写再发），服务端重启后同一段不再发；结果不明的那一段算发过。排好的发送在设置变化时取消，回调里发之前仍按关卡再判一次。窗口一侧在 `pointerdown`、`keydown`（捕获、被动）后至多每分钟调一次。
- **崩溃**：`crashMarker = {runId, startedAt, touchedAt}`，服务端启动时写、每 15 分钟更新 `touchedAt`、正常停止时删；`runId` 是进程内存里的随机串。下一次启动时看到别的 `runId` 的标记：若系统开机时刻（`Date.now() - os.uptime() * 1000`）晚于 `touchedAt`，按关机或重启处理，不算；否则记一次 `nbook.telemetry.crashes` 并（使用统计开着时）排一条 `crash` 事件。同一进程里插件重新激活看到自己的 `runId`，不算。已知限制：注销不重启、被任务管理器结束都算崩溃；崩溃记在发现它的那个本机日。
- **升级失败**：窗口一侧经 `windowDesktopKey.onUpdateOutcome` 收到“更新没有完成”时调 `upgradeFailed(id)`，服务端记 `nbook.telemetry.upgrade`（标签 `failed`）并排一条 `upgrade_failed` 事件；“已更新”时记 `succeeded`。指标由遥测声明（它是记数的一方）。这个订阅是第 4 片新加的（见第 0 片结论 3）。
- **installWeek**：`installDay` 在插件第一次激活时写。这时状态根已有更早的痕迹（本机统计里有今天以前的数据，或桌面的首次启动记录早于今天）就记成“更早”，上报发 `older`，避免老用户升级后第一周都被算成新装。
- **出口 `post(path, body)`**：回应分类：2xx 成功（每日 200、心跳 204、事件 202）；200 的 `dropped` 非空记一条 `warn` 诊断（不带内容）；400 `invalid_report` 与 413（含无体）丢弃并记诊断；429 按 `min(Retry-After, 6 小时)`；5xx、连不上、超时、网络出口选不出路按退避；3xx 与其他状态码丢弃并记诊断。遥测自己的诊断用 `warn`、不带错误码，免得被统计成错误码再上报。
- **时钟**：日期都按本机时钟算。已知限制：本机时钟偏一周以上时 `installWeek` 会被服务端拒收；时钟快慢在 UTC 零点前后可能让同一服务端日多一份。Spec 的失败表照实改写，不再写“不影响日期口径”。

**web/**（拆成三个入口）

- 在场与升级提示（每个窗口都跑，不依赖通知服务）。
- 告知（`notificationsKey`、`windowDesktopKey` 都是 `required: false`），见“告知”。
- 设置页“隐私”：`TelemetrySettingsPage`（同名 `.md`、Lab 场景，照第 1 轮草稿改成正式组件）。三个开关用 `SettingsRow`；“最近一次发送”与“下一份将要发送的内容”是只读行与动作行，用 `SettingsActionRow`。挂上、窗口拿到焦点、收到 `changed` 时重读 `status()` 与 `preview()`。从属开关停用时，把行的说明文字换成原因（“基础统计关着时不发送”，同一行、不加行），键盘与触屏都看得到。

### 告知

- **谁先出**：遥测的告知入口看窗口里有没有 `windowDesktopKey`。浏览器里没有：告知记录不存在时直接发工作台通知。桌面里有：等桌面插件的首次启动宿主经遥测窗口服务调 `noticeSettled(outcome)`，`outcome` 是 `wizard-will-not-open`、`wizard-closed-without-notice`、`wizard-showed-notice`；前两种才发通知。桌面插件一直不调（出了问题）就不发通知，等于没告知、不发数据（宁可不发）。这样遥测不依赖桌面插件，桌面软依赖遥测。
- **工作台通知**：信息色调，常驻，动作“打开设置”打开“隐私”页。用户点动作或关掉时调 `finishNotice({where: "workbench"})`，这时才算告知过（第 1 轮评审板的说法）；刷新、关窗没有点，下次照样出现。几个窗口都出了通知时，任一个被点或关掉，服务端推 `changed`，其余窗口 `dismiss` 自己那条。e2e 按通知栈里的标题文字定位（通知的公开合同不加测试属性）。
- **向导第五步**：
  - `FirstRunWizard` 的步骤改成稳定的键：`welcome`、`appearance`、`desktop`、`telemetry`、`ready`；宿主给键的列表，缺省四步。`data-step` 仍是序号，另加 `data-step-key`；“最后一步”按列表长度判断；进度条列数随列表；宿主的 `next()`、进入最后一步时读作品目录都改成按键判断。现有 11 个 Lab 场景与 dom 测试不动，新增含遥测的场景。
  - 这一步的内容由遥测窗口服务交出的组件画（经向导的具名插槽），文字在遥测的目录里，与设置页共用。
  - 两个开关的初值取设置此刻的有效值（全新状态根就是缺省的开、关）；基础统计关时使用统计显示为关并停用，说明文字换成原因。
  - **写入时机**：在这一步按“下一步”时调 `finishNotice({where: "wizard", basic, usage})`；成功才前进，失败留在这一步、状态行说明原因（与第 2、3 步写失败的说法一致）。在这一步按 Esc 或“上一步”不写；Esc 跳过时向导告诉遥测 `wizard-closed-without-notice`，随后出工作台通知。命令重开向导时同样，只有按“下一步”才写。
  - “会发送什么”的说明放在向导内容里（二级对话框），Esc 先关它、焦点回到那个按钮。
- **隔一次启动**：服务端进程内存里的标志“告知是这次运行写的”；在它为真时关卡对三条路径都回 `notice-this-run`。壳在服务端意外退出后重启它算一次新的运行，写进 Spec 的时序与寿命。
- **非发行构建与 `NBOOK_TELEMETRY=off`**：非发行构建照常显示告知（界面可测；设置页写“此构建不上报”）；`off` 时不出向导这一步、不发通知。e2e 夹具缺省设 `NBOOK_TELEMETRY=off`（与 `NO_ONLINE_CATALOG` 同一处），遥测自己的 e2e 不设。

### 查看将要发送的内容

预览只展示存下的 `pending` 原文（先跑一次 `recheck`，与下一次尝试会发的一致）。没有 `pending` 时只给状态：`sent`（今天已发送）、`next-run`（下次启动后才有）、`off`（基础统计关着）、`not-release`（此构建不上报）、`env-off`。因为 `pending` 在服务端一启动就存下，一天里大部分时间要么有原文、要么“今天已发送”。

### 清单变更（输出 14）

告知记录里存当时两档的版本。启动时按 `(记录版本, 最新版本]` 区间取最重的变更种类：只加取值或改说明，照发；新增字段或改分档表，那一档停发，直到再次告知；使用档新增类别，同时把 `usage` 设置写回关、清掉 `usageSince`。再次告知用同一种工作台通知，再告知后不再隔一次启动。文案（2026-11-29 交开发者看过推荐，没有异议按“待确认默认追认”处理）：有一档因新增字段停发时，标题“发送的内容有变化”、正文“这个版本的基础统计（或使用统计）多了几项，下次启动起照新的内容发送。”；使用档新增类别时，标题“使用统计已暂时关闭”、正文“这个版本的使用统计多了新的类别，要继续发送，请在设置里重新打开。”；两种同时成立只发后一条。记录里的版本比最新的还新（降级安装）时那一档停发、再次告知（第 7 片自定）。

### 发布流水线

- `release.yml` 的冒烟作业（含 registry-smoke 与 `--previous`）在作业级设 `NBOOK_TELEMETRY=off`；这个变量名从此按跨版本合同对待。
- 生产写入口地址是常量，官方站部署前为空，空时关卡回 `no-address`。`release:prepare` 的只读检查加一项：地址非空时核对冒烟作业设了关闭变量。
- 查 `desktop/scripts/smoke` 里在工作台上点的几处会不会被常驻通知挡住（设了 `off` 就不会出）。

## 第 0 片的核对结论（2026-11-29）

1. **变更种类**：合同包的清单版本（`AnonymousManifest`、`UsageManifest`）只有 `version`，没有变更种类。第 1 片给两种清单加 `change: null | "values" | "fields" | "category"`（第 1 版为 `null`），官方站的测试随改。
2. **发行构建**：发出去的应用包只由 `scripts/pack-app.ts` 生成（npm 包与桌面载荷同一批字节）；开发服务、`build:server`、`build:e2e` 与 `src/cli/cli.test.ts` 是另几套打包，不经它。所以在 `pack-app` 的 `Bun.build` 上**无条件**加 `define`，不看是不是在 CI：发布有时在本机代跑，带标记的就是会发出去的那份。冒烟跑的也是这份，所以 `release:smoke` 起的进程与 `release.yml` 的冒烟作业都设 `NBOOK_TELEMETRY=off`。
3. **升级结果**：“已更新”“更新没有完成”是壳经桥交给窗口宿主的提示（`web/host/desktop-updates.ts`，由 `boot.ts` 装配），插件拿不到；`windowDesktopKey` 也没有这一项。第 4 片给 `WindowDesktop` 加 `onUpdateOutcome(listener)`（`{id, kind: "updated" | "update-failed", version}`），由 `desktop-updates.ts` 收到这两种提示时转出；后订阅的监听在订阅时补交这次运行里已经收到的结果（插件入口可能晚于提示到达）；同一个 id 转到别的窗口时服务端按 id 去重。
4. **测试里的写入口**：在应用的 Bun 测试进程里用 `createTelemetryModule` 加 `telemetryMigrations`、`bun:sqlite` 临时库、`Hono` 挂在 `TELEMETRY_INGEST_PREFIX`（`/v1`）下、`Bun.serve` 起，试发心跳得 204。合同包的 `INGEST_PATHS` 已带 `/v1`。应用的 `package.json` 要声明开发依赖（现在能解析只是因为根的 `node_modules` 里有工作区链接）。

## 实施中定下的（2026-11-29）

- **第 2 片**（`7fd38097c`）：`pending` 另存 `notBefore`（退避与 `Retry-After` 定下的时刻在重启后照样等）；进程内记“这次运行成功过的 UTC 日”，本机时钟快时不一份接一份地发；基础统计关掉时立刻丢弃存下的那份。
- **`form`**：修正批 1（`e3885b23e`）里桌面壳起服务端时设 `NBOOK_RUN_FORM=desktop`（`src/shared/run-form.ts`），服务端读到报 `desktop`，其余报 `cli`。
- **`installDay`**：修正批 1 改成看状态根第一层条目与 `storage/user.sqlite` 的最早时刻（`min(birthtime, mtime)`），早于本机今天就记“更早”；本机统计里有今天以前的数据作第二个来源。
- **错误码标签**：按第一个冒号拆（插件 id 不含冒号，码里可以有），不是“最后一个”。
- **成功日**：`sendState.lastSentUtcDay` 与 `lastServerDay` 在同一次写入里存下，替代第 2 片进程内的记法；重启不会多发。
- **冒烟与应用包 e2e**：`app-package.e2e.ts`、桌面冒烟的 `startApp`、`smoke-macos.ts`、`scripts/release/pack-smoke.ts` 已设 `NBOOK_TELEMETRY=off`；更新冒烟在更新后由更新器重新拉起的应用继承不到它，第 7 片处理。
- **第 5 片**（`9637748f4`）：告知记录只由服务端写（`backend/notice.ts`），窗口经 `finishNotice` 交来。远程方法的输入只能是一个对象 schema，所以 `basic`、`usage` 在 schema 里可选，向导缺了其一时以 `choices-missing` 失败；向导时先写两个设置再写记录（设置写失败就不写记录）。工作台交来时已有记录不改。`changed` 只在告知写下与三个设置变化时推，发送成功不推（设置页的“最近一次发送”在第 6 片按窗口获得焦点时重读补上）。桌面插件激活时先等 `wizardStep()` 定下步数；桌面里用户层配置一直不可用时向导不打开、也不报结果，所以不发通知（宁可不告知、不发）。“隐私”页本片只有骨架（三个开关与“最近一次发送”），停用原因放在 `SettingsRow` 的状态图标里。

## Spec 与文档改动

- `telemetry.client`：发行构建的定义（构建期标记，命令行与桌面相同）；`channel` 取应用的发布阶段；环境变量名与“只能关”；输出 2 改成“点动作或关掉才写告知记录”、向导经“下一步”写；输出 3 写入时机；输出 6 的发送时刻分布；输出 9、10 的“打开当天整天不报、一个本机日至多报一次”；输出 13 的预览语义；输出 12 的崩溃判据与已知限制；失败表的时钟一行；副作用与数据（一条发送状态记录的各项）；时序与寿命（意外退出后重启算新运行）。
- `telemetry.protocol` 与合同包：变更种类；v1 owner 名单补三项。
- `stats.local`：两个新指标的来源。
- `runtime.desktop-shell` 输出 34：步骤按键，第五步由遥测画；实现后去 planned。
- `network/egress.md` 的对外请求清单加遥测一类；`docs/standards/releasing.md` 加地址与冒烟变量；`docs/modules/monorepo-boundaries.md` 官方站一行补应用依赖遥测合同包（运行时）与统计模块包（只在测试里），`nb-site-server/AGENTS.md` 同步。
- 新组件 `TelemetrySettingsPage.md`、遥测的向导步骤组件 `.md`；`FirstRunWizard.md` 改步骤模型。

## 切片

0. **核对**（不写产品代码）：合同包有没有变更种类；`pack-app` 的 `define` 与发布流水线怎样只在发布时打开；窗口能否从 `windowDesktopKey` 订阅到“已更新”“更新没有完成”；`createTelemetryModule` 在应用测试进程里起的最小样例。结论写进本计划。
1. **合同与纯函数**：合同包的名单与变更种类（连同官方站的测试）；插件骨架、设置、`facts.ts`、`compose.ts`；双向名单核对测试。
2. **关卡、存储与发送器**：`gate`、`sendState`、每日上报、出口与回应表；对着真实写入口的集成测试（Smoke：告知后第二次启动发出一份合格的每日上报；回应丢失后重启用同一个编号；200 之后写记录之前被结束不多报；产品装配、非发行构建、设了各种环境变量时写入口收不到请求；预览原文与收到的请求体逐字节相同）。
3. **心跳与在场**。
4. **崩溃、升级与立即事件**。
5. **告知**：工作台通知、`noticeSettled`、向导步骤模型与第五步。
6. **设置页“隐私”**。
7. **清单变更、发布流水线**与收口：Spec 晋升前逐条核对。

每片一个提交，片内自跑 `bun run test:affected --since <片起点>` 与 `bun run typecheck`。

## 验收映射

| Spec 条目 | 覆盖 |
|---|---|
| client 输出 1、4、15 与验收 1、6 | 第 2 片集成测试（真实写入口；启动之间换 `ManualClock` 与进程标志） |
| client 输出 2、3 与验收 2 | 第 5 片 dom 测试（向导写入时机、通知与 `noticeSettled`）与 e2e |
| client 输出 5、8、17 与验收 5 | 第 2 片 `gate` 单测；第 6 片 dom 测试 |
| client 输出 6、7 与验收 3 | 第 2 片集成测试 |
| client 输出 9、10 | 第 1 片 `compose` 单测（打开当天、次日、关了再开、启动时才发现已开；同一本机日不报两次；重复对归并） |
| client 输出 13 与验收 4 | 第 2 片集成测试（预览与收到的字节相同）；第 6 片 e2e 只断言预览区、复制与状态 |
| client 输出 11 | 第 3 片 |
| client 输出 12 | 第 4 片（关机不算、重新激活不算、事件只发一次） |
| client 输出 14 | 第 7 片 |
| protocol 全部字段 | 第 1 片逐值对合同包 schema；第 2 片对真实写入口 |

## 验证

- 每片：受影响单测与类型检查；第 2 片起的集成测试对着测试进程里的真实写入口。
- e2e（合入前跑一次）：`telemetry-notice.e2e.ts`、`telemetry-settings.e2e.ts`、`desktop-first-run.e2e.ts`（现有，改）。e2e 夹具缺省 `NBOOK_TELEMETRY=off`，所以其余 e2e 不受影响；改夹具的那一片跑一遍数通知的几个文件（`background-tasks`、`desktop-update`、`models`）确认。开工前在起点上跑 `desktop-first-run.e2e.ts` 作基线。
- 未验证的边界：真实的生产写入口（地址未定）；Windows、macOS 上 `os.release()` 的真实取值（在 pc-notype 上补测一次 Windows 11）；关机判据在真实关机下的表现。

## 测试分工

主会话与 Opus 编码子代理写纯函数、发送器与集成测试；Sonnet 子代理按 Spec 写 e2e。约定：

- 通知：按通知栈 `[data-notification-stack] [role='status']` 与标题文字定位。
- 向导：面板 `data-step-key="telemetry"`；两行开关 `data-telemetry-option="basic|usage"`。
- 设置页：根 `data-telemetry-settings`；开关 `data-telemetry-setting="basic|heartbeat|usage"`；最近一次发送 `data-telemetry-last-sent="date|never|off|not-release|env-off"`；预览按钮 `data-telemetry-preview`、原文 `data-telemetry-preview-body`、状态 `data-telemetry-next="pending|sent|next-run|off|not-release|env-off"`。

分两段派：第一段在第 5 片前写通知与向导的用例，第二段在第 6 片前写设置页的用例。

第一段已写（分支 `t07/e2e-notice` 的 `c8f49ffdc`，第 4 片提交后并回 Work 分支）。它另外用到、实现要照着满足的：
- e2e 夹具缺省 `NBOOK_TELEMETRY=off`（`fixtures.ts` 的 `TELEMETRY_OFF`），遥测自己的用例传空串打开（`e2e/support/telemetry.ts` 的 `TELEMETRY_ON`）。
- 向导各步都有 `data-step-key`（`welcome`、`appearance`、`desktop`、`telemetry`、`ready`），两行开关是 `[data-telemetry-option] [role='switch']`。
- 设置窗口里“隐私”页的导航项是 `[data-settings-nav]` 里文字为“隐私”的那一项；进页后 `[data-telemetry-last-sent]` 出现，`NBOOK_TELEMETRY=off` 时它的值是 `env-off`。
- 设置页开关：`data-telemetry-setting` 放在开关本身（`role=switch`）或它所在的行上都可以，用例两种都认。
- 通知在任何页（含书架）都会发，不只在工作台页。


## 不做与风险

- 不做诊断报告、反馈、问卷；不给第三方插件上报入口。
- 生产地址未定：空即不发；发布前的检查见“发布流水线”。
- 崩溃判据粗：注销不重启、被结束都算；记在发现的那天。
- 心跳只看按键与指针；只用读屏虚拟光标时可能不算操作。
- 本机时钟偏得多时少数上报被拒或多一份（已知限制）。

## 审查处理（第 1 稿）

Opus 后端 19 条、Sonnet 界面 12 条全部成立，处理都已写进上文。Opus 第 12 条里“用回应的 `Date` 头算时钟偏差”没有采纳：只为本机时钟偏一周以上的少数机器加一套偏差状态，收益小，改为写进已知限制。

omp（`@review`，审的是第 1 稿，90 分钟时限截停后续跑补完）有效 14 条：12 条第 2 稿已经改掉（关卡按路径、构建期标记、升级失败的来路、错误码表的核对改成名单双向相等、本机日去重、告知写入时机、写入口走公开入口、运行标志、关机不算崩溃、预览不现组、清单变更再告知、心跳发前再判）。新的两条已写进上文：心跳按 UTC 段存 `lastHeartbeatSegment`，重启后同段不重发；`onUpdateOutcome` 给后订阅的监听补交已收到的结果。第 6 条（“运行中”标记在哪一步删）不改：标记带进程内的运行串，同一进程里插件重新激活不算崩溃；在插件停止时删，之后进程在收尾中被结束最多少记一次崩溃，可以接受。

## 实现审查的处理（第 3、4 片与修正批 1）

快速审查：Opus（`evidences/impl-review-s4-opus.txt`）有效 7 条，重要 3、建议 4；omp（`evidences/impl-review-s4-omp.txt`）有效 3 条，都与 Opus 的第 1、3、4 条重合，没有新的。处理（修正批 2，在第 6 片之后）：

- 成立、要改：关了又开时 `usageSince` 不重置（设置变化时同步记下“关过”）；持久化的本机日与心跳段在未来时只挡不放（晚于此刻时不拿它挡）；升级结果去重改用壳写下结果时生成、跨运行不变的身份（提示编号每次运行从 1 起，两个方向都会算错）；心跳段内改设置与 notBefore 核对补用例；关卡运行中放行后，留着的事件换成立即尝试；心跳随机时刻离段末至少 30 秒、在场节流改用单调时钟、被挤掉的在途事件不再发出、两段重复的记数代码合并。
- 成立、改不了代码先写限制：Windows 开着快速启动时，关机不重置系统开机时刻（微软的 Get-Uptime 文档写明），关机时服务端没能有序停止的会被记成崩溃。服务端宿主已把 SIGHUP、SIGTERM 当作有序停止，Windows 关机时服务端能不能收到、来不来得及删标记，要在 Windows 上实测（开发者手测项）；不成立再考虑由壳提供“正常结束”的事实。写进 `telemetry.client` 输出 12 的已知限制。

## 前端实现审查的处理（第 5、6 片）

Sonnet（`evidences/impl-review-fe-sonnet.txt`）有效 12 条，都是建议级。11 条改（修正批 3，在修正批 2 之后）：记录写不下时状态行说清设置已写下；写入在途时关掉向导，等结算后再报结果；写入期间页脚显示进行中；窗口里告知的状态只进不退；预览换内容也有过渡；“最近一次发送”没读到时留空位；补 `createWizardStep`、`SettingsRow` 插槽的测试与嵌套对话框的 e2e；停用开关的 `aria-describedby`；环境变量关掉的说法照 Spec 改、补英文场景。第 12 条不改：遥测那一步的 chunk 与向导的 chunk 来自同一个本机服务，前者加载失败时后者同样失败。

## 第 7 片的实现审查与 Spec 晋升前的核对

快速审查：Opus（`evidences/impl-review-s7-opus.txt`）有效 7 条，重要 2、建议 5；omp 在后台。Spec 逐条核对（Opus，`evidences/promotion-check-opus.txt`）：没实现 1、不一致 1、没有测试 3，其余逐句对上。处理（修正批 4）：

- 再次告知只对此刻开着、因清单变更停着的那一档：从没开过使用统计的人不再收到“请重新打开”。
- 撤掉第 7 片自定的“装回旧版本停发”：确认通知会把记录的版本往下改，两个版本来回切换时每次都停发、再告知；旧版本发的只会比告知时少，改成照发、记录不动。
- 冒烟脚本启动时自己断言遥测关着，`release:prepare` 按作业扫描留作第二道（只看脚本名会静默漏掉改了调用方式的作业）。
- 统计插件不可用时记一条警告；补第一次尝试的随机时刻、不排立即事件的四种情形、`channel`、再次告知后心跳重排的用例；尝试时刻夹到 6 小时而不是清空；环境变量关掉时不改设置；e2e 补验收 2 的原样场景（第一步按 Esc）。
- Spec 改的：输出 14“另一档不受影响”改成按两档的实际关系写（使用档在同一份上报里）；失败表补“别的 3xx、4xx 丢弃”。
- 不改：Windows 冒烟被强行结束时用户级变量留下（只影响开发机，效果是遥测保持关）；`pending.ts` 的 notBefore 兜底没有用例（手动时钟造不出墙钟回拨）。
- omp（`evidences/impl-review-s7-omp.txt`）有效 2 条：环境变量关掉时仍写回使用统计，修正批 4 已修；使用档新增类别却没能把开着的使用统计写回关时，确认再次告知会解除使用档、新类别照发，改成这次运行里使用档一直停着、不拿它再次告知、确认不改记录里使用档的版本，下一次启动再写回（`97478a4c4`，用只读的设置目录造真实的写入失败）。
- 合入前的 `test:affected --since master` 查出服务端宿主测试的插件名单少了 `nbook.telemetry`（第 1 片起就该改，之前只跑遥测目录没碰到），同一提交里补上。
