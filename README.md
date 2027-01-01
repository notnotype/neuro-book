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
  <img src="docs/images/readme/hero-zh.webp" width="100%" alt="NeuroBook：写长篇小说的创作 IDE。新版写作场景里的暖白稿纸带实体高亮与伏笔行下标注，左侧是章节目录，右侧是本章剧情五页签面板，下方是带分叉的世界线" />
</picture>

</div>

NeuroBook 是写长篇小说的创作 IDE。正文、设定、剧情和 AI 在同一部作品里：在哪一章改了一条设定或剧情，后面的人物状态、伏笔和“谁知道什么”跟着重算，AI 动笔前读的也是这份账。

作品是你电脑上的一个文件夹，正文是普通的 Markdown，随时能带走。

| | Markdown 编辑器 | AI 聊天框 | NeuroBook |
| --- | --- | --- | --- |
| **设定** | 静态文档，改了剧情要自己回去改 | 塞进提示词，写长了就挤掉 | 随剧情演变，选任意一章就看到那时的样子 |
| **前后一致** | 靠搜索和记性 | 靠模型猜 | 因果、伏笔、时间、知情都有账，矛盾会标出来 |
| **AI 能做什么** | 通常没有 | 给一段文字，自己粘贴 | 读写正文与设定、查账、跑命令、派子代理 |
| **作品在哪** | 你的硬盘 | 服务商的对话记录里 | 你的硬盘 |

> [!NOTE]
> **canary 阶段（0.21.x）。** 日常写作已经可用，界面与接口仍会变，升级前请留一份作品备份。接下来做什么见[路线图](#路线图)。

## 核心能力

### 五景，一键换到完整 IDE

写作、设定、因果、编排、Agent（以及实验性的扮演），每个场景各把一件事摆到最前。写作景里有卡片式章节目录、带实体高亮与伏笔行下标注的稿纸，以及右侧随章展开的「本章剧情」面板，也能一键切进禅模式专注码字；想要文件树、分栏和底部面板，点顶栏的 IDE，开着的标签和光标都还在原处。主题有米黄、缃黄、书房、macOS 等多套，亮暗都有。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/scenes-dark.gif" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/scenes.gif" />
  <img src="docs/images/readme/scenes.gif" width="100%" alt="在写作、设定、因果、编排、Agent 五个场景之间切换，最后换到完整 IDE，打开的标签保持不变" />
</picture>

### 世界引擎：设定跟着剧情走

你记下的是“第 2 章，她花掉了一笔钱”这样的变化，人物此刻的样子由变化推算。换到任意一章，外貌、数值、持有物和关系就回到那时；点一个值能看到它从哪一句正文来，也能就地改、撤销。世界观图鉴墙按人物、组织、地点、物品与伏笔汇总全部设定与牵涉剧情数，每个条目各有一张档案卡，两章可以并排对比。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/world-engine-timeline-dark.gif" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/world-engine-timeline.gif" />
  <img src="docs/images/readme/world-engine-timeline.gif" width="100%" alt="人物档案卡：从故事最初逐章换到第 3 章末，数值随章节重算，点开存款查看每一笔变动的来历" />
</picture>

### 故事时间：历法、模糊说法与世界线

时间照小说里的说法写：“霜月 5 日清晨”“三天后”“她十四岁那年”。能确定的落在历纸上，只有范围的画成一段，不替你编一个日期；两句话对不上时，写明差多少、改哪一句能对上。历法编辑器提供真月历与年历视图，月份、闰年、纪年和时段都能逐项自定义，存之前先告诉你会影响哪几句。回溯、分支、梦境和 IF 各成一条世界线，重来的那一天能与原来的并排看。时间轴在因果景里，也在侧栏“剧情”里。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/story-timeline-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/story-timeline.webp" />
  <img src="docs/images/readme/story-timeline.webp" width="100%" alt="故事时间轴：按自定义历法铺开的历纸，选中一拍，右侧写着它的时间与来处，底部画出从主线分出的世界线" />
</picture>

### 因果、伏笔与知情

剧情拆成一拍一拍，用前因后果连成因果网，再排进章节，并支持与编排并排对照；同一批拍，可以按发生的先后看，也可以按讲述的顺序看。因果景把因果网、伏笔轴、知情表、目标表、时间轴与待定约束收在同一处。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/causal-net-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/causal-net.webp" />
  <img src="docs/images/readme/causal-net.webp" width="100%" alt="因果网：一拍一张卡，按先后分列排开，箭头连着前因与后果" />
</picture>

<table>
<tr>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/foreshadowing-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/foreshadowing.webp" />
  <img src="docs/images/readme/foreshadowing.webp" width="100%" alt="伏笔轴：每条伏笔一行，在同一条章节坐标上标出埋下、呼应与收回" />
</picture>

**伏笔轴**：每条伏笔在哪一章埋下、呼应、收回，多久没提了。

</td>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/knowledge-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/knowledge.webp" />
  <img src="docs/images/readme/knowledge.webp" width="100%" alt="知情表：每个秘密下面列出各个人物从哪一章起、怎样知道的，以及读者知道多少" />
</picture>

**知情表**：谁从哪一章起知道、谁误信、读者知道多少。

</td>
</tr>
</table>

### 写前简报、稿上改写、写后体检

- **动笔前**：右侧「本章剧情」面板把粗纲、节拍、细纲、人物与伏笔收在手边；一键整理本章的在场人物、秘密、称谓、伏笔与约束，交给自己或 AI，也支持多版试写与翻看对比。
- **写的时候**：正文自动标出设定实体（点击直达档案）与伏笔、知情的行下标注；选中一段按 `Ctrl/Cmd+J`，新稿直接出现在稿纸上，逐处对照，收下或拒绝。
- **写完后**：一键把正文对上本章节拍，或让 AI 对着剧情账体检一遍，把可能的穿帮、提前泄底和漏记的新事实列出来，并附正文原句。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/inline-ai-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/inline-ai.webp" />
  <img src="docs/images/readme/inline-ai.webp" width="100%" alt="稿纸上的行内改写：选中的一句下面写着改稿要求，新旧文字逐字对照，可以逐处收下或拒绝" />
</picture>

### 能动手的 Agent、Bot 与 Codex

内置写作助手和 Bot 读得到你的正文、设定和剧情，也能写代码、操作本机文件、运行终端命令。审批只有两档：默认“都放手”，想先看再动就在输入框旁切到“执行前先问”。同伴「星璃 · Lyra」和你自建的 Bot 有各自的人设与记忆，能同时开几场聊天，把活派给子代理。

<table>
<tr>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/agent-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/agent.webp" />
  <img src="docs/images/readme/agent.webp" width="100%" alt="Agent 景：左侧是 Bot 名单，中间是与星璃的对话，她查过剧情账后给出下一章的建议" />
</picture>

**Agent 景**：和星璃聊剧情，她先查账再回答。

</td>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/codex-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/codex.webp" />
  <img src="docs/images/readme/codex.webp" width="100%" alt="Codex 视图：在 NeuroBook 里与官方 Codex 对话，它读取当前作品，输入框旁可选模型与思考等级" />
</picture>

**Codex 视图**：用你自己的官方 Codex，直接在作品目录里干活；选模型、看额度，与你的 Codex 记忆互相隔离。

</td>
</tr>
</table>

- **模型自选**：DeepSeek、Anthropic、OpenRouter 等服务商，兼容 OpenAI 接口的中转站，Ollama、LM Studio 等本机模型；选模型按角色优先并可调思考深度，也可以试用 ChatGPT 账号登录。
- **接外部 Agent**：内置外部 Agent 设置页与底部状态栏额度查看；Codex、Claude Code 等也可以经 MCP 或 `nbook` 命令读写同一部作品。

> [!IMPORTANT]
> Agent 与 Codex 以你的系统用户身份运行，默认不逐次询问。“执行前先问”管不到 Codex 自带的命令和改文件。重要作品请用 Git 或备份保护。

### 扮演剧场（实验性）

导入 SillyTavern 文字卡，和主持一回合一回合地演：重来、改写、分叉、存档，掷骰交给程序。时间、在场的人和各人状态记在右侧，不知道秘密的人不会说破。演到喜欢的段落，收成当前作品的一章或几条设定。卡里的外部链接和脚本会先剥离并告诉你；自带的互动界面只在断网沙箱里运行，能做什么由你逐项允许。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/roleplay-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/roleplay.webp" />
  <img src="docs/images/readme/roleplay.webp" width="100%" alt="扮演场景：中间是与主持的回合，右侧“此刻”列出时间、地点、在场的人与各人状态" />
</picture>

### 书房、扫榜采风与导出

不开作品时是书房：今天写了多少、最近停在哪一段，点一下接着写。想开新书，可以从模板起步，也可以在题材星海里挑一颗星，和星璃一起定下书名、世界与人物（试行）。

- **AI 扫榜（扫榜采风）**：从书房顶栏打开，采集网文平台公开榜单，查看题材热度、新书机会与黄金三章开篇对照，也可按赛道直接立项开书或交给 Agent 研读（仅限本机研究使用）。
- **多格式导出**：随时按全书、选定章节或当前章节导出标准 EPUB 电子书（支持封面、扉页、分卷与首行缩进版式）、Markdown 或纯文本，自动剥离私密批注，也可通过插件扩展导出格式。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/bookshelf-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/bookshelf.webp" />
  <img src="docs/images/readme/bookshelf.webp" width="100%" alt="书房：今日字数、最近写到的段落与作品卡片" />
</picture>

## 为什么这么设计

长篇小说和大型软件有同一个难处：改动一处，影响散在各处。NeuroBook 把软件工程里管这件事的办法，对到写作早就有的概念上。

| NeuroBook 功能 | 软件工程里的办法 | 创意写作里的概念 |
| --- | --- | --- |
| 世界引擎 | 事件溯源（Event Sourcing，Martin Fowler） | 设定圣经（Story Bible） |
| 拍、先后键与章节编排 | 数据与视图分离 | fabula / sjuzhet（故事与叙述分离） |
| 因果网 | 依赖图：因只能早于果 | 福斯特的“故事”与“情节”之分：情节重在因果 |
| 故事时间与自定义历法 | 时间约束网络（Simple Temporal Network） | 年表，以及“那年冬天”式的模糊时间 |
| 世界线 | 分支：共同的过去只存一份 | 时间循环、平行世界与 IF 线 |
| 伏笔轴 | 技术债追踪（Ward Cunningham） | 契诃夫之枪、桑德森“承诺 / 推进 / 兑现” |
| 知情与保密分档 | 最小权限 / 信息隔离 | 希区柯克“桌下的炸弹” |
| 待定与约束 | 架构决策记录（ADR，Michael Nygard） | 金圣叹、脂砚斋的评点传统 |
| 写前简报与章节体检 | 规格先行、持续集成检查 | 编辑部三审制 |

## 快速开始

| 方式 | 适用平台 | 获取与启动 |
| --- | --- | --- |
| **Windows 桌面版** | Windows 10 / 11 x64 | 从 [GitHub Releases](https://github.com/notnotype/neuro-book/releases) 下载 `Setup.zip`（安装版，自动更新）或 `portable.zip`（便携版，提示新版本、手动替换） |
| **macOS 桌面版（预览）** | Apple Silicon | 从 [GitHub Releases](https://github.com/notnotype/neuro-book/releases) 下载 `macos-arm64.dmg` |
| **命令行 `nbook`** | Linux / macOS / Windows | 先装 [Bun](https://bun.sh) 1.4.4+，再运行下面两行，在浏览器里使用 |

```sh
bun add -g @notnotype/neuro-book
nbook
```

第一次打开会带你选主题、写作偏好和 AI 协助程度，并接上模型；每一步都能跳过，不接模型也能写。桌面版没有代码签名，首次运行请按 Release 说明放行系统提示。

**从 0.20 或更早版本升级**：世界数据换过格式。先关掉 NeuroBook，看一遍报告，再迁移；转换前会自动备份原来的世界。

```sh
nbook migrate --all --dry-run   # 只看报告，不改文件
nbook migrate --all             # 迁移应用数据与书架上的全部作品
```

`nbook migrate` 从 0.21.3 起提供，用[最新的 GitHub Release](https://github.com/notnotype/neuro-book/releases/latest)：Windows 安装版在设置里打开“在终端里能用 nbook”，就能在终端运行上面两行；也可以下载 Release 里的源码，`bun install` 之后把 `nbook` 换成 `bun packages/neuro-book/src/cli/main.ts`。npm 上的版本可能比 Release 旧，先用 `nbook --version` 看一眼。

桌面版与 `nbook` 共用数据目录。数据位置、远程访问和更多参数见[应用包文档](packages/neuro-book/scripts/app-package/README.md)。

## 写插件

<img src="docs/images/readme/mood-write.webp" align="right" width="64" alt="" />

视图、命令、设置页、编辑器、主题、Agent 工具和 Bot 预设都由插件注册，内置功能也走同一套接口。插件用 TypeScript 和 Vue 编写：

```sh
bunx -p @notnotype/nb-plugin-sdk nbooke create my-plugin
cd my-plugin && bun install
bun run build
nbook plugin install dist
```

写好的插件可以发到 GitHub Release，或上架[官方插件市场](https://market.neurobook.net)。API 与示例见 [SDK 作者文档](packages/neuro-book/plugin-sdk/README.md)。插件拥有与宿主相同的作品和本机访问权限，只安装信任来源。

## 路线图

<img src="docs/images/readme/mood-idea.webp" align="right" width="64" alt="" />

- **联机跑团**：扮演剧场的第三期，独立的跑团场景，由房主主持的多人联机（[方案](docs/proposals/rp-mode-v2.md)）。
- **创作便签与文风生态**：全书与本章两级便签，区分“给 AI 遵循”和“仅自己看”；文风可以试写、锁定版本与分享（[提案](docs/proposals/book-genesis-notes-and-style-ecosystem.md)）。
- **图像生成与视觉资产**：给立绘与插图用的配方工作台、标签库和图片管理（[提案](docs/proposals/image-generation-v1.md)）。
- **桌面端**：Linux 桌面安装包。

另有可单独使用的剧情图谱工具 `nbstory`，能按阅读位置查询小说设定且不剧透，带 CLI、网页查看器、问答与外部 Agent Skill（`bun add -g @notnotype/nb-story`，见 [nb-story](packages/nb-story/README.md)）。

## 开发者参考

<details>
<summary><strong>从源码运行与 Monorepo 包索引</strong></summary>

<br />

从源码运行：仓库根执行 `bun install`，然后进入 `packages/neuro-book` 执行 `bun run dev`。各包职责与依赖方向见 [Monorepo Module 边界](docs/modules/monorepo-boundaries.md)，开发流程见[贡献指南](CONTRIBUTING.md)，仓库现状见 [PROJECT-STATUS.md](PROJECT-STATUS.md)。

- **应用与宿主**：[NeuroBook](packages/neuro-book/README.md) · [Cosmos 个人情报工作台](packages/cosmos/AGENTS.md) · [内核 nb-runtime](packages/nb-runtime/README.md) · [两端宿主 nb-host](packages/nb-host/README.md) · [旧应用（只作参照）](packages/neuro-book-legacy/AGENTS.md)
- **界面与布局**：[nb-ui](packages/nb-ui/README.md) · [nb-layout](packages/nb-layout/README.md) · [nb-workbench-layout](packages/nb-workbench-layout/README.md) · [nb-tree](packages/nb-tree/AGENTS.md) · [nb-form](packages/nb-form/README.md) · [nb-markdown-core](packages/nb-markdown-core/README.md) · [nb-markdown](packages/nb-markdown/README.md) · [nb-agent-ui](packages/nb-agent-ui/README.md) · [nb-reader](packages/nb-reader/README.md) · [nb-workflow-ui](packages/nb-workflow-ui/README.md)
- **Agent 与模型**：[nb-harness](packages/nb-harness/README.md) · [nb-models](packages/nb-models/README.md) · [nb-page-agent](packages/nb-page-agent/README.md) · [nb-workflow](packages/nb-workflow/README.md) · [nb-profile（已停更）](packages/nb-profile/README.md) · [nb-session（已停更）](packages/nb-session/README.md)
- **世界与剧情**：[nb-canon](packages/nb-canon/README.md) · [nb-time](packages/nb-time/README.md) · [nb-tavern-card](packages/nb-tavern-card/README.md) · [nb-story](packages/nb-story/README.md) · [nb-history](packages/nb-history/README.md) · [nb-memory](packages/nb-memory/README.md)
- **插件分发与官方站**：[插件 SDK](packages/neuro-book/plugin-sdk/README.md) · [nb-plugin-format](packages/nb-plugin-format/README.md) · [官方站各包（nb-site-*）](packages/nb-site-server/AGENTS.md) · [文档站 docs-site](packages/docs-site/README.md)
- **基础与工具**：[owned-process](packages/owned-process/README.md) · [file-snapshot-cache](packages/file-snapshot-cache/README.md) · [nb-flock](packages/nb-flock/README.md) · [nb-file-lock](packages/nb-file-lock/README.md) · [neuro-book-contracts](packages/neuro-book-contracts/README.md) · [neuro-book-test-support](packages/neuro-book-test-support/README.md) · [dev-panel（nbdev）](packages/dev-panel/README.md)

</details>

<details>
<summary><strong>npm 包（<code>@notnotype</code>，已发布 14 个）</strong></summary>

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
| [`@notnotype/nb-markdown-core`](packages/nb-markdown-core/README.md) | Markdown 方言纯 TS 判据、词法底座与写作字数 |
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
