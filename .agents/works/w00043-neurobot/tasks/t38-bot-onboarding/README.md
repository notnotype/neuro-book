---
schema: nbook.task/v2
taskId: t38-bot-onboarding
status: done
updated: 2026-12-14
---

# 新用户上手：看板娘入口、右栏里的星璃、自定义模型接入、对话气泡去技术词、通用预设

## 目标与范围

见 research/2026-12-12-bot-experience 的 user.txt；新建 bot 加通用预设（开发者 2026-12-12 选 a）

合同：见 [plan.md](plan.md) 的“Spec 与文档改动”与 [plan/spec-draft.md](plan/spec-draft.md)。

## 当前状态

2026-12-13：计划草稿 1（Sonnet 写，`ad6c31473`）：[plan.md](plan.md) 加 [plan/](plan/) 三份细节，问题 P1–P6。

决定（开发者 2026-12-14，计划“待确认”）：

1. 添加模型服务后不自动绑角色（Q1“先不动”）。添加流程的其余缺口（本地服务模板、按名字以外搜、读上下文窗口、添加后启用）照计划做。
2. 看板娘入口（P1：悬停提示与首次问候气泡）这次不做，“先记录，不动。后面并到新手用户引导这个任务一起做”。新手用户引导的 Task 还没有建。
3. 通用预设叫“助手”，配一个中性的简笔头像，随界面评审板出稿。
4. 通用岗位新建一个隐藏 Profile，不改写作助手的提示词（Q4，主会话按推荐定：只增不改）。

2026-12-14：计划草稿 2 的设计审查（前端 9 条、后端 7 条，[处理](evidences/design-review-disposition.txt)）后改成计划草稿 3：撤掉 `ctx.partner` 与星璃联系人卡，头部替身归消息宿主，两个岗位补起手式，本机服务做成第四个空白模板，去掉“添加后默认启用”、改为读 vLLM 的窗口加行内补窗口，切片 8 片。决定 4 里的“隐藏 Profile”被处理意见 B4 取代：“助手”的岗位不设 hidden。草稿 3 有两项待开发者在评审板上定（bot 档隐藏每轮用量与模型标签、角色行写 bot 名字加头像）。

第二轮设计审查（前端 16 条、后端 8 条，[处理](evidences/design-review-r2-disposition.txt)）后改成计划草稿 4：撤掉封面期间的头部替身（同一处连出四条新问题，收范围），岗位叫“通用助手”，计数措辞按代码口径重写（统一叫“操作”，“请求”改“模型回了 N 次”），头像失败回退抽成共用，`SessionView` 加 `identity`；切片 10 片。不交第三轮设计审查，直接出评审板，实现审查时核对。

2026-12-14：第 1 轮评审板（Opus 搭稿，草稿在 worktree `w00043-t38-drafts`，不合并）已发布，五题都是选答。搭稿时发现、实施时要处理的：
- 角色行 `.acv-role` 的大写与字距是给 ASSISTANT/YOU 设计的，换成 bot 名字后英文全大写、中文字间拉开；
- 角色行头像框是 16 像素，插画头像在这个尺寸只剩一团颜色，Q3 选画头像时要定尺寸（主会话倾向 20，与头部一致）；
- 窄于 400 像素时回复时间被藏起来给模型标签让位，Q2 定隐藏模型标签后 bot 档可以把时间放回来；
- Q5 改名后摘要在 360 宽更早截断；
- 隐藏用量行后没有改动文件的那一轮轮末一行会空着，`v-if` 要改成“有改动文件或画了用量行”；
- 星璃头像在亮色底上 30 像素时边缘看不清（不在本 Task，记后续）。

第 1 轮评审板的决定（开发者 2026-12-14 在面板上答）：

5. 每轮末尾的用量行（bot-usage-line）：不改，bot 档照旧画。
6. 回复上方的模型名标签（bot-model-badge）：不改。
7. 回复上方的角色行（bot-role-row）：写岗位名（Profile 的显示名，如“星璃”），不画 bot 名字与头像；所以角色行头像尺寸、窄屏把时间放回来、隐藏用量后轮末空行三条搭稿发现不再需要处理，大写与字距一条仍要改（岗位名是中文或首字母大写的英文）。
8. “助手”的头像（helper-avatar）：圆角对话气泡里三个点（草稿 a）。
9. 收起摘要里的“N 次请求”（turn-requests）：保留这一项、改名，附言“文案专业一点”。主会话据此定为“N 次模型调用”（与“N 次操作”同一句式），不用口语的“模型回了 N 次”；英文 “N model calls”。
10. BRAND.md 加一行：`plugins/bots/builtin/general/`（“助手”预设的头像与“相处方式”人设模板）与标志一并按 BRAND.md 处理、不随 AGPL 授权（开发者 2026-12-14 在会话里答“同意”）。

## 下一步

（以下为实施历程）2026-12-14：计划草稿 5（按决定 5–9 修订）与 planned Spec 已写（ui/agent-conversation-view 验收 57–61，agent/conversation 输出 75、76 与验收 28，bots/bots 输出 30–32 与验收 15，models/service 输出 28、29 与验收 9，models/settings-pages 输出 22 与验收 6；[报告](evidences/plan5-report.txt)）。分支 `w00043-t38/onboarding`，两位 coder 分两路并行实施，S2 已在计划阶段完成。

A 路 S1、S3–S5（[报告](evidences/impl-a-report.txt)）：计数用词、头像失败回退共用与 `SessionView.identity`、bot 档第一屏与 `welcomeOf`、角色行写岗位名与无模型封面写 bot 名。B 路 S6–S9（[报告](evidences/impl-b-report.txt)，分支 `onboarding-b` 并回后删除）：本机服务模板、vLLM 窗口与行内补窗口、通用助手岗位与起手式、“助手”预设与 BRAND。两路合并到 `6e46f848c`。

第一轮实现审查前后端各一位 Sonnet（前端 10 条、后端 7 条，[前端](evidences/impl-review-1-frontend.txt)、[后端](evidences/impl-review-1-backend.txt)、[处理](evidences/impl-review-1-disposition.txt)），修正到 `17bd62d98`（[报告](evidences/fix-1-report.txt)）。第二轮快速审查有效 5 条（[报告](evidences/impl-review-2.txt)、[处理](evidences/impl-review-2-disposition.txt)），Spec 两句在 master 贴了实现（`ae7b6e3bc`、`e67596712`）。晋升核对（[报告](evidences/promotion-check.txt)）没有未实现的条目，验收 28 缺 e2e、两处 Spec 字面要贴实现。第二轮修正与补测到 `4af634892`（[报告](evidences/fix-2-report.txt)）：补窗口保存后等这一行不再缺窗口再聚焦开关、起手式标题行定高、模型标签先收缩、起手式不进请求的整请求比较、验收 28 两条 e2e。两轮审查到此为止，没有开第三轮。

2026-12-14 完成：合入 master（`a375db74e`），Spec 晋升（`1b190f299`，验收 6 的“三个模型”与验收 28 的空格贴了实现），[收口验证](evidences/closeout-verify.txt)。

留给后续：
- 看板娘入口（悬停提示与首次问候气泡）按决定 2 并到新手用户引导一起做，那个 Task 还没有建。
- 星璃头像在亮色底上 30 像素时边缘看不清（搭稿时发现）。
- 晋升核对里接受、没补测试的小缺口（核对报告 B 到 G）：例如 bots 输出 20 的“缺省预设不可用时列表里没有它”、ui 验收 60 的同类调用分组“N 次操作”没有挂载断言。
- Spec 没写、实现里有的：岗位名在英文界面不翻译、补窗口保存后焦点回到这一行的开关、审批播报与子代理工具计数也改成“N 次操作”。
- 补窗口的保存没改动、这一行仍缺窗口时，待聚焦记录留到换服务商或再开编辑窗口才清（无害，注释写了）。
