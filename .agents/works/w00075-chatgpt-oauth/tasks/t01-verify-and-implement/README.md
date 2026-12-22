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

核实完成：正式路线（动态注册，无需审核与 client secret）今天可用，推荐走它；与 OMP 的 Codex 登录差别见[核实页](verification.md)。按[计划](plan.md)实现完，分支提交见下；独立审查待做。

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

实现、测试、独立审查，写主人照着点的步骤。
