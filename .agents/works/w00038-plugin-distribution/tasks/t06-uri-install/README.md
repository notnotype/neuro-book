---
schema: nbook.task/v2
taskId: t06-uri-install
status: active
updated: 2026-12-09
---

# nbook:// 唤起安装：外部网站唤起插件安装与添加市场

## 目标与范围

第三方聚合站的 nbook:// 链接唤起 NeuroBook，打开插件页走同一个确认框安装插件或添加第三方市场

开发者 2026-12-09 定（Work README 第 22 条）：scheme `nbook://`；`install?source=<来源写法>` 与 `market/add?url=<地址>` 两种；都先打开插件页、弹确认框，确认才执行。

合同：待写。新增 URI 的行为落在 `runtime.plugin-sources`、`runtime.plugin-marketplace` 与 `runtime.desktop-shell`（协议注册、转交给运行中的壳）。

## 当前状态

2026-12-09 经 nbdev 新建，尚未开工。调研见 [`evidences/uri-scheme-research.md`](evidences/uri-scheme-research.md)，要点：
- Electrobun 只在 macOS 支持 `app.urlSchemes`（`open-url` 事件）；Windows、Linux 没有，上游 issue #465 未关。Windows 要自己写 `HKCU\Software\Classes\nbook`（用户级、不要管理员），`shell\open\command` 为 `"launcher.exe" "%1"`。
- 本仓库固定 Electrobun 2.0.6，launcher 把命令行参数转给主进程是 2.0.8 才有（issue #483）：要先单独升级。
- 应用已在运行时，经现有的桌面锁转交，加一种带 URL 的请求；旧版壳回 `unknown-request`，要定降级。
- 参数一律当不可信输入：浏览器的外部协议确认信息很少，不能当安装确认；URL 里的引号、空格可能多拆出参数（CVE-2018-1000006）。
- 参照：VS Code 的 `vscode://extension/<id>` 只打开详情页不装；itch.io 写明“No URL performs an action on its own”。
- 网页版（没有桌面壳）唤不起：`registerProtocolHandler` 只收 `web+` 前缀且绑定来源与端口。

- 2026-12-09 开工（开发者“继续做 t06，都按推荐走”）：
  - 计划见 [`plan.md`](plan.md)，经快速审查修订（[`evidences/plan-review.md`](evidences/plan-review.md)，1 阻塞、12 应改、4 建议，都已改进计划）；
  - 共用粗检 `isAppLinkCandidate` 已提交（`04332b6f8`，分支 `feat/w00038-t06-uri-install`）；
  - 第 2 片（链接解析与页面）、第 3 片（壳，另一个 worktree `.worktree/w00038-t06-shell`）与 Spec 条目由三个子代理并行做；
  - Electrobun 2.0.6 到 2.0.8 的差异在调研：仓库里有十几处依赖 2.0.6 的具体行为（更新器结果文件格式、导航载荷等）。

## 下一步

1. 收两片与 Spec，审查后合并两个分支。
2. 按差异调研的结论做第 1 片（Electrobun 升级），交开发者在 Windows 上验证（计划第 7 节的清单）。
3. 收口：Spec 晋升前核对，合入 master。
