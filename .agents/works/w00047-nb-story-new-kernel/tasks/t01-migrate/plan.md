# w00047 t01 实施计划：nb-story 迁新内核与问答日志迁移

第二稿（2026-12-17）：按 Opus 计划审查 r1 的 25 条改过，处置见 [`evidences/plan-review-r1-disposition.md`](evidences/plan-review-r1-disposition.md)。

## Context

nb-story 的内置问答还跑在 nb-harness 旧的 `createHarness` 上（OMP `Agent` 加 nb-profile 的 JSX Profile，会话日志是 nb-session 的线性条目）；nb-agent-ui 为它留着旧适配器 `createHarnessTranscript`；nb-harness 为它留着整套旧运行时与旧 `src/tools/`。新内核（w00032 t20，`@notnotype/nb-harness/kernel`）已在 NeuroBook 应用里跑了一个多月，t20 的验收门（`packages/nb-story/tests/kernel-acceptance/story-qa.test.ts`）与 Opus 试迁（`w00032/t20/evidences/deep-review-opus.txt` 的“nb-story 迁移”）证明问答的需求在新内核上做得到。

期望结果：nb-story 只依赖新内核；书库里已有的问答日志由迁移命令升到新格式并在网页上照常显示过程；nb-agent-ui 去掉旧适配器与对 nb-profile、nb-session 的依赖；nb-harness 删掉旧运行时、旧 `src/tools/`、旧 `./testing` 子路径，不再依赖 nb-profile、nb-session，二者随之停更（npm 标 deprecated、移出发布清单是远端写入时一起做，不在本 Task）。

依据：[`story/qa.md`](../../../../../docs/specs/story/qa.md)、[`harness/session.md`](../../../../../docs/specs/harness/session.md)、[`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md)、[`harness/extensions.md`](../../../../../docs/specs/harness/extensions.md)、[`harness/models.md`](../../../../../docs/specs/harness/models.md)、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md)、[ADR 0035](../../../../../docs/adr/0035-harness-log-driven-kernel.md)；w00032 t32 决定“旧 `src/tools/` 随 `createHarness` 一起删”。

约束：在 `.worktree/w00047-t01-migrate`（分支 `refactor/w00047-t01-migrate`）上做，不合入、不推送 master，不做 npm 发版与 deprecated；记录只改主工作区。

## 决定（开工时自定，交付时列给开发者追认）

1. **旧运行时整套删除，`kernel/` 不上移。** 删 `createHarness`、`complete`、SSE 序列化、`HarnessError`、旧 `src/tools/`、`./testing` 子路径。根入口保留的名字：`defineModel`、`resolveModel`、`listProviders`、`MissingModelKeyError`、`DefineModelOptions`、`ResolvedModel`（`src/model.ts` 留着）；模型目录一组（`catalogModel`、`clampEffort`、`discoverModels`、`listCatalog`、`providerKeyReady`、`suggestFromCatalog`、`supportedEfforts`、`THINKING_EFFORTS` 与它们的类型）；`onProcessInterrupt`、`onProcessTermination`、`TerminationSignal`（改为转出 `kernel/model/process.ts` 的同名实现）；`REDACTED_KEY`（改为转出 `kernel/model/redact.ts`）。其余根入口导出逐个写进 nb-harness CHANGELOG 的删除清单。`kernel/` 上移一层另记后续。
2. **Profile 换代：`story.qa` 版本 5，升级后既有对话全部只能查看。** 旧 Profile 是 nb-profile 的 `story-qa` 版本 1–4；迁移过来的对话按 qa.md 输出 37、38 已有的规矩只能查看、不能续问。系统提示词与工具名（交给模型的名字仍是 `read`、`answer`……）与版本 4 相同；差异只有两处：混在一批的交卷，模型收到的说明改用内核的文字（英文，码 `finish-not-alone`）；Profile 写 `compaction: false`（旧引擎本来不压缩）。备选（v4 日志转成可续问的 v5）的代价是合成能逐块还原请求的完整历史并对照真实内核的请求，不推荐。
3. **nb-story 存的会话日志改为内核格式 1 的单个文件。** 第一行是内核会话头，之后每行一条 `LogEvent`（`store.open` 读回的样子：大块内容已解回字符串、不带批标记）；记录与日志仍是“一条记录 + 一个日志文件 + 摘要”的成对发布（qa.md 输出 15 不变）。
4. **位置提醒与出处复查换成新内核的写法。** 改位置写 `story.qa` 自己的对话事件 `story.qa/position`：声明带 `display: {label: "系统提醒"}`，`render.position` 交回原来的 `<system-reminder>` 原文（模型与界面同一份文字），数据带新位置、从哪里改、`graphThrough`、`text`；经 Profile 的 `mount` 在空闲时写入，模型在下一问的请求里看到（与旧“提醒并进下一条用户消息”对模型等价）。一问一个 `SessionEnv`，`profiles.resolve` 每问交一个闭包里带写入通道的 Profile 对象，不设按会话 id 登记的全局表。写完关闭、导出后核对最后一条事件确是这次的位置事件，不是就按失败处理、不保存。出处复查的第二次输入带 `payload: {check: refs}`，网页按 `input` 事件的 payload 认复查，不再另写 meta。
5. **迁移是独立命令，缺省只报告。** `nbstory qa migrate [--book <书>] [--apply] [--json]`：不带 `--apply` 只报告会转哪些、会失败哪些；带 `--apply` 才写。问答引擎、服务、网页只读新格式。没迁移的日志在 `qa.get` 里是“读不成”，原因写“这份会话日志是早先的格式，运行 nbstory qa migrate --apply 后可以在网页上看过程”；页面照常按记录显示。续问不了的原因仍写“这个对话是用早先版本的问答开始的，只能查看”，不提迁移。旧应用的 `migrate-agent-sessions-v2` 是旧应用内部 schema v1→v2 的迁移，不是本格式的映射，只借它的“缺省 dry-run、失败不动原文件、报告 JSON”。
6. **发布清单不动。** nb-session、nb-profile 仍在 `scripts/release/packages.ts` 的 `RELEASE_PACKAGES` 里，等 deprecated 的远端授权时一起移出。

## 技术选型

无新的通用问题。迁移命令沿用 nb-story 已有的 `commander`；日志读写用内核导出的类型与 `createMemoryStore`/`store.create`/`store.open`，不另写解析器。

## 关键设计

### `packages/nb-story/src/qa/`（问答引擎）

- `story-qa.profile.ts`、`probe.profile.ts`（新，取代 `.tsx`）：内核 `defineProfile`。`initial` 的 TypeBox schema 照搬版本 4 的字段（`title`、`at`、`mode`、`maxChapters`、`ledger?`、`answer`）；`system: ({initial}) => …` 用 `rules.ts` 的规则串拼出与版本 4 相同的文字；`payload` 收 `{check?: string[]}`；`tools.optional` 列 `QUERY_TOOL_IDS` 与 `ANSWER_TOOL_ID`（是否声明由宿主的 `declarations` 按书的特性与作答方式决定）；`compaction: false`；`events.position`、`render.position`、`mount` 见决定 4。导出 `storyQaProfile(channel)` 工厂。
- `tools.ts`：新增 `storyQaTools(state, features, answer)` 交出内核的 `ToolDeclaration[]` 与 `create(id)`：`providerName` 取旧的 `name`（`read`、`answer`……），`answer` 声明 `finish: true`，`execute` 返回 `ToolResult{text, status}`，`effect: "read"`。交卷值从 `RunResult.result.value` 取。退回次数按日志里 `story.answer` 的非 ok `toolResult` 数（含内核的 `finish-not-alone`）。旧 `storyQaPlugin` 在第 2 片末尾删。
- `harness-model.ts`：`resolveQaModel` 不变；新增 `qaModelPort(chosen)`：`ModelPort.resolve` 恒交这一轮选定的模型（`ompModelInfo` + `ompCall({model, apiKey, priceKnown})`），`defaultEffort` 为选定的推理档（请求带上档位、不写 `settingsChanged`）；`onlyKeysIn` 的密钥限定保持。测试经 `AskInput.models?: ModelPort` 注入 `createTestModel`，`streamFn` 去掉。
- `spoiler.ts`：`createVisibility` 不变；新增 `spoilerFilter(visibility)`：`event` 按验收门第 5 场景（`mapEventContent` 走遍内容字段，`assistant` 另去掉 thinking 块；工具结果按 `OutboundContext.toolCall` 查这次调用隐藏的词），`delta` 对 thinking 与 toolArgs 整类不推、text 照推（qa.md 输出 43 已写明正文不覆盖）。`qa.get` 离线复用同一个函数，工具参数从日志里的 `toolStarted` 查。旧的 `entry()`、`event()` 在第 2 片末尾删。
- `engine.ts`：一问一个 `SessionEnv`（`createMemoryStore()`；`profiles` 只认 `story.qa`；`tools` 来自 `storyQaTools`；`models` 来自 `qaModelPort`；`outbound` 来自 `spoilerFilter`；`approve` 对 `effect: "read"` 放行、其余拒绝；系统时钟）。新对话 `createSession(env, {profile, initial, id, questions: "user"})`；续问读日志文件得会话头与事件，`store.create(header, events)`、`store.close` 后 `openSession`；最后一条 `profileChanged.manifest` 的键或版本对不上、`openSession` 失败都在请求之前报 F8。一轮：`send({commandId: <uuid>, input: {text, payload?}})` → `waitRun(runId)`；`outcomeOf` 按 `RunResult`：`finished` 且 `result.valid` → answered（答案取 `result.value`）；`completed` → 文字回复（空文字 → `no_answer`）；`error` → `model_failed`（`error.kind`）；`aborted`、`interrupted` → 中断。取消接 `abort`。进度从过滤过的订阅帧里的 `toolStarted` 得来。结束：`closeSession` 后 `store.open(id)` 取 `header` 与 `events`，按决定 3 排成 JSONL 交 `QaRecords.save`。`logFrom` 改为这一轮第一条事件的 seq。`changePosition` 见决定 4；`staleGraphOf` 读最近一条位置事件的 `graphThrough`。`withoutFullText` 改为作用于第一轮的 `input` 与 `inputQueued` 事件。
- `probe.ts`：用内核 `complete()`。映射：`completed`+`stop` → ok；`completed`+`length` → `not_finished`；`aborted` → 中断；`error` → failed（`error.kind`）；`ModelPort.resolve` 的 `ok: false` → failed 的 `local`。
- `web-events.ts`：删除；网页直接收内核的非日志帧。

不变量：运行期间书库里不写任何东西；保存失败不改这一轮的结果；密钥不进日志、帧与输出。

### `packages/nb-story/src/server/qa-service.ts` 与 `src/contract/`

- 帧：`snapshot{run, events}`、`log{runId, events}`（过滤过的 `LogEvent`）、`frame{runId, frame}`（内核的 `delta`/`status`/`tool`）、`ended{run}`。服务以一个用户读者订阅内核、扇出给多个 SSE 订阅者：增量帧不合并，逐块转发，`n` 按订阅者重编号（每个订阅者每个 request 从 1 起，中途加入的从它收到的第一块起算 1）。
- `qa.get` 的 `log` 为 `{ok: true, events}` 或 `{ok: false, problem}`。
- `contract.ts`：`LogEntrySchema` → `LogEventSchema`（`{seq, type, …}` 宽松对象）、`QaFrame` 同上改名；`logFrom` 的含义改为事件 seq（`qa-record.ts` 注释）。这是 `./contract` 子路径的公开合同变更，记 CHANGELOG。
- `cli/ask.ts`、`server/serve.ts`、`cli/config.ts`：根入口名字不变，照旧导入。

### `packages/nb-story/src/web/qa/`

- `turn-transcripts.ts`：整份日志一份 `createKernelTranscript({toolName: 去掉 "story." 前缀})`，历史与运行中的日志事件都逐条 `applyEvent`，非日志帧 `applyFrame`；网页自建“事件 id → seq”表，消息 id 查表得 seq，按记录各轮的 `logFrom` 分轮（`live-*` 与查不到的归最后一轮）。位置事件经 `display` 显示成一条可展开的系统提醒，不开新的一轮。
- `turns.ts`：`replyCheckOf` 改为从 `input` 事件读 `payload.check`，按事件 id 对到消息；`logSeqOf` 换成查表。`source.ts` 按新帧名分发。
- 测试断言 `problems()` 为空，并覆盖答案卡片、查询行、位置提醒、复查、出错与停止的块落在自己那一轮。

### `packages/nb-story/src/migrate/qa-logs.ts`（新）与 `cli/qa.ts`

- `convertLegacyLog(lines, record)` → `{header, events, seqMap}` 或 `{problem}`，纯函数。
- **运行切分**：旧日志里一次运行的开头是一条“非提醒”的用户 `agent_message`（提醒 = 紧跟 `meta qa.position` 的那条，看 meta 不看文字）；下一条这样的用户消息或 `run_end` 收上一次运行。一轮问答可以有两次运行（复查）。没有用户消息、只有 `run_end` 的运行（缺密钥、开始前停止）用记录里这一轮的 `question` 补 `turnStarted` 与 `input`。
- **逐字段映射**：
  - 会话头：`{format: 1, id: 记录 id, createdAt: 快照的 at, profile: "story.qa", questions: "user"}`；首批 `sessionCreated{initial: 快照的 initial}`、`profileChanged{reason: "created", manifest: [{id: "story.qa", version: 旧版本}]}`。
  - 每次运行：`runStarted{runId, kind: "chat"}`、`turnStarted`、`input{text, payload?, queued}`（复查那次带 `payload.check`，来自前面的 `meta nb-story.reply-check`）、若干步、`turnEnded`、`runEnded`。
  - 用户消息 `content`（字符串或块）拼成 `text`。
  - 助手消息：`stopReason` 为 `stop`/`length`/`toolUse` → `assistant{request: 运行内序号, content: 块的 type→kind（text、thinking 的 `thinkingSignature`→`signature`）, toolCalls: [{id, tool: 工具名→id, args}], stopReason: stop|length|tool, usage: 紧随的 usage 条目（加 `complete: true`）, model}`；`stopReason` 为 `error`/`aborted` → `modelFailed{kind, partial: 有内容时}`，不写 `assistant`。
  - 每个工具调用 `toolStarted{callId, tool, args, invocation}`；`toolResult` 消息 → `toolResult{callId, tool: 名→id, text: content 拼接, status: isError ? "error" : "ok"}`。
  - `runEnded`：有 `run_end` 时按它的停止原因与错误归类（`aborted` → `aborted`；`error` → `error{kind}`）；没有时，最后一个成功的 `answer` 调用 → `finished` 带 `result{via: "tool", tool: "story.answer", valid: true, value: 参数}`，否则 `completed`。
  - `meta qa.position` 与它前面那条提醒消息 → 一条 `story.qa/position`，`display`、`position` 字段照真实内核写的同一事件抄（模板取自 `createTestSession` 里经 Profile 写出的一条）。
  - 遇到 nb-story 从没写过的条目（`compaction`、只存文字的 `message`/`tool_call`/`tool_result`）整份不转、报原因。
  - 只合成显示与校验需要的事件；`inputQueued`、`inputConsumed`、`modelStarted`、`toolsAnnounced` 不合成（只读对话不需要锚点）。
- **校验两层**：结构层 `store.create` + `store.close` + `store.open`；语义层由转换器自己断言（每个 `toolCalls[].id` 恰有一条 `toolResult`、每次运行有 `turnStarted`+`input`、`runStarted`/`runEnded` 配对、位置事件带 `display`），测试另断言经 `createKernelTranscript` 的 `problems()` 为空。
- `seqMap`：旧 seq → 新 seq；记录各轮的 `logFrom` 改为“这一轮第一条旧条目合成出的第一条事件（`runStarted`）”的 seq。
- 命令 `nbstory qa migrate`：缺省书库里全部书的当前一代，`--book` 只转一本；每条有日志、日志不是新格式的记录转换并校验；`--apply` 时把原日志复制到 `qa/legacy-logs/<原文件名>`，再经 `QaRecords.save(同样的轮数, 新日志, {expectTurns, expectChanges})` 发布（被同时改了就跳过并报告）。`qa rm` 同时删 `legacy-logs/<id>.*`。输出每本书转了几条、跳过几条与原因；有失败退出码 1。
- 样本：第 0 片入库的 `tests/fixtures/legacy-qa-logs/`（6 个场景）；另在测试里从“缺密钥”的样本形状手造一条只有 `run_end` 的运行（第 0 片没有它）。

### `packages/nb-agent-ui`

删 `src/harness.ts`、`harness.test.ts`、`harness.contract.test.ts` 与 `entry.test.ts` 里只测旧适配器的部分；`modelErrorText` 与它的键表搬到 `cause.ts`（NeuroBook 的 `SubagentsEntry.vue` 在用），导出不变；`index.ts` 去掉 `createHarnessTranscript`、`logSeqOf`、`HarnessTranscript`、`TranscriptProblem`；devDependencies 去掉 nb-profile、nb-session（nb-harness 留给 kernel-transcript 的对照测试）。Lab 的 `fixtures/nb-agent-ui/harness-replay.ts`：用 `createTestSession` 跑同样一轮（思考、两次工具调用其中一次出错、Markdown 回复），`log({afterSeq: 0})` 的事件原样写进 fixture，重录说明改指 kernel-transcript.test.ts 的写法；`view.scenes.ts` 改用 `createKernelTranscript`；`e2e/lab-agent-ui.e2e.ts` 的回放用例同步。

### `packages/nb-harness`

删 `src/{harness,complete,context,sse,sse-writer,run-result,errors,finish-watch,merge-user-messages,redact,text-budget,interrupt}.ts`、`src/tools/`、`src/testing/`、`tests/support.ts` 与只测它们的测试（`acceptance`、`session`、`robustness`、`provider`、`effective-tools`、`edit-tool`、`read-tool`、`merge-user-messages`、`finish-watch`、`harness.llm`）；`catalog`、`models`、`listing`、`online-catalog`、`probe`、`process-guard` 保留。删 `provider.test.ts` 之前，把“指定的密钥变量缺失或为空：不发请求、不改用 `OPENAI_API_KEY`”改写进 `src/kernel/model/omp.test.ts`（本机端点、真实适配器）；其余 provider 用例内核已有对应（omp.test.ts 的用量与单次请求、complete 的测试）。`package.json` 去掉 `./testing` 导出与 nb-profile、nb-session、`@oh-my-pi/pi-agent-core`。`app-neutral.test.ts` 与 `kit/architecture.test.ts` 里指向旧文件的条目同步删。`AGENTS.md`、`README.md` 改写旧实现与“完成门禁”的段落。

## Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/story/qa.md` | 引擎与模型目录的链接改到 `harness/*`；输出 15（日志格式）、26（续问按 `profileChanged`）、29（帧与 `qa.get` 的日志形状）、37/38（版本 5，既有对话只能查看）、41（位置事件）；新增迁移命令一条与“旧格式日志”的读不成原因；实现合同与证据 |
| `docs/specs/story/cli-skill.md`、`ingest.md` | 指向 `agent/harness.md` 的链接改到对应 `harness/*` 条目 |
| `docs/specs/harness/models.md` | 新增一节“宿主侧的模型与目录（根入口）”，并入 `agent/harness.md` 的“模型”“模型目录”两节与验收 8；非目标里“目录交给宿主”改成指向这一节 |
| `docs/specs/harness/runtime.md` | 并入 `agent/harness.md` 仍成立的独有条目：输出 14（校验失败退回）、15（混在一批）、19/20（进程收尾钩子）、密钥只用指定来源（或放 models.md），失败码里内核仍有的 |
| `docs/specs/agent/harness.md` | 并入后删除；`docs/specs/README.md` 注册表去掉 `agent.harness` |
| `docs/adr/0034-language-policy.md`、`docs/proposals/agent-harness-event-model.md`、`docs/proposals/nb-harness-profile-and-tools.md` | 只改指向 `agent/harness.md` 的链接目标，不动正文 |
| 代码注释 | nb-harness、nb-profile、nb-session、nb-story 里链到 `agent/harness.md` 的注释改指或随文件删除 |
| `docs/specs/harness/session.md` | 非目标里“旧格式由迁移脚本一次性转换”指向 nb-story 的迁移命令 |
| `docs/specs/agent/conversation.md` | 删“nb-story 迁移之前旧适配器留着” |
| `docs/modules/monorepo-boundaries.md` | nb-harness、nb-agent-ui、nb-story 的依赖；nb-session、nb-profile 标停更 |
| 包文档 | nb-story `AGENTS.md`、`README.md`（迁移命令）、`CHANGELOG.md`；nb-harness `AGENTS.md`、`README.md`、`CHANGELOG`（删除的导出逐个列出）；nb-agent-ui `README.md`、`CHANGELOG`；nb-session、nb-profile `README.md` 顶部写停更 |

历史 Task 记录里的旧链接不改。

## 切片

| 片 | 内容 | 提交边界 | 自跑验证 |
|---|---|---|---|
| 0 | 用现有引擎生成旧日志样本入库（已完成 `e907a45f0`） | 只加 fixture | — |
| 1 | 只加新符号：`story-qa.profile.ts` 与位置扩展、`storyQaTools`、`qaModelPort`、`spoilerFilter`、`probe.profile.ts`，各带单测；旧符号与调用方不动 | nb-story `src/qa` | `bun test src/qa`、nb-story typecheck |
| 2 | 换引擎与服务、合同、网页：engine、probe、qa-service、contract、web；`testing/qa.ts` 改用 `createTestModel`；engine、reach、ask、qa、config、web 的测试改读新形状；第 2 片末尾删旧符号、`web-events.ts`、`.tsx` Profile；nb-story 不再依赖 nb-profile、nb-session | nb-story；片内可分几个提交，片末全绿 | nb-story `bun test`、vitest、typecheck；`e2e/qa.e2e.ts` |
| 3 | 迁移转换器与 `nbstory qa migrate`、`qa rm` 清备份、`qa.get` 的读不成原因 | nb-story `src/migrate`、`src/cli` | `src/migrate/qa-logs.test.ts`、cli 测试 |
| 4 | nb-agent-ui 删旧适配器、搬 `modelErrorText`；Lab 回放改内核 | nb-agent-ui、neuro-book Lab fixture 与 e2e | nb-agent-ui `bun run test`、typecheck；neuro-book typecheck；`lab-agent-ui.e2e.ts` 的回放用例 |
| 5 | nb-harness 删旧运行时、旧工具、`./testing`；补密钥用例；依赖收紧 | nb-harness | nb-harness typecheck、`bun test`；cosmos、nb-story typecheck |
| 6 | Spec 与文档 | docs、包文档 | `docs:check`、`governance:check` |

第 4、5 片在第 2 片之后，二者改的包不重叠，可以并行。

## 验收映射

| Spec 条目 | 覆盖（替身 / 真实适配器） |
|---|---|
| story.qa 输出 1–11、13、24–26、38、39 | `src/qa/engine.test.ts`（真实书库、`createTestModel`） |
| story.qa 输出 12、14（进度、退出码） | `src/cli/ask.test.ts` |
| story.qa 输出 15、16、25 | `src/core/qa-records.test.ts`（含 `qa rm` 删备份）、`engine.test.ts` 保存与冲突组、`cli/qa.test.ts` |
| story.qa 输出 17（密钥） | `engine.test.ts`、`server/qa.test.ts` 的密钥回显用例（本机端点、真实 OMP 适配器） |
| story.qa 输出 18–23（配置与 `config test`） | `src/qa/config.test.ts`、`cli/config.test.ts`、`server/qa.test.ts`（probe 经本机端点） |
| story.qa 输出 27–35 | `server/qa.test.ts`、`web/qa/*.test.ts`、`e2e/qa.e2e.ts` |
| story.qa 输出 36、40、验收 27（思考按接口转换、换接口） | `engine.test.ts:858` 与 `ask.test.ts:109` 的本机端点用例（真实适配器，改读新日志形状） |
| story.qa 输出 41 | `engine.test.ts` 改位置组、`web/qa/turn-transcripts.test.ts`、`qa.e2e.ts` 改位置用例 |
| story.qa 输出 42（没抽完的书） | `src/qa/reach.test.ts` |
| story.qa 输出 43、防剧透 | `src/qa/spoiler.test.ts`（新）、`server/qa.test.ts` 的不泄露用例、`ask.test.ts` 的进度 |
| story.qa 验收 15（不能续问） | `engine.test.ts`（旧版本 manifest、日志读不成）、`server/qa.test.ts` 的 `continuable` |
| story.qa 验收 19（网页一轮） | `server/qa.test.ts`：快照之后的日志帧正好是存下的会话日志、`logFrom` 与服务给的一致；两个订阅者先后加入，流式文字完整 |
| 新增：迁移命令 | `src/migrate/qa-logs.test.ts`（6 个样本加手造的开口前结束：全转、结构层与语义层校验、经 `createKernelTranscript` 的消息与真实内核同一对话一致、`problems()` 为空、上一轮回复状态不变；失败不动原文件；不带 `--apply` 不写；`logFrom` 改写）、`cli/qa.test.ts` |
| harness.models 新并入的模型与目录 | `tests/catalog.test.ts`、`tests/models.test.ts` |
| 密钥只用指定来源 | `src/kernel/model/omp.test.ts`（新用例） |
| agent.conversation 去掉旧适配器一句 | nb-agent-ui `boundary.test.ts` 与导出面 |

## 验证

- 第 1 片前在分支起点跑一次基线：nb-story `bun test`、nb-agent-ui `bun run test`、nb-harness `bun test`、nb-story `e2e/qa.e2e.ts`、neuro-book `e2e/lab-agent-ui.e2e.ts` 的回放用例，记下原有失败。
- 收口：`bun run test:affected`（--since master）、`governance:check`、`docs:check`；nb-story `test:e2e` 只跑 `qa.e2e.ts`；neuro-book 只跑 `lab-agent-ui.e2e.ts`；nb-story 与 nb-harness 的 `test:llm`（有 DeepSeek 凭据时）各跑一次，缺凭据记未验证。
- 真实进程：开发样本书跑一次 `nbstory ask`、`ask --continue`；对一份复制出来的、含第 0 片样本的书库跑 `qa migrate` 与 `qa migrate --apply`；`nbstory serve` 打开问答页看迁移后的旧对话与新对话。
- 负载高于 14 时等降再跑重验证。

## 不做与风险

- 不做：`kernel/` 上移；npm 发版、deprecated 与移出发布清单；NeuroBook 应用接入 nb-story 问答；旧“一问一条”的记录（本来就只按记录显示）不转。
- 风险：合成事件序列与真实内核不一致，网页显示错位——由迁移测试的“真实内核跑同一段对话、两边经 `createKernelTranscript` 得到相同消息”兜底（真实内核与真实 transcript，不用替身），外加语义层断言。
- 风险：大块内容内联导致单文件很大（全读对话）——与旧格式一样内联，不变差；续问导入时内核按 16 KiB 阈值外置到内存文件。
- 风险：版本 5 让全部既有对话不能续问——决定 2，交付时请开发者追认。
