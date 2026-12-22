---
code: A3
title: llms.txt、llms-full.txt 与 sitemap.xml 索引规范
description: NeuroBook 官方文档站面向 AI、外部 Agent 与搜索引擎的机器可读入口规范、单页 .md 镜像约定与互动小组件 AI 等价块构建门禁。
section: ai
order: 3
stable: true
---

# `llms.txt`、`llms-full.txt` 与 `sitemap.xml` 索引规范

这一页写给三类读者：正在编写外部文档检索/同步工具的开发者、需要核对抓取入口的 Agent 作者，以及想确认“为什么 AI 读 NeuroBook 文档不会漏掉交互演示内容”的读者。

NeuroBook 官方文档站把“给人看的可交互网页”与“给 AI 读的纯净 Markdown”当作**同一份源码编译出的两个一等公民产物**，而不是事后拿爬虫从 HTML 里勉强刮文字。

先在下面切一遍三份机器入口的真实输出样貌：

:::widget{name="MachineIndexInspector" defaultTab="llms-txt"}
- **四枚切换标签**：`llms.txt（按需目录）` / `单页 .md 镜像` / `llms-full.txt` / `sitemap.xml`，都取本站此刻真实的文件。
- **交互**：
  - **llms.txt**：展示按五大分区（Tutorials / Guides / Build & Extend / Reference / For AI）排列的清单，每项含标题、一句话摘要与 `.md` 绝对链接；
  - **单页 .md 镜像**：左右对照同一份源文件——左侧是带 `:::widget` 与 `ai-fallback` 等价块的源稿，右侧是构建产出的纯净 `.md`（Vue 组件壳已剔除，等价表格无缝落位正文）；
  - **sitemap.xml**：展示标准 `<urlset>` 节点，含规范 HTML URL 与 `<lastmod>` 时间戳，并标明 `[规划占位]` 页不会混入稳定索引。
:::

<!-- ai-fallback:start -->
> **互动演示等价表：NeuroBook 官方文档站四大机器可读入口速查**
>
> | 入口路径 | 格式 | 内容范围 | 推荐使用方式 |
> |---|---|---|---|
> | `https://docs.neurobook.net/llms.txt` | Markdown 索引 | 全站全部稳定页的分区目录、一句话摘要与 `.md` 直链 | **外部 Agent 首选入口**：先读它定位目标页，再按需拉取 1–3 个单页 `.md` |
> | `https://docs.neurobook.net/<section>/<slug>.md` | 纯 UTF-8 Markdown | 单个文档页的纯净正文（含小组件等价表，无网页导航/脚本噪音） | 按需单页精读、页顶“复制 Markdown”按钮来源 |
> | `https://docs.neurobook.net/llms-full.txt` | 纯 UTF-8 Markdown | 全部稳定页纯 Markdown 按目录顺序拼接而成的整站单文件 | 一次性离线建索引、RAG 切块或全站一致性审计（日常对话不建议整份塞进上下文） |
> | `https://docs.neurobook.net/sitemap.xml` | XML（sitemaps.org 0.9） | 全部稳定页的规范 HTML 地址与 `<lastmod>` | 搜索引擎收录、定时检查哪几页发生了内容更新 |
>
> 单页 .md 镜像的对照示例：`/tutorials/overview`（左边源稿里的 `:::widget` 加 `ai-fallback` 一段，右边是 `.md` 里只剩等价块正文的同一段）。其余三个入口在网页上显示本站此刻的真实文件开头。
<!-- ai-fallback:end -->

## 一、URL 映射与纯净 `.md` 镜像约定

文档站的每一篇正式上线页面，都同时发布一个同路径的纯 Markdown 镜像：

| 网页路由（人类阅读） | 纯 Markdown 镜像（AI / Agent 读取） |
|---|---|
| `https://docs.neurobook.net/` | `https://docs.neurobook.net/index.md` |
| `https://docs.neurobook.net/tutorials/safe-workspace` | `https://docs.neurobook.net/tutorials/safe-workspace.md` |
| `https://docs.neurobook.net/guides/worldlines` | `https://docs.neurobook.net/guides/worldlines.md` |
| `https://docs.neurobook.net/ai/docs-skill` | `https://docs.neurobook.net/ai/docs-skill.md` |

所有 `.md` 响应遵循以下约定：

- 编码固定为 **UTF-8**，使用 LF 换行，顶部保留可读的标题与简介元信息；
- 不包含顶部导航栏、左侧目录树、页脚版权、Vue 脚本标签或无意义的 CSS 类名；
- 内部相对链接保持清晰可追溯，便于 Agent 顺着关联页面继续翻查。

## 二、`llms.txt` 与 `llms-full.txt` 该怎么选？

两份文件都遵循开源社区的 `llms.txt` 约定，但定位完全不同：

### 1. 日常问答与编码协作：只读 `llms.txt` → 单页 `.md`
`llms.txt` 是一张精简目录，按分区列出每个稳定页面的标题、一句说明和 `.md` 地址，例如：

```markdown
# NeuroBook Documentation

> Local-first long-form writing studio with an event-sourced World Engine and approval-gated AI agents.

## Tutorials
- [认识 NeuroBook：为什么不只是编辑器加聊天框](https://docs.neurobook.net/tutorials/overview.md): 30 秒看清本地开放文件、世界引擎与可控 Agent 的三角底座。
- [把 NeuroBook 设为你的安全工作区](https://docs.neurobook.net/tutorials/safe-workspace.md): 四档审批模式、三种同意半径、`project://` 与 `projects://` 规则区别及费用上限。

## Guides
- [平行世界线：“如果当初……”分叉试写](https://docs.neurobook.net/guides/worldlines.md): 分叉、切口、触发处、带过去的值、活页夹分段与撤销安全网。
```

这种“两跳按需拉取”通常只需消耗几千 token，就能拿到最新、最准、无噪音的一手原文。官方 [在线文档 Skill](/ai/docs-skill) 也是按这条链路设计的。

### 2. 离线检索或整站分析：再拉 `llms-full.txt`
如果你正在搭自己的本地知识库或需要做跨分区批量核对，可以直接拉取 `/llms-full.txt`。它把全站所有稳定页的纯净 Markdown 按固定分区顺序拼在一份文件里，每个页面以清晰的分隔线与原页 URL 开头。

## 三、交互小组件的 AI 等价块构建门禁

NeuroBook 的教程与指南大量采用可交互小组件（如发色审批对话、四档权限切换器、世界线模拟器）。如果不做专门处理，小组件在纯 Markdown 输出里就会变成一堆无法理解的标签或空白。

为此，所有带交互小组件的源稿统一遵守**成对声明门禁**：

```markdown
:::widget{name="ApprovalModeMatrix" defaultMode="ask"}
- （人类网页端渲染真实交互组件所需的说明与配置）
:::

<!-- ai-fallback:start -->
> **互动演示等价表：六件事 × 四档审批模式**
>
> | 她要做的事 | ask | allow-writes | auto | yolo |
> |---|---|---|---|---|
> | ... | ... | ... | ... | ... |
<!-- ai-fallback:end -->
```

在站点构建阶段：

1. **校验门禁**：检查每一处 `:::widget ... :::` 下方是否紧跟对应的 `<!-- ai-fallback:start --> ... <!-- ai-fallback:end -->` 块，缺失则直接拦截构建，防止“网页能玩、AI 变瞎”；
2. **双路输出**：
   - 面向**浏览器网页**：挂载真实的交互 Vue 组件，隐藏 `ai-fallback` 冗余文本，保持阅读清爽；
   - 面向**单页 `.md`、`llms-full.txt` 与页顶「复制 Markdown」**：自动剥离 `:::widget ... :::` 容器语法，将 `ai-fallback` 里的表格或步骤清单原样升格为正式正文。

## 四、`sitemap.xml` 与稳定页准入规则

`/sitemap.xml` 按标准 Sitemap 0.9 协议生成，包含每个稳定页面的规范 `<loc>` 地址与最近修改时间 `<lastmod>`。

为了防止搜索引擎和 AI 把“还没做完的构想”当成现行功能推荐给用户，所有机器入口共同遵守一条**稳定页过滤红线**：

- 只有带有 `stable: true` 标记、且已对照 `docs/specs/` 核实落地的页面，才会进入 `llms.txt`、`llms-full.txt` 与 `sitemap.xml`；
- 仍在开发或排期中的 `[规划占位]` 页面（如 MCP、订阅登录、RP 模式等）不生成误导性正文，也不混入机器索引。

## 老实话边界

- **`llms-full.txt` 体积会随正式页增加持续变大**：请勿在普通聊天里默认全量塞入上下文，以免挤爆窗口或拉低模型注意力，优先走 `llms.txt` 按需读单页 `.md`。
- **抓取请尊重常规缓存与频率**：同步脚本建议先核对 `sitemap.xml` 的 `<lastmod>` 或使用 HTTP 条件请求头（`If-None-Match` / `If-Modified-Since`），避免高频重复全量下载。
- **尚未开放结构化 JSON 搜索接口或文档问答 API**：当前机器入口以静态高可用的 `llms.txt`、`llms-full.txt`、单页 `.md` 与 `sitemap.xml` 为主；如果未来上线文档站在线问答 Agent，会单独在本页追加接口与鉴权规范。
