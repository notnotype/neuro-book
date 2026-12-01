---
schema: nbook.task/v2
taskId: t14-post-launch-ux
status: active
updated: 2026-12-01
---

# 上线后的界面与交互修正

## 目标与范围

新站 2026-12-01 上线（[t13](../t13-deploy-and-cutover/README.md)）后，开发者在真实页面上用出来的界面与交互问题，逐条收集、定方案、修好再发一版。

合同：按条目定；改到路由、落点或权限时先改 [`site.accounts`](../../../../../docs/specs/site/accounts.md)、[`site.admin`](../../../../../docs/specs/site/admin.md) 等 Spec。

## 开发者反馈

1. （2026-12-01）“/admin 为什么和 /account 是两个路由页面？切换起来有点怪，admin 不就是后台了吗？路由方面可以让 gemini 审查一下。”现状：账号页是顶栏加页内目录、头像菜单在右上角；后台是左侧栏、头像菜单在左下角；两边只靠各自菜单里的一项互相跳。

## 当前状态

第 1 条：截了四张图（1440 宽，假接口的管理员会话），请 Gemini（omp `@designer`）审路由与信息架构，说明与回答在本地 `.local/agent/works/w00037-official-site/tasks/t14-post-launch-ux/reports/`。

## 下一步

读 Gemini 的意见，主会话取舍后交开发者定方案。
