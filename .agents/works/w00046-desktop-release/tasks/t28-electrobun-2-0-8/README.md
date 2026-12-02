---
schema: nbook.task/v2
taskId: t28-electrobun-2-0-8
status: planned
updated: 2026-12-02
---

# 升级 Electrobun 2.0.8（Hutch 0.31）：重接更新器适配层，下载显示进度

## 目标与范围

由 [t27](../t27-update-via-network-egress/README.md) 引出（开发者 2026-12-02 选定）。Electrobun 从 2.0.6 升到 2.0.8，Hutch 从 0.29.0 升到 0.31.0。

- 2.0.8 的更新器整个搬进原生库 `ElectrobunCore.dll`，JS 一层只剩 `UpdaterClient`。适配层 `desktop/src/bun/index.ts` 的 `UpdaterPort` 要重接，以下几处依赖都要逐条重核：换上结果文件 `scanApplyResults`、换上程序的进程名、`getStatusHistory` 的状态名。
- 2.0.8 有 `download-progress` 事件（`bytesDownloaded`、`totalBytes`），下载通知改成确定的百分比（[`runtime/desktop-update`](../../../../../docs/specs/runtime/desktop-update.md) 输出 4）。
- Hutch 0.31.0 认代理变量（#533）：README 里“构建前清掉 HTTPS_PROXY”的说明要重核。
- 升级 Electrobun 时的复测清单见桌面壳 README：窗口外框、最小尺寸、`app-region`。

合同：desktop-update 输出 4 与实现合同。

## 当前状态

2026-12-02 经 nbdev 新建，尚未开工。

## 下一步

读 2.0.8 的 `UpdaterClient.ts`、`UpdaterTypes.ts` 与变更记录，写计划。
