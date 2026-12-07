# t47 计划：Agent 输入框的自定义斜杠命令

第 2 版，2026-12-07 开发者已确认“待确认”三条（都按推荐）。第 1 版是主会话的方案；本版对照了一份只拿到目标的独立设计（Opus 子代理），取舍见文末“与第 1 版的差别”。

## Context

开发者 2026-12-07：Agent 输入框的 `/` 命令要有注册点。命令能改会话（像 `compact`、`new`），也能执行一段逻辑、把结果写进会话，比 Skill 更底层、能力更大。已定（[README](README.md) 的“开发者的决定”）：

1. 命令挂在 Agent 扩展上，插件经 `agent.extensions` 贡献；
2. 宿主写死的命令迁到同一套机制，只留一条执行路径，bot 会话能用哪些命令由同一套规则决定；
3. 第一版只给插件（含内置）。

依据：[`harness/extensions.md`](../../../../../docs/specs/harness/extensions.md)、[`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md)（指令按 `commandId` 幂等、单写者队列、收件箱）、[`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md)、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 20、22、30、52、65、66、[`agent/modes.md`](../../../../../docs/specs/agent/modes.md) 输出 12、[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md) 的输入框。参照 pi 的 `registerCommand`：命令上下文才有新建、分叉、压缩、`waitForIdle`，放在事件处理函数里会死锁。

术语：内核已有的 `CommandMap`、`commandId` 叫“指令”；斜杠命令在代码里一律叫 `slashCommand`，界面文字叫“命令”。

## 技术选型

无通用问题。命令名的解析沿用 nb-agent-ui 的 `resolveSubmission`；交回值的校验用已有的 TypeBox。

## 关键设计

### 声明：`defineExtension` 加 `slashCommands`（`nb-harness/src/kernel/api/extension.ts`）

```ts
slashCommands?: readonly {
    name: string;                         // ^[a-z][a-z0-9-]{0,31}$，不含 "/"
    description: SlashText;               // 结构上同 nb-ui 的 Text（内核不依赖 nb-ui，应用里加一条类型测试核对能互相赋值）
    argsHint?: SlashText;
    sessions?: "unowned" | "owned" | "all";   // 普通会话（缺省）、bot 会话、两种都有
    timeoutMs?: number;                   // 缺省 30 秒，上限 10 分钟
    run(args: string, ctx: SlashCtx): SlashResult | Promise<SlashResult>;
}[];
type SlashResult = void | {value?: JsonValue} | {reject: {code: string; text?: SlashText}};
```

- 只写在扩展里，不另写进 `agent.extensions` 的清单声明：一份信息一处写。用数组，同一个扩展能按档声明两条同名命令（`/reload` 在普通会话与 bot 会话里说明不同，取代 `nb-agent-ui/src/vue/builtin-composer.ts` 里的 `reload` 与 `reload-pinned`）。
- **来源**：只收 `plugin !== null` 的扩展（经 `agent.extensions` 贡献的）。Profile 自己与 Profile 里内联的扩展写了这个字段时忽略，诊断 `slash-command-source`；`defineProfile` 的类型里去掉这个字段。这样落实决定 3。
- **登记**（装配时，只写诊断，会话照常打开，同 extensions.md 输出 2 那一类）：名字不合规则丢掉（`bad-slash-command-name`）；先按会话头有没有 `owner` 套 `sessions`，再在剩下的里查重名。`SessionEnv.slashCommands.reservedPlugins`（应用传 `["nbook.agent"]`，内核不写应用名）里的插件与别人撞名时它赢，另一条丢掉（`slash-command-reserved`）；两个非保留插件撞名时两条都丢（`slash-command-conflict`，写明两个来源），同 `eval-object-conflict`，结果与加载顺序无关。
- 列清单与执行前的检查用同一个函数，浏览器不再自己过滤。

### 执行：`SessionApi.runSlashCommand`（`api/host.ts`、`dispatch/` 新增一个文件）

在打开会话的服务端进程里执行，不在浏览器：扩展的状态、设置、日志与单写者队列都在服务端。

1. **查重**：同一个 `commandId` 还在执行时等同一个 Promise；已收口的放在进程内的最近 128 条里，重发交回同一个结果。不写日志事件。
2. 在队列之外等装上与重新装配做完（不占队列项）。
3. 查本会话过滤后的命令表（没有得 `unknown-slash-command`）；`read-only`、`log-broken`、`session-closed` 照原样；同一会话已有命令在执行得 `slash-command-busy`（一个会话同一时刻只执行一条）。
4. 记下发起时的叶子；`AbortController` 接时限（注入的时钟）、会话关闭、扩展撤回、句柄坏四个来源。
5. **在队列之外调 `run`**。命令里调的会话指令各自走正常受理，各是一个队列项，所以 `await ctx.compact()` 不会死锁。
6. `run` 返回后校验收集到的 `emit`、`set`（没声明的事件或片、不能被 JSON 如实表示的值：整批丢弃）。没给幂等键的 `emit` 自动带 `${commandId}:e${序号}`。
7. **写入**：一个写入批。发起时的叶子已不在当前路径上（别处回退、切分支）时整批丢弃，得 `leaf-changed`。空闲时排进队列立刻写（`scheduled: "now"`）；有运行时（含只压缩、等审批）推进收件箱，到下一个边界写（`scheduled: "next-boundary"`），同 `mount` 的外部事实，conv 事件不会插进回复与工具结果之间。
8. 交回 `{value, scheduled}`。

**不死锁的前提**（写进实现合同）：处理函数不在任何队列项里执行；反应（`on`）的 ctx 没有执行命令的入口；重新装配、摘下、关闭会话不等在途的命令，只触发它的 signal，被撤回的扩展到写入时整批丢弃（`extension-revoked`）；`waitForIdle` 只等运行回到空闲，等审批时会等到时限。

**要先补的内核缺口（推断，切片 0 的探针证实）**：收件箱只在 `run/loop.ts` 的边界第 1 步写出（第 254 行）。只压缩的运行走不到边界，最后一个边界之后到的写入也要等下一次运行；`mount` 的外部事实现在就有这个问题。要在收口批之后排空收件箱。

### `SlashCtx`（`api/ctx.ts`）

- **读**：`state`、`settings`（getter，每次读当前叶子上的值：处理函数会 `await`，不能用反应那种快照）、`read(依赖)`、`model`、`tools`、`session`、`running`、`name`、`commandId`、`signal`、`resources`、`spend`。
- **写扩展事件**：`emit`、`set`，只能写自己的事件与片，按上面第 6、7 步写。
- **会话指令**：`compact`、`reload`、`clear`、`fork`、`setTitle`、`changeSettings`（只改自己这组设置），以用户身份发出，交回内核原样的 `CommandResult`；子指令的 `commandId` 是 `${commandId}:${序号}`，外层重发时做过的步骤得同一个结果。
- **等待**：`waitForIdle()`，跟随 signal 中止。
- **调模型**：`complete(request)`，走会话的模型端口，费用记进这个会话（见“待确认 2”）。
- **不给**：`send`、`enqueue`（要发话用交回的 `submit` 效果，走浏览器原来的发送路径：乐观消息、附件、被拒放回、bot 档的 `settlePending` 都在那条路径上）；`rewind`、`switchBranch`、`archive`、`changeProfile`（改写历史或换掉命令自己所在的装配）；`resolve`（代用户批准就绕过了审批）；`abort`、`edit`、`remove`、`release`、`resume`（用户对缓冲区与运行的直接操作，已有界面）；跨会话、命令套命令、交互式提问。插件是受信任代码（ADR 0022），这些限制是约定与防死锁，不是安全边界。

### 界面效果：命令交回 `value`，宿主照做（`agent/shared` 定形状，`web/session-host.ts` 执行）

```ts
type UiEffect =
  | {kind: "new-session"}
  | {kind: "open-session"; sessionId: string}
  | {kind: "open-model-picker"; query: string}
  | {kind: "submit"; text: string}
  | {kind: "notice"; text: Text; until?: "run-end"};
```

nbook.agent 用 TypeBox 校验，不合得 `invalid-result`。效果只作用于发起命令的会话：用户已换到别的会话就丢掉（与现在 `fork`、`plan` 的写法一致）；不认识的 `kind` 写诊断后忽略。

**放回输入框的规则对所有命令统一**：受理后清空；确定失败时放回原文并说明；结果未知时不放回、给说明，下次执行用同一个 `commandId`（按会话、名字、参数记）。取代 `pendingFork`、`pendingContextCommand` 两份各写的逻辑。

### 内置命令迁移

| 命令 | 扩展 | `sessions` | 做法 |
|---|---|---|---|
| `compact` | 新内置扩展 `nbook.agent.commands`（缺省全装） | all | `ctx.compact`；`nothing-to-compact` 等转成 `reject`；运行中受理交回 `notice{until: "run-end"}`，取代 `queuedCompactNotice` |
| `reload` 两条 | 同上 | unowned、owned 各一条 | `ctx.reload` |
| `clear` | 同上 | owned | `ctx.clear`；普通会话里没有它，打出来按文字发出（输出 66 不变） |
| `fork` | 同上 | unowned | `ctx.fork` 后交回 `open-session` |
| `rename` | 同上 | unowned | 没写标题 `reject{code: "need-title"}`，否则 `ctx.setTitle` |
| `new`、`model` | `nbook.agent.commands` | unowned | 纯界面命令：有会话时交回 `new-session`、`open-model-picker`；没有会话时浏览器照清单直接做，不发请求（待确认 1） |
| `plan`、`mode` | 按需扩展 `nbook.agent.modes` | all | `ctx.changeSettings`；`/plan 文字` 切成后交回 `submit` |

结果与现在的两张白名单逐项一致。服务端现在不拒绝 bot 会话的 `fork` 与 `setTitle`，只靠浏览器白名单挡；迁移后由服务端规则挡。`/mode 显示名` 现在按浏览器翻译后的文字匹配，挪到服务端后模式的显示名改成 shared 里两端共用的 `LocaleMap`。

浏览器的 `session-host.ts` 删掉 `HOST_COMMANDS`、`OWNED_COMMANDS` 与逐个分派；nb-agent-ui 删掉 `builtin-composer.ts` 的 `commands` 与注册表的 `commands` 扩展点（只剩一个来源），视图里列着、宿主没实现的 `/summarize` 随之消失。

### 浏览器拿清单

- 有会话：快照加 `slashCommands: {name, extension, plugin, description, argsHint?}[]`（已按档过滤、去重）。收到 `profileChanged` 与重新装配后重取。
- 没有会话：Profile 目录（`ProfileEntry`）加同样形状的 `slashCommands`，服务端按主创 Profile 的装配规则算好（待确认 1）。
- 翻译：nbook.agent 后端给没写 `ns` 的文字引用补上扩展所属插件的命名空间，浏览器经翻译端口翻译。这些键不经平台声明，i18n 的声明测试查不到，另加一条测试：装载内置扩展，核对键都在目录里。
- `interaction.commands` 从名字数组改成上面的对象数组。清单还没到时（会话刚打开）是显式的“加载中”：这期间 `/名字` 开头的文字不发送，免得 `/compact` 被当成普通文字发给模型（现在 `commands === undefined` 时列出全部内置命令）。

### 写进会话的结果怎么显示（`kernel-transcript.ts`、对话视图）

扩展事件的声明加 `display?: true`（只对 path 作用域）；快照的 `extensions[]` 带 `display` 集合。转写只跳过不在集合里的扩展事件，集合里的画成一行系统消息：按事件类型找已登记的条目渲染器，没有时画一行淡色文字（`data.text` 是字符串时取它，否则取事件名）。模型看不看得到由 conv、ext 与 `render` 决定，与显示无关。已知限制：插件卸载后快照里没有它的集合，这些行不再显示（不改日志格式）。这一行沿用视图已有的“信息条目”（淡色一行、可点开看全文，`ui/agent-conversation-view.md` 的“分轮视图”），系统消息的 `source` 是 `custom`，不另出静态稿。迁过来的九条命令都用不到它。

### 失败

| 情况 | 码 | 浏览器 |
|---|---|---|
| 不在本会话清单里 | 视图按文字发出；服务端遇到过时清单得 `unknown-slash-command` | 后者放回，说明这个会话现在没有这条命令，重取清单 |
| `run` 抛错 | `slash-command-threw`（另写诊断），收集的写入丢弃 | 放回，通用说明 |
| 交回 `reject` | `rejected{code, text?}` | 放回，显示 `text` |
| 交回值不合效果表 | `invalid-result` | 同抛错 |
| 超时 | `timeout`；收集的写入丢弃，已完成的子指令不回滚 | 不放回，说明可能已部分生效 |
| 别处回退、切分支 | `leaf-changed` | 放回并说明 |
| 扩展中途被撤回 | `extension-revoked` | 同上 |
| 已有命令在执行 | `slash-command-busy` | 放回 |
| `read-only`、`log-broken`、`session-closed` | 原样 | 同现有映射 |
| 同一 `commandId` 不同参数 | `command-id-conflict` | — |

推进收件箱之后才发现 `leaf-changed` 的：调用方已拿到 `next-boundary`，只写诊断 `late-result-dropped`。命令失败不写 `extensionFailed`：发起的人当场拿到失败。已知限制：处理函数自己的外部副作用在重发时可能重复，写进作者文档。

## 切片 0 探针结果（2026-12-07，[`evidences/probes-slice0.txt`](evidences/probes-slice0.txt)）

真实内核、内存与 JSONL 存储，扩展用 `mount` 的 `ctx.callback` 写外部事实（与命令运行中写入走同一条收件箱）。

| 探针 | 结果 | 对计划的影响 |
|---|---|---|
| P1a 只压缩的运行中到达 | 压缩运行收口后没写出；下一次运行的第一个边界才写出 | 证实缺口 |
| P1b 最后一次模型请求进行中到达（之后没有边界） | 运行收口后没写出 | 证实缺口 |
| P1c 同 P1b，然后关会话重开 | **整条丢了**：收件箱只在内存里 | 现有的数据丢失问题（`mount` 的外部事实今天就会丢），先单独修，见切片 1a |
| P2a 反应（队列项里）`await` 会话指令 `compact` | 卡住，2 秒等不到 | 证实“处理函数不能在队列项里执行” |
| P2b 队列外、运行中 `await compact` | 立即交回 `scheduled: "next-boundary"` | 队列外执行可行 |
| P3a 同一个 `commandId` 重开后再发 `setTitle`；同 id 不同参数 | 重开后交回 `replayed: true`、日志不变；不同参数得 `command-id-conflict` | 子指令用派生 id 在进程重启后照样幂等，可直接用 |
| P3b 带同一个幂等键的 `emit` 重开后再写 | 只有一条 | 自动幂等键在重启后照样去重 |
| P6 清单没到时打 `/compact`（读代码） | 现在宿主总给写死的名单（`session-host.ts` 的 `HOST_COMMANDS`），没有空档；`nb-agent-ui/src/vue/builtin-composer.ts` 的 `listed` 在名单缺省时列出全部 | 改成随快照取清单后才会出现空档，“加载中”的处理仍要做 |

P2 里“重新装配在途时命令调指令”“`waitForIdle` 中撤回、关会话”没有跑：现在没有队列外执行的入口，只能读代码。`session.ts` 里指令在重新装配期间等 `state.reassembling.promise`，重新装配不等任何外部调用；只要新代码守住“重新装配、摘下、关闭不等在途的命令”，就没有环。这一条放进切片 1 的测试，用真实内核跑。

## Spec 与文档改动

- `harness/extensions.md`：`slashCommands`、`SlashCtx`、来源与登记的诊断、事件的 `display`。
- `harness/runtime.md`：`runSlashCommand` 的步骤、队列外执行、不死锁的前提、收件箱在收口后排空、失败码、幂等。
- `agent/contributions.md`：保留插件与撞名；扩展可以带命令（这个文件现在有别的会话的未提交改动，等它提交了再改）。
- `agent/conversation.md` 输出 20、22、30、52、65、66：命令清单按装配给出，效果与放回规则统一。
- `agent/modes.md` 输出 12：没有 Agent 模式的会话里没有 `/plan`、`/mode`，打出来按文字发出。
- `ui/agent-conversation-view.md`：清单加载中、扩展消息一行。
- 远程合同 `nbook.agent/sessions` 升版本（快照字段与新方法）。

Spec 草稿（2026-12-07，master 上，都标 planned）：`harness/extensions.md` 输出 20 的一句与 35–40、`harness/runtime.md` 输出 135–141 与失败码、`agent/conversation.md` 输出 68–72、`agent/modes.md` 输出 12 的一句、`ui/agent-conversation-view.md` 的输入框与适配器两句。`agent/contributions.md` 等别的会话提交后再补一句（扩展可以带命令，`nbook.agent` 是保留插件）。

## 切片

0. **探针**（已做，结果见上一节；真实内核、真实 JSONL 存储，写进 `evidences/`）：P1 只压缩的运行中与最后一个边界之后 `mount` 写一条外部事实，看什么时候落盘；P2 处理函数调 `compact` 时重新装配在途，以及 `waitForIdle` 中撤回插件、关会话，确认没有环；P3 结果未知后进程重启再重发，核对派生 id 与自动幂等键；P6 会话刚打开、快照没到时打 `/compact` 现在会怎样。按结果改本计划与 Spec 草稿，再交设计审查。
1a. **收件箱排空**（现有问题，单独提交）：运行收口的同一个写入批之后接着写出收件箱里的外部事实（只压缩的运行与最后一个边界之后到达的都算），会话关闭前同样写出。测试用 P1a 到 P1c 的情形，JSONL 存储重开核对。改 `harness/runtime.md` 与 `extensions.md` 输出 20 的句子。
1. **内核**：声明、登记、`runSlashCommand`、`SlashCtx`、`display`。`nb-harness` 里用真实会话测：运行中、只压缩中、等审批时执行，命令里等会话指令，重发，撤回与关会话。
2. **应用接线**：远程合同升版、保留插件、快照与清单、翻译的命名空间与键检查。
3. **内置命令迁移**：`nbook.agent.commands`、模式扩展的 `plan`、`mode`，`session-host.ts` 改走 `runSlashCommand` 加界面效果，删掉两张白名单与视图的内置清单；现有命令的测试改断言，行为照旧（modes 输出 12 与无会话的说明除外）。
4. **扩展消息的显示**：适配器合成 `custom` 系统消息、Lab 场景。
5. **测试插件**：一条插件命令写 conv 事件再交回 `submit`，端到端走一遍。

开发者确认要点之后先做切片 0，再做设计审查（快速审查：一个 Sonnet 审计划与 Spec 草稿）。每片单独提交；切片 1 之后派实现审查，同样是快速审查。要不要升成深入审查（Opus 加 omp），到时先问开发者。

## 验收映射

Spec 条目编号写好后补。至少：每个失败码一条内核测试；“运行中执行、到边界才写”“只压缩的运行收口后写出”“命令里等压缩不死锁”“同一 commandId 重发”“撤回、关会话时不等命令”各一条；`session-host.test.ts` 与 `agent-conversation.e2e.ts` 里现有命令的用例迁过来后照过。

## 验证

- 内核：`nb-harness` 的会话测试（真实日志、真实队列），加改 nb-harness 必跑的 `app-neutral.test.ts`。
- 应用：`session-host.test.ts`（真实内核与本机端点）、`agent-conversation.e2e.ts` 里命令那几条、`architecture.test.ts`；开工前在起点上各跑一遍记作基线，合入前跑一次，之后只重跑改动覆盖的。

## 待确认（2026-12-07 开发者已确认，都按推荐）

1. **`/new`、`/model` 与没有会话时的命令**。没有会话就没有装配，扩展命令无处执行。
   - 推荐：没有会话时只认两条纯界面命令 `/new`、`/model`（它们仍登记在 `nbook.agent.commands` 里，菜单、文字、档规则用同一份清单），由浏览器照清单直接做界面效果、不发请求；其余命令在没有会话时给一句“还没有对话”，不发请求（现在 `/compact` 已经是这样）；`/plan`、`/mode` 照现在的 `draftMode` 记下，第一次发送时提交。清单在没有会话时来自主创 Profile 的目录项，服务端按装配规则算好（Profile 目录加 `slashCommands`）。
   - 另一种（独立设计的做法）：服务端加“无会话执行”入口，预演一次装配跑命令，`changeSettings` 改成交回草稿设置。路径完全统一，但要做无会话执行与预演装配，`/model` 也多一次往返、断线时用不了。
2. **`ctx.complete`（命令里调模型）**：推荐给，费用记进会话；不给的话插件也能经 `nbook.models` 自己调，但费用不进会话。
3. **modes 输出 12 的变化**：没有 Agent 模式的会话里打 `/plan`，从提示“没有 Agent 模式”变成按普通文字发给模型。推荐接受，这正是“命令跟着装配走”。

## 不做与风险

- 不做参数补全、用户级命令、命令套命令、交互式提问。
- 风险：命令在队列外跑，和运行、回退、换 Profile、撤回交错；由切片 0 的探针与切片 1 的真实内核测试兜底。
- 风险：Profile 写 `pluginExtensions: "none"` 会连内置命令一起排掉（现在只有起标题的 Profile 用排除，且只按标签排）；切片 2 核对所有排除写法。

## 与第 1 版的差别

- 命令只写在扩展里，不再在 `agent.extensions` 的清单里另写一份：一处写，没有两边对不上的诊断。
- 不加 `commandStarted`、`commandFinished` 两种日志事件，幂等改用进程内的最近结果加派生 `commandId`、自动幂等键：不改日志格式。
- `emit` 改成处理函数完成时一个写入批，并检查叶子有没有被换掉：第 1 版每次 `emit` 各写一批，命令中途失败会留下半截。
- 不给 `send`、`enqueue`，发话走 `submit` 效果与浏览器原来的发送路径。
- 采纳独立设计找到的四处事实：收件箱只在边界写出的缺口、`reload` 按档两条、清单加载中会把命令当文字发出、`/summarize` 列着却没实现。
