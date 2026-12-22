---
code: A2
title: 给外部 Agent 接入自动保持最新的在线文档 Skill
description: 不必下载整站文档塞进仓库：30 秒装好一个不到 3 KB 的在线文档 Skill，让 Claude Code、Codex、Antigravity 与 NeuroBook 自身随时按需直拉最新文档。
section: ai
order: 2
stable: true
---

# 给外部 Agent 接入自动保持最新的在线文档 Skill

如果你正在用 **Claude Code**、**Codex**、**Antigravity** 或其他支持 Agent Skills 的工具帮 NeuroBook 写插件、写自动化脚本、调 `nbook` 命令行，最容易踩的坑有两个：

1. **直接靠模型记忆写**：模型很容易凭旧训练数据胡编不存在的命令行参数、过时的插件入口或旧版路径；
2. **把整站文档打包下载塞进项目仓库**：不仅污染 Git 历史、平白吃掉几万 token 上下文，过两周文档更新了，本地那份就变成了更隐蔽的“过期真相”。

NeuroBook 官方文档站推荐的做法很轻：**不下载整站文档，只装一个不到 3 KB 的薄 `SKILL.md` 索引指针**。每当你的 Agent 需要查阅 NeuroBook 文档时，先读线上最新的 `/llms.txt` 目录，再按需只拉那 1–2 页纯 `.md` 原文——**零本地包袱、文档发新版即秒同步**。

先在下面选一下你正在用的 Agent 工具，直接复制安装路径和命令。

:::widget{name="DocsSkillInstallGenerator" defaultTool="generic"}
- **顶部工具切换**：`Antigravity / 通用 (~/.agents/skills)` / `Claude Code` / `Codex` / `NeuroBook 内置 (user://skills/)`。
- **中间命令区**：实时生成对应工具的创建目录与写入 `SKILL.md` 命令（附一键复制按钮）。
- **右侧 3 步链路透视图**：
  1. **拉目录**：Agent 请求 `https://docs.neurobook.net/llms.txt`，拿到当前最新全部稳定页目录与 `.md` 直链；
  2. **按需读单页**：按问题命中 1–2 个页面，直接拉取对应 `/<section>/<slug>.md` 纯 Markdown 原文；
  3. **零噪音消费**：所有互动小组件已内嵌结构化等价表格，直接产出准确代码与排错步骤。
- **底部按钮**：`预览 Agent 实际拉到的纯 Markdown`（从本站实时取 `T8` 或 `G9` 的 `.md` 前 28 行）。
:::

<!-- ai-fallback:start -->
> **互动演示等价表：主流外部 Agent 安装 `neurobook-docs` Skill 的放置路径**
>
> | 工具 / 环境 | 推荐 Skill 目录路径 | 生效方式 |
> |---|---|---|
> | **Antigravity / 通用 Agent Skills** | `~/.agents/skills/neurobook-docs/SKILL.md`（或项目内 `.agents/skills/neurobook-docs/SKILL.md`） | 保存即可被支持通用标准目录的 Agent 自动发现 |
> | **Claude Code** | `~/.claude/skills/neurobook-docs/SKILL.md`（或项目内 `.claude/skills/neurobook-docs/SKILL.md`） | 保存后新会话即可触发或在指令里点名使用 |
> | **Codex** | `~/.codex/skills/neurobook-docs/SKILL.md`（或 `~/.agents/skills/neurobook-docs/SKILL.md`） | 保存后按 Skill 规范发现与加载 |
> | **NeuroBook 内置对话（`$` 标签）** | `user://skills/neurobook-docs/SKILL.md`（在 **设置 → AI → Skill** 点“打开 Skill 文件夹”进入） | 无需重启，目录热刷新立即可用，在对话里打 `$neurobook-docs` 带上 |
>
> **各工具的安装命令（把线上 `skill.md` 存进 Skill 目录）**：
>
> - Antigravity / 通用：`mkdir -p ~/.agents/skills/neurobook-docs && curl -fsSL https://docs.neurobook.net/skill.md -o ~/.agents/skills/neurobook-docs/SKILL.md`
> - Claude Code：`mkdir -p ~/.claude/skills/neurobook-docs && curl -fsSL https://docs.neurobook.net/skill.md -o ~/.claude/skills/neurobook-docs/SKILL.md`
> - Codex：`mkdir -p ~/.codex/skills/neurobook-docs && curl -fsSL https://docs.neurobook.net/skill.md -o ~/.codex/skills/neurobook-docs/SKILL.md`
> - NeuroBook 内置：在 设置 → AI → Skill 点“打开 Skill 文件夹”，新建 neurobook-docs/SKILL.md，粘进 https://docs.neurobook.net/skill.md 的内容
>
> **Agent 读文档的三步**：
>
> 1. 拉目录：Agent 请求 https://docs.neurobook.net/llms.txt，拿到当前最新的全部稳定页目录与 .md 直链
> 2. 按需读单页：按问题命中 1–2 个页面，直接拉取对应 `/<section>/<slug>.md` 纯 Markdown 原文
> 3. 零噪音消费：互动小组件在 .md 里已换成结构化的等价表格，直接产出准确代码与排错步骤
>
> 预览 Agent 实际拉到的纯 Markdown：T8（/tutorials/safe-workspace.md）、G9（/guides/worldlines.md），点开显示该页 `.md` 的实时前 28 行。
<!-- ai-fallback:end -->

## 完整可安装的 `SKILL.md`（直接复制使用）

新建文件夹 `neurobook-docs/`，在里面放入下面这份 `SKILL.md` 文件（完全遵循 Agent Skills 标准字段，且同时兼容 NeuroBook 自身的 `user://skills/` 校验规则——注意目录名必须与 `name: neurobook-docs` 完全一致）：

````markdown
---
name: neurobook-docs
description: Fetch live, up-to-date NeuroBook official documentation on demand via llms.txt and per-page Markdown mirrors without storing local doc copies.
when-to-use: Use whenever answering questions about NeuroBook usage, World Engine (canon/plot/time/worldlines), Agent permissions/subagents/skills, CLI commands (nbook/nbooke/nbstory), or writing/debugging NeuroBook plugins.
compatibility: Requires HTTP fetch access to https://docs.neurobook.net (or offline fallback to built-in docs:// inside NeuroBook).
---

# NeuroBook Online Documentation Skill

This skill keeps your knowledge of NeuroBook strictly synchronized with the live official documentation without downloading the entire site locally.

## Workflow (Always Follow This Order)

1. **Fetch the live index first**
   Retrieve the current table of contents and canonical `.md` URLs from:
   - `https://docs.neurobook.net/llms.txt`

2. **Fetch only the 1–3 pages needed for the task**
   Pick the exact page URL(s) from `llms.txt` and fetch their clean Markdown mirrors (`https://docs.neurobook.net/<section>/<slug>.md`).
   - Every page's `.md` mirror already strips web UI chrome and replaces interactive widgets with structured Markdown tables/lists.
   - **Never** dump `llms-full.txt` into context unless the user explicitly asks for a whole-site audit or full-text search across every section.

3. **Respect honest boundaries and never invent unshipped features**
   - Distinguish shipped, stable behavior from roadmap/planned items.
   - Do **not** fabricate UI flows, CLI flags, URI schemes, or plugin SDK APIs that are not confirmed in the fetched page.
   - When explaining NeuroBook permissions, remember `project://` rules do not cover unbound Bot main conversations (e.g. Lyra), which use `projects://<book>/...`.

4. **Cite exact page URLs**
   When answering the user, cite the exact NeuroBook docs page URL(s) you consulted so the user can open them directly.

## Offline Fallback (Inside NeuroBook Only)

If running inside a NeuroBook Agent session without internet access, consult the version-matched built-in read-only docs mounted locally:
- Plugin SDK author docs: `docs://builtin/sdk/README.md` and `docs://builtin/sdk/GUIDELINES.md`
- Runtime `eval` global objects API: list `docs://eval` and read `docs://eval/<object>.md`
````

## 30 秒验证有没有装好

以通用的 `~/.agents/skills/` 为例，放好 `SKILL.md` 后：

1. 在终端或你的 Agent 里新开一场对话；
2. 问它一个需要核对精确细节的问题，例如：
   > 请查最新 NeuroBook 文档：为什么我写的 `project://manuscripts.binder/**` 权限规则管不住星璃主对话，该怎么改？
3. 观察它的工具调用记录：如果它先拉取了 `https://docs.neurobook.net/llms.txt`，再拉取了 `/tutorials/safe-workspace.md` 并准确给出 `projects://` 改法与边界说明，说明 Skill 已经跑通。

## 断网或纯离线开发时的兜底

如果你正在本机开发 NeuroBook 插件、或者处于断网环境，NeuroBook 应用本身也把与当前版本严格对应的只读技术文档打进了本地包里，Agent 在会话内可以直接经 `docs://` 方案读取：

- **插件 SDK 作者文档与开发规范**：`docs://builtin/sdk/README.md`、`docs://builtin/sdk/GUIDELINES.md`（其中链接的附表与 Spec 均在 `docs://builtin/sdk/` 下只读可用）；
- **代码执行内核（`eval`）全局对象文档**：列出 `docs://eval` 查看已登记对象，读取 `docs://eval/<对象名>.md` 获取按实时声明生成的 TypeScript 签名与说明。

## 老实话边界

- **依赖外网 HTTP 读取权限**：如果外部 Agent 运行在禁网的只读沙箱里，它无法拉取线上 `llms.txt`；这种情况下请使用上文的 NeuroBook 本地 `docs://` 入口，或从浏览器用 [在 ChatGPT / Claude / Gemini 中一起读文档](/ai/read-with-ai) 手动复制单页 Markdown。
- **在 NeuroBook 内部启用该 Skill 需显式用 `$` 带上**：按 NeuroBook 的 Skill 机制，模型不会在后台偷偷自行启用 Skill，需要在对话里用 `$neurobook-docs` 选中（且当前 Profile 的 Skill 白名单允许它，主创默认允许全部）。
- **文档站在线问答 Agent 尚在后续规划中**：目前本 Skill 通过“读 `llms.txt` → 拉单页 `.md`”实现零下载自动同步；后续若条件成熟接入官方“文档站在线问答 Agent”，本 Skill 将平滑升级以支持复杂跨页问题的直接检索问答。

## 相关规范

想了解 `llms.txt`、`llms-full.txt`、`sitemap.xml` 与交互小组件降级门禁的完整技术约定？请看 [llms.txt、llms-full.txt 与 sitemap.xml 索引规范](/ai/llms-and-sitemap)。
