<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/neurobook-lockup-horizontal-reversed.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/neurobook-lockup-horizontal-badge.svg" />
  <img src="docs/images/readme/neurobook-lockup-horizontal-badge.svg" width="360" alt="NeuroBook" />
</picture>

**From words to world.**

[**下载桌面版**](https://github.com/notnotype/neuro-book/releases) · [官网](https://neurobook.net/) · [快速开始](#快速开始) · [核心能力](#核心能力) · [为什么这么设计](#为什么这么设计) · [写插件](#写插件) · [路线图](#路线图)

[![Release](https://img.shields.io/github/v/release/notnotype/neuro-book?include_prereleases&label=release&style=flat-square)](https://github.com/notnotype/neuro-book/releases)
[![npm](https://img.shields.io/npm/v/@notnotype/neuro-book?label=npm&style=flat-square)](https://www.npmjs.com/package/@notnotype/neuro-book)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue?style=flat-square)](LICENSE)
[![Discord](https://img.shields.io/badge/Discord-%E5%8A%A0%E5%85%A5%E7%A4%BE%E5%8C%BA-5865F2?style=flat-square&logo=discord&logoColor=white)](https://discord.gg/bSQB7mNpHB)
![QQ Group](https://img.shields.io/badge/QQ%E7%BE%A4-287447372-12B7F5?style=flat-square&logo=qq&logoColor=white)

**简体中文** · [English](README.en.md)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/hero-zh-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/hero-zh.webp" />
  <img src="docs/images/readme/hero-zh.webp" width="100%" alt="NeuroBook：面向长篇小说的创意写作 IDE，包含 Markdown 工作台、事件溯源世界引擎、剧情秘密矩阵与 Agent 审稿协助" />
</picture>

</div>

NeuroBook 是面向长篇小说的创意写作 IDE，在一个窗口里管理 Markdown 正文、随章节演化的世界设定、剧情线索和 Agent 协作。Agent 可以协助构思、整理设定、查证资料、打磨初稿与审稿校对，正文决定权归你；作品存放在普通的 Markdown 文件夹里，随时可带走。

> [!NOTE]
> **canary 阶段（0.19.x）。** 核心功能与桌面版已可用，但接口和细节仍会变动，详见[路线图](#路线图)。

## 核心能力

### 工作台与审稿

侧栏、多分组编辑区和底部面板可自由拖拽并记住布局（命令面板 `Ctrl/Cmd+Shift+P`）。支持 `.binder` 活页夹与普通目录；Markdown 编辑器可切换富文本与源码，带文档属性、边栏批注和外部改动同步。右侧常驻内置同伴「星璃 · Lyra」与自定义 Agent，支持多模型服务商、角色分层、Skill 与内联选区协助，写入类敏感操作需你确认。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/workbench-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/workbench.webp" />
  <img src="docs/images/readme/workbench.webp" width="100%" alt="工作台：左侧资源管理器与活页夹，中间 Markdown 正文编辑区，右侧星璃针对第一章给出审稿建议" />
</picture>

### 世界引擎

设定变更记录在故事时间线上，而不是写死在静态文档里。切到任意章节节点，角色的外貌、数值、持有物和关系会自动推算为当时状态；点击带下划线的变动值可查看出处与修订历史，支持原地编辑和撤销。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/world-engine-timeline-dark.gif" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/world-engine-timeline.gif" />
  <img src="docs/images/readme/world-engine-timeline.gif" width="100%" alt="世界引擎动态演示：在最初、第 1 章末尾、第 2 章末尾之间切换时间点，实时重算角色状态并点击存款数值查看变更来历" />
</picture>

*在最初、第 1 章末尾、第 2 章末尾间切换，点击 `24,500` 查看变更来历。*

### 剧情追踪

内置**谁知道什么**（角色与读者认知矩阵）、**伏笔账本**与**目标表**三张表，随当前章节时间点联动，方便核对信息差与揭示计划。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/plot-secrets-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/plot-secrets.webp" />
  <img src="docs/images/readme/plot-secrets.webp" width="100%" alt="剧情追踪：谁知道什么矩阵，对比角色与读者在当前章节对各项秘密的认知与揭示计划" />
</picture>

### 书房与书架

未打开作品时展示作品卡片、今日净增与总字数、写作与模型用量统计（热力图和趋势），以及最近写到的段落，点击即可续写。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/bookshelf-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/bookshelf.webp" />
  <img src="docs/images/readme/bookshelf.webp" width="100%" alt="书房与书架：今日字数统计、最近写到、快捷继续写作与作品卡片" />
</picture>

## 为什么这么设计

几个核心模块对应的工程概念与写作方法：

| NeuroBook 功能  | 软件工程血统                              | 创意写作血统                                   |
| --------------- | ----------------------------------------- | ---------------------------------------------- |
| World Engine    | 事件溯源（Event Sourcing，Martin Fowler） | 设定圣经（Story Bible）                        |
| 伏笔与承诺账本  | 技术债追踪（Ward Cunningham）             | 契诃夫之枪、桑德森「承诺 / 推进 / 兑现」三法则 |
| 章节信息控制    | 最小权限 / 信息隔离                       | 希区柯克「桌下炸弹」悬念理论                   |
| 承载树 / 因果树 | 关注点分离                                | fabula / sjuzhet（故事与叙述分离）             |
| 创作决策记录    | ADR（Michael Nygard）                     | 金圣叹、脂砚斋的评点传统                       |
| 模式切换与审批  | Code Review、plan / apply                 | 编辑部三审制                                   |

## 快速开始

| 方式 | 适用平台 | 获取与启动 |
| --- | --- | --- |
| **Windows 桌面版** | Windows x64 | 从 [GitHub Releases](https://github.com/notnotype/neuro-book/releases) 下载 `Setup.zip`（安装版）或 `portable.zip`（便携版），内置运行时 |
| **macOS 桌面版（预览）** | Apple Silicon | 从 [GitHub Releases](https://github.com/notnotype/neuro-book/releases) 下载 `macos-arm64.dmg` |
| **CLI（`nbook`）** | Linux / macOS / Windows | 需 [Bun](https://bun.sh) 1.4.4+，全局安装后运行 |

```sh
bun add -g @notnotype/neuro-book
nbook
```

> 桌面版暂未签名，首次运行请按 Release 说明放行系统提示。
> 桌面版与 `nbook` 共用数据目录（Linux 默认 `~/.local/share/neuro-book`），作品默认在文档目录的 `NeuroBook`（无文档目录时为 `~/NeuroBook`）。`nbook` 仅监听回环地址，远程访问可用 `ssh -L 4217:127.0.0.1:4217 <机器>` 转发。更多说明见[应用包文档](packages/neuro-book/scripts/app-package/README.md)。

## 写插件

<img src="docs/images/readme/mood-write.webp" align="right" width="64" alt="" />

视图、命令、菜单、状态栏、设置分区与编辑器都通过插件注册，内置功能也走同一套接口。插件用 TypeScript 和 Vue 编写：

```sh
bunx -p @notnotype/nb-plugin-sdk nbooke create my-plugin
cd my-plugin && bun install
bun run build
nbook plugin install dist
```

脚手架会生成一个包含侧栏视图、命令和设置项的最小插件，API 与示例见 [SDK 作者文档](packages/neuro-book/plugin-sdk/README.md)。插件拥有与宿主相同的作品和本机访问权限，只安装信任来源。

## 路线图

<img src="docs/images/readme/mood-idea.webp" align="right" width="64" alt="" />

- **剧情工坊补全**：章节工作表、交互式时间线、承载树 / 因果树视图、表格原地编辑、创作决策记录（ADR）。
- **同伴长期记忆与周期任务**：为星璃与自定义同伴增加跨会话记忆和定期回顾。
- **图像生成与视觉资产**：面向角色立绘与场景插图的配方工作台、标签库和资产管理（[提案](docs/proposals/image-generation-v1.md)）。
- **打包与生态**：桌面端代码签名、Linux 桌面安装包与插件生态。

另有可单独使用的剧情图谱工具 `nbstory`，能按阅读位置查询小说设定且不剧透，带 CLI、网页查看器、问答与外部 Agent Skill（`bun add -g @notnotype/nb-story`，见 [nb-story](packages/nb-story/README.md)）。

## 开发者参考

<details>
<summary><strong>从源码运行与 Monorepo 包索引</strong></summary>

<br />

从源码运行：仓库根执行 `bun install`，然后进入 `packages/neuro-book` 执行 `bun run dev`。各包职责与依赖方向见 [Monorepo Module 边界](docs/modules/monorepo-boundaries.md)，开发流程见[贡献指南](CONTRIBUTING.md)，仓库现状见 [PROJECT-STATUS.md](PROJECT-STATUS.md)。

- **应用与宿主**：[NeuroBook](packages/neuro-book/README.md) · [内核 nb-runtime](packages/nb-runtime/README.md) · [nb-host](packages/nb-host/README.md) · [旧应用（只作参照）](packages/neuro-book-legacy/AGENTS.md)
- **前端与布局**：[nb-ui](packages/nb-ui/README.md) · [nb-layout](packages/nb-layout/README.md) · [nb-workbench-layout](packages/nb-workbench-layout/README.md) · [nb-form](packages/nb-form/README.md) · [nb-markdown-core](packages/nb-markdown-core/README.md) · [nb-markdown](packages/nb-markdown/README.md) · [nb-agent-ui](packages/nb-agent-ui/README.md)
- **Agent 与模型**：[nb-harness](packages/nb-harness/README.md) · [nb-profile](packages/nb-profile/README.md) · [nb-session](packages/nb-session/README.md) · [nb-models](packages/nb-models/README.md) · [nb-page-agent](packages/nb-page-agent/README.md)
- **领域包**：[nb-canon](packages/nb-canon/README.md) · [nb-time](packages/nb-time/README.md) · [nb-story](packages/nb-story/README.md) · [nb-history](packages/nb-history/README.md) · [nb-workflow](packages/nb-workflow/README.md) · [nb-memory](packages/nb-memory/README.md)
- **基础与工具**：[owned-process](packages/owned-process/README.md) · [file-snapshot-cache](packages/file-snapshot-cache/README.md) · [nb-flock](packages/nb-flock/README.md) · [nb-file-lock](packages/nb-file-lock/README.md) · [neuro-book-contracts](packages/neuro-book-contracts/README.md) · [neuro-book-test-support](packages/neuro-book-test-support/README.md) · [dev-panel（nbdev）](packages/dev-panel/README.md)

</details>

<details>
<summary><strong>npm 包（<code>@notnotype</code>，已发布 13 个，另 1 个待首发）</strong></summary>

<br />

均发布在 npm 的 `@notnotype` 命名空间下，许可证 AGPL-3.0-only，nb-layout 例外（MIT）。应用与 SDK 发构建产物（[ADR 0033](docs/adr/0033-app-delivered-as-built-npm-package.md)），nb-layout 发编译产物、宿主为 Vue 3 加 Vite 且不限 Bun；其余以源码发布、运行于 Bun（[ADR 0029](docs/adr/0029-workspace-packages-publish-source-to-npm.md)）。

| 包 | 内容 |
|---|---|
| [`@notnotype/neuro-book`](packages/neuro-book/scripts/app-package/README.md) | NeuroBook 应用与命令 `nbook` |
| [`@notnotype/nb-plugin-sdk`](packages/neuro-book/plugin-sdk/README.md) | 插件 SDK 与作者命令 `nbooke` |
| [`@notnotype/nb-story`](packages/nb-story/README.md) | 剧情图谱：`nbstory` 命令行、本机网页查看器与问答、外部 Agent 的 Skill |
| [`@notnotype/nb-harness`](packages/nb-harness/README.md) | Agent harness：Profile、工具与一次运行 |
| [`@notnotype/nb-profile`](packages/nb-profile/README.md) | Profile 的定义、加载与 JSX 渲染（已停更，nb-harness 新内核取代） |
| [`@notnotype/nb-session`](packages/nb-session/README.md) | Agent 会话日志（已停更，nb-harness 新内核取代） |
| [`@notnotype/nb-flock`](packages/nb-flock/README.md) | 进程级的独占文件锁，进程退出即放 |
| [`@notnotype/nb-runtime`](packages/nb-runtime/README.md) | 内核：生命周期、服务装配、插件、启动门禁、诊断、远程服务 |
| [`@notnotype/nb-ui`](packages/nb-ui/README.md) | Vue 基础组件与主题（宿主用 Vite 与 Tailwind v4 编译） |
| [`@notnotype/nb-agent-ui`](packages/nb-agent-ui/README.md) | Agent 对话视图 |
| [`@notnotype/nb-form`](packages/nb-form/README.md) | 按数据 schema 画表单 |
| [`@notnotype/nb-markdown-core`](packages/nb-markdown-core/README.md) | Markdown 方言纯 TS 判据、词法底座与写作字数（待首发） |
| [`@notnotype/nb-markdown`](packages/nb-markdown/README.md) | Markdown 的语言、编解码器与组件 |
| [`@notnotype/nb-layout`](packages/nb-layout/README.md) | 布局：嵌套网格、尺寸求解、拖放落点与 Vue 组件（MIT，发编译产物，见 [ADR 0054](docs/adr/0054-nb-layout-general-library.md)） |

</details>

<details>
<summary><strong>旧版本（0.10.x）</strong></summary>

<br />

0.10.x（Windows 免安装包、NeuroBook Manager、Docker）见 [Releases](https://github.com/notnotype/neuro-book/releases)，不再维护；当时的文档已从主分支移除，可在历史标签 [`v0.10.2`](https://github.com/notnotype/neuro-book/tree/v0.10.2-canary.20260908.091411Z.2e86c254) 或 Git 历史中查看。

</details>

## 社区

- LINUX DO：https://linux.do/
- 💬 Discord：https://discord.gg/bSQB7mNpHB
- 🐧 QQ 讨论群（有猫娘）：287447372

提建议、报问题，或聊聊正在写的书都欢迎。

## 贡献

参与项目贡献，请先阅读[贡献指南](CONTRIBUTING.md)。

> [!NOTE]
> **加入 NeuroBook 项目组，成为核心开发者**
>
> 有兴趣长期参与的话欢迎加入项目组，不一定需要会写代码，深度用户同样欢迎。
>
> 招募方向：
> - 提示词与创作工作流：打磨审稿、大纲梳理、设定维护等辅助流程
> - 前端与视觉设计：工作台细节、主题与插件 UI
> - 社区维护、文档教程、测试与长篇真实使用反馈
>
> 申请方式：发邮件到 notnotype@gmail.com

## 许可证

NeuroBook 是采用 [GNU Affero General Public License v3.0（仅此版本）](LICENSE) 的自由开源软件，SPDX 标识为 `AGPL-3.0-only`。该许可证允许使用、研究、修改、分发和商业使用；分发修改版或通过网络向用户提供修改版服务时，需要依照 AGPLv3 提供对应源代码。

NeuroBook 的名称、标志与看板娘「星璃 · Lyra」不在 AGPL 内，保留所有权利；如实提及与非商业二创的规则、分叉时要替换的内容见 [BRAND.md](BRAND.md)。用户使用 NeuroBook 创作、编辑或发表的原创作品不会仅因使用本软件而自动适用 AGPL。仓库中另有许可证声明的独立第三方组件继续适用各自的许可证。布局库 `packages/nb-layout`（`@notnotype/nb-layout`）例外，采用 [MIT](packages/nb-layout/LICENSE)（[ADR 0054](docs/adr/0054-nb-layout-general-library.md)）。Copyright © 2026 notnotype。

## Star History

<a href="https://www.star-history.com/?repos=notnotype%2Fneuro-book&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=notnotype/neuro-book&type=date&theme=dark&legend=top-left&sealed_token=ago-VvdvFFQoL3gwjchdv-mcsM5c6Jq5jL8IHxVu4HwYL6d45RujQKDxAzgV-pzxLGddtmU92wJo44_ZhFx-zOI0MXUc46jN6Dq27ZwiLyXfoBdUYSJlVQ" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=notnotype/neuro-book&type=date&legend=top-left&sealed_token=ago-VvdvFFQoL3gwjchdv-mcsM5c6Jq5jL8IHxVu4HwYL6d45RujQKDxAzgV-pzxLGddtmU92wJo44_ZhFx-zOI0MXUc46jN6Dq27ZwiLyXfoBdUYSJlVQ" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=notnotype/neuro-book&type=date&legend=top-left&sealed_token=ago-VvdvFFQoL3gwjchdv-mcsM5c6Jq5jL8IHxVu4HwYL6d45RujQKDxAzgV-pzxLGddtmU92wJo44_ZhFx-zOI0MXUc46jN6Dq27ZwiLyXfoBdUYSJlVQ" />
 </picture>
</a>
