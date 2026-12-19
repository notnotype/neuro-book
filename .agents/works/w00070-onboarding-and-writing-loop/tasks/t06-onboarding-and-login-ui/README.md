---
schema: nbook.task/v2
taskId: t06-onboarding-and-login-ui
status: active
updated: 2026-12-18
---

# 5 步应用首次引导与 OIDC 登录真实前端实装

## 目标与范围

按 R3 定稿将跨端统一 5 步应用首次引导（固定 860×616 零跳动、外观/语言、真实 OIDC 登录与跳过、场景/IDE 对比图与 AI 3 档、新手友好 3 选卡连接 AI、桌面收尾）与书架右上角账号头像及桌面壳登录完成页实装进 NeuroBook，彻底解耦于模板建书台。

合同：新 Spec [`onboarding/first-run`](../../../../docs/specs/onboarding/first-run.md)（待晋升）；更新 [`runtime/account-login`](../../../../docs/specs/runtime/account-login.md)（回调改为静态完成页）、[`workbench/bookshelf`](../../../../docs/specs/workbench/bookshelf.md)（头像接账号）、[`runtime/desktop-shell`](../../../../docs/specs/runtime/desktop-shell.md) 输出 34、[`telemetry/client`](../../../../docs/specs/telemetry/client.md) 输出 2、3。

## 当前状态

2026-12-18 代码在分支 `feat/w00070-t06-onboarding-and-login-ui`（未合入、未推送）：新插件 `nbook.onboarding`、账号界面与书架头像、桌面向导迁入引导、工作台读写作偏好、e2e 与 Spec 已写。截图证据 23 张（亮、暗各五步、三卡、六块服务商、纯手搓收起态、书架头像浮层、回调完成页）在 `evidences/`；typecheck、governance:check、受影响测试与三份 e2e 已过。待做：合入后把 first-run Spec 晋升为 implemented。

## 下一步

1. 合入后核对三条证据标签并晋升 `onboarding/first-run`，去掉 account-login、bookshelf、desktop-shell 条目上的 planned 标记。
2. “3 分钟图文教程”目前是应用内一页说明；官网教程地址确定后替换。
3. Windows 上的快捷方式、开机自启与托盘需要在 Windows 机器上手测。
