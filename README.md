<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/neurobook-lockup-horizontal-reversed.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/neurobook-lockup-horizontal-badge.svg" />
  <img src="docs/images/readme/neurobook-lockup-horizontal-badge.svg" width="340" alt="NeuroBook" />
</picture>

**From words to world.**

写长篇小说的本地创作 IDE — 正文、设定、剧情与 AI，在同一部作品里。

[![下载桌面版](https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD%E6%A1%8C%E9%9D%A2%E7%89%88-Win%20%2F%20macOS-871222?style=for-the-badge&logo=github&logoColor=white)](https://github.com/notnotype/neuro-book/releases/latest)
[![CLI 一键启动](https://img.shields.io/badge/CLI%20%E4%B8%80%E9%94%AE%E5%90%AF%E5%8A%A8-nbook-2E211B?style=for-the-badge&logo=bun&logoColor=white)](#下载与快速上手)
[![官网与文档](https://img.shields.io/badge/%E5%AE%98%E7%BD%91%E4%B8%8E%E6%96%87%E6%A1%A3-neurobook.net-5C4D42?style=for-the-badge)](https://neurobook.net/)
[![Discord 社区](https://img.shields.io/badge/Discord-%E5%8A%A0%E5%85%A5%E7%A4%BE%E5%8C%BA-5865F2?style=for-the-badge&logo=discord&logoColor=white)](https://discord.gg/bSQB7mNpHB)

[![Release](https://img.shields.io/github/v/release/notnotype/neuro-book?include_prereleases&label=release&style=flat-square)](https://github.com/notnotype/neuro-book/releases/latest)
[![npm](https://img.shields.io/npm/v/@notnotype/neuro-book?label=npm&style=flat-square)](https://www.npmjs.com/package/@notnotype/neuro-book)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL--3.0-blue?style=flat-square)](LICENSE)
![QQ Group](https://img.shields.io/badge/QQ%E7%BE%A4-287447372-12B7F5?style=flat-square&logo=qq&logoColor=white)
&nbsp;·&nbsp; **简体中文** · [English](README.en.md)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/hero-desk-zh-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/hero-desk-zh.webp" />
  <img src="docs/images/readme/hero-desk-zh.webp" width="100%" alt="NeuroBook 封面：把一整部长篇，装进一张干净的书桌（From words to world.）—— 新版写作场景里的暖白/深墨稿纸带实体高亮与伏笔行下标注，左侧为章节目录，右侧为本章剧情五页签面板" />
</picture>

</div>

## 下载与快速上手

| 方式 | 适用平台 | 立即获取 |
| --- | --- | --- |
| **Windows 桌面版** | Windows 10 / 11 x64 | 前往 [Latest Release](https://github.com/notnotype/neuro-book/releases/latest) 下载 `Setup.zip`（安装版，自动更新）或 `portable.zip`（便携版，提示新版本、手动替换） |
| **macOS 桌面版（预览）** | Apple Silicon (`arm64`) | 前往 [Latest Release](https://github.com/notnotype/neuro-book/releases/latest) 下载 `macos-arm64.dmg` |
| **命令行 `nbook`** | Linux / macOS / Windows | 安装 [Bun](https://bun.sh) 1.4.4+，运行下方两行命令在浏览器中使用 |

```sh
bun add -g @notnotype/neuro-book
nbook
```

**三步开始写作**：① 下载桌面版或运行 `nbook` → ② 选一套顺眼的主题、写作偏好与 AI 协助程度，新建或打开本地文件夹作品（正文为普通 Markdown，随时带走）→ ③ 按需接入 DeepSeek / Anthropic / OpenRouter / 本机模型或外部 Agent（每一步都可跳过，不接模型也能正常写）。

> [!NOTE]
> **canary 阶段（`0.21.x`）**：日常写作已经可用，界面与接口仍会演进，升级前请留一份作品备份；接下来做什么见[路线图](#插件开发者与路线图)。桌面版暂未做代码签名，Windows 与 macOS 首次打开请按 Release 说明放行系统提示。

<details>
<summary>从 0.20 或更早版本升级（数据迁移命令）、终端开关与数据目录说明</summary>

世界数据在 `0.21.x` 换过格式。请先关闭 NeuroBook，看一遍报告再迁移（转换前会自动备份原数据）：

```sh
nbook migrate --all --dry-run   # 只看报告，不改文件
nbook migrate --all             # 迁移应用数据与书架上的全部作品
```

- `nbook migrate` 自 `0.21.3` 起提供，建议优先使用[最新的 GitHub Release](https://github.com/notnotype/neuro-book/releases/latest)；npm 上的版本可能比 Release 旧，先用 `nbook --version` 看一眼。
- Windows 安装版（不含便携版）可在设置里开启「在终端里能用 nbook」，之后即可直接在终端运行上面两行命令；也可以下载 Release 里的源码，`bun install` 后把 `nbook` 换成 `bun packages/neuro-book/src/cli/main.ts`。
- 桌面版与 `nbook` 共用数据目录。数据位置、远程访问和更多参数见[应用包文档](packages/neuro-book/scripts/app-package/README.md)。

</details>

## 看懂核心体验

<table>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/inline-ai-dark.webp" /><img src="docs/images/readme/inline-ai.webp" width="100%" alt="写作景与稿上行内改写" /></picture>
<strong>写作景与稿上改写</strong><br />
实体高亮（点击直达档案）与伏笔、知情行下标注随正文显示，右侧「本章剧情」收拢粗纲、节拍、细纲、人物与伏笔；选中段落按 <code>Ctrl/Cmd+J</code> 稿上逐字对照改写，也能一键切入禅模式专注码字。
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/world-engine-dark.webp" /><img src="docs/images/readme/world-engine.webp" width="100%" alt="世界引擎与人物档案卡" /></picture>
<strong>世界引擎与设定图鉴</strong><br />
只记“第 2 章发生的变化”，人物数值、外貌、持有物与关系自动随章节重算；点开数值可溯源正文原句并就地修改或撤销，支持双章并排对比与世界观图鉴墙总览。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/story-timeline-dark.webp" /><img src="docs/images/readme/story-timeline.webp" width="100%" alt="自定义历法与多世界线时间轴" /></picture>
<strong>因果、编排与故事时间轴</strong><br />
剧情拆拍连成因果网并排入章节，支持按发生或讲述顺序对照；自定义历法与模糊时间（如“霜月 5 日清晨”“三天后”）自动校验冲突，联动伏笔轴、知情表、目标表、待定约束与回溯/分支/梦境/IF 世界线。
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/agent-dark.webp" /><img src="docs/images/readme/agent.webp" width="100%" alt="同伴星璃与 Agent 协作" /></picture>
<strong>同伴星璃、Agent 与完整 IDE</strong><br />
「星璃 · Lyra」与自建 Bot 先查设定与剧情账再给建议，内置官方 Codex 视图并支持 MCP / <code>nbook</code> 接入外部 Agent；点顶栏 <code>IDE</code> 一键无损切回文件树、分栏与底部面板，标签与光标原位不动。
</td>
</tr>
</table>

<details>
<summary><strong>展开查看更多能力与全部实机截图（五景动图 · 世界引擎动图 · 因果网 · 伏笔轴 · 知情表 · Codex · 扮演剧场 · 书房与导出）</strong></summary>

<br />

- **五景与完整 IDE**：写作、设定、因果、编排、Agent 与实验性扮演六大视图，米黄 / 缃黄 / 书房 / macOS 多套亮暗主题；切到完整 IDE 时打开的标签与光标保持原位。
- **世界引擎与故事时间**：世界观图鉴墙按人物、组织、地点、物品与伏笔汇总全部设定与牵涉剧情数；历法编辑器提供真月历与年历视图，月份、闰年、纪年与时段均可逐项自定义，保存前提示受影响句子；只有范围的模糊日期画成一段、不替你编日期，冲突时写明差多少、改哪句能对上。
- **写前简报、多版试写与写后体检**：动笔前一键整理本章在场人物、秘密、称谓、伏笔与约束，支持多版试写与翻看对比；写完后一键把正文对上本章节拍，或让 AI 对照剧情账揪出穿帮、提前泄底与漏记事实并附正文原句。
- **扮演剧场（实验性）**：导入 SillyTavern 文字卡，与主持一回合一回合地演，支持重来、改写、分叉、存档与程序掷骰；右侧「此刻」记录时间、地点、在场人物与状态，不知道秘密的人不会说破；满意段落可直接收编成正文或设定。卡内外部链接与脚本导入时自动剥离并报告，自带互动界面仅在断网沙箱运行、权限逐项允许。
- **书房、开书星海、AI 扫榜与导出**：书房展示今日字数、最近写到段落与作品卡片；新书可从模板起步，或在题材星海与星璃一起定下书名、世界与人物（试行）。顶栏可开 **AI 扫榜（扫榜采风）**，采集网文公开榜单、查看题材热度与新书机会、对照黄金三章开篇，并按赛道立项或交给 Agent 研读（仅限本机研究使用）。支持按全书、选定章节或当前章节导出标准 EPUB（含封面、扉页、分卷与首行缩进版式）、Markdown 或纯文本，自动剥离私密批注，也可通过插件扩展导出格式。

<table>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/scenes-dark.gif" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/scenes.gif" /><img src="docs/images/readme/scenes.gif" width="100%" alt="五景切换与一键换到完整 IDE" /></picture>
<strong>五景切换与完整 IDE</strong>：写作、设定、因果、编排、Agent 依次切换再换到 IDE，打开的标签原位不动。
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/world-engine-timeline-dark.gif" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/world-engine-timeline.gif" /><img src="docs/images/readme/world-engine-timeline.gif" width="100%" alt="世界引擎随章节自动重算与溯源" /></picture>
<strong>世界引擎逐章重算</strong>：逐章切换人物档案卡，数值自动重算，点开存款可溯源每一笔变动的正文来历。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/causal-net-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/causal-net.webp" /><img src="docs/images/readme/causal-net.webp" width="100%" alt="因果网：一拍一张卡，箭头连着前因与后果" /></picture>
<strong>因果网</strong>：一拍一张卡，按先后分列排开并连接前因后果，支持与编排并排对照。
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/foreshadowing-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/foreshadowing.webp" /><img src="docs/images/readme/foreshadowing.webp" width="100%" alt="伏笔轴：在同一条章节坐标上标出埋下、呼应与收回" /></picture>
<strong>伏笔轴</strong>：追踪每条伏笔在哪一章埋下、呼应、收回，以及多久没提。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/knowledge-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/knowledge.webp" /><img src="docs/images/readme/knowledge.webp" width="100%" alt="知情表：列出各人物从哪一章起、怎样知道秘密以及读者知情程度" /></picture>
<strong>知情表</strong>：记录谁从哪一章起知道、谁误信、以及读者知道多少。
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/codex-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/codex.webp" /><img src="docs/images/readme/codex.webp" width="100%" alt="Codex 视图：在 NeuroBook 里与官方 Codex 对话" /></picture>
<strong>Codex 视图</strong>：使用你自己的官方 Codex 直接在作品目录干活，可选模型、看额度，与你的 Codex 记忆隔离。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/roleplay-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/roleplay.webp" /><img src="docs/images/readme/roleplay.webp" width="100%" alt="扮演剧场：与主持回合互动，右侧列出时间、地点、在场人物与状态" /></picture>
<strong>扮演剧场（实验性）</strong>：中间与主持回合互动，右侧「此刻」追踪时间、地点、在场的人与状态。
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/bookshelf-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/bookshelf.webp" /><img src="docs/images/readme/bookshelf.webp" width="100%" alt="书房首页：今日字数、最近写到的段落与作品卡片" /></picture>
<strong>书房首页</strong>：今日字数、最近写到的段落、作品卡片与顶栏 AI 扫榜采风入口。
</td>
</tr>
</table>

</details>

## 为什么选 NeuroBook

NeuroBook 把软件工程里应对“改一处、牵全身”的方法，对应到长篇写作早有的概念上：作品是你硬盘上的普通 Markdown 文件夹，设定与剧情走事件溯源世界引擎，全部内置与扩展功能走同一套插件接口。

| | Markdown 编辑器 | AI 聊天框 | NeuroBook |
| --- | --- | --- | --- |
| **设定** | 静态文档，改了剧情要自己回去改 | 塞进提示词，写长了就挤掉 | 随剧情演变，选任意一章即见那时状态 |
| **前后一致** | 靠搜索和记性 | 靠模型猜 | 因果、伏笔、时间、知情都有账，矛盾会标出来 |
| **AI 能做什么** | 通常没有 | 给一段文字，自己粘贴 | 读写正文与设定、查账、稿上改写、跑命令、派子代理 |
| **作品在哪** | 你的硬盘 | 服务商对话记录里 | 你的硬盘（标准 Markdown，随时可带走） |

<details>
<summary><strong>为什么这么设计：软件工程 × 创意写作对照表（9 项核心映射）</strong></summary>

<br />

长篇小说和大型软件有同一个难处：改动一处，影响散在各处。NeuroBook 把软件工程里管这件事的办法，对到写作早就有的概念上：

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

</details>

## 插件、开发者与路线图

- **一切皆插件**：视图、命令、设置页、编辑器、主题、Agent 工具与 Bot 预设均走统一插件接口，可上架[官方插件市场](https://market.neurobook.net)（见 [SDK 作者文档](packages/neuro-book/plugin-sdk/README.md)）。
- **模型自选与外部 Agent**：支持 DeepSeek、Anthropic、OpenRouter、OpenAI 兼容接口、Ollama / LM Studio 本机模型与 ChatGPT 账号登录试用；支持内置官方 Codex 视图，以及经 MCP 或 `nbook` 接入 Claude Code 等外部 Agent。
- **独立工具与路线图**：另有可单独使用的无剧透剧情图谱工具 [`nbstory`](packages/nb-story/README.md)（`bun add -g @notnotype/nb-story`，带 CLI、网页查看器、问答与外部 Agent Skill）；后续规划包括联机跑团、创作便签与文风生态、图像生成与 Linux 桌面安装包。

<details>
<summary><strong>写插件指南、外部 Agent / MCP 接入与安全边界</strong></summary>

<br />

### 写插件

视图、命令、设置页、编辑器、主题、Agent 工具和 Bot 预设都由插件注册，内置功能也走同一套接口。插件用 TypeScript 和 Vue 编写：

```sh
bunx -p @notnotype/nb-plugin-sdk nbooke create my-plugin
cd my-plugin && bun install
bun run build
nbook plugin install dist
```

写好的插件可以发到 GitHub Release，或上架[官方插件市场](https://market.neurobook.net)。API 与示例见 [SDK 作者文档](packages/neuro-book/plugin-sdk/README.md)。插件拥有与宿主相同的作品和本机访问权限，只安装信任来源。

### 模型、外部 Agent / MCP 与自用订阅

- **内置写作助手与 Bot**：可读写正文、设定与剧情，也能写代码、操作本机文件、运行终端命令；「星璃 · Lyra」与自建 Bot 有各自的人设与记忆，可同时开多场对话并派活给子代理。
- **模型自选**：支持 DeepSeek、Anthropic、OpenRouter 等服务商、兼容 OpenAI 接口的中转站，以及 Ollama、LM Studio 等本机模型；选模型按角色优先并可调思考深度，也可试用 ChatGPT 账号登录。
- **外部 Agent 与自用订阅**：内置外部 Agent 设置页与底部状态栏额度查看；官方 Codex 视图可直接在作品目录干活、选模型、看额度，并与你原有的 Codex 记忆互相隔离；Codex、Claude Code 等外部 Agent 也可经 MCP 或 `nbook` 命令读写同一部作品。

> [!IMPORTANT]
> Agent 与 Codex 以你的系统用户身份运行，审批分两档：默认「都放手」，想先看再动可在输入框旁切到「执行前先问」。注意「执行前先问」管不到 Codex 自带的命令和改文件。重要作品请用 Git 或定期备份保护。

</details>

<details>
<summary><strong>开发者参考（源码运行、Monorepo 全包索引、14 个 npm 包全表）、路线图与旧版本（0.10.x）</strong></summary>

<br />

### 路线图

- **联机跑团**：扮演剧场的第三期，独立的跑团场景，由房主主持的多人联机（[方案](docs/proposals/rp-mode-v2.md)）。
- **创作便签与文风生态**：全书与本章两级便签，区分“给 AI 遵循”和“仅自己看”；文风可以试写、锁定版本与分享（[提案](docs/proposals/book-genesis-notes-and-style-ecosystem.md)）。
- **图像生成与视觉资产**：给立绘与插图用的配方工作台、标签库和图片管理（[提案](docs/proposals/image-generation-v1.md)）。
- **桌面端**：Linux 桌面安装包。

### 从源码运行与 Monorepo 包索引

从源码运行：仓库根执行 `bun install`，然后进入 `packages/neuro-book` 执行 `bun run dev`。各包职责与依赖方向见 [Monorepo Module 边界](docs/modules/monorepo-boundaries.md)，开发流程见[贡献指南](CONTRIBUTING.md)，仓库现状见 [PROJECT-STATUS.md](PROJECT-STATUS.md)。

- **应用与宿主**：[NeuroBook](packages/neuro-book/README.md) · [Cosmos 个人情报工作台](packages/cosmos/AGENTS.md) · [内核 nb-runtime](packages/nb-runtime/README.md) · [两端宿主 nb-host](packages/nb-host/README.md) · [旧应用（只作参照）](packages/neuro-book-legacy/AGENTS.md)
- **界面与布局**：[nb-ui](packages/nb-ui/README.md) · [nb-layout](packages/nb-layout/README.md) · [nb-workbench-layout](packages/nb-workbench-layout/README.md) · [nb-tree](packages/nb-tree/AGENTS.md) · [nb-form](packages/nb-form/README.md) · [nb-markdown-core](packages/nb-markdown-core/README.md) · [nb-markdown](packages/nb-markdown/README.md) · [nb-agent-ui](packages/nb-agent-ui/README.md) · [nb-reader](packages/nb-reader/README.md) · [nb-workflow-ui](packages/nb-workflow-ui/README.md)
- **Agent 与模型**：[nb-harness](packages/nb-harness/README.md) · [nb-models](packages/nb-models/README.md) · [nb-page-agent](packages/nb-page-agent/README.md) · [nb-workflow](packages/nb-workflow/README.md) · [nb-profile（已停更）](packages/nb-profile/README.md) · [nb-session（已停更）](packages/nb-session/README.md)
- **世界与剧情**：[nb-canon](packages/nb-canon/README.md) · [nb-time](packages/nb-time/README.md) · [nb-tavern-card](packages/nb-tavern-card/README.md) · [nb-story](packages/nb-story/README.md) · [nb-history](packages/nb-history/README.md) · [nb-memory](packages/nb-memory/README.md)
- **插件分发与官方站**：[插件 SDK](packages/neuro-book/plugin-sdk/README.md) · [nb-plugin-format](packages/nb-plugin-format/README.md) · [官方站各包（nb-site-*）](packages/nb-site-server/AGENTS.md) · [文档站 docs-site](packages/docs-site/README.md)
- **基础与工具**：[owned-process](packages/owned-process/README.md) · [file-snapshot-cache](packages/file-snapshot-cache/README.md) · [nb-flock](packages/nb-flock/README.md) · [nb-file-lock](packages/nb-file-lock/README.md) · [neuro-book-contracts](packages/neuro-book-contracts/README.md) · [neuro-book-test-support](packages/neuro-book-test-support/README.md) · [dev-panel（nbdev）](packages/dev-panel/README.md)

### 已发布 npm 包（`@notnotype`，14 个）

均发布在 npm 的 `@notnotype` 命名空间下，许可证 AGPL-3.0-only，nb-layout 例外（MIT）。应用与 SDK 发构建产物（[ADR 0033](docs/adr/0033-app-delivered-as-built-npm-package.md)），nb-layout 发编译产物、宿主为 Vue 3 加 Vite 且不限 Bun；其余以源码发布、运行于 Bun（[ADR 0029](docs/adr/0029-workspace-packages-publish-source-to-npm.md)）。

| 包 | 内容 |
| --- | --- |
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

### 旧版本（0.10.x）

0.10.x（Windows 免安装包、NeuroBook Manager、Docker）见 [Releases](https://github.com/notnotype/neuro-book/releases)，不再维护；当时的文档已从主分支移除，可在历史标签 [`v0.10.2`](https://github.com/notnotype/neuro-book/tree/v0.10.2-canary.20260908.091411Z.2e86c254) 或 Git 历史中查看。

</details>

## 社区、贡献与开源

- **交流与反馈**：[LINUX DO](https://linux.do/) · 💬 [Discord](https://discord.gg/bSQB7mNpHB) · 🐧 QQ 讨论群（有猫娘）：`287447372` —— 提建议、报问题，或聊聊正在写的书都欢迎。
- **参与贡献**：请先阅读[贡献指南](CONTRIBUTING.md)。

> [!NOTE]
> **加入 NeuroBook 项目组，成为核心开发者**
>
> 有兴趣长期参与的话欢迎加入项目组，不一定需要会写代码，深度用户同样欢迎。招募方向：
> - **提示词与创作工作流**：打磨审稿、大纲梳理、设定维护等辅助流程
> - **前端与视觉设计**：工作台细节、主题与插件 UI
> - **社区与内容**：社区维护、文档教程、测试与长篇真实使用反馈
>
> 申请方式：发邮件至 `notnotype@gmail.com`

**许可证与品牌**：NeuroBook 是采用 [GNU Affero General Public License v3.0（仅此版本）](LICENSE)（SPDX：`AGPL-3.0-only`）的自由开源软件，允许使用、研究、修改、分发和商业使用；分发修改版或通过网络向用户提供修改版服务时，需依照 AGPLv3 提供对应源代码。用户使用 NeuroBook 创作、编辑或发表的原创作品不会仅因使用本软件而自动适用 AGPL；独立第三方组件继续适用各自许可证；布局库 `packages/nb-layout`（`@notnotype/nb-layout`）例外，采用 [MIT](packages/nb-layout/LICENSE)（[ADR 0054](docs/adr/0054-nb-layout-general-library.md)）。NeuroBook 的名称、标志与看板娘「星璃 · Lyra」不在 AGPL 内，保留所有权利，如实提及、非商业二创及分叉替换规则见 [BRAND.md](BRAND.md)。Copyright © 2026 notnotype。

## Star History

<a href="https://www.star-history.com/?repos=notnotype%2Fneuro-book&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=notnotype/neuro-book&type=date&theme=dark&legend=top-left&sealed_token=ago-VvdvFFQoL3gwjchdv-mcsM5c6Jq5jL8IHxVu4HwYL6d45RujQKDxAzgV-pzxLGddtmU92wJo44_ZhFx-zOI0MXUc46jN6Dq27ZwiLyXfoBdUYSJlVQ" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=notnotype/neuro-book&type=date&legend=top-left&sealed_token=ago-VvdvFFQoL3gwjchdv-mcsM5c6Jq5jL8IHxVu4HwYL6d45RujQKDxAzgV-pzxLGddtmU92wJo44_ZhFx-zOI0MXUc46jN6Dq27ZwiLyXfoBdUYSJlVQ" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=notnotype/neuro-book&type=date&legend=top-left&sealed_token=ago-VvdvFFQoL3gwjchdv-mcsM5c6Jq5jL8IHxVu4HwYL6d45RujQKDxAzgV-pzxLGddtmU92wJo44_ZhFx-zOI0MXUc46jN6Dq27ZwiLyXfoBdUYSJlVQ" />
 </picture>
</a>
