---
schema: nbook.task/v2
taskId: t27-update-via-network-egress
status: planned
updated: 2026-12-02
---

# 桌面版更新走应用的网络设置（代理）并显示下载进度

## 目标与范围

开发者 2026-12-02 在 Windows 开发机上从 v0.19.0 自动更新到 v0.19.1 失败，要求“桌面版更新应该也要走代理的”，并问“为什么不走应用内用户已经配置的代理？”“能加一个进度条吗？”

- **原因**：那台机器只开了系统代理（127.0.0.1:7890），没设代理环境变量。Electrobun 2.0.6 的检查用 `fetch`，它不读系统代理；下载由自带的原生程序完成，它完全不认代理。所以两步都在直连 GitHub。
- **实测**：93 MB 的完整包直连 45 KB/s，走代理 8.6 MB/s。
- **范围**：
  - 更新的检查与下载按网络页的设置选路（nb-host 的网络出口）；
  - 下载时通知显示确定的百分比。

合同：[`runtime/desktop-update`](../../../../../docs/specs/runtime/desktop-update.md) 输出 1、4 改写；[`network/egress`](../../../../../docs/specs/network/egress.md) 补使用方；[`runtime/desktop-shell`](../../../../../docs/specs/runtime/desktop-shell.md) 补两条桥消息。计划见 [plan.md](plan.md)。

## 当前状态

2026-12-02 计划第 1 稿写完，等开发者确认，尚未改代码。

## 下一步

开发者确认计划后，开 worktree，按切片 1 到 4 实施。
