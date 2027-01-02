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
| **Windows 桌面版** | Windows 10 / 11 x64 | 前往 [Latest Release](https://github.com/notnotype/neuro-book/releases/latest) 下载 `Setup.zip`（安装版，自动更新）或 `portable.zip`（便携版） |
| **macOS 桌面版（预览）** | Apple Silicon (`arm64`) | 前往 [Latest Release](https://github.com/notnotype/neuro-book/releases/latest) 下载 `macos-arm64.dmg` |
| **命令行 `nbook`** | Linux / macOS / Windows | 安装 [Bun](https://bun.sh) 1.4.4+，运行下方两行命令在浏览器中使用 |

```sh
bun add -g @notnotype/neuro-book
nbook
```

**三步开始写作**：① 下载桌面版或运行 `nbook` → ② 选一套顺眼的主题，新建或打开本地文件夹作品（正文为标准 Markdown，随时带走）→ ③ 按需接入 DeepSeek / Anthropic / OpenRouter / 本机模型或外部 Agent（每一步都可跳过，不接模型也能正常写）。

> [!NOTE]
> **canary 阶段（`0.21.x`）**：日常写作已可用，界面与接口仍会演进，升级前请留一份作品备份；桌面版暂未做代码签名，首次打开请按 Release 说明放行系统提示。Agent 与 Codex 以你的系统用户身份运行，重要作品建议配合 Git 保护。

<details>
<summary>从 0.20 或更早版本升级（数据迁移命令）与数据目录说明</summary>

世界数据在 `0.21.x` 换过格式，请先关闭 NeuroBook 再执行（转换前自动备份原数据；`nbook migrate` 自 `0.21.3` 起提供，建议优先使用 [Latest Release](https://github.com/notnotype/neuro-book/releases/latest)）：

```sh
nbook migrate --all --dry-run   # 先看报告，不改文件
nbook migrate --all             # 迁移应用数据与书架上的全部作品
```

Windows 安装版可在设置中开启「在终端里能用 nbook」。桌面版与 `nbook` 共用数据目录，远程访问与更多参数见[应用包文档](packages/neuro-book/scripts/app-package/README.md)。

</details>

## 看懂核心体验

<table>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/inline-ai-dark.webp" /><img src="docs/images/readme/inline-ai.webp" width="100%" alt="写作景与稿上行内改写" /></picture>
<strong>写作景与稿上改写</strong><br />
实体高亮与伏笔行下标注随正文显示，右侧「本章剧情」收拢粗纲、节拍、细纲、人物与伏笔；选中段落按 <code>Ctrl/Cmd+J</code> 稿上逐字对照改写，也能一键切入禅模式专注码字。
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/world-engine-dark.webp" /><img src="docs/images/readme/world-engine.webp" width="100%" alt="世界引擎与人物档案卡" /></picture>
<strong>世界引擎与设定图鉴</strong><br />
只记“第 2 章发生的变化”，人物数值、外貌、持有物与关系自动随章节重算；点开数值可溯源正文原句，支持双章并排对比与世界观图鉴墙总览。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/story-timeline-dark.webp" /><img src="docs/images/readme/story-timeline.webp" width="100%" alt="自定义历法与多世界线时间轴" /></picture>
<strong>因果、编排与故事时间轴</strong><br />
剧情拆拍连成因果网并排入章节，自定义历法与模糊时间（如“三天后”）自动校验冲突；伏笔轴、知情表、待定约束与回溯/IF 世界线全部联动。
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/agent-dark.webp" /><img src="docs/images/readme/agent.webp" width="100%" alt="同伴星璃与 Agent 协作" /></picture>
<strong>同伴星璃、Agent 与完整 IDE</strong><br />
「星璃 · Lyra」与自建 Bot 先查设定与剧情账再给建议，内置官方 Codex 视图并支持 MCP / <code>nbook</code> 接入外部 Agent；点顶栏 <code>IDE</code> 一键无损切回完整文件树与分栏。
</td>
</tr>
</table>

<details>
<summary><strong>展开查看更多能力与实机截图（五景切换 · 因果网 · 伏笔轴 · 知情表 · Codex · 扮演剧场 · 书房与导出）</strong></summary>

- **五景与完整 IDE**：写作、设定、因果、编排、Agent 与实验性扮演六大视图，米黄 / 缃黄 / 书房 / macOS 多套亮暗主题。
- **写前简报与写后体检**：动笔前汇总在场人物、秘密与称谓；写完后对着剧情账自动揪出穿帮、提前泄底与漏记事实。
- **扮演剧场（实验性）**：导入 SillyTavern 文字卡，支持分叉、存档、程序掷骰与沙箱互动界面，满意段落可直接收编进正文或设定。
- **书房、AI 扫榜与导出**：字数追踪、网文榜单采风与黄金三章对照，随时导出标准 EPUB 电子书、Markdown 或纯文本（自动剥离私密批注）。

| 因果网 | 伏笔轴 |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/causal-net-dark.webp" /><img src="docs/images/readme/causal-net.webp" width="100%" alt="因果网" /></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/foreshadowing-dark.webp" /><img src="docs/images/readme/foreshadowing.webp" width="100%" alt="伏笔轴" /></picture> |
| **Codex 视图** | **书房首页** |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/codex-dark.webp" /><img src="docs/images/readme/codex.webp" width="100%" alt="Codex 视图" /></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/bookshelf-dark.webp" /><img src="docs/images/readme/bookshelf.webp" width="100%" alt="书房首页" /></picture> |

</details>

## 为什么选 NeuroBook

| | Markdown 编辑器 | AI 聊天框 | NeuroBook |
| --- | --- | --- | --- |
| **设定** | 静态文档，改了剧情要自己回去改 | 塞进提示词，写长了就挤掉 | 随剧情演变，选任意一章即见那时状态 |
| **前后一致** | 靠搜索和记性 | 靠模型猜 | 因果、伏笔、时间、知情都有账，矛盾会标出来 |
| **AI 能做什么** | 通常没有 | 给一段文字，自己粘贴 | 读写正文与设定、查账、稿上改写、跑命令、派子代理 |
| **作品在哪** | 你的硬盘 | 服务商对话记录里 | 你的硬盘（标准 Markdown，随时可带走） |

## 插件、社区与开源

- **插件扩展**：视图、主题、编辑器、Agent 工具与 Bot 预设均走统一插件接口，可上架[官方插件市场](https://market.neurobook.net)（见 [SDK 文档](packages/neuro-book/plugin-sdk/README.md)）；另有独立剧情图谱工具 [`nbstory`](packages/nb-story/README.md)（`bun add -g @notnotype/nb-story`）。
- **交流与反馈**：[Discord](https://discord.gg/bSQB7mNpHB) · QQ 讨论群 `287447372` · [LINUX DO](https://linux.do/) · 欢迎通过[贡献指南](CONTRIBUTING.md)参与开发，或发邮件至 `notnotype@gmail.com` 申请加入核心项目组。

<details>
<summary>开发者参考、路线图与旧版本（0.10.x）</summary>

- **从源码运行**：仓库根执行 `bun install`，进入 `packages/neuro-book` 执行 `bun run dev`；模块边界见 [Monorepo Module 边界](docs/modules/monorepo-boundaries.md)，进度见 [PROJECT-STATUS.md](PROJECT-STATUS.md)，插件脚手架：`bunx -p @notnotype/nb-plugin-sdk nbooke create my-plugin`。
- **路线图**：[联机跑团](docs/proposals/rp-mode-v2.md) · [创作便签与文风生态](docs/proposals/book-genesis-notes-and-style-ecosystem.md) · [图像生成与视觉资产](docs/proposals/image-generation-v1.md) · Linux 桌面安装包。
- **已发布 npm 包（`@notnotype`，14 个）**：`@notnotype/neuro-book`、`nb-plugin-sdk`、`nb-story`、`nb-harness`、`nb-runtime`、`nb-ui`、`nb-agent-ui`、`nb-form`、`nb-markdown-core`、`nb-markdown`、`nb-layout`（MIT）、`nb-flock` 等。
- **旧版本（0.10.x）**：不再维护，见 [Releases](https://github.com/notnotype/neuro-book/releases) 或历史标签 [`v0.10.2`](https://github.com/notnotype/neuro-book/tree/v0.10.2-canary.20260908.091411Z.2e86c254)。

</details>

**许可证**：采用 [AGPL-3.0-only](LICENSE) 开源（`packages/nb-layout` 采用 [MIT](packages/nb-layout/LICENSE)）；你用 NeuroBook 创作的作品版权完全归你所有，不适用 AGPL。品牌名称、标志与看板娘「星璃 · Lyra」保留所有权利，详见 [BRAND.md](BRAND.md)。Copyright © 2026 notnotype。
