---
schema: nbook.spec/v1
kind: behavior
status: planned
capability: harness.models
owners:
  - nb-harness
---

# Harness 模型端口与 OMP 适配器

## 目标与非目标

给 harness 内核一个与服务商无关的模型接口：内核只交出 `ModelRequest`、只收回 `ModelResponse`；宿主经模型端口决定用哪个模型、凭据从哪来；本包提供一个经 OMP `streamSimple` 实现的适配器。服务商的失败不抛错，以带类别的失败回复交回；错误文字里回显的密钥在交回之前遮盖。

不承诺：

- 模型目录与凭据的管理：内核不管，由宿主实现端口（Agent 插件经 `nbook.models`）；不实现端口、直接要一个 OMP 模型的宿主（nb-story、cosmos）用根入口另给的解析与目录工具，见“宿主侧的模型与目录（根入口）”。
- 图片：只有工具消息里的图片接上了（[`harness/runtime.md`](runtime.md) 输出 58–61）；用户与助手消息里有图片时以 `unsupported-content` 失败，回复里的图片块不收。
- 服务商层看不见的重试不单独审计；用量可能漏计，以 `complete: false` 表示（输出 10）。
- 关掉服务商层的 HTTP 重试：只有 `openai-completions` 认 `maxHttpAttempts`；`openai-responses` 缺省 6 次、`anthropic-messages` 11 次，关不掉，与内核的重发（[`harness/runtime.md`](runtime.md) 输出 62）叠加。
- 请求全文完全不落盘：`anthropic-messages` 内部 400 恢复成功时，`pi-ai` 写的文件没有路径交回，留到它自己清理（7 天）；目录 `~/.omp/logs/http-400-requests/` 仍可能被建出来。
- 流式增量不给扩展、不进日志。

## 术语与参与者

- **模型端口**：宿主实现的 `ModelPort`，按核心设置与用途解析出一个可调用的模型。
- **适配器**：把 `ModelRequest` 转成某个服务商协议、把回复转回 `ModelResponse` 的实现；本包提供 OMP 适配器。
- **逻辑请求**：内核发出的一次请求；适配器内部的鉴权重试、推理循环都算在这一次里。

## 输入与前置条件

```ts
interface ModelPort {
    resolve(query: ModelQuery): ModelResolution;
}
interface ModelQuery {
    settings: CoreSettings;
    purpose: RequestPurpose;
    profile: string;   // 会话当前 Profile 的 id；complete() 是它要跑的 Profile
    role?: string;     // 调用方指名的角色（压缩方法、审批钩子经 ctx.model 给的）
}
type ModelResolution =
    | {ok: true; info: ModelInfo; call(request: ModelRequest, signal: AbortSignal, onDelta: (delta: ModelDelta) => void): Promise<ModelResponse>}
    | {ok: false; code: "no-model" | "no-credentials" | "unknown-model" | "role-unbound"; role?: string; provider?: string};
    // 失败时选中了什么：走到某个角色时带角色 id，卡在没有凭据时带服务商 id；端口不给时按没有处理。

// OMP 适配器（@notnotype/nb-harness/kernel）
ompCall(target: {model: Model; name?: string; identity?: {deployment: string; credential?: string; legacyProvider: string};
    guard?: (url: URL) => {code: string; message: string} | null; keyless?: boolean; adjustHeaders?: (url: URL, headers: Headers, configured: Record<string, string>) => void;
    apiKey: () => string | Promise<string>; priceKnown: boolean; headers?: Record<string, string>}): ModelResolution["call"];
ompModelInfo(model: Model): ModelInfo;
```

`ModelRequest`、`ModelResponse`、`ContentBlock`、`ModelInfo` 的形状以 `@notnotype/nb-harness/kernel/contracts` 导出的类型为准。`target.model` 是 OMP 的模型对象；`apiKey` 每次请求取一次、只从宿主指定的来源取，取不到时抛错或 reject；`headers` 是宿主配置的请求头（值可能是凭据）。`resolve` 是同步的：宿主在内存里维护目录、配置与“哪些服务商有凭据”的快照。

| 规则 | 内容 |
|---|---|
| 工具 id | 点分的段，每段 `[A-Za-z0-9_-]`，不含 `__` |
| 交给服务商的工具名 | 声明的 `providerName`，否则把 id 的 `.` 换成 `__`；1–64 个 `[A-Za-z0-9_-]` |

### 宿主侧的模型与目录（根入口）

内核只认 `ModelPort` 与 `ompCall` 的 `target`。宿主不实现模型端口、只想按配置或按 OMP 内置目录得到一个可请求的模型时，用 `@notnotype/nb-harness` 根入口的下列函数，得到 `ResolvedModel = {model, apiKey, priceKnown}`；三项原样对应 `ompCall` 的 `target.model`、`target.apiKey`、`target.priceKnown`。本节不含内核的 `ModelPort`，也不含 `@notnotype/nb-harness/models` 里给应用模型服务用的目录视图、在线目录与凭据库（它们的行为见 [`models/service.md`](../models/service.md)）。

#### 模型

`defineModel(options)` 返回 `ResolvedModel`，其中 `apiKey` 是绑定在这个模型实例上的密钥解析：

| 选项 | 必需 | 缺省时 |
|---|---|---|
| `provider`、`api`、`baseUrl`、`id` | 是，不能为空串 | 为空串时抛错 |
| `name` | 否 | 等于 `id` |
| `apiKeyEnv` | 与 `apiKey: "none"` 恰好给一个（`"none"` 表示端点不要认证） | 两个都给或都不给时抛错 |
| `reasoning`、`input`（模态） | 否 | 不推理、只收文字 |
| `contextWindow`、`maxTokens` | 否 | 不设限 |
| `price`：每百万 token 的输入、输出、缓存读、缓存写单价与币种 | 否 | 单价未知（`priceKnown` 为假） |

- `resolveModel("provider/id")` 返回 OMP 内置目录里的模型（裸的 `id` 在全局唯一时也认）：引用为空、服务商或模型不在目录里、裸 `id` 命中多个服务商时抛错（多个时要求写成 `provider/id`）。密钥取法与单价见输出 24、25。
- `listProviders()` 是目录里的全部服务商 id。
- `MissingModelKeyError`：指定的密钥变量缺失或为空时 `apiKey()` 抛它；`variables` 列出可以设的变量（目录服务商可能有几个，按 OMP 查找的顺序）。
- 宿主自定义的模型没写的上下文、最大输出、推理与图片支持，可以先用 `suggestFromCatalog(modelId)` 按模型名在目录里找参照补上，再交给 `defineModel`；单价不补。认得代理常见的前后缀（例如 `openai/gpt-5`）；找不到时为 `null`；找到时交回 `{from, contextWindow, maxTokens, reasoning, images}`，`from` 是参照的 `服务商/模型名`。

#### 模型目录

给宿主画选模型的界面与补参数用，只读、不发请求：

- `listCatalog()`：OMP 内置目录的全部服务商，每家 `{id, name, access, keyEnvs, models}`；每个模型 `{id, name, api, contextWindow, maxTokens, reasoning, efforts, images, price}`（另带 `wire`、`chat`、`baseUrl`），`efforts` 是能选的推理档（不支持推理时为空），`price` 未知时为 `null`。`catalogModel(model)` 把一个 OMP 模型对象转成同样的一行。
- `access` 说的是只认环境变量的宿主能不能用这家，按顺序取第一个符合的：`keyless`（不设密钥也能请求）、`login`（要登录 OMP 拿会过期的令牌；宿主不读登录态，只有它的变量有值时能用）、`key`（设环境变量就能用）、`unsupported`（云厂商凭据链，或目录没写认证方式）。
- `keyEnvs`：目录登记的密钥变量，按 OMP 查找的顺序；OMP 另认的来源（例如 anthropic 的 `ANTHROPIC_OAUTH_TOKEN`）不在其中。
- `providerKeyReady(id)`：这家在当前进程环境里有没有可用的密钥（云凭据链的占位不算）。它读进程环境与 OMP 补进来的 `.env`，宿主要“启动时”的状态就在启动时取一次。
- 推理档 `THINKING_EFFORTS` 是 `minimal`、`low`、`medium`、`high`、`xhigh`、`max`；`supportedEfforts(model)` 是模型能选的档；`clampEffort(model, effort)` 把选的档往下夹到模型支持的档，不支持推理的模型得到“不发”。`thinkingLevel` 给了模型不支持的档时由 OMP 拒绝，所以宿主先夹。
- `discoverModels({api, baseUrl, apiKey?, headers?, signal?, timeoutMs?})` 读 OpenAI 兼容服务（`openai-completions` 或 `openai-responses`）的 `/models`，结果 `state` 是 `found`（带 `models`，每个带 `suggested`，即按模型名找到的参照或 `null`）、`empty`（服务回了空列表）、`not_supported`（404）、`auth`（401、403）、`unreachable`（连不上、超时、响应体没发完）、`failed`（别的状态码或回的不是模型列表，带状态码与说明）。不给 `apiKey` 时不带认证头；原因按状态码与网络错误分，不按错误文字判断。

## 输出与可观察行为

1. `call` 对服务商的失败不抛错：交回 `stopReason: "error"` 的回复，带 `error: {kind, code?, status?, message, retryable?, retryAfterMs?}` 与已产生的部分内容；用户中止交回 `stopReason: "aborted"`。
2. 失败的类别按状态码与 OMP 的错误标记归，错误文字只用来认额度，按顺序取第一个符合的（OMP 把正文没有信息的 429 也标成额度用尽）：额度用尽标记、402 或说账上没钱的话 → `quota`；鉴权失败标记、401、403 → `auth`；429 → `rate_limit`；上下文溢出标记或 413 → `context_overflow`；内容拦截或服务商终态错误标记 → `provider`；网关类状态码（408、502、503、504、520–524）、超时标记、没有状态码而带瞬时故障标记 → `network`；其余 → `provider`。额度用尽要看是不是账上没钱：402、403 这类状态码，或 OMP 认得出是余额、充值用完的（DeepSeek 的 `Insufficient Balance`、OpenAI 的 `insufficient_quota`）不可重发；OMP 认不出的几家另认，不论状态码，经兼容中转回同一句也算：Anthropic 的 `credit balance is too low`（400）、智谱的“余额不足”（429）、Moonshot 的停用与 `check your plan and billing`（429，另写着过多久再来的不算）、SiliconFlow 的 `balance is insufficient`（403）。按时间恢复的额度与普通限流（429）照旧可重发；OpenAI 按分钟的限流后面推销“add a payment method to your account”的，仍是 `rate_limit`。
3. 密钥取不到（`apiKey` 抛错或 reject）时不发请求，以 `auth`、码 `missing-key` 失败。解析时有凭据、请求前凭据没了，就是这一条：模型请求已经开始，按普通的模型失败收口（端口的 `no-credentials` 只在解析时报）。
4. 错误文字里出现的密钥与 `headers` 里不短于 8 个字符的值换成固定的遮盖文字 `[REDACTED]`；“端点不要认证”的占位值不算密钥。错误文字另去掉控制字符（换行与制表符留下）、遮掉网址里的用户信息与查询串，截到 8 KB 并在末尾写明截过。
5. 请求里相邻的 user 消息合成一条发出，文字块之间空一行；同一条消息里相邻的文字块同样合并。会话日志里它们仍是分开的。
6. 工具按完整声明发出，名字按“输入与前置条件”的规则换算；回复里的工具调用按名字换回工具 id，换不回的保留原名。
7. 思考块连同签名、服务商要求带回的元数据原样存进回复、原样送回；文字块与工具调用的服务商元数据同样。作答的服务商与这次请求的服务商不同时，由 OMP 决定是否丢掉签名。
8. 停止原因：正常结束 `stop`、撞上输出上限 `length`、回复里有工具调用 `tool`。OpenAI chat completions 形状的流一直没给出结束原因、却以 `[DONE]` 收尾时记为 `length`。
9. 流式增量（文字、思考、工具参数）只交给 `onDelta`，带工具调用 id（如有）；不进回复以外的任何地方。
10. 用量带 OMP 的全部计数；单价未知时 `cost` 为 null；这次逻辑请求发出的 HTTP 请求多于一次（中间有被服务商层丢弃的尝试）或被中止时 `complete` 为 false。
11. 请求里有适配器不支持的内容时不发请求，以 `local`、码 `unsupported-content` 失败。
12. **推理档**（`reasoningOf`、`requestEffort`；用户看得到的规则见 [`models/service.md`](../models/service.md) 输出 18）：
    - `reasoningOf(model)` 交出能力：`none`（不推理）、`fixed`（会推理但不能调档）、`levels`（档位从低到高，加 `off`、`unset`、`verified`）。`off` 说“关闭思考”在线上的含义：`disable` 协议有真的关闭开关，`lowest` 关闭实发最低一档（例如 `openai/gpt-5.4`；Anthropic 的自适应模型发最低档的 `effort` 或 `between_tools`，不接受 `thinking: disabled`；OpenAI 兼容路由里关闭策略是 `omit` 的什么都不发；Gemini 的分级且不抑制的模型只关掉思考内容的回传），`none` 强制思考不能关；它按各协议实际发什么由 `requiresEffort`、`suppressWhenOff` 与协议策略（`reasoningDisableMode`、Anthropic 的自适应思考、Gemini 的思考模式）合成，不能由前两者单独推出。路由不发推理参数（`supportsReasoningParams` 为假）的模型是 `fixed`。`unset` 是请求里不指定档时线上实际发生的事：`off`（协议缺省就不思考：Qwen 的 `enable_thinking`，以及关闭是真关的 Anthropic 与 Gemini 模型，OMP 不指定档时就发关闭）、一个档位（强制思考的模型 OMP 垫到最低档）、或 null（服务商自己定）。`verified` 为假是 OMP 对缺证据的模型物化的未验证梯级。
    - `requestEffort(会话档, {info, defaultEffort})` 定这次请求的档：会话选的优先于解析带的角色默认档，都没有就不发；选的档按模型的档夹取（不在档里时取不高于它的最近一档，没有就取最低档）；`off` 在 `disable` 时显式关闭（请求的 `params.disableReasoning`），在 `lowest` 时落到最低档，在 `none`（强制思考）时落到 `unset` 那一档；不推理或不能调档的模型不发推理参数。结果还带夹取后的有效档与来源（`session`、`role`、`model`），会话快照照样给出。端口没给 `info.reasoning` 时选了什么发什么，由适配器夹取。
    - 用在每条实际的请求：对话与预览用会话档，其次角色默认档；就地压缩沿用本轮对话在这一请求边界上已经解析好的模型与档位（压缩拦截、等待期间设置变了也不再解析第二次）；摘要压缩等经 `ctx.model` 的请求按它自己解析到的角色默认档，不吃会话档；`complete()` 照角色默认档；请求草稿自己带了 `effort` 或显式 `disableReasoning`（审批）时不套。
13. `toolChoice` 按服务商的写法发出：`auto`、`none` 原样，指定工具时用换算后的名字。
14. `ompModelInfo` 给出 `<服务商>/<模型>` 的 id、上下文窗口、最大输出、是否收图片与思考、支持的推理档与推理能力（输出 12 的 `reasoningOf`）。
15. `target.headers` 随每个请求发出，在请求自己的 `headers` 之前（同名时请求的赢）。
16. 端口解析失败的码由调用方原样交回：`send`、`start` 的受理失败，`complete()` 的失败，预览的 `PreviewUnavailable`；`ctx.model`（压缩方法、审批钩子）解析失败时不写模型事件，码在交回的回复的 `error.code`（[`runtime.md`](runtime.md) 输出 5）。`role-unbound`：调用要的角色没有绑定模型，宿主不回落到别的模型。
17. `retryable` 取 OMP 对错误标记的判断（`AIError.retriable`），只有模型重复循环例外：它不重发，码 `thinking-loop`。建流时抛错、没有错误标记的失败不给 `retryable`。`retryAfterMs` 是服务商要求的等待时间，从 OMP 的错误文字里用它自己的函数取。
18. `target.transport` 给了时：`firstEventTimeoutMs` 由适配器自己计时，收到第一个内容事件前到时交回 `network`、码 `first-event-timeout`、`retryable` 为真，0 表示不计时，OMP 那一层的第一事件超时总是关掉（否则 `anthropic-messages` 会把超时再重试 10 次）；`idleTimeoutMs` 原样传给 OMP，0 表示不计时；`maxHttpAttempts` 原样传；并关掉 OMP 的空回复重试。不给 `transport` 时这些都按 OMP 的缺省。
19. 错误文字里 OMP 写的落盘诊断行（请求全文的路径）在交回前去掉，不论它在文字的哪个位置；路径交给 `target.onRequestDump`。`buildResolution` 的实现只删 OMP 日志目录下 `http-400-requests` 里的文件（路径行可能是服务商在错误正文里伪造的），文件已经没了算达成，其它删除失败写进错误文字末尾。
20. 调用说明里带了观察者时（[`runtime.md`](runtime.md) 输出 89），适配器把这一次请求的每次 HTTP 尝试交给它：地址、发出的请求头（含 OMP 加上的鉴权头）与请求体、响应状态与响应头或网络错误；交出之前把其中出现的配置密钥原值换成 `[REDACTED]`。第一块内容（文字、思考或工具调用参数的第一个增量）到达时另告诉它一次，没有内容的失败不告诉。不经 HTTP 的传输只交请求体。观察者抛错不影响请求，适配器不等它。不带观察者时行为不变。
21. **模型身份与发送前核对**（`buildResolution` 与 `OmpTarget`）：
    - `Model.provider` 在服务商的协议与地址都跟随模板时是模板的 OMP id，否则（改了协议或地址、空白模板）是中性身份 `generic-endpoint`，只带本次协议需要的字段。OMP 的复合协议 `openrouter` 物化成显式的 `openai-responses`（服务端进程环境的 `PI_OPENROUTER_RESPONSES` 为 `0` 时 `openai-completions`），之后线协议不再随环境变量变。只收能当对话模型用的协议：`openai-completions`、`openai-responses`、`anthropic-messages`、`google-generative-ai`，且目录行的类别是对话（图片生成、裁判等独立的模型不收）。目录里有这一行、但不能当对话模型发时，`buildResolution` 交回 `transport-unsupported` 与原因（`not-chat`、`transport`），宿主对会话映射成 `unknown-model`；`ModelTarget.manual` 为真的（手加的）不查目录行，`ProviderTarget.defaultApi` 是它们没覆盖协议时用的协议。
    - `OmpTarget.name` 是公开引用 `<实例 id>/<模型 id>`，回复的 `model` 与 `ompModelInfo` 的 id 用它；不给时用 `<Model.provider>/<Model.id>`。
    - `OmpTarget.guard` 在每个请求发出前核对完整地址：源、路径与查询必须是这一协议在有效地址下会请求的那几个（OpenAI 兼容 `/chat/completions`、`/responses`，不带查询；Anthropic `/messages` 或 `/v1/messages`，查询只许 `beta`；Gemini `/models/<模型>:generateContent` 或 `:streamGenerateContent`，查询只许 `alt`），地址里不能带用户信息；`buildResolution` 另核对解析之后实例的 `uid`、有效协议与地址、认证方式与密钥都没变。不符时不发请求、整次调用立即结束（不让 OMP 按退避重试），以 `local`、码 `endpoint-mismatch` 失败（优先于适配器自己报的通用错误）。OMP 按环境变量（`MOONSHOT_BASE_URL` 等）改写的地址，连只改路径的，都在这里被拦下。请求一律 `redirect: "error"`：服务商回 3xx 时请求失败，不跟随。
    - `OmpTarget.keyless` 为真时，发出前剥掉值恰好是占位哨兵（或 `Bearer <哨兵>`）的 `Authorization`、`x-api-key`、`x-goog-api-key`；用户自己配的同名头照发。
    - `OmpTarget.adjustHeaders` 是请求头的最后一次整理：每个请求在合并请求自己的头、剥掉占位认证头之后、交给发送之前，收到完整地址、即将发出的 `Headers`（名字不分大小写，宿主就地增删改）与 `OmpTarget.headers`（宿主配置的头，`env:` 已解析，名字小写，宿主据此让用户配的值赢）。pi-ai 的适配器在这一层之前自己往请求头里加东西（例如对 OpenRouter 加它自己的应用归属头、缓存头与 `User-Agent`），只有在这里才能按名字改准；内核不规定改什么。整理在地址核对（`guard`）与选路之前，所以记进请求记录的头就是实际发出的；宿主拿到的地址还没核对过。抛错与地址核对不放行同样处理：一个请求都不发，整次调用以 `local` 类别、码 `adjust-headers-failed` 结束，不重试。`buildResolution` 的 `hooks.adjustHeaders` 原样透传；协议检测不给。
    - `OmpTarget.route`（网络出口，[`network/egress.md`](../network/egress.md)）在每个请求发出前按完整地址选路，交回的 `proxy` 原样写进 Bun 的按次 `proxy`（`false` 是直连，盖过 `HTTP_PROXY`、`HTTPS_PROXY` 与 pi-ai 的 `PI_PROXY`）；选不出路时不发，`ompCall` 以 `local` 类别交回出口的码（`proxy-unsupported`、`proxy-invalid`、`proxy-unreadable`），与 `guard` 一样优先于适配器的通用错误、各协议不重试。选完路之后再核一次 `guard`（选路是异步的，期间配置可能已经变了）。选到的代理带凭据时，凭据进错误文字的遮盖名单。`buildResolution` 没收到 `route` 时用 `DIRECT_ROUTE`（直连）；列表、在线目录与协议检测同样收 `route`。
22. **回复的签发身份**：回复带 `origin = {provider, api, model, deployment, credential?}`（`provider`、`api`、`model` 是发给 OMP 的身份；`deployment` 由宿主给，区分实例与它当时的有效地址和协议；`credential` 只在签名绑定凭据的协议上有，是凭据值的 HMAC，不含原文）。它经 `modelEnded` 事件写进会话日志、在重开后的历史投影与 `Message` 里保留。下一次请求送回历史时，思考签名与服务商元数据只在 `origin` 整组相同（OMP 身份、协议、作答的模型、部署、`credential`）时原样送回；旧日志没有 `origin` 时按 `model` 的第一段等于当前实例 id 判断，模型 id 照历史交给 OMP，换了模型时由它不送签名；不相同时送回不带专用元数据的历史，不报错。同名删了重建（新 `uid`）、换地址或协议、同址换凭据（密钥或认证头）、同一实例换了模型之后，旧回复的签名都不再送回。
23. **缓存键与会话状态按会话固定**：调用说明带 `session` 时，主对话请求（`purpose: "turn"`）向 OMP 同时固定传递 `promptCacheKey`、`sessionId` 与按在途引用计数保护的会话级 `providerSessionState`（带 LRU 上限，跳过在途活跃会话，淘汰、关闭会话或显式释放时等在途调用结束后安全调用各 entry 的 `.close?.()`）：`prompt_cache_key`、Codex / OpenAI 会话亲和头与 `x-codex-turn-state`、Antigravity 的 `agentId` / `trajectoryId` / `cascade_id` / `lastExecutionId` / `lastGoodEndpoint` 在同会话内保持稳定，不同会话各自隔离；审批、压缩等非主对话侧请求（`purpose !== "turn"`）只保留 `promptCacheKey` 复用前缀缓存，绝不复用或污染主对话的 `sessionId` 与 `providerSessionState`；不带 `session`（`complete()`）时不进入共享缓存，由 OMP 自己生成。中性端点（`generic-endpoint`）主对话走 `openai-responses` 且带 `session` 时，在用户未显式配置大小写无关同名头的前提下补发 `session_id` 与 `conversation_id`；走 `openai-completions` 时对 OpenAI GPT-5+ / GPT-6+ / Codex 系列模型开启 `supportsPromptCacheKey: true` 使 `prompt_cache_key` 不再被静默丢弃。适配器缺省显式传 `statefulResponses: false`（不静默开启 OpenAI `store: true` / `previous_response_id` 与 Anthropic 服务端消息线程，同时保障 ChatGPT 订阅通道不触发 `previous_response_id` 串接）。

24. **密钥只用指定的来源。** `defineModel` 的模型，`apiKey()` 每次现读 `apiKeyEnv` 指定的那个环境变量：缺失或只有空白时抛 `MissingModelKeyError`，不改用同一服务商的缺省变量（指定的变量缺失而 `OPENAI_API_KEY` 有值时，也不取它）；经 `ompCall` 时按输出 3，在发出请求之前以 `auth`、码 `missing-key` 失败，这时服务端一个请求都收不到。`apiKey: "none"` 的模型不要认证，`apiKey()` 交回占位值，请求不带真实密钥。
25. **目录模型的密钥与单价。** `resolveModel` 得到的模型，密钥按 OMP 的取法：目录登记的变量加上 OMP 另认的来源，非空白即有值，多变量的服务商任一有值即可；都没有值时 `apiKey()` 抛 `MissingModelKeyError`，`variables` 列出该服务商全部可设的变量；`access` 为 `keyless` 的服务商没有值时不抛错、不带密钥请求。单价按目录，目录单价全为 0 时 `priceKnown` 为假、当未知，不当免费。
26. **目录与快照一致。** 对仓库锁定的 OMP 版本，全部服务商的 `access` 与 `keyEnvs` 与快照一致（升级 OMP 时先核对新版本的元数据再改快照）；目录模型的上下文窗口、最大输出、推理档、图片支持与单价取自目录；`providerKeyReady` 对空白值为假；`clampEffort` 往下夹到支持的档，不支持推理的模型得到“不发”；`suggestFromCatalog` 认得的模型名给出参照与出处，认不得的得 `null`；`discoverModels` 的六种 `state` 各自分开，不按错误文字判断。

## 状态与转换

适配器仅对主对话（`purpose: "turn"`）按 `meta.session` 维护带 LRU 上限与在途引用计数的 `providerSessionState` 缓存，用来在同会话的相邻请求之间保持服务商传输与路由亲和状态；淘汰跳过在途会话，关闭会话、显式释放或清空时对在途会话延迟至最后一个请求结束后安全调用各 entry 的 `.close?.()`。非主对话侧请求与不带 `meta.session` 的调用不进入共享缓存。

## 副作用与数据

只有发往服务商的网络请求。不写文件、不读环境变量之外的凭据来源。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `missing-key` | 密钥取不到 | 让用户设置宿主指定的变量 |
| `unsupported-content` | 请求里有适配器不支持的内容 | 去掉该内容或换模型 |
| `first-event-timeout` | 等第一个事件超时 | 内核重发 1 次，连续第二次超时即收口；需要更长时间时调大超时 |
| `thinking-loop` | 模型陷入重复循环 | 不重发；换说法或换模型再试 |
| `endpoint-mismatch` | 请求地址与配置的不符，或解析之后服务商被改过 | 不重发；重新解析（会话下一轮自动），地址被环境变量改写时去掉那个变量 |
| `no-model`、`no-credentials`、`unknown-model` | 端口解析不到模型或凭据 | 让用户在设置里选模型、配凭据 |
| `role-unbound` | 要的角色没有绑定模型 | 让用户在模型角色里绑定 |

## 边界与兼容

- 公开接口：`ModelPort` 与相关类型（`/kernel/contracts`）、`ompCall`、`ompModelInfo`（`/kernel`）。
- 跟随 OMP 的版本：服务商协议的细节由 OMP 实现，升级 OMP 时适配器测试要重跑。

## 验收与 Smoke

1. 本机起的 OpenAI 兼容端点（真实 HTTP、真实 OMP）：文字回复与增量、缺结束原因记 `length`、推理内容收成思考块、工具名换算与工具结果回给模型、相邻 user 合并、401/402/429 的归类与密钥遮盖、宿主请求头随请求发出且其值被遮盖、错误原文去掉网址凭据并截断、取不到密钥（同步抛错与异步 reject）不发请求、中止、不支持的内容。
2. 真实模型：一轮对话、重开、再一轮，第二轮看得到第一轮。
3. 宿主侧的模型与目录（根入口）：全部服务商的 `access` 与 `keyEnvs` 与快照一致（输出 26）；目录模型的上下文、推理档来自目录，单价全为 0 的 `price` 为 `null`、`priceKnown` 为假；多变量的服务商任一变量有值即“有值”，都没有时错误列出全部变量；`keyless` 的服务商没有值时不报错（输出 25）；指定的变量缺失或为空、另有同一服务商的缺省密钥时，请求没有发出，运行以 `auth` 结束（输出 24）；`clampEffort` 往下夹到支持的档。

Smoke：`packages/nb-harness/tests/kernel/kernel.llm.test.ts`（`bun run test:llm`）。

## 证据

- 批准依据：[提案：Agent harness 的事件模型](../../proposals/agent-harness-event-model.md)（2026-10-31 接受）、[ADR 0035](../../adr/0035-harness-log-driven-kernel.md)；重发、费用累计与适配器的传输见 [w00032 t27](../../../.agents/works/w00032-agent-integration/tasks/t27-run-reliability/README.md)（已实现，开发者 2026-11-04 批准）模型身份、发送前核对与签发身份（输出 21、22）：[w00032 t43](../../../.agents/works/w00032-agent-integration/tasks/t43-models-ux/README.md) 段 B1，取舍见 [ADR 0057](../../adr/0057-models-ux-sources-identity-egress.md) 与 [ADR 0058](../../adr/0058-models-wire-identity-full-url-and-uid.md)。解析失败带 `role`、`provider`：[w00032 t36 计划](../../../.agents/works/w00032-agent-integration/tasks/t36-conversation-panel-redesign/plan.md)的“模型不可用的提示卡”，开发者 2026-11-16 确认（t36 决定 1、9）。
- 批准依据：宿主侧的模型与目录（根入口，输出 24–26）：[nb-harness：Profile 定义、工具三层与一次运行的结果](../../proposals/nb-harness-profile-and-tools.md)（accepted，2026-10-15）。实现在 [`model.ts`](../../../packages/nb-harness/src/model.ts)、[`models/catalog.ts`](../../../packages/nb-harness/src/models/catalog.ts)，测试在 [`tests/catalog.test.ts`](../../../packages/nb-harness/tests/catalog.test.ts)、[`kernel/model/omp.test.ts`](../../../packages/nb-harness/src/kernel/model/omp.test.ts)。
