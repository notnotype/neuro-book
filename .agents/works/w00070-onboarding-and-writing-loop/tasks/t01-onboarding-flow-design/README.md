---
schema: nbook.task/v2
taskId: t01-onboarding-flow-design
status: active
updated: 2026-12-17
---

# 入口引导调研与流程设计

## 目标与范围

待补充。

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-18 登录底座（后端）已实现并提交在分支 `feat/w00070-t04-project-templates`：内置插件 `nbook.account`，Spec 为 `runtime.account-login`，对接官方站公开客户端的授权码加 PKCE 与回环回调，状态与令牌只在服务端；界面（入口引导、账号页）未做。

待开发者填的信息（占位，登录在填好前不可用）：生产客户端 id（官方站管理员登记公开客户端，回调 `http://127.0.0.1/api/nbook.account/callback`，免确认关）；签发者缺省 `https://account.neurobook.net`。

## 下一步

待补充。
