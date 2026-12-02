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
- **范围**：更新的检查与下载按网络页的设置选路（nb-host 的网络出口）。
- 进度条移到 [t28](../t28-electrobun-2-0-8/README.md)：Electrobun 2.0.8 自带下载进度事件。

合同：[`runtime/desktop-update`](../../../../../docs/specs/runtime/desktop-update.md) 输出 1、4 改写；[`network/egress`](../../../../../docs/specs/network/egress.md) 补使用方；[`runtime/desktop-shell`](../../../../../docs/specs/runtime/desktop-shell.md) 补两条桥消息。计划见 [plan.md](plan.md)。

## 当前状态

2026-12-02，[计划第 1 稿](plan.md)作废，没有改代码。第 1 稿的做法是在回环地址上起中转，把 Electrobun 2.0.6 缓存的更新源地址换成中转地址。

开发者指出“上游好像在 2.0.8 修复了不吃代理的问题”，核对结果如下：

- 2.0.8 修的是 [#533](https://github.com/blackboardsh/electrobun/issues/533)：Hutch 命令行构建时的下载认代理变量。Hutch 0.31.0 的 `hutch-engine.exe` 里有了 `HTTPS_PROXY`。
- 运行时更新器的检查与下载都搬进了 `ElectrobunCore.dll`。这个库和其它 exe 里都没有代理变量，也没有系统代理接口；`api/sdks/main` 里也没有代理选项。
- 2.0.8 的原生库自己读 `version.json`，所以第 1 稿的“换地址”在 2.0.8 上失效。

开发者 2026-12-02 选定：

- 找上游修，给 Electrobun 提 issue，开发者已授权用开发者自己的账号发；
- 另开 t28 升级 2.0.8，拿到进度条；
- 上游支持后，壳把网络页的设置转成代理交给更新器。在那之前，更新仍然直连，下载失败时靠浏览器手动下载安装包。

2026-12-02 已发出 [blackboardsh/electrobun#636](https://github.com/blackboardsh/electrobun/issues/636)，正文同 [upstream-issue-draft.md](upstream-issue-draft.md)。

## 下一步

1. 等上游答复 #636，按它给的接口（环境变量或运行时选项）改写计划。实现排在 t28 之后。
