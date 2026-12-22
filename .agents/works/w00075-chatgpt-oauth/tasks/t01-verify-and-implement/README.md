---
schema: nbook.task/v2
taskId: t01-verify-and-implement
status: active
updated: 2026-12-22
---

# 核实正式登录路线并实现 ChatGPT 登录

## 目标与范围

服务商页加“用 ChatGPT 登录”，登录后 Bot、一起开书等经 `nbook.models` 取模型的地方都能用用户的 ChatGPT 订阅额度。先核实 OpenAI 给开源应用的正式登录（[核实结论](verification.md)），能走通就按[计划](plan.md)实现。非目标：OMP 里别家的登录（Claude、Antigravity、Gemini）一律不启用；不改用 Codex 的 client；不重做设置页外观（定稿另有人画）。

合同：`docs/specs/models/service.md`、`docs/specs/models/settings-pages.md`（本 Task 修改）。

## 授权与限制

Orca 协调者 2026-12-22 转达主人 12-20 的要求。代码在分支 `notnotype/w72-chatgpt-oauth`（worktree `orca/workspaces/neuro-book/w72-chatgpt-oauth`），合入要主人点头；不推送；真实登录由主人点同意，Agent 不登；令牌不进日志、诊断与测试材料；实现后派独立审查。

## 当前状态

核实完成：正式路线（动态注册，无需审核与 client secret）今天可用，推荐走它；与 OMP 的 Codex 登录差别见[核实页](verification.md)。按[计划](plan.md)实现完并经独立审查，审查意见全部处理（见下），分支 `notnotype/w72-chatgpt-oauth` 待主人点头合入。真实账号的登录没验（下面的步骤）。

### 审查与处理

后端审查（Opus，[报告](evidences/impl-review-backend.txt)）8 条、前端审查（Sonnet，[报告](evidences/impl-review-frontend.txt)）11 条，核实后都成立，全部改了：

- 后端：刷新时 ID 令牌验不过照收新令牌、沿用上次账户（服务端已轮换，丢了就得重新登录）；pi-ai 对推理模型发的 `developer` 角色一并并进 `instructions`（preview 收不收 `developer` 没有文档，走已知可行的路）；删服务商的注销移出写队列；退出或删掉期间刷新换来的令牌注销掉（重新登录了的不注销，免得服务商按账户连新登录一起收回）；宿主没开登录时不认库里的登录行；换令牌期间登录超时或被取消时回调页说没登上、注销换到的令牌；补 9 条用例（含超时、401 后刷新、另一个 client、凭据按行）与 nb-harness 的请求体单测；五处修正各做了变异，都被用例拦住。
- 前端：新手引导不把登录型服务商当 OpenAI；模型区、角色页、对话提示卡对登录型服务商说登录（提示卡按钮“去登录”，定位时聚焦登录按钮）；登录与取消合成一个按钮，登录成功、退出后焦点交给换上来的按钮；在途的登录、退出不重发，退出在途写“正在退出…”；添加窗口里 ChatGPT 一行算已添加；高级标题只写“代理”；注销说明在再登录或服务商没了时去掉；颜色变量改正；三个组件的同名 `.md` 补上；Lab 假远端按真实语义改并补用例（焦点交接与“已添加”做了变异，都被拦住）。新手引导那两处判断没加用例：能走到的路径要把假密钥发到真实的 OpenAI 列表接口，不能在测试里跑；改动是两处查找条件。

Spec 随之补了：`models/service.md` 输出 33 与验收 10、`models/settings-pages.md` 输出 13、18、23 与验收 7、`agent/conversation.md` 输出 42。

### 提交与验证

分支提交：`9fc276a1c`（服务端：登录、令牌、请求规则）、`c7415bf1f`（服务商页的登录块与 Lab 场景）、`327bdc6cf`（注释）、`a03662d0d`（后端审查意见）、`9e5515531`（前端审查意见）。

验证（2026-12-22，审查修改之后）：nb-models `bun test` 112 过；nb-harness 的 `src/models`、`tests/models.test.ts`、`tests/listing.test.ts` 46 过；neuro-book `src/plugins/models/web` 的 vitest 73 过，`onboarding/connect-ai.test.ts` 与 `agent/web/model-notice.test.ts` 10 过；nb-models、nb-harness、neuro-book 的 typecheck 通过；`governance:check` 通过。审查前跑过的全量（nb-harness 全部、neuro-book `test:bun`）没有在审查修改后重跑，改动没碰到它们以外的代码路径。没跑 e2e，没起开发服务。

### 合入要注意

远程合同 `nbook.models/settings` 本分支定为版本 8：还没合入的分支 `notnotype/w66-nomodel-impl` 已用版本 7（`templateModels`）。两边谁先合，后合的一方变基时核对版本号与 `settings-spec.test.ts` 的方法表。

## 主人要点的步骤（真实登录，Agent 没登）

前提：服务端进程能连上 `auth.openai.com` 与 `api.openai.com`；账号是 ChatGPT 付费档（免费档能不能用文档没写清，不合格时请求以 403 `subscription_sharing_user_not_eligible` 失败）。

1. 在这条分支上起开发服务（`nbdev dev start`），打开 设置 → 服务商与模型 → 添加服务商，选“ChatGPT”（写着“用 ChatGPT 账号登录，用订阅额度”）。
2. 详情里“ChatGPT 账号”一栏点“用 ChatGPT 登录”。系统浏览器打开 auth.openai.com：登录 ChatGPT 账号，在授权页确认应用名是 NeuroBook、同意。浏览器没打开时点栏里的“点这里打开登录页”。
3. 浏览器页显示“已登录 ChatGPT”后回到 NeuroBook：栏里写“已登录：<你的邮箱>”。没成功时栏里红字写原因，照着重试。
4. 模型区点“重新拉取”，列表换成这个账号能用的模型；启用一个常用的，点它的“检测”，应当通过。
5. 模型角色页把“主力”（或 Bot 用的角色）绑到这家的模型；在 Bot 或一起开书里发一句话，回复正常。
6. 退出登录：点栏头的“退出登录”，栏回到“还没有登录”。可以在 ChatGPT 的设置里看已连接的应用确认已断开。
7. 把结果（成功或某一步的原文）告诉 Agent；失败时 设置 → 诊断里的 `models.login.*` 事件只有原因、没有令牌，可以直接贴。

## 下一步

主人按上面的步骤真实登录一次并回报；点头后合入（先看合同版本与 w66 的先后）。合入前在开发服务上把登录块的主路径点一遍（本轮只有 dom 测试与 Lab 假远端，没起开发服务看动效）。
