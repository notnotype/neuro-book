# 实施计划：用 ChatGPT 登录的服务商

依据：[核实](verification.md)。授权：Orca 协调者 12-22 转达主人 12-20 的要求“先核实，再实现”，正式路线能走就接着做；合入要主人点头。分支 `notnotype/w72-chatgpt-oauth`，worktree `orca/workspaces/neuro-book/w72-chatgpt-oauth`。

## 做法

服务商仍是 `openai` 模板的一个实例（打包目录的 `openai` 行给模型元数据，地址 `https://api.openai.com/v1`，协议 OpenAI Responses），设置里多一个 `login: "chatgpt"`：凭据不是 API Key，而是登录得到的令牌行。添加对话框里多一个“ChatGPT（用订阅登录）”入口，建出的就是这样一家。

### nb-harness

- `models/credentials.ts`：凭据按行存。API Key 写入改成“插入新行、删掉这家旧的 API Key 行”，不碰登录行；新增登录行的读、写（OMP `upsert`，按账号身份更新同一行）、删。
- `models/chatgpt.ts`：订阅通道的线规则：请求体去掉 preview 不收的字段、强制 `store: false`、`stream: true`、`system` 消息并入 `instructions`；列表形状 `{models: [{slug, display_name, visibility}]}`（`listing.ts` 加变体 `chatgpt`，列表请求的认证头可以异步取）。
- `models/target.ts`：`ProviderTarget.login`；`KeyAccess.bearer` 每次请求异步取令牌（到期前刷新）；`KeyAccess.stored` 对登录型服务商给稳定的账号身份（凭据身份与“解析是否过期”按它算，令牌一小时一换不作废在用的解析与列表缓存）。
- `kernel/model/omp.ts`：`OmpTarget.rewritePayload` 接到 pi-ai 的 `onPayload`；取钥失败可以带自己的类别与码（`login-required` 归 `auth`，暂时刷新失败归 `network`）。

### nb-models

- `core/chatgpt-login.ts`：正式的开源应用登录：回环回调（`127.0.0.1`，先试 1455、占用时随机端口）、PKCE、`state`、`nonce`、动态注册与发回的 client、`jose` 验 ID 令牌（JWKS、issuer、audience、nonce、过期）、核对 scope、刷新（轮换、失效码）、注销。端点可注入，测试用假的授权服务。
- `core/core.ts`：登录型服务商的密钥状态 `{kind: "login", state: "signed-out" | "pending" | "signed-in" | "expired", account, error, limited}`；远程方法 `login`（交回授权地址，结果经快照推）、`cancelLogin`、`logout`（先注销再删行，注销没确认时照删并交回 `revoked: false`）；刷新按服务商串行；刷新遇失效码把行标成要重新登录；请求以额度用完（`quota`）失败时快照标 `limited`，下一次成功清掉。登录型服务商不收 `setKey`、`clearKey`，不能改地址、协议、地区、认证方式；复制不带登录；删服务商先注销。合同版本加一。
- 没给登录依赖的宿主（Cosmos）模板表里没有这一项。

### 应用与界面

- `nbook.models` 后端：主机 id（`urn:uuid:`）存状态根 `agent/chatgpt-host-id`，首次生成。
- 设置页服务商详情：登录型服务商的“密钥”一栏换成登录块：未登录时“用 ChatGPT 登录”，登录中（等浏览器里完成、可取消），已登录（账号、退出登录），已失效（重新登录），失败（一句原因、重试），额度用完（一句话、“管理用量”链接到 chatgpt.com/settings/usage）。沿用现有设置页的组件与样式，不另做外观。
- 只启用 ChatGPT：OMP 里别家的登录不接。

## 不变式与测试

- 令牌（访问、刷新、ID）不进诊断、日志、错误文字、快照与测试材料；测试里的令牌是假服务现生成的随机串，断言诊断与快照里搜不到它。
- 测（nb-models，真凭据库加假授权服务与假 API）：添加、登录全流程（回调带发回的 client）、请求带令牌且请求体去掉了不收的字段、到期前自动刷新并轮换、刷新并发只发一次、失效码转“要重新登录”且请求以 `login-required` 失败、暂时失败不删凭据、state 不符与用户拒绝、scope 不含订阅时失败、额度用完标记与清除、退出登录注销并删行、注销失败照删并说明、删服务商、API Key 写入不碰登录行。
- 界面：服务商详情的 dom 测试覆盖各状态的出现与按钮发出的调用。

## Spec

在 master 上改 `docs/specs/models/service.md`（目标与非目标去掉 OAuth、加输出）与 `docs/specs/models/settings-pages.md`（登录块）。

## 不做

真实登录（主人点同意）；免费档能否用、地区限制（要真实账号）；OpenAI 界面指南里的首次登录提示与“Using ChatGPT plan”标签（交画定稿的人）；Codex app-server。
