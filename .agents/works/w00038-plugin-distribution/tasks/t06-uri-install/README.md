---
schema: nbook.task/v2
taskId: t06-uri-install
status: planned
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

## 下一步

1. 写计划：Electrobun 升级、Windows 自注册与 macOS 配置、桌面锁的新请求、插件页接收与确认、只收远程来源写法（不收本机路径）、网页版的替代入口（例如复制命令）。
2. t03、t04 合入 master 之后开工（URI 走它们的 `stage` 与市场添加）。
