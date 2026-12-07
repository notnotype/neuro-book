<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/neurobook-lockup-horizontal-reversed.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/neurobook-lockup-horizontal-badge.svg" />
  <img src="docs/images/readme/neurobook-lockup-horizontal-badge.svg" width="360" alt="NeuroBook" />
</picture>

**用工程的方法，写完你的长篇**

[**下载桌面版**](https://github.com/notnotype/neuro-book/releases) · [快速开始](#快速开始) · [核心能力](#核心能力) · [为什么这么设计](#为什么这么设计) · [写插件](#写插件) · [路线图](#路线图)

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
  <img src="docs/images/readme/hero-zh.webp" width="100%" alt="NeuroBook —— 面向长篇小说的创意写作 IDE：Markdown 工作台、事件溯源世界引擎、剧情秘密矩阵与 Agent 审稿协助" />
</picture>

</div>

每个人心里都有一部长篇，但绝大多数死在半路——不是死于没天赋，是死于没有工程。NeuroBook 是一款面向长篇小说的创意写作 IDE，把软件工程的实践与创意写作的方法论放进同一张写字台：创作主权始终归你，Agent 作为手边的协作者，陪你完成构思讨论、设定梳理、资料查证、初稿打磨与审稿校对。你的作品保存在你自己的 Markdown 文件夹里，随时可以带走。

> [!NOTE]
> **当前为 canary 版本（0.19.x）。** 工作台、Markdown 编辑器、世界引擎、剧情追踪、Agent 协助与同伴「星璃 · Lyra」、插件平台以及桌面版均已可用，并在持续演进（见[路线图](#路线图)）。接口与细节仍可能调整，欢迎反馈。

## 核心能力

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>面向长篇的 Markdown 工作台</strong><br />
      可拖放、拆分、最大化的 IDE 布局与多主题切换；活页夹（<code>.binder</code>）与普通目录统一管理，双模式 Markdown 编辑器兼顾中文排版、文档属性与边栏批注，外部编辑实时同步。
    </td>
    <td width="50%" valign="top">
      <strong>事件溯源的世界引擎（World Engine）</strong><br />
      用“时间线 + 切面”维护人物、组织、地点、物品与概念；切换到任意章节节点即可回放当时的状态与变更来历，支持原地编辑、回执撤销与修订历史。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>剧情追踪与秘密矩阵（Plot）</strong><br />
      内置“谁知道什么”（角色与读者认知矩阵）、“伏笔账本”与“目标表”三张全局视角表，与剧情线、角色设定页及当前章节时间点联动检查。
    </td>
    <td width="50%" valign="top">
      <strong>作者主导的 Agent 协助与开放插件</strong><br />
      默认同伴「星璃 · Lyra」与自定义 Agent 常驻右栏，协助构思、查证、设定整理与审稿，敏感操作经审批门禁由你拍板；视图、命令与编辑器全部向插件开放。
    </td>
  </tr>
</table>

### 写正文，也在同一个窗口里审稿

活动栏、左右侧栏、多分组编辑区、底部面板与命令面板（`Ctrl/Cmd+Shift+P`）可以按你的写作习惯自由拖放并记住布局。右侧消息栏常驻同伴「星璃 · Lyra」与自定义 Agent，支持多模型服务商、角色分层、Skill 技能包、表情包和内联选区协助——正文决定权始终在你手里。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/workbench-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/workbench.webp" />
  <img src="docs/images/readme/workbench.webp" width="100%" alt="工作台：左侧资源管理器与活页夹，中间 Markdown 正文编辑区，右侧星璃针对第一章给出审稿建议" />
</picture>

### 世界引擎：设定跟着章节走，不再越写越漂移

传统设定集是一张静态文档，写到几十章后状态早就对不上。世界引擎把设定变化记录在故事时间线上：切到任意章节节点，角色外貌、魔力、存款、所属关系都会按当时的剧情自动推算，点击带下划线的变动值即可查看变更来历与章节依据。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/world-engine-timeline-dark.gif" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/world-engine-timeline.gif" />
  <img src="docs/images/readme/world-engine-timeline.gif" width="100%" alt="世界引擎动态演示：在最初、第 1 章末尾、第 2 章末尾之间切换时间点，实时重算角色状态并点击存款数值查看变更来历" />
</picture>

*演示：切换时间点（最初 → 第 1 章末尾 → 第 2 章末尾）自动重算角色状态，点击 `24,500` 查看变更来历浮层。*

### 剧情追踪：把信息差与伏笔摆在台面上

悬疑与反转的关键是“谁在什么时候知道了什么”。剧情追踪提供**谁知道什么**（秘密矩阵）、**伏笔账本**与**目标表**，对照每位角色与读者在当前章节的认知状态以及后续揭示计划，避免写漏或提前穿帮。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/plot-secrets-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/plot-secrets.webp" />
  <img src="docs/images/readme/plot-secrets.webp" width="100%" alt="剧情追踪：谁知道什么矩阵，对比角色与读者在当前章节对各项秘密的认知与揭示计划" />
</picture>

### 书房与书架：打开即续写

未打开作品时的书房首页汇集今日净增、总字数、最近写到的段落与一键继续写作；同时内置写作与模型用量统计（热力图与趋势），支持自定义封面、作品简介与打开任意已有目录。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/bookshelf-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/bookshelf.webp" />
  <img src="docs/images/readme/bookshelf.webp" width="100%" alt="书房与书架：今日字数统计、最近写到、快捷继续写作与作品卡片" />
</picture>

## 为什么这么设计

大模型可以生成一段通顺的文字，但扛不住几十万字的长篇工程：设定散落在对话记录里越写越漂移；前期埋下的伏笔到后文忘记回收；正文、设定与剧情讨论割裂在几个工具之间。

NeuroBook 的每个核心设计都有出处——一边是软件工程验证过的实践，一边是创意写作沉淀下来的理论：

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
| **桌面版（推荐）** | Windows（x64） | 在 [GitHub Releases](https://github.com/notnotype/neuro-book/releases) 下载安装版（`Setup.zip`）或绿色便携版（`portable.zip`），内置运行时，无需先装 Bun |
| **桌面版（预览）** | macOS（Apple Silicon） | 在 [GitHub Releases](https://github.com/notnotype/neuro-book/releases) 下载 `macos-arm64.dmg` |
| **命令行 / 浏览器（`nbook`）** | Linux / macOS / Windows | 需 [Bun](https://bun.sh) 1.4.4+，全局安装后运行 `nbook` |

```sh
bun add -g @notnotype/neuro-book
nbook
```

> 桌面版当前尚未购买平台代码签名，首次运行遇到 Windows SmartScreen 或 macOS 门禁提示时，请按对应 Release 说明放行。桌面版与 `nbook` 共用同一份数据目录（Linux 为 `~/.local/share/neuro-book`），作品目录缺省为文档目录下的 `NeuroBook`（无文档目录时为 `~/NeuroBook`）。`nbook` 仅监听回环地址，远程访问可用 `ssh -L 4217:127.0.0.1:4217 <机器>` 转发；更多选项与升级说明见[应用包说明](packages/neuro-book/scripts/app-package/README.md)。

## 写插件

<img src="docs/images/readme/mood-write.webp" align="right" width="64" alt="" />

工作台的视图、命令、菜单、状态栏、设置分区与编辑器全部向插件开放，内置能力同样以插件实现。插件用 TypeScript 与 Vue 编写，SDK 包 `@notnotype/nb-plugin-sdk` 自带作者命令 `nbooke`，无需全局安装：

```sh
bunx -p @notnotype/nb-plugin-sdk nbooke create my-plugin
cd my-plugin && bun install
bun run build
nbook plugin install dist
```

生成的插件会在侧栏放一个视图、在命令面板加一条命令、在设置里加一项，改一改就是你自己的。作者文档、可用 API 与示例插件见 [SDK 作者文档](packages/neuro-book/plugin-sdk/README.md)。插件完全受信任，能访问全部作品与本机资源，请只安装你信任的来源。

## 路线图

<img src="docs/images/readme/mood-idea.webp" align="right" width="64" alt="" />

NeuroBook 已在 0.19.x 底座上落地工作台、世界引擎、剧情视图、Agent 协助与桌面版；接下来重点推进：

- **剧情工坊完整形态**：补齐章节工作表、交互式时间线、承载树 / 因果树视图、表格原地编辑，以及创作决策记录（ADR）。
- **同伴长期记忆与周期任务**：为星璃与自定义同伴增加跨会话记忆与定期回顾，减少长篇创作中反复交代背景的成本。
- **工作台图像生成与视觉资产工作流**：面向角色立绘与场景插图的配方工作台、标签库与作品资产管理（方案见[图像生成第一版提案](docs/proposals/image-generation-v1.md)）。
- **跨平台打包与生态完善**：桌面版代码签名、Linux 桌面安装包、工作台体验打磨与插件生态建设。

已可单独使用的工具：剧情图谱 `nbstory`，能把小说抽成按阅读位置可查、不剧透的记忆图，自带命令行、网页查看器、内置问答和面向外部 Agent 的 Skill（`bun add -g @notnotype/nb-story`，见 [nb-story](packages/nb-story/README.md)）。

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
| [`@notnotype/nb-profile`](packages/nb-profile/README.md) | Profile 的定义、加载与 JSX 渲染 |
| [`@notnotype/nb-session`](packages/nb-session/README.md) | Agent 会话日志 |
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

0.10.x（Windows 免安装包、NeuroBook Manager、Docker）见 [Releases](https://github.com/notnotype/neuro-book/releases)，不再维护；当时的文档在 [`docs/archived/`](docs/archived/vitepress/locales/zh-Hans/index.md)。

</details>

## 社区

- LINUX DO：https://linux.do/
- 💬 Discord：https://discord.gg/bSQB7mNpHB
- 🐧 QQ 讨论群（有猫娘）：287447372

欢迎来聊——功能建议、问题反馈，或者只是聊聊你正在写的书。

## 贡献

参与项目贡献，请先阅读[贡献指南](CONTRIBUTING.md)。

> [!NOTE]
> **加入 NeuroBook 项目组，成为核心开发者**
>
> 如果你很看好 NeuroBook 的方向，并且有充足的时间，希望深入参与到 NeuroBook 的开发中，欢迎加入项目组——不一定需要会写代码，深度使用用户也可以加入。
>
> 目前在这些方向欢迎共建：
> - 提示词与创作工作流：写作专家与提示词工程同好，一起打磨审稿、大纲梳理、设定维护等辅助流程
> - 前端、UI 与视觉设计：工作台体验细节、主题打磨与插件 UI 体系
> - 社区建设与管理、文档与教程整理、测试与长篇真实场景反馈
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
