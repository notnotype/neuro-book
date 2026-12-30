---
schema: nbook.task/v2
taskId: t20-writing-scene-polish
status: active
updated: 2026-12-30
---

# 写作场景逐项打磨（书籍设定、本章剧情、写作助手、改写浮层）

## 目标与范围

主人对写作场景的 11 条反馈逐条有去处，设计稿点头后实装

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-30，开发者答完整体稿第 2 版（`artifacts/writing-scene-r1/`）。整体稿不再整份送审，**以后一块板只讲一件事**，已有组件负责的东西不在稿子里硬画。

| 题目 | 状态 |
| --- | --- |
| 目录里每章的拍数 | 定：圆环加文字 |
| 章节操作按钮 | 定：放在目录卡片右上角 |
| 写作提醒 | 定：行下小字底注，不放在文字上方 |
| 书籍信息弹窗 | **定稿**：乙版面，打开用“抽书”，关闭直接往左上角缩小，有封面用真封面（`artifacts/book-info-r1/v3/`）；真机还原进行中 |
| 动效规范 | 补充条文 [motion-additions.md](motion-additions.md) 随书籍信息弹窗的实装并进 `design-language.md` |
| 本章剧情 | 四轮未过，甲淘汰。根因是没吃透剧情模型：拍被画成待办，因果与变化都没了。新骨架见 [chapter-plot-analysis.md](chapter-plot-analysis.md) 末节，待开发者确认后再画 |
| 连续滚动的稿面 | 交互已定（上下章连着滚）；两轮的样子都被评“比较丑”，章与章的分隔“有点低级、平庸”。现在只单独设计换章那一处，见 `continuous-pages-r2` 与 [continuous-pages-feasibility.md](continuous-pages-feasibility.md) |
| 选中菜单与改写卡 | 三轮未过；定死两条：菜单合成一行，改写框浮在正文上面不挤字。由 Gemini 重画 |
| 真名契约 | 从本 Task 的稿子里拿掉；做成星璃调用的工具，用 `agent.toolCards` 登记卡片 |
| 设置齿轮、选卷、章节设置、写作助手 | 开发者选了“其他”，没有写原因，未确认 |

开发者的原话见 [feedback.md](feedback.md)。

## 下一步

各题单独上板，选定后再实装。
