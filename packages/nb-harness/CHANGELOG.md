# 变更记录

`@notnotype/nb-harness` 每个版本里使用方看得到的变化，写给直接用这个包的人。怎么写见[发布手册的“写变更记录”](../../docs/standards/releasing.md#写变更记录)。变更记录不进 npm 包。

## [Unreleased]

### 不兼容的改动

- 会话没有写过 `approvalMode` 时是 `yolo`（原来是 `ask`）：不再逐次询问。要先问的宿主建会话后用 `changeSettings` 写 `ask`。从来没有写过这一项的旧会话重新打开后同样按新的缺省。
- 审批钩子的选项去掉 `rememberable`：执行任意代码的工具也能记住。
- “本会话都批准”不再按命令名设禁记名单：`python *`、`rm *`、`./x.sh *` 这类前缀都能记；看不懂的、改了变量的、有写重定向的仍然不能。

### 新增

- `ModelCallMeta.task`（`ModelCallTask`）：不经会话的调用写明是哪件事、哪一步、第几次，`traceModelPort` 就记下来；`RequestRow.session` 因此可能没有，`RequestQuery` 加 `taskKinds`、`tasks`，`RequestPage.facets` 加 `taskKinds`。
- 新入口 `./kit/files/absolute`：`localPaths({guard})` 读写本机绝对路径，`guard` 拦下宿主要保护的位置；`expandLocalPath` 规范化路径。本机参考实现的选项多了 `localPaths`。
- `shell` 工具多了参数 `cwd`：这一次从哪个目录执行，收本机绝对路径与资源地址。
- `edit` 的目标、`grep` 与 `glob` 的搜索根在宿主开放时收本机绝对路径；`BuiltinToolTexts` 多了 `searchRoot`，写明搜索根收哪几种写法。
- `./kernel` 交出 `DEFAULT_CORE_SETTINGS`。
- `SessionQueries.pathPage({leaf?, limit?})`：从指定叶子往根分页读路径，每页内仍按路径正序，`next` 是下一页的叶子。长会话可以先读最近一段，不用每次取整条 `path()`。自己实现 `SessionQueries` 的要补上这个方法。
- `SessionApi.importHistory({entries, patch?})`（只给宿主）：把别处已经发生过的对话按原来的时刻接进会话，不开运行、不调模型；`patch` 与历史同批生效。类型 `ImportedEntry`、`ImportedStep`。随之有新的内核事件 `hostMarked`，自己逐个列出内核事件的代码要补上它。
- `ModelRequest.params` 多了可选的 `cacheRetention`（`"none"`、`"short"`、`"long"`），按次指定提示词缓存保留期。

### 修复

- `ompCall` 对主对话（`purpose: "turn"`）按 `meta.session` 稳定传递 `promptCacheKey`、`sessionId` 与带 LRU 上限及在途引用计数的会话级 `providerSessionState`（淘汰跳过在途会话、会话关闭与显式释放延迟到在途结束后安全调用 `.close?.()`），并隔离非主对话侧请求防止污染主对话状态，修复 Codex / OpenAI Responses 会话头每步随机突变、`x-codex-turn-state` 丢失及 Antigravity `agentId`/`trajectoryId`/`lastGoodEndpoint` 漂移；`generic-endpoint` 走 `openai-responses` 时在未配置同名头前提下补发 `session_id` / `conversation_id`，走 `openai-completions` 时对 OpenAI GPT-5+ / GPT-6+ / Codex 系列开启 `supportsPromptCacheKey`；适配器默认显式传 `statefulResponses: false`（不静默开启 OpenAI `store: true` / `previous_response_id` 与 Anthropic 服务端消息线程）。
- 账上没钱的 `quota`（402、403，或 OMP 认得出是余额用完的 429）不再标成可重发；按时间恢复的额度与普通限流照旧。Anthropic 的 400 `credit balance is too low`、智谱的 429“余额不足”、Moonshot 的 429 停用、SiliconFlow 的 403 `balance is insufficient` 也归 `quota`、不可重发；OpenAI 按分钟的限流后面推销绑卡的那种改归 `rate_limit`。
- 没有用量记录的回复与失败的请求（`complete` 为 `false` 又全是 0）不再当成“用了 0”：上下文估算照内容算、接着往前找，累计花费不把它们计进 `unpriced`。
- `OmpTransport.maxHttpAttempts` 在 `openai-responses` 与 `anthropic-messages` 协议上同样按上限截断内层 HTTP 重发，不再只对 `openai-completions` 生效。
- `buildResolution` 对配置带 `login` 标记的登录型订阅服务商按 0 美元物化（`priceKnown: true`），不再沿用目录的按量美元单价导致 `usage.cost` 为正数并误触发 `costGuard`；令牌数与 API 密钥服务商计费不变。

## [0.5.0] - 2026-12-23

### 不兼容的改动

- 导入本包不再接管进程信号（OMP 18.15.0 起的行为）：没有登记 `onProcessInterrupt` 或 `onProcessTermination` 的进程，收到 SIGINT、SIGTERM、SIGHUP 按系统缺省处理或交给宿主自己的监听，不再以 130、143、129 退出。登记了的行为不变；`takeOverOmpProcessHandlers` 交回的 `detached` 现在通常为空。

### 改动

- OMP（`@oh-my-pi/pi-ai`、`pi-catalog`、`pi-natives`、`pi-utils`）升到 18.17.0。`shell` 工具随之换了内嵌引擎，行为贴近 bash 5.3：`exec` 与 `trap … EXIT` 生效，报错文字改成 `bash: line 1: …`。模型目录多了 `modular` 与 `scaleway` 两家服务商。
- `bash` 方言的花括号展开随新引擎改：没有引号的空分支不再留下空参数（`git {push,}` 按 `git push` 比对规则），带前导零的序列补零（`{01..3}`）；大小写混用的字母序列与两端是其它单个字符的序列（`{-..-}`）按看不懂处理。

### 修复

- `shell` 工具里内建命令（`echo`、`printf`）的输出超过 64 KB 时可能永远不返回，超时与中止也停不下来。

## [0.4.0] - 2026-12-23

### 不兼容的改动

- 宿主可以让会话退役（`retire` 指令）：各指令的失败码与快照的 `readOnly.code` 多了 `session-retired`，`hostOnlyCommands` 多了 `retire`，日志多了会话级事件 `retired`。穷举这些码的代码要补一项；旧版本读到退役过的日志得 `log-corrupt`。

### 新增

- `SessionApi.retire`：让会话从此不再开运行，不能撤销。在跑的运行停下、收口后才交回；之后别的指令、提醒与唤起都得 `session-retired`，读日志与 `fork` 照常。
- 会话索引（`SessionIndexEntry`）多了可选的 `retired`；`runs` 的每一项多了可选的 `seq`，是那次运行最后一条回复的序号。
- 会话布局 `SessionLayout` 多了可选的 `sharedWrites`：几个会话共用的根。`write` 覆盖其中已有的文件时，内容要与这个会话上次见到的一样，否则得新的失败码 `stale-write`、不写。不给时行为不变。
- 会话表的 `opened` 回调的载荷多了 `notices`（打开时还没取走的提醒）；回调里同步发给这个会话的指令，排在引起这次打开的那条指令之前。

## [0.3.0] - 2026-12-23

### 不兼容的改动

- 旧运行时整套删除，会话运行时只在 `@notnotype/nb-harness/kernel`（行为合同见 [`harness/runtime.md`](../../docs/specs/harness/runtime.md)）。迁移路径：用 `createSession`、`openSession` 与会话指令取代 `createHarness`，`./kernel` 另有同名但形状不同的 `complete`（单次请求）；Profile 用 `./kernel/contracts` 的 `defineProfile`，不再用 `@notnotype/nb-profile`；会话日志用 `./kernel` 的 `createJsonlStore`、`createMemoryStore`，不再用 `@notnotype/nb-session`；工具由 Profile 声明、宿主经工具端口提供，内置的读、写、改文件工具用 `./kit/tools`；测试替身用 `./kernel/testing` 的 `createTestModel`、`createTestSession`。
- 根入口 `@notnotype/nb-harness` 删除下列导出（值）：`createHarness`、`complete`、`HarnessError`、`serializeAgentEvent`、`serializeSseComment`、`serializeSseEvent`、`serializeSseJsonEvent`、`writeSseStream`、`truncateText`、`PLUGIN_UNAVAILABLE`、`registerBuiltinTools`、`createReadTool`、`createEditTool`、`defineTool`、`createToolRegistry`、`registerPlugin`。
- 根入口删除下列类型：`Harness`、`HarnessOptions`、`CompleteOptions`、`HarnessErrorCode`、`CompleteResult`、`ErrorKind`、`RunError`、`StopReason`、`TurnResult`、`Usage`、`SseEventInput`、`SseFrame`、`SseResponse`、`SseSubscription`、`TextBudgetOptions`、`TextBudgetResult`、`BuiltinToolsOptions`、`EditToolMode`、`EditToolOptions`、`LocalToolDefinition`、`ToolPolicy`、`ReadFormat`、`ReadToolOptions`、`HarnessPlugin`、`PluginToolDeclaration`、`RegisteredTool`、`ToolDeclaration`、`ToolExecutionContext`、`ToolHandle`、`ToolImpl`、`ToolRegistry`。对应的类型改从 `@notnotype/nb-harness/kernel` 取，名字相同的 `StopReason`、`Usage`、`ToolDeclaration` 形状已不同于旧的，旧的 `ErrorKind` 对应 `ModelErrorKind`。
- 根入口保留：`defineModel`、`resolveModel`、`listProviders`、`MissingModelKeyError`、`DefineModelOptions`、`ResolvedModel`；模型目录 `catalogModel`、`clampEffort`、`discoverModels`、`listCatalog`、`providerKeyReady`、`suggestFromCatalog`、`supportedEfforts`、`THINKING_EFFORTS` 与它们的类型；`onProcessInterrupt`、`onProcessTermination`、`TerminationSignal`；`REDACTED_KEY`。
- 子路径 `@notnotype/nb-harness/testing`（`scriptedModel`、`toolCall`、`ScriptedInput`、`ScriptedModel`、`ScriptedStep`）删除，改用 `@notnotype/nb-harness/kernel/testing` 的 `createTestModel` 与 `createTestSession`。
- 依赖去掉 `@notnotype/nb-profile`、`@notnotype/nb-session`、`@oh-my-pi/pi-agent-core`。

### 新增

- 新入口 `@notnotype/nb-harness/kernel/tool-call`：`toolArgumentProblems`（按工具声明校验参数）、`toolEffect`（算一次调用的读写等级）、`normalizeToolResult`（把工具返回值归一成工具结果）。与内核执行工具时用的是同一份实现，宿主在模型循环之外执行工具时用它们保持与内核一致。

## [0.2.0] - 2026-12-15

### 不兼容的改动

- 会话布局 `SessionLayout` 去掉 `scratch`、`localWrites`，改为三项必填：`own: {roots, except}`（会话的自有目录，只写这里的调用在任何模式与审批模式下都不问）、`autoWrites`（`auto` 审批模式下免问的写入根）、`confirmWrites`（写入总要问的根）。`SessionFiles.classify` 与 `localFiles` 的 `classify` 选项一并删除：原来分类为拒绝的写，由宿主自己的文件服务拒绝（`permission-denied`）；原来的草稿根写进 `own.roots`，原 `localWrites` 写进 `autoWrites`，分类为询问的根写进 `confirmWrites`。
- 审批钩子的询问与放行改带来源 `cause`（`ApprovalCause`，从 `@notnotype/nb-harness/kit/shapes` 取），取代 `source`：`Escalation.source` 改为 `cause`，自定义的 `escalate` 要照改；类型 `GateClass`、`AskSource`、`EscalationSource` 删除。`createApprovalHook` 的 `gated` 回调改为交回模式 id（没有闸门时 `null`），不再交回布尔；`gate` 文字去掉 `askReason`；`decide` 的输入里 `localWrite` 拆成 `own` 与 `autoWrite`，`gate` 同样改为模式 id 或 `null`。
- `shell` 工具不再判断命令只读，等级总是“执行”，只读的命令也按“执行”处理；`@notnotype/nb-harness/kit/commands` 删除 `commandEffect` 与 `BashDialectOptions`，`builtinTools` 不再收 `dialects`，`shellTool` 的参数改为 `(background?, autoBackground?)`。
- `LogStore.create` 多了第二个参数 `firstBatch`（会话头与建会话的第一批事件一次写下），可选的第三个参数 `{replaces}`；自己实现存储的宿主要改，并补上两个新方法 `header(id)`（只读会话头）与 `inspect(id)`（只读看已有日志是否带完整的第一批）。只有会话头的日志现在打开得 `session-incomplete`，建会话与 fork 撞到已有日志时按新规则判断。
- 模型服务商改为“模板的实例”：`@notnotype/nb-harness/models` 的 `ProviderTarget` 去掉 `kind: "catalog" | "custom"`，改为 `template`（打包目录里的服务商 id，空白模板为 `null`）、`follows`、`api`、`defaultApi` 等；`buildResolution` 的第四个参数由 transport 函数改为 `ResolveHooks`（`transport` 是其中一项）；`CustomApi` 成为 `WireApi` 的别名并多一种 `google-generative-ai`；`BuildResult` 多一种失败 `transport-unsupported`。模型回复里的模型全名取公开服务商名（实例 id）加模型名。
- 几处类型多了必填项或联合成员，按类型穷尽判断或自己构造这些值的代码要补：`Issuer` 多 `{kind: "host", source}`；`SessionSnapshot` 多 `notices`、`wakeGate`、`slashCommands`；`BufferedInput` 多 `state`；`ToolContext` 多 `leafMoves`；`hostOnlyCommands` 多 `notice`（把会话指令暴露成远程服务的层要排除它）。
- 用户取消排队的话现在记为 `inputRemoved` 的 `reason: "cancelled"`，原来是 `"user"`；旧日志里的 `user` 读作 `cancelled`。

### 新增

- 测试用的 `createTestSession`（`@notnotype/nb-harness/kernel/testing`）多了 `resources` 选项：扩展要解析 `bot://` 这类地址时自己给资源，缺省行为不变。
- 空闲时能留着话：会话与宿主发来的话在空闲时可以不开运行而留着，新指令 `resume`（只放行）与 `release`（按条放行），`send` 多了 `release`、`replaces`、`settlePending` 参数并交回 `placement`，新查询 `inputFate` 说一条话的去向；`abort` 可以点名 `runId` 只停某一次运行。
- 提醒：`notice` 与 `removeNotice` 指令交给会话一段文字，下一次对话请求带上，可带 `key` 替换、`wake` 唤起一次运行、`senderOnly` 限发出者撤回；Profile 可用 `queue.order` 定同一个边界里提醒与插话的先后，辅助函数 `mergeSteers` 把同一个边界取走的相邻插话合成一条。
- 重取开场与清空上下文：`reload` 与 `clear` 指令，对应事件 `reloaded`、`contextCleared`；清空之后它之前的对话不再进请求，随压缩回到初值的片也随之回到初值，压缩后的文件放回只放清空之后的路径。
- 斜杠命令：扩展用 `slashCommands` 声明命令，宿主经 `SessionEnv.slashCommands` 给自己的命令与保留名，会话新增 `runSlashCommand`，快照里列出此刻的命令表；失败码表是 `slashCommandErrors`。
- 工具里调工具：声明了 `invokes` 的工具能经 `ToolContext.invoke` 调同一批里的别的工具（结局是 `NestedOutcome`，可带 `signal` 与 `onWaiting`），嵌套调用有自己的事件 `nestedToolStarted`、`nestedToolResult` 与审批来源；工具可声明 `codeCallable: false` 不让代码调，或声明 `global` 成为只走代码的工具。
- 按需扩展：插件扩展声明 `install: "on-request"` 后不自动装，只装到按 id 引用它的 Profile（`referencedExtensions`），引用不到得 `referenced-extension-missing`。
- 扩展事件的显示信息：事件声明可写 `display`（`false` 或带 `label` 的对象），内核写入时把标题、显示文字盖进事件（`EventDisplay`，文字上限 `DISPLAY_TEXT_BYTES`）。
- 会话归属：建会话可带 `owner: {plugin, id}`（写进会话头，不合规则得 `invalid-owner`）；`AgentHost.header(id)` 不打开会话只读会话头；会话表多 `hold`、`header`，活动里多 `held` 状态、运行开始时刻与等待中的事项，`REFUSABLE_COMMANDS` 与 `refuse` 选项让宿主按会话头拒绝某些指令，并导出 `isTitleSessionId`。
- 模型的推理能力：`reasoningOf` 按模型算出 `ModelReasoning`（档位、“关闭”在线上的含义），`requestEffort` 按会话档、角色默认档解析每次请求的档位；`ModelInfo.reasoning`、`ModelResolution` 的 `defaultEffort`、`role`，解析失败时带出选中的角色与服务商（`ModelResolutionChoice`），快照里的 `model` 多 `effectiveEffort`、`effortSource`。
- 模型回复带签发身份 `ModelOrigin`，换了服务商、地址、协议或凭据时不再把旧的思考签名送回；每次请求用会话固定的 `prompt_cache_key`。
- 模型调用说明与线上事实：`ModelPort.call` 多一个可选的 `ModelCallMeta`，宿主可塞 `ModelWireObserver` 取每次 HTTP 尝试的头与请求体（密钥已遮盖）。`OmpTarget` 多 `route`（网络出口，可返回代理）、`identity`、`guard`、`adjustHeaders` 等，`ompCall` 在发出前核对完整地址，`proxySecrets`、`sanitizeProviderText` 一并导出。
- `@notnotype/nb-harness/models` 多了模型列表请求 `listModels`、在线目录 `fetchOnlineCatalog`（含 `parseOnlineCatalog`）、目录视图 `createCatalogView`、协议检测 `probeProtocol`，以及 `chatModels`、`templateRoutes`、`wireGuard`、`DIRECT_ROUTE` 等。
- `@notnotype/nb-harness/kit/requests`（尚未稳定，形状还会变）：`RequestRecorder` 与 `traceModelPort` 记下每次模型请求的内容、结果、线上事实与原始请求体，可列出、读取、全文查找与清理；`./kit/requests/types` 是两端共用的形状。
- 文件访问多了给模型与界面看的写法：`SessionFiles.present`、`shown`、`shownText`，内置工具的结果与失败文字按它换；多了路径段比较与别名判断 `sameSegmentName`、`ambiguousSegmentName`。
- 审批：钩子多收 `rememberable`（哪些工具的询问不能记）与 `rootAbsent`；审批者收到的请求带路径与命令之外的判定对象 `subjects`；自有目录先按地址判、再按 `readPath` 的真实位置核对，写入总要问的根和读不了的项目规则文件不能被“本会话都批准”盖过。
- `shell` 工具运行超过设置的秒数可以自动转后台（`ShellAutoBackground`、`BackgroundTarget`、`ShellHandover`），输出窗口与全文暂存的 `OutputCapture`、`saveFullOutput` 公开，另导出 `DEFAULT_TIMEOUT_SECONDS`；代码里调 `read` 交回结构化的 `ReadValue`（`READ_RETURNS`）。
- 辅助：`escapeAttribute`（`@notnotype/nb-harness/prompt`，模板之外拼同样标签时转义属性）、`runLine`、`firstSentence`、`SENTENCE_MAX`；会话索引的 `runs` 每项带那次运行的首句 `line`。
- 测试支持：`@notnotype/nb-harness/kernel/testing` 多 `heldCompaction`、`gate`、`blockingTool`，`createTestModel` 可给 `defaultEffort`；`sessionFilesContract` 多核对 `present` 与新的布局。

### 改动

- `listModels` 读 OpenAI 兼容列表时多认 vLLM 的 `max_model_len` 作上下文窗口（`context_length`、`context_window` 优先，读法不变）；列表里不带或不是正整数时仍留空。
- 空闲时用户的 `enqueue` 等同 `send`（开运行，交回运行 id）；`enqueue` 与 `send` 的失败码表扩充（例如 `not-allowed`、`input-stale`），`fork` 的失败码多 `session-busy`、`log-corrupt`、`needs-migration`。
- 建会话先算索引再动文件，会话头与第一批事件一次写下，日志文件一出现就是完整的；日志写坏之后全部扩展失效、不再派发与重新装配，等待运行的都按 `log-broken` 结算，快照里报 `revoked`/`broken`；换 Profile 或关闭会话与正在进行的装上不再互相穿插。
- 运行收口时写出收件箱里排着的外部事实，不再留到下次运行或关会话时丢失；运行被接着跑后再回退、清空之后中途的运行、中止与别的指令同键等几处恢复与并发的边角按日志重新核对。
- 审批：`shell` 的命令按 bash 方言拆解，花括号展开后再比对规则，改了变量的调用不套放行规则，太宽的前缀与路径类命令不能记成“都允许”；审批模型也看路径与命令之外的判定对象，算进长度上限。
- 模型请求：请求头在交给观察者之前定稿，请求记录里是实际发出的头；请求直连时不再读进程环境里的代理变量；设了 `route` 的请求出口选不出路时按本地错误交回出口的码。
- `read` 列目录按名字排序；`SessionTable` 的 `activity()` 返回里多了 `held`；只打开看一眼不再把旧会话顶到最前（补写的 `profileChanged{code-updated}` 不算会话活动）。
- 用户身份的 `resume`、`release` 在空闲会话里也接着跑以 `error` 收口的运行（原来只接中断的）：宿主多发一次失败的请求，留着的话在这一轮完成后另开一轮；会话与宿主身份仍不接，出错码在 `noContinueCodes`（`tool-call-loop`、`thinking-loop`、`tools-missing`、`request-invalid`，从 `@notnotype/nb-harness/kernel/contracts` 取，或从只含码表、不拖内核实现的 `@notnotype/nb-harness/kernel/codes` 取）里的用户也不接，用留着的话开新运行。接着跑后运行的开启者变成用户（与中断时一致）。
- 首事件超时连续至多重发 1 次：连续第二次超时直接以 `first-event-timeout` 出错收口，不再按 `maxRetries` 重发；`modelFailed.retry` 写“连续超时次数 / 1”。别的失败的重发次数与退避不变。
- 同一次运行被先后停止两次时，清空按各次受理累加：先带 `keepQueue` 停止、停止进行中再不带 `keepQueue` 停止，后一次也把话清掉（原来按先受理的，一条都不清，却交回 `aborted: true`）；后到的 `keepQueue` 不撤销已有的清空。`runEnded.stoppedBy` 与留着的话的 `heldBy` 仍按先受理的，后到的 `abort` 仍交回 `{aborted: true}`。

### 修复

- 工具、压缩、嵌套调用、停止与回退在日志写坏、会话关闭、换 Profile 装上途中等时序下的一批竞态：中止中的运行被晚到的阶段改回运行中、依赖晚到的重新装配把只读解除、坏了之后仍调扩展代码等。
- 显示文字经出站过滤，`render` 交回非字符串与空串不盖章；显示文字与 `data.text` 相同时不另存。
- 自有目录的根互相嵌套时结论与根的顺序无关；Windows 上可能是别名的路径段（8.3 短名、结尾的点与空格）按“可能就是受保护的名字”处理。
