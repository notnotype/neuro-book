---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: runtime.account-login
owners:
  - nbook.account
---

# 主应用的官方站账号登录

## 目标与非目标

NeuroBook 主应用可以用官方站账号登录：可选、可跳过，不登录也能使用全部本地功能。登录走官方站的 OpenID Connect 服务（[`site.oauth-provider`](../site/oauth-provider.md)）的授权码流程加 PKCE，主应用是登记在官方站的公开客户端；回调是本机回环地址。内置插件 `nbook.account` 的服务端入口持有登录状态与令牌，给界面一份账号状态，并预留免费额度位。

不承诺：

- 登录界面行为不在本能力后端合同内：入口引导的登录一步与书架页头像位见 [`onboarding.first-run`](../onboarding/first-run.md) 输出 5、12，工作台场景模式最底细栏左端与 IDE 模式活动栏底部的头像位见 [`ui.workbench-shell`](../ui/workbench-shell.md) 输出 40、46（均由 `nbook.account` 浏览器入口经 `projects.account`、`workbench.account`、`onboarding.account-step` 三个组件槽贡献同一套 `AccountAvatar` / `AccountPanel` 与窗口服务状态）；本能力给出后端、远程合同与回调页。
- 不用刷新令牌、不做静默续期：官方站不发刷新令牌，访问令牌 1 小时后过期，过期后要用户重新授权（官方站在浏览器里仍有会话时重新授权不需要再输密码）。
- 不用一方会话检验端点（`session-check`、`user-status`）：它们只给机密客户端，本地应用是公开客户端。
- 不管额度：免费额度位恒为空，额度服务另定。
- 不支持局域网或反向代理后面的使用：回调地址只能是本机回环 `http`；这种来源下登录得到 `invalid-origin`。

## 术语与参与者

- **签发者**：官方站账号服务的 origin，用户层设置 `nbook.account/issuer`，缺省 `https://account.neurobook.net`；只许 `https`，或回环地址的 `http`（本机的测试站）。
- **客户端 id**：登记在官方站的公开客户端，用户层设置 `nbook.account/clientId`，缺省是正式站上登记的 `qAbNwwsdhosZMIXZBinXMGDYjjZLfeAE`（公开客户端，没有密钥，走 PKCE）；用户层可覆盖，切到测试站时换成测试站登记的；显式写成空串表示关掉登录。
- **登录状态**：user 分区的记录 `account.state`：`{skipped, session}`。`session` 是资料（`sub`、用户名、显示名）、访问令牌、过期时刻、登录时刻与它属于的签发者和客户端。令牌只在服务端进程里读写。
- **进行中的登录**：一次发起到回调之间的状态（`state`、`nonce`、PKCE 校验值、回调地址、发现文档），只在内存里，一次一个，10 分钟过期。

## 输入与前置条件

- 发起登录的页面来源（`origin`）必须是回环 `http` 地址（`127.0.0.1`、`localhost`、`[::1]`）且带端口：回调要回到页面所在的服务端。
- 官方站对公开客户端的回调只比回环地址的主机与路径、不比端口，且 `localhost` 与 `127.0.0.1` 不算相同（[`site.oauth-provider`](../site/oauth-provider.md) 的“回调地址”）；所以回调地址一律写成 `http://127.0.0.1:<页面的端口>/api/nbook.account/callback`，官方站上登记的回调是 `http://127.0.0.1/api/nbook.account/callback`。
- 官方站的端点从 `<签发者>/.well-known/openid-configuration` 取，每次发起登录与退出时各取一次，不缓存。

## 输出与可观察行为

1. **发起。** `login({origin})` 先核对配置与来源，再取发现文档，最后返回授权地址，同时记下进行中的登录（顶掉上一个）：
   - 客户端 id 被设成空串 `not-configured`；签发者不合格 `invalid-issuer`；来源不合格 `invalid-origin`；发现文档取不到或不合格 `discovery-failed`（带原因）。失败都不发起、不改状态。
   - 发现文档合格的条件：`issuer` 等于配置的签发者；授权、令牌、用户信息、撤销、公钥五个端点都是与签发者同源的地址（文档被篡改时不把授权码交给别的主机）；声明支持 `S256`。
   - 授权地址的参数：`response_type=code`、`client_id`、`redirect_uri`、`scope=openid profile`、`state`、`nonce`、`code_challenge`（`S256`）、`code_challenge_method=S256`；`state`、`nonce` 与校验值都是 32 字节随机数的 base64url，互不相同。
2. **回调。** `GET /api/nbook.account/callback` 把查询串交给登录客户端，不论成败都返回 200 的一页轻量静态页面（纸墨风格，不回显任何参数、不跳回应用）：成功时写“登录已完成”“可关闭此页面返回 NeuroBook”，没成功时写“登录没有完成”“关闭此页面，回到 NeuroBook 再点一次登录即可”；文字随请求的 `Accept-Language` 选中文或英文，认不出时用英文。页面脚本尝试自动关闭自己，浏览器不允许时页面留着，另有“关闭此页面”按钮；结果由发起登录的界面读状态得到。回调对查询串的处理：
   - `state` 与进行中的登录对不上（伪造、重放、已取消、已过期）时只记 `lastError: state-mismatch`，**不**打断进行中的登录；对上的这一次先把进行中的登录作废，同一个回调再来一遍就对不上了。
   - 对上之后依次：带 `error` 时（`access_denied` 记 `access-denied`，其余 `authorization-failed`）；带 `iss` 而与签发者不符 `issuer-mismatch`；没有授权码 `authorization-failed`。
3. **换令牌与验证。** 用授权码、回调地址、`client_id` 与 PKCE 校验值向令牌端点 POST（表单）：
   - 令牌端点不是 2xx 为 `token-rejected`；响应缺 `access_token`、`id_token`、`expires_in` 或 `token_type` 不是 `Bearer` 为 `token-invalid`。
   - id_token 按公钥端点的钥验证：RS256 签名、`iss` 等于签发者、`aud` 等于客户端 id、未过期，`nonce` 等于进行中的登录的（`nonce-mismatch`），有 `sub`；验证失败 `id-token-invalid`。用本机时钟判过期。
   - 再以访问令牌取用户信息，`sub` 必须与 id_token 的一致（`subject-mismatch`）；用户名（`preferred_username`）与显示名（`name`）取自用户信息，缺则为 null；用户信息端点不是 2xx 为 `userinfo-rejected`。
   - 全部通过后存盘 `{skipped: false, session}`，过期时刻是现在加 `expires_in` 秒。任何一步失败都不存会话，网络错误记 `network`；失败都写诊断 `account.login-failed`。所有对官方站的请求单次至多 15 秒，不跟随重定向。
4. **状态。** `status()` 返回 `{phase, configured, skipped, account, expiresAt, lastError, quota}`：
   - `phase`：有未过期的进行中的登录为 `pending`；否则没有会话 `signed-out`，访问令牌未过期 `signed-in`，过期 `expired`（保留资料，让界面写“请重新登录”）。
   - 会话属于别的签发者或客户端（设置改了）时当作没有会话：`signed-out`、`account` 为 null；记录不删，改回设置后恢复。
   - `configured` 为客户端 id 非空且签发者合格；`quota` 恒为 null（免费额度位，额度服务上线前界面按“没有额度信息”处理）；`lastError` 在发起新登录、登录成功、退出时清掉。
   - 令牌不在状态里：界面拿不到访问令牌。
5. **退出。** `logout()` 先清本地会话（保留 `skipped`、清掉进行中的登录与 `lastError`），再向撤销端点 POST `token` 与 `client_id`；返回 `{revoked}`，撤销成功为真。撤销失败（网络、非 2xx、发现文档取不到）只写诊断 `account.revoke-failed`，仍然是已退出，令牌至多 1 小时后自行过期。没有会话时不向官方站发任何请求。
6. **取消与跳过。** `cancel()` 放弃进行中的登录；`skip({skipped})` 记下“先不登录”（入口引导里的跳过）。登录成功把 `skipped` 清为假，退出不改它。跳过不影响任何本地功能。
7. **持久化。** 登录状态存在 user 分区的记录，重启服务端后仍是登录状态；进行中的登录不落盘，重启后作废。记录坏了（`corrupt`、`unsupported-version`）时按未登录处理并写诊断 `account.record-damaged`，下一次保存以条件 `reset` 覆盖。

## 状态与转换

`signed-out` → 发起 → `pending` → 回调成功 → `signed-in` → 到期 → `expired`；`pending` 回调失败、取消或 10 分钟到期 → `signed-out`；`signed-in`、`expired` → 退出 → `signed-out`；`expired` → 发起 → `pending`（成功后覆盖旧会话）。

## 副作用与数据

- 唯一的持久数据是 user 分区的记录 `account.state`（状态根下的 SQLite），不写作品目录，不发往浏览器。访问令牌以明文存在这条记录里（与状态根里别的本机凭据同一信任边界）；密钥的加密存放另议（[`settings.configuration`](../settings/configuration.md) 输出 20）。
- 对官方站的网络请求：发现文档、令牌、用户信息、公钥、撤销。不带遥测，不带作品内容。
- 诊断：`account.discovery-failed`、`account.login-failed`、`account.revoke-failed`、`account.record-damaged`；不记令牌、授权码与 state。

## 失败与恢复

- 用户在官方站拒绝、授权页被关掉、10 分钟没回来：界面读到 `signed-out`（可带 `access-denied`），再点登录即可。
- 官方站不可达：发起时 `discovery-failed`；换令牌时 `network`；本地功能不受影响。
- 令牌过期：`expired`，重新发起；退出时的撤销对已过期的令牌同样发出，失败只记诊断。
- 客户端 id 被设成空串：`not-configured`，界面不给登录入口（`configured` 为假）。

## 边界与兼容

- **owner**：`nbook.account`；官方站一侧的协议与客户端登记归 [`site.oauth-provider`](../site/oauth-provider.md)，登记公开客户端（回调 `http://127.0.0.1/api/nbook.account/callback`、免确认关）由管理员做。
- **客户端登记**：缺省的客户端 id 已在官方站登记（回调 `http://127.0.0.1/api/nbook.account/callback`，免确认关）；官方站换了登记要同步改缺省值。
- 状态只在服务端进程里；多个窗口读同一份。浏览器入口把窗口服务绑定到 `AccountAvatar` / `AccountPanel`，分别贡献至书架页（`projects.account`）、工作台（`workbench.account`，场景模式最底细栏左端与 IDE 模式活动栏底部共用；IDE 模式隐藏活动栏时移至标题栏最右，同一屏只画一个）与首次引导（`onboarding.account-step`）；工作台不直接引用账户插件组件，账户插件未启用或组件加载失败时工作台照常、只是没有头像。界面细节见 [`onboarding.first-run`](../onboarding/first-run.md) 输出 5、12 与 [`ui.workbench-shell`](../ui/workbench-shell.md) 输出 28、40、46。
- 官方站新增刷新令牌或登出端点时，本能力改成静默续期与 RP 发起的登出；此前的“过期后重新授权”是官方站能力的直接结果。

## 验收与 Smoke

1. 授权地址带 `S256` 的 PKCE、`state`、`nonce`、固定写 `127.0.0.1` 的回调地址；客户端 id 设成空串、签发者不合格、来源不是回环 `http` 地址、发现文档的 issuer 不符或端点跨源各得到对应的失败码，且没有发起登录。
2. 完整流程：授权码换令牌、验 id_token、取用户信息后 `signed-in`，资料与过期时刻正确，`quota` 为空，令牌在记录里、不在状态里。
3. 令牌过期后 `expired` 且保留资料；换了签发者设置 `signed-out`；重启（新对象、同一份记录）仍是 `signed-in`，进行中的登录不落盘。
4. 回调：伪造的 `state` 不打断进行中的登录，重放被拒，超过 10 分钟被拒；官方站拒绝、`iss` 不符、没有授权码各有失败码；id_token 的 `nonce`、`aud`、`iss` 不对与用户信息的 `sub` 不一致都不存会话；令牌端点拒绝得 `token-rejected` 并写诊断；授权码只能换一次。
5. 退出：本地立即清掉并向官方站撤销（带客户端 id）；撤销失败仍是已退出并写诊断；没登录时不发请求。
6. 跳过记下来，登录成功后清掉，退出不改它。
7. 没设客户端 id 时用缺省的正式 id，授权地址带它；回调路由不论成败都返回 200 的静态完成页（中英文随 `Accept-Language`），不回显参数、不跳转；服务端入口随启动激活，远程服务 `nbook.account/account` 的 `status`、`login`、`cancel`、`logout`、`skip` 经真实的 Storage 与配置工作。

Smoke：场景 1–6 由 `account.test.ts` 对一个真实监听本机端口的假官方站（RS256 真实签名）运行；场景 7 与记录损坏由 `plugin.test.ts` 在真实服务端插件装配（真实 Storage、配置与 `http.routes` 分发器）上运行。官方站真实联调待客户端登记后手测。

## 实现合同

- **公开入口**：`nbook/plugins/account/shared/contracts`（设置 `issuerSetting`、`clientIdSetting`，记录 `ACCOUNT_RECORD`，远程合同 `accountRemoteContract` 版本 1 与 `AccountStatus`）、`nbook/plugins/account/shared/oidc`（纯函数）。
- **依赖方向**：`nbook.account` 的服务端入口依赖诊断、配置、Storage 与时钟；不依赖项目与别的业务插件。id_token 验证用 `jose`（`createRemoteJWKSet` 与 `jwtVerify`，请求经注入的 `fetch`）。
- **关键不变量**：
  - 令牌与授权码只在 `backend/client.ts` 里流动，状态与诊断里没有它们（场景 2、4、5）。
  - `state` 对不上的回调不改进行中的登录（场景 4）。
  - 端点必须与签发者同源，id_token 必须验 `iss`、`aud`、`nonce`、签名（场景 1、4）。

## 证据

- 批准依据：开发者 2026-12-17 在 w00070 t01 评审板确认采纳“可选登录、可跳过”的入口引导方向；协议依据 [`site.oauth-provider`](../site/oauth-provider.md)。
- 实现入口：[`client.ts`](../../../packages/neuro-book/src/plugins/account/backend/client.ts)、[`plugin.ts`](../../../packages/neuro-book/src/plugins/account/backend/plugin.ts)、[`oidc.ts`](../../../packages/neuro-book/src/plugins/account/shared/oidc.ts)。
- 合同测试：[`account.test.ts`](../../../packages/neuro-book/src/plugins/account/account.test.ts)、[`plugin.test.ts`](../../../packages/neuro-book/src/plugins/account/plugin.test.ts)。
- Smoke：[`onboarding.e2e.ts`](../../../packages/neuro-book/e2e/onboarding.e2e.ts)（真实浏览器在假官方站上走完授权，回调是完成页）、[`account-shelf.e2e.ts`](../../../packages/neuro-book/e2e/account-shelf.e2e.ts)（书架头像登录、退出与取消）；官方站真实联调待客户端登记
