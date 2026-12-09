---
schema: nbook.task/v2
taskId: t06-uri-install
status: done
updated: 2026-12-09
---

# nbook:// 唤起安装：外部网站唤起插件安装与添加市场

## 目标与范围

第三方聚合站的 nbook:// 链接唤起 NeuroBook，打开插件页走同一个确认框安装插件或添加第三方市场

开发者 2026-12-09 定（Work README 第 22 条）：scheme `nbook://`；`install?source=<来源写法>` 与 `market/add?url=<地址>` 两种；都先打开插件页、弹确认框，确认才执行。

合同：`runtime.plugin-sources` 输出 22 到 24 与场景 12、`runtime.plugin-marketplace` 输出 17 与场景 10、`runtime.desktop-shell` 输出 37 到 40 与场景 23、24、`runtime.browser-host` 输出 11 的 `onLink` 与场景 19（2026-12-09 均已晋升）。

## 当前状态

2026-12-09 完成：合入 master（251ca1f5d），Spec 晋升（2a42528e1；晋升前逐条核对见本地报告 `.local/agent/works/w00038-plugin-distribution/tasks/t06-uri-install/reports/promotion-check.md`，对不上的都按实现改了 Spec，3caf11adb）。合入前验证（并入最新 master 后）：typecheck 通过；`test:affected` 6 条失败都查过，插件页两条与消息目录一条单独重跑通过（负载），遥测向导与开发监视两条在 master 上同样失败（原有）；e2e `plugin-links`、`plugins`、`plugin-marketplace`、`plugin-sources` 25 条全过。没验的 Windows 项与装机复验记在 Work README 的“后续”。下面是过程记录。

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

- 三片都已实现并合到 `feat/w00038-t06-uri-install`：
  - 第 1 片：Electrobun 2.0.8 与 Hutch 0.31.0，便携版改由壳读清单提示（开发者选 B），发布门禁核对 `update-v2.json` 为 404；
  - 第 2 片：链接解析与插件页；
  - 第 3 片：壳的接收、转交、送到窗口与协议注册。

  三片各做过一轮审查并修正，第 2 片的修正在跑。合并后验证：类型检查通过，bun 测试 958 条、dom 测试 150 条全过。
- Spec（planned）：
  - desktop-shell 输出 37 到 40；
  - plugin-sources 输出 22 到 24；
  - plugin-marketplace 输出 17；
  - browser-host 的 `onLink`；
  - Electrobun 2.0.8 相关的措辞。

  变更记录补了 t03、t04 漏写的条目与 t06 的条目（在分支上）。
- 2026-12-09 第 2 片审查修正（3dba0512b）：取消后清来源、提示放预留位置且随框保留、git 与市场地址的主机限 ASCII 并预填 `URL` 规范形式、市场页卸载与移除确认框算忙；Spec 同步（master 5c1c04358）。合入前验证：清缓存后 typecheck 通过，`plugin-links`、`plugins`、`plugin-marketplace` 三个 e2e 共 17 条全过。分支可交 Windows 验证。
- 2026-12-09 Windows 验收改由 Sonnet 代理在 pc-notype 上做（开发者要求），做到第 14 项时开发者停下：“查出来的问题可以先处理，没查出来的先按通过处理。”查出一个缺陷：Windows 上真实点链接到不了页面，应用代码跑在 Electrobun 的 Worker 里、`process.argv` 看不到 launcher 转来的参数；修正 0aa2faa0b 改读进程命令行（`GetCommandLineW`），在 pc-notype 上用同版本 Bun 复刻 Worker 结构实测通过，没有重新装机验。带引号的链接被拆参数记为已知限制（desktop-shell 输出 38）。逐项结果与收尾见 [`evidences/windows-acceptance.txt`](evidences/windows-acceptance.txt)。
- 2026-12-09 开发者定：Windows 验证由开发者自己照 [`evidences/windows-checklist.md`](evidences/windows-checklist.md) 做，结果记进 `evidences/windows-acceptance.txt`。

## 下一步

无。
