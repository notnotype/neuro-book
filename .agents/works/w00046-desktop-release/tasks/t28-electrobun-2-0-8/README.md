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

2026-12-02 开工后读 2.0.8 源码（v2.0.8 标签），发现 t28 的前提不成立，停下等开发者决定，没有改代码：

- **没有下载进度**：`download-progress` 状态名与 `bytesDownloaded`、`totalBytes` 字段只是保留在类型里，为了源码兼容。原生核心（`package/src/core/updater*.zig`）与下载程序在下载更新时都不发它，只有 Zig SDK 的测试夹具里出现过。
- **适配层要改的不多**：换上结果文件（`extractor/main.zig` 的 `ApplyUpdateResult`）字段不变，换上程序名仍是 `%TEMP%\electrobun-update-<事务号>.exe`，`launching-new-version` 仍会发出。换上改成先经 `before-quit` 批准，壳在取锁之前本来就放行。
- **发布资产要改**：Hutch 0.31 不再生成 `*-update-v2.json`，改为 `*-update.json` 加 `*-checksum.json`（2.0.7 变更记录）。`github-release.ts` 的资产清单、发布门禁 `verify-update-feed.ts`、`build-variant.ts`、`smoke-update.ts` 都要跟着改；已装的 2.0.6 客户端取 v2 清单会得到 404，退回 `update.json`。
- **2.0.8 别的收益**：`hiddenInset` 最大化限在工作区（#558，`win32.ts` 的补丁可能可以删）；更新准备在 64 KiB 以上的连续文本上空转 100% CPU 的问题已修（#605）；WebView2 激活后恢复键盘焦点（#629）；Hutch 认代理变量（#533）。

## 下一步

搁置（开发者 2026-12-02 定）：等上游 [#636](https://github.com/blackboardsh/electrobun/issues/636) 支持运行时代理与下载进度后再升级，届时删掉 t27 的中转、改用官方接口。
