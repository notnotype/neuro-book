# 核实：OpenAI 给开源应用的“用 ChatGPT 登录”今天能不能用

2026-12-22 核实。来源是 developers.openai.com/siwc 下的官方文档（概览、sign-in、token-reference、models-and-inference、profiles-and-sessions、errors-and-recovery、preview-limitations、codex-app-server、ui-ux-guidelines、request-client-id）与对 auth.openai.com 的不登录探测。没有真正登录：令牌交换、额度与模型列表都要主人登录后才验得到。

## 结论

正式的那条路今天能走，推荐走它；但它和 OMP 的 Codex 登录不是“换个 client 与地址”就行，登录与发请求两头都要我们自己接。

## 注册方式与审核

- 开源与本地应用走**动态注册**：第一次登录时 `client_id=dynamic_agent_client`，OpenAI 在回调地址的查询串里发回这次注册专属的 `client_id`（`oaiapp_…`，绑定登录的账号与选的工作区），之后的令牌交换、刷新、注销都用它。不要 client secret，不要合作方 API Key，文档里没有为这条路写等候名单或审核。
- 要等候名单、审核与 OpenAI Platform 组织的是**预先注册的客户端**（付费或远程托管的网站应用，“Submit for review”后才能对外发布），不是我们这条路。
- 探测（不登录）：带 `dynamic_agent_client` 打开授权地址得 302 到登录页；同样的参数换成乱写的 client 得 400。说明动态注册的入口今天开着。
- 每台主机要一个稳定、不可识别个人的 `ext_agent_host_id`（推荐 `urn:uuid:` 或 JWK 指纹），首次登录前生成并保存。

## 端点与参数

- 授权 `https://auth.openai.com/api/accounts/authorize`；令牌 `https://auth.openai.com/api/accounts/oauth/token`（表单编码）；注销 `https://auth.openai.com/api/accounts/oauth/revoke`；JWKS `https://auth.openai.com/.well-known/jwks.json`（openid-configuration 里都有）。
- 回调必须是 `http://127.0.0.1:<端口>/auth/callback`，不能写 `localhost`；端口可以每次不同，协议、主机、路径要一样；授权与交换用同一个地址。
- scope：`openid profile email offline_access resource.invoke chatgpt.tokens.use.direct`，另带 `resource=https://api.openai.com/v1`、PKCE S256、`state`、`nonce`；首次注册带 `agent_name_hint`（应用名），之后的登录不带、改用保存的 `client_id`，可带 `id_token_hint`。
- 交换后要验 ID 令牌（JWKS 签名、issuer、audience 是发回的 client、过期、nonce），并核对授予的 scope 里有 `chatgpt.tokens.use.direct`，没有就不算拿到订阅额度。

## 能用哪些模型、怎么发请求

- 请求发到**公开的** `POST https://api.openai.com/v1/responses`，`Authorization: Bearer <访问令牌>`；文档明说不要用 ChatGPT 的 `backend-api`。每个请求必须 `store: false`、`stream: true`，见到 `response.completed` 才算成功。
- 模型没有固定清单：`GET https://api.openai.com/v1/models` 用同一个令牌取，形状是 `{models: [{slug, display_name, visibility}]}`，取 `visibility == "list"` 的 `slug`，换账号要重取。
- preview 限制：请求里不能带 `background`、`conversation`、`max_output_tokens`、`max_tool_calls`、`metadata`、`moderation`、`multi_agent`、`prompt`、`prompt_cache_retention`、`safety_identifier`、`temperature`、`top_logprobs`、`top_p`、`truncation`、`user`，HTTP 上也不能带 `previous_response_id`；不收 `role: "system"` 的消息（用 `instructions`）；不支持图片生成、文件检索、代码解释器、原生电脑操作、托管 MCP、`tool_search`；函数工具、文字、图片与文件输入可用，音视频不行。
- 额度：用的是登录账号的 ChatGPT 套餐。用完时 429、`error.code` 为 `subscription_sharing_usage_limit_exceeded`，也可能在流中途以 `response.failed` 到；不能据此推断整份套餐空了或何时恢复，引导用户去 `https://chatgpt.com/settings/usage`。Plus 的五小时额度与其它所有用 ChatGPT 套餐的应用共用，Pro 没有五小时额度。
- 不合格的账号或地区：403 `subscription_sharing_user_not_eligible`，或请求前的“不在服务地区”403。文档的示意图把“用你的 ChatGPT 套餐”只列在付费档下，**免费档能不能用文档没写清**，要主人登录后实测。

## 令牌与刷新

- 访问令牌一小时（`expires_in: 3600`）；刷新令牌 30 天，每次刷新换一枚新的、重新计 30 天（轮换），所以刷新要按会话串行、存最新那枚。
- 刷新：表单 `grant_type=refresh_token`、发回的 `client_id`、`refresh_token`、`resource`，不带 `scope`。
- 失效的码：`invalid_grant`、`invalid_refresh_token`、`token_expired`、`refresh_token_expired`、`refresh_token_invalidated`、`refresh_token_reused`，这时清掉令牌、用保存的 `client_id` 重新登录；网络错与 5xx 是暂时的，不能清。用户在 ChatGPT 设置里断开应用时 OpenAI 不通知，等下次刷新或请求失败才知道。
- 退出：向注销端点表单 POST `token=<刷新令牌>`、`token_type_hint=refresh_token`、`client_id`，已失效的也回 200；没确认注销就清了本地令牌时要告诉用户。

## 界面要求（ui-ux-guidelines）

- 按钮文字 “Continue with ChatGPT”；首次登录后一个“You're using your ChatGPT plan”的提示；输入框或模型选择附近标“Using ChatGPT plan”并给“Manage usage”链接；额度用完时“Manage usage”是主操作；要和应用自己的收费分开。这几条交给画定稿的人对齐，本 Task 只按现有设置页的样子接功能。

## 能不能套进 OMP

OMP 18.14.0 的 `openai-codex` 登录用 Codex 自己的 client（`app_EMoam…`），与正式的路不同的地方不止 client 与地址：

| | OMP 的 Codex 登录 | 正式的开源应用登录 |
|---|---|---|
| 授权、令牌地址 | `/oauth/authorize`、`/oauth/token` | `/api/accounts/authorize`、`/api/accounts/oauth/token` |
| client | 固定的 Codex client | 首次 `dynamic_agent_client`，回调里发回专属 client，之后都用它 |
| 回调 | 只收 `code`、`state`（`OAuthCallbackFlow` 不交出别的参数） | 还要收发回的 `client_id`，并按规则核对 |
| 其它参数 | Codex 专用的 `originator`、`codex_cli_simplified_flow` | `resource`、`ext_agent_host_id`、`agent_name_hint`、`nonce`，要验 ID 令牌与 scope |
| 发请求 | `chatgpt.com/backend-api/codex`（Codex 协议、带账号头） | 公开的 `api.openai.com/v1/responses`，要去掉 preview 不收的字段 |
| 模型列表 | Codex 自带目录 | `/v1/models` 的 `models[].slug` |

能复用的：OMP 的凭据库（OAuth 行按身份 upsert、按 id 删）、OpenAI Responses 适配器（经它的 `onPayload` 去掉不收的字段）、打包目录里 `openai` 的模型元数据。登录、刷新、注销与回调要自己写（约几百行，用已在依赖里的 `jose` 验 ID 令牌）。

Codex client 那条路（借 Codex 的编号、走 `backend-api`）的风险：不是给第三方的接口，随时可能改或封，用户账号可能因此受影响；按要求不改用。
