---
schema: nbook.task/v2
taskId: t01-research-and-page-drafts
status: active
updated: 2026-12-20
---

# 调研文档站写法，给每页写一段草稿

## 目标与范围

给 NeuroBook 官方文档站定“每一页该怎么写”。三步：

1. 调研：别的文档站怎么讲得生动、怎么带新手、怎么讲复杂概念、怎么给 AI 读、有什么能直接用的开源件和自己的组件。报告在 [`research/`](research/)。
2. 草稿：每页用文字写清谁来看、第一眼看到什么、主角是什么、正文怎么走、手机与 AI 各看到什么、事实从哪来。先写透六页，开发者看过再铺开其余的。草稿在 [`drafts/`](drafts/)。
3. 小组件清单：哪些用现成的 Vue 组件，哪些要新做，先做哪几个。

不写正文，不搭站点，不定外观（外观另有人在画）。行为合同不改变。

## 授权与限制（开发者 2026-12-20）

- 小组件优先于图，图优先于字；不硬凑，只供查的页该是表格就用表格。
- 独立站点；每页能复制 Markdown，能在 ChatGPT、Claude、Gemini 里打开；有 sitemap、llms.txt；给外部 Agent 一个一直最新的文档 Skill。
- 有特别好的开源项目就直接用，没有就自己造一个库。
- 不推送、不部署。记录只提交在主工作区的 `master`，没有代码改动。

## 当前状态

2026-12-20：六路调研与六页草稿写完，交开发者看，等回话。其余页还没写。

- 调研：[交互式教程](research/01-interactive.md)、[面向普通人的帮助站](research/02-help-sites.md)、[复杂叙事概念的讲法](research/03-story-concepts.md)、[给 AI 读的文档](research/04-for-ai.md)、[开源件](research/05-open-source.md)、[自家组件能不能搬](research/06-own-components.md)。
- 草稿：[共用约定与写的时候发现的事](drafts/README.md)，六页从那里进。
- 小组件：[`widgets.md`](widgets.md)，目前只列六页用到的。
- 证据：[`evidences/`](evidences/)。`static-*.webp` 是产品组件在没有后端的静态网页里画出来的样子；`canon-steps.txt` 是世界引擎重放《星瑕》、按每条情节取值、改蛋糕价钱的原始输出（Bun 里跑的；浏览器里的重放由调研 06 另测）。

倾向的技术选择（没有最后定）：VitePress，自己画外观；`vitepress-plugin-llms` 生成 Markdown 版；中文搜索用 Pagefind；产品组件经仓库内别名直接引用，文档站因此放在本仓库里。

## 等开发者定

[评审板](artifacts/drafts/index.html) v1（2026-12-20）问前两件，答复在评审板或事项“官方文档站重做”：

1. 六页的写法与深浅对不对，是否照此铺开其余的。
2. 示例书《星瑕》要不要带上秘密、伏笔、目标这层数据。不带，“谁知道什么”“伏笔”几页读者照着做会看到空表。

VitePress 的版本由主会话定：用 2.0 的预发布版并锁定版本号，和仓库同用 Vite 8，产品组件才能直接搬；搭站时若遇到挡路的缺陷再退回 1.6.4。

## 下一步

收到回话后：按意见改六页，再写其余页的草稿，补全小组件清单。
