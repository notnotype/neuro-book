---
schema: nbook.work/v1
workId: w00038-plugin-distribution
issueId: null
status: active
updated: 2026-12-08
---

# 插件分发：安装来源、市场客户端、更新与下架

## 目标

让 NeuroBook 能从 git、npm、官方市场、第三方市场与离线压缩包安装插件，处理版本兼容、更新、信任确认与封禁。来源：w00032 t25 讨论（开发者 2026-10-30），整个 t25 移到本 Work。

## 已定的事（[w00032 t25](../w00032-agent-integration/tasks/t25-plugin-marketplace/README.md) 讨论，开发者 2026-10-30）

开发者：整个 t25 移到本 Work；官方网站与配套服务（含官方市场）另开 [w00037](../w00037-official-site/README.md)，本 Work 只管 NeuroBook 这一侧的插件系统。

1. 安装来源：git（GitHub、Gitee 等任何 git 服务）、npm、官方市场、第三方市场、手动下载的压缩包离线安装，以及现有的本地文件夹（[`runtime.plugin-install`](../../../docs/specs/runtime/plugin-install.md)）。
2. 官方市场由 w00037 的官方网站提供，安全措施照 VS Code：杀毒扫描、检测与审核，细节在 w00037 讨论。
3. 第三方市场：一个 Git 仓库里的 JSON 索引，用户按 URL 添加；索引直接写出每个版本的下载地址、sha256 与 `engines.neurobook`，客户端读一个文件就够。索引与下载地址都能配镜像（国内访问 GitHub 慢）。
4. 发布物：构建好的插件打成压缩包，打包范围同本地安装的 `files` 规则；有 sha256 的来源在安装前校验。
5. 版本与兼容：选 `engines.neurobook` 满足的最新版；插件间依赖范围（`pluginVersions`）照现有 Spec 检查。
6. 更新：第一版全部手动；应用开着时每天检查一次，有更新的插件标出来、一键更新；单个插件可以固定版本；自动更新以后再考虑。
7. 本地改动：装好的插件目录不让改；想改插件里的 Skill 或 Profile 就复制到用户级再改（同 w00032 t05）。更新时发现安装目录被改过只提示一句。
8. 安装确认：完全信任（ADR 0022）；确认框列出发布者、来源、代码仓库链接、插件会贡献什么（服务端代码、Agent 工具、视图、Skill、Profile），并用白话写“插件能访问你的全部作品和这台电脑”；添加第三方市场另有一次警告。
9. 下架：市场有封禁列表（按 id 与版本，写原因）；刷新时发现已安装的版本被封禁，立即停用并通知用户，由用户决定是否卸载（卸载涉及是否删除私有数据，不自动卸）；普通下架只是市场里看不到，已安装的照常用。
10. 单个 Skill 上架：命令行把它自动包成只含这个 Skill 的插件（w00032 t15 的推荐），命令放进 [w00035](../w00035-nbook-cli/README.md) 的 `nbook plugin`。
11. Agent 可以搜索市场、给出推荐；安装要经用户在第 8 条的确认框确认。
12. 不做：付费插件、权限沙箱。签名随官方市场在 w00037 讨论；评分与评论随 w00037 的社区讨论。

## 2026-12-08 的决定（开发者）

开发者提出插件与社区五项：热重载、git 与官方站更新、GitHub 安装、为官方市场打基础（参照 Claude Code，以后做签名与评分评级）、完善插件规范与示例。讨论后按推荐定：

13. 热重载（[`runtime.plugin-hot-plug`](../../../docs/specs/runtime/plugin-hot-plug.md) 的 L1）推迟：内核还没有热卸载，工作量相当于一个 Work。先做插件页的“立即重启”（[t02](tasks/t02-restart-now/README.md)）。
14. 从 git 安装要求作者预先构建：装 GitHub Release 附件里的插件包，或所选提交里已有构建产物；用户机器上不装依赖、不跑构建。GitHub 走 HTTPS 下载、经网络出口、可配镜像，不要求本机有 git；只有别的 git 服务才调用 git。
15. `nbook start` 前台运行时，“立即重启”由 `nbook start` 的父进程重新拉起服务端子进程，按钮在桌面版、命令行与开发服务上都可用。
16. 命名约定：git 仓库名与 npm 包名用 `nbook-<名字>`（例如 `nbook-tts`）；清单里的 `name` 仍写 `tts`，插件 id 是 `<发布者>.tts`。
17. 市场参照 Claude Code：一个市场就是一份索引，官方市场是预先配好的一个；官方站以后按同一格式出索引，客户端只有一套。索引与安装记录先留签名、发布者认证与评级字段，现在只校验 sha256。
18. 登记表记每个插件的安装来源（本地、git、市场），更新按来源走。
19. 开工前写一份 ADR 部分取代 [ADR 0022](../../../docs/adr/0022-extensible-platform-and-plugin-trust.md) 的“第一版不做插件市场、在线分发、签名”。

20. t03 到 t05 的计划第 0 节全部按推荐定（开发者 2026-12-08“都按推荐走”）：GitHub 只认 Release 附件，没有 Release 的写 `git+https`；作者项目与清单的 `name` 不带 `nbook-`，`nbooke create nbook-tts` 去掉前缀，npm 包名以后另定；教学示例不改名，也不新增 `nbook-tts` 示例；官方市场地址 `https://market.neurobook.net/nbook-marketplace.json`，上线前写“尚未开放”。

21. 插件页的界面（t03 切片 7 与 t04 切片 5 合成一次设计评审，开发者 2026-12-08 在会话里定，都按推荐）：
    - 市场放在设置窗口“插件”分区里，顶部分“已安装”“市场”两个页签；
    - “已安装”里要处理的排在前面：顶部一行写“N 个可更新”，配“全部更新”“检查更新”；可更新、被封禁、出问题的行排在最前，其余按 id；
    - 安装只有一个输入框，收全部写法（文件夹、插件包、`o/r`、git 地址），回车后先获取，再弹同一个确认框。

上面“要讨论的问题”的前两条由第 14、17 条回答。

## 2026-12-09 的决定（开发者）

22. 命令行安装已有（`nbook plugin install <来源>`、`plugin market …`、`plugin search`，t03、t04）。另加 URI 唤起：scheme 用 `nbook://`；能装插件（`nbook://install?source=…`）也能添加第三方市场（`nbook://market/add?url=…`）；两种都先打开插件页、弹同一个确认框，用户确认才执行，不静默安装。见 [t06](tasks/t06-uri-install/README.md)。
23. 适配分叉宿主的插件（起因：`danieldexter.winter-glass` 0.1.0 依赖个人版分叉独有的主题 `glass` 字段与 `workbench.theme-stages`，与官方 0.19.2 报同一个版本号）三样都做：
    - 宿主能力声明与检查：按能力判断兼容，不只看 `engines.neurobook`（[t07](tasks/t07-host-capabilities/README.md)）；
    - 主题声明宽容读取：不认识的字段忽略并记诊断，配色照常生效（t07）；
    - 官方版也支持这两个皮肤接口：另开 Work [w00064](../w00064-theme-glass-and-stages/README.md)，要设计评审。

## 要讨论的问题

- 从 git 安装时插件要不要预先构建好：推荐要求所选的提交里已有构建产物（同 Obsidian 的 Release 资产），用户机器上不构建；否则要在用户机器上装依赖、跑构建。
- 第三方市场的索引格式与官方市场的接口能否共用一套客户端模型。
- ADR 0022 写“第一版不做插件市场、在线分发、签名”，开工时另写 ADR 修订。

## 调研

[插件市场：Obsidian、VS Code、Claude Code 与其它](../w00032-agent-integration/research/2026-10-30-plugin-marketplace-survey.md)；[各家的 Skill](../w00032-agent-integration/research/2026-10-30-skill-survey.md)第 4 节。

## Task

| Task | 内容 |
|---|---|
| [t01](tasks/t01-design/README.md) | 设计定稿：Spec 与实施计划 |
| [t02](tasks/t02-restart-now/README.md) | 插件页的立即重启（先做） |
| [t03](tasks/t03-git-install/README.md) | `nbooke pack`、安装来源记录、GitHub 与 git 安装和更新 |
| [t04](tasks/t04-marketplace-client/README.md) | 市场客户端：多市场源、官方市场预置、签名与评级字段预留 |
| [t05](tasks/t05-author-docs-and-examples/README.md) | 插件规范、作者文档、开发流程与示例 |
| [t06](tasks/t06-uri-install/README.md) | `nbook://` 唤起安装插件与添加市场 |
| [t07](tasks/t07-host-capabilities/README.md) | 宿主能力声明与检查、主题声明宽容读取 |

## 后续

- 写真实插件缺的接口（t05 计划第 0 节第 3 条）：浏览器端读当前章节或选区、插件经网络出口发请求、凭据存储。`nbook-tts` 示例等这三项。
- 作者测试替身：SDK 的 `/testing` 子路径（t05 计划第 0 节第 7 条），另做 API 设计。
- Agent 搜索市场与提议安装、单个 Skill 上架（t04 计划第 6 节）。
- git 来源两条行为没有测试：没有凭据时 `git-failed`、不弹窗；不拉子模块（`--no-recurse-submodules`）。代码与 plugin-sources 输出 8 都有，`git.test.ts` 没有用例；可用 `file://` 子仓库与本机返回 401 的 http 服务经镜像构造。
- 真实 GitHub 仓库与真实镜像的手动安装（plugin-sources 的 Smoke）等 t05 S4 发公开示例的 Release 后做。
- t06 的 Windows 链接修正（0aa2faa0b，读进程命令行）只在 pc-notype 上用同版本 Bun 复刻了 Worker 结构，没有重新打包装机验；下一次在 Windows 上装新版时顺手点一次 `nbook://install?source=…`（冷启动与应用开着各一次），并补验 t06 清单没验的第 4 到 8、15 项。
- Edge 点 `nbook://` 时的确认框写“要打开 launcher.exe”，不是 NeuroBook；可在注册表项里加应用的显示名（`FriendlyAppName` 一类），要不要做以后定。
- Hutch 0.31.0 在 pc-notype 上取 GitHub（直连、经系统代理、经干净的 CONNECT 中继）都报 `HttpConnectionClosing`，curl 能取；本机构建要先把 Electrobun 核心包放进 Hutch 缓存（t06 `evidences/windows-acceptance.txt` 第 10 项）。GitHub 上的发布流水线不受影响；要不要报上游以后定。
- t07 的已知限制：插件页与 `plugin outdated` 遇到因缺宿主特性而不兼容的新版本，仍写“要求更新的 NeuroBook”（检查更新只存版本号不存原因）；要不要改持久格式以后定。
- t05 的发布工作流（模板的 `.github/workflows/release.yml`）没有在 GitHub 上真跑过，与上面的真实 GitHub 安装一起，等公开示例仓库第一次发 Release 时验证。
- w00064 把 `workbench.theme-stages`、`Look.glass` 做进官方时：宿主特性的名字官方与分叉共用，只有声明形状与分叉版一致才沿用这些名字，否则另起名（t07 计划第 9 节）。
- 市场撤销封禁并刷新后，到重启之前左栏与详情仍标“被封禁”（与 plugin-marketplace 输出 10“下一次启动就恢复”一致），界面上没有“重启后恢复”的提示；t04 e2e 发现，要不要加以后定。

## 前置

插件 SDK 发布（ADR 0030）之后才有第三方插件，本 Work 排在它之后；官方市场的部分依赖 w00037。
