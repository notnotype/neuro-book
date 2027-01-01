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
| 书籍信息弹窗 | 真机打回：还原度不够（字体没跟主题、按钮不够圆、没有默认封面、契约那块是空的），原因见 [feedback.md](feedback.md) 第 33 条，返修中 |
| 动效规范 | 补充条文 [motion-additions.md](motion-additions.md) 随书籍信息弹窗的实装并进 `design-language.md` |
| 本章剧情 | **设计收口，进实机**：样子照 `artifacts/chapter-plot-r13/a/`（条目即第九轮样子），交互毛病清单见 `artifacts/chapter-plot-r14/v1/notes.md`；摆法、拖拽、浮动在实机里用 `nb-layout` 做，不照搬稿子里的演示代码 |
| 连续滚动的稿面 | 换章样式定稿；第一批（护住没上屏的字）做完，已并进预览分支，报告 [continuous-batch1-report.md](continuous-batch1-report.md)；第二批计划 [continuous-batch2-plan.md](continuous-batch2-plan.md)，等合并预览经开发者看过再开工 |
| 选中菜单与改写框 | 真机看过。改写框定：去掉“参考”“留意”和聊天图标，换成一枚“预设”，只有内置五条（样子照 `artifacts/rewrite-presets-r1/a/`，不做新增、编辑、排序、保存）。真机改动进行中 |
| 真名契约 | 从本 Task 的稿子里拿掉；做成星璃调用的工具，用 `agent.toolCards` 登记卡片 |
| 设置齿轮、选卷、章节设置、写作助手 | 开发者选了“其他”，没有写原因，未确认 |

开发者的原话见 [feedback.md](feedback.md)。

## 下一步

各题单独上板，选定后再实装。

- 2027-01-01 评审板 `account-place-r1`：头像和设置选左下角窄栏，最底细栏也留作候选；场景与 IDE 必须同一个位置。第二轮把两种的栏里放什么画实，见 `feedback.md` 第 65 条。
- 2027-01-01 评审板 `account-place-r2`：定最底细栏，只动场景模式，IDE 不动；场景模式加底部面板，缺省收起。见 `feedback.md` 第 66 条。
- 2027-01-01 评审板 `writing-flow-r1`：挑版本选右栏“稿子”页（versions-c），记账单选右栏单子（ledger-a）；“只重写那一段”没看懂，重新提。见 `feedback.md` 第 71 条、`writing-flow.md` 末节。
- 2027-01-01 评审板 `inline-agent-r5`：主人未选定甲/乙/丙，给出三点关键重定向：1）收起态入口胶囊略显低级、不想点；2）顶部灰色横杠让人误以为能拖拉拽，实际只能点击收起；3）展开态同时摊开多层模块信息量太重，不削减 1–12 项功能，但要拉远从整体 Agent 视角做好信息层次与交互引导。据此发起 R6（`inline-agent-r6`）三席重新设计。
- 2027-01-01 评审板 `inline-agent-r6`：主人选定**甲（呼吸式 Agent 轻舱，`inline-agent-r6/a/index.html`）**作为骨架，并指示在锁住甲骨架的基础上继续打磨其交互、动画与 UI 排版（产出 `inline-agent-r7` 并与 R6 甲并排对照确认后再进真机）。
