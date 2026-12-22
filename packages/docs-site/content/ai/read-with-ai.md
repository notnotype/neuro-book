---
code: A1
title: 在 ChatGPT / Claude / Gemini 中一起读文档
description: 用好每一页顶部的 4 个 AI 协作按钮：一键复制纯 Markdown、直接带进 ChatGPT / Claude，以及在 Gemini 里怎么最顺手地贴入提问。
section: ai
order: 1
stable: true
---

# 在 ChatGPT / Claude / Gemini 中一起读文档

遇到卡壳的配置、报错或世界引擎规则，很多人习惯直接截一张网页图，或者全选网页连着侧栏目录、页脚一起粘进聊天框——结果贴进去一堆导航乱码，网页里的交互小组件更是变成空白，AI 只能靠猜胡编旧版本写法。

NeuroBook 官方文档站的每一页顶部，都准备了 **4 个 AI 协作按钮**，并且每一页背后都配好了**剥离页面噪音、把互动小组件自动折成结构化表格**的纯 Markdown 版本。

先在下面试按这 4 颗按钮，看清楚每一颗真实会做什么。

:::widget{name="AiDocToolbarPreview" samplePage="/tutorials/safe-workspace"}
- **展示**：还原文档页右上角的 4 颗真实按钮——`复制 Markdown`、`在 ChatGPT 打开`、`在 Claude 打开`、`在 Gemini 打开`。
- **交互**：
  - 点 **复制 Markdown**：右侧预览区弹出当前页纯净 `.md` 文本（所有 `:::widget` 已自动替换为内置等价表格），提示“已复制纯 Markdown”；
  - 点 **在 ChatGPT 打开** / **在 Claude 打开**：展示拼接好的带查询参数链接与自动带入的预设提问词（含本页 `.md` 直链），另给一个真正打开的链接；
  - 点 **在 Gemini 打开**：复制整页 Markdown，并高亮实话提示条——“Gemini 网页端暂不支持 URL 预填提示词：已把本页 Markdown 复制到剪贴板，切到新标签页按 Ctrl+V / Cmd+V 即可发送”。
:::

<!-- ai-fallback:start -->
> **互动演示等价表：文档页顶 4 个 AI 按钮的真实行为对比（示例页 `/tutorials/safe-workspace`）**
>
> | 按钮 | 实际触发动作 | 适合什么场景 | 需要手动粘贴吗 |
> |---|---|---|---|
> | **复制 Markdown** | 把当前页面的纯净 `.md` 正文（含交互小组件的等价 Markdown 表格/清单）直接写入剪贴板 | 任何网页 AI、本机客户端、或直接粘给 NeuroBook 里的星璃；**最稳、不受目标 AI 联网限制** | 需要自己粘到目标对话框 |
> | **在 ChatGPT 打开** | 打开 `chat.openai.com/?hint=search&q=…`，地址里预填一句提示词，提示词带着本页 `.md` 链接 | 想让联网版 ChatGPT 直接读这一页并继续追问 | 不需要，回车即发 |
> | **在 Claude 打开** | 打开 `claude.ai/new?q=…`，地址里预填同一句提示词 | 想让支持网页读取的 Claude 直接按本页文档解答 | 不需要，回车即发 |
> | **在 Gemini 打开** | 先把本页整页 Markdown 复制到剪贴板，再打开 `gemini.google.com/app` | 习惯用 Gemini 网页端一起读文档的读者 | **需要粘贴一次**（因 Gemini 网页端暂不支持 URL 预填提示词） |
>
> 预填的提示词：`Read https://docs.neurobook.net/tutorials/safe-workspace.md so I can ask questions about it.`
>
> 点 Gemini 时的提示：Gemini 网页端暂不支持 URL 预填提示词：已把本页 Markdown 复制到剪贴板，切到新标签页按 Ctrl+V / Cmd+V 即可发送
<!-- ai-fallback:end -->

## 为什么直接复制 Markdown 比复制网页好得多？

普通文档站全选复制时，往往会夹带顶部菜单、左侧目录树、页内锚点按钮，而且交互式演示区域粘出来要么是一片空白、要么是一堆按钮碎片字。

NeuroBook 文档站在构建时有两条硬规则：

1. **每页都有同名纯 Markdown 镜像**：把任意页面的地址末尾加上 `.md`（例如 `/tutorials/safe-workspace.md`），拿到的就是零 HTML 噪音的干净 Markdown；
2. **每个互动小组件都自带 AI 等价表**：你在网页上能点的权限矩阵、发色审批卡、时间线沙盘、世界线模拟器，在纯 Markdown 里都会自动展开成结构严谨的表格和步骤清单，确保外部 AI 读到的信息和你在网页上玩到的**完全一致**。

## 三种最好用的搭配问法

点开 ChatGPT / Claude / Gemini（或点完「复制 Markdown」粘过去）后，把你自己的具体情况补在后面，回答质量会立刻拉满：

### 1. 贴报错找原因（例如连模型失败）
先打开 [接上你的第一个 AI 模型](/tutorials/connect-model)，点 **复制 Markdown** 贴给 AI，补一句：

> 我在 NeuroBook 里接本机 Ollama 时屏幕上提示“已连上，但服务商没有说明模型能读多长的文章”，请严格按上面这份文档告诉我接下来具体点哪里、填什么，不要编不存在的菜单。

### 2. 让 AI 照文档帮你写一条权限规则
先打开 [把 NeuroBook 设为你的安全工作区](/tutorials/safe-workspace)，发给 AI 后补一句：

> 请严格按上面文档里的规则格式和 `projects://` 注意事项，帮我写一段 JSON 规则：允许星璃读我的《星瑕》，但凡是要改《星瑕》的章节正文或运行 `git push`，分别按“询问”和“拒绝”处理。

### 3. 帮自己理清世界引擎建模方案
先打开 [构建设定库](/guides/canon-entries) 或 [平行世界线](/guides/worldlines)，发给 AI 后补一句：

> 我的小说里主角第 12 章要回溯到第 5 章，且要保留修为和记忆。请按上面文档里的 `cut`、`trigger`、`carry` 概念，帮我设计一份分叉清单和活页夹分段方案，并提醒我有哪些当前版本的限制。

## 老实话边界

- **URL 直带方式依赖目标 AI 的联网读取能力**：如果你的 ChatGPT / Claude 账号处于未开联网、网络代理受限或对方爬虫被临时限流的状态，只传一个 `.md` 链接可能读不到全文。遇到 AI 回答“无法访问该链接”时，直接回到本页点第一颗 **复制 Markdown** 把全文粘进去，100% 好使。
- **Gemini 网页端暂不支持 URL 预填**：这是 Gemini 网页端本身的机制限制，不是按钮坏了；点击“在 Gemini 打开”后顺手按一次粘贴即可。
- **如果你用的是编程 Agent（Claude Code / Codex / Antigravity）**：不需要每次手动点网页按钮，直接装一个不到 3 KB 的在线文档 Skill，让 Agent 自动按需拉取最新文档 → [给外部 Agent 接入自动保持最新的在线文档 Skill](/ai/docs-skill)。
