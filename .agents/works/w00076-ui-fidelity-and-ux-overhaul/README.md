---
schema: nbook.work/v1
workId: w00076-ui-fidelity-and-ux-overhaul
issueId: null
status: active
updated: 2026-12-27
---

# UI 评审稿 1:1 还原与全站交互体验专项整修

## 目标

完整归档 2026-12-27 用户两份反馈与主人 14 张真机截图反馈（共 26 项），按 Wave 1 止血修复 → Wave 2 壳层瘦身与评审稿逐模块 1:1 还原 → Wave 3 古法写作融入剧情 Canon 的 12 步排期逐项验收落盘。

## 真相源入口

- **原始反馈全量档案（一字不删原文 + 14 张真机原图）**：`tasks/t01-feedback-archive-and-roadmap/raw-feedback.md` 与 `nbdev` 报告产物 `w00076 / t01-feedback-archive-and-roadmap / feedback-archive`
- **12-20 ~ 12-27 设计评审稿总对照板（15 份活原型 HTML 原码 + 21 张盲评定案图）**：`nbdev` 产物 `w00066 / t21-design-fidelity-audit / comparison-board`
- **专项攻克聊天**：NeuroBook Chief 下的 `w00076 UI 还原专项（Opus 5.6）`

## 12 步分期排期总表（逐个对照验收）

| 序号 | Task | 阶段 | 核心交付范围 | 对照基准 / 备注 |
|---|---|---|---|---|
| 1 | `t01-feedback-archive-and-roadmap` | 档案与排期 | 全量原始反馈原文 + 14 张原图无损留档 + 12 步总排期 | 本 Work `feedback-archive` 产物 |
| 2 | `t02-wave1-shell-p0-and-editor` | Wave 1 止血（先合入再发 v0.21.5） | IDE↔场景切换穿帮（图#1）、底栏 `nbook.bots.chat` 坏标签清理（图#14）、预览标签开关、编辑区 Tab 去上冒去缝、编辑器行宽与隐藏属性板块 | 分支 `notnotype/w-wave1-shell-p0`（进行中） |
| 3 | `t03-wave1-plot-canon-cleanup` | Wave 1 止血（先合入再发 v0.21.5） | 去编排页头冗余因果网按钮、移除 92vw 模态剧情画布浮层、本章剧情对称开关、统一全书剧情双视图命名与开关激活态、待定编号 `d34`/`d77` 与搜索 | 分支 `notnotype/w-wave1-plot-canon`（进行中） |
| 4 | `t04-wave1-radius-and-standards` | Wave 1 止血（先合入再发 v0.21.5） | 全站圆角按高度/角色分层收紧（图#3/#4/#5）+ 全族控件亮暗同屏回归图 + 回写 UI 规范与 Skill | 对照 `w00066/t17 r3-final`；分支 `notnotype/w-wave1-radius-standards`（进行中） |
| 5 | `t05-workbench-shell-slot-slimming` | Wave 2 壳层瘦身 | 左栏拆分高频因果网/编排与设定树（图#2）、右轨瘦身且底角改两态砍多余 Bot 列表（图#6/#10，已拍板）、场景模式右侧「故事」对照栏、章节编排跨章伏笔去 IDE 双重底栏嵌套（图#13） | 逐项验收，先对齐壳层席位总账 |
| 6 | `t06-ide-bottom-panel-and-tasks` | Wave 2 壳层瘦身 | IDE 底部面板视觉重塑（图#14）+ 统一「后台进程 / 任务」页签（接入 AI 扫榜采风实时爬取进度等全部长任务） | 搭配状态栏进度微标一键拉起 |
| 7 | `t07-fidelity-bot-chat-delegates` | Wave 2 逐模块 1:1 还原 | Bot 面板与「聊天 / 委托单」切换重做（图#11） | 1:1 对照 `w00066/t19 r6-final` 原码 |
| 8 | `t08-fidelity-chapter-story-and-now` | Wave 2 逐模块 1:1 还原 | 「本章剧情」与「此刻与设定」右侧栏重做（图#9） | 1:1 对照 `w00066/t18 r4-writing` 原码 |
| 9 | `t09-fidelity-workflow-ui` | Wave 2 逐模块 1:1 还原 | 工作流运行视图 1:1 还原精修（图#9 续） | 1:1 对照 `nb-workflow-ui` R2 定案（丙底+甲+乙） |
| 10 | `t10-fidelity-sessions-and-ext-agent` | Wave 2 逐模块 1:1 还原 | 「会话列表」（图#7 去裸 markdown 链接与粗糙排版）与「外部 Agent（Codex/Antigravity）」面板（图#8）精致化重做 | 1:1 对照 `w00066/t15 ide-bots` 与设计语言 |
| 11 | `t11-fidelity-full-audit-sweep` | Wave 2 全量扫尾 | 其余五景/设定页/伏笔轴/全书搜索/扫榜看板逐页并排核验，承接主人对照 `w00066/t21` 补充的新漏项 | 定案稿 vs 真机全量零遗漏收口 |
| 12 | `t12-traditional-writing-canon-bridge` | Wave 3 古法写作专题 | 正文侧跟章故事对照与编辑、卷章节轻量线性大纲双向跳转、划词挂拍带原句与改正文模糊重锚提示、一键 AI 补全关联与手动/AI 来源标记筛选 | 先出短规格对齐数据结构再实装 |

> 注：扫榜采风远期改由官方站 DMIT 预爬预存提供 API 服务已记入长期架构路线（`MEMORY.md`），不阻塞本 Work。
