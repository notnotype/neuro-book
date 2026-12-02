---
schema: nbook.task/v2
taskId: t21-bot-settings
status: done
updated: 2026-12-02
---

# bot 的设置：身份与主对话的会话设置

## 目标与范围

开发者 2026-11-30 体验后指出“设置里没有 bot 的设置”，选“身份加对话设置”：设置的 `ai` 类别下加“Bot”一节（[`settings/settings-window.md`](../../../../../docs/specs/settings/settings-window.md) 的声明式分区，做不到的控件按那份 Spec 的自定义页处理）：

- 身份：改名字、换头像（bot 记录的 `name`；头像现在来自预设，用户换的头像存进 bot 的数据）。2026-11-30 开发者定：头像允许上传图片（不只从内置的几个里挑），格式、大小上限、裁切与存放位置在 Spec 里定；
- 主对话的会话设置：模型、推理档、审批模式。直接读写主对话自己的会话设置，只有一份值，在对话里改的与在这里改的是同一个（提案第四节第 4 小节“不在 bot 记录里另存”不变）；
- “打开人设与记忆”：在资源管理器里定位 `bots://<id>/`（依赖 [t09](../t09-bot-memory/README.md)）。

不做：等用户的期限（2026-11-19 推后，仍推后）；新建、删除 bot（第一版只有一个 bot）。

合同：改 [`bots/bots.md`](../../../../../docs/specs/bots/bots.md)（bot 的设置分区、记录可改的字段、远程方法）、[`settings/settings-window.md`](../../../../../docs/specs/settings/settings-window.md)（如需自定义页）；会话设置的读写沿用 [`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 的现有合同。

依赖：t06（已完成）；“打开人设与记忆”依赖 t09。

来源：开发者 2026-11-30 在会话里答“bot 的设置页放什么”。

## 决定

| 日期 | 决定 |
|---|---|
| 2026-11-30 | 评审板第 1 轮（[review](artifacts/review/index.html) v1）：`layout` 选 B，“Bot”页像 Profile 页那样左边一列 bot、右边详情（推荐的是单列，开发者选了左列）；`avatar-flow` 选 B，选好图片后先在“调整头像”对话框里拖动、缩放（圆形取景框），“使用”后按取景框裁成正方形存下。板上“直接定”一节的五条照做：三项会话设置与对话里的选择器同一份值；名字失去焦点或回车保存、空名字不存；人设在编辑器打开 `persona.md`、记忆在资源管理器显示 `memory/`，书房里这一组不显示；没换过头像时“恢复预设头像”停用；期限随 t10 推迟，以后加在“主对话”组末尾 |
| 2026-11-30 | 同一份答复的附言（主 Agent 读答复时漏了，t21 第一段的 coder 读原文件才发现）：(1) “Bot”页“现在有点丑，重新设计一下”，版式与流程按上一行不变，S4 前出第 2 轮静态稿；(2) 设置窗口：左边 tab 太多、搜索框上边距变小，窗口宽时右边面板右侧留大片空白，左栏要不要二级菜单，窗口默认高度调高；(3) bot 要不要也能设表情包（现在怎么设、是不是贡献一个槽）；(4) 插件提供的槽（表情包、Skill 目录）现在要改代码才能装上，能不能在设置里装。(2)–(4) 已在会话里回答并问开发者怎样排 |
| 2026-11-30 | 表情包：开发者在会话里答“表情还是和 profile 绑定吧”。表情包白名单留在 Profile 上不动；“Bot”页写明 bot 用的岗位（常驻助手），一行“工具、Skill、表情包”点进 Profile 页的这个 Profile（主 Agent 推荐的做法，第 2 轮稿里画出来再确认）。设置窗口的版式已另建 [t24](../t24-settings-window-layout/README.md) 并已定稿，第 2 轮稿在它的尺寸与居中的内容列里画 |
| 2026-11-30 | 评审板第 2 轮（v2）：`r2-look` 同意按第 2 轮的样子做；附言问“bot 为什么要选模型推理档？这个不是属于模型角色的吗？这里的继承关系是什么？”。主 Agent 在会话里讲了继承链（会话选的 → Profile 的模型或角色 → 角色绑定的模型；推理档：会话选的 → 角色的默认档），推荐去掉“模型”“推理档”两行、只留“审批模式”（Profile 上的审批模式只是新会话的初值，管不到已建好的主对话），开发者“同意”。“主对话”组只剩一行，并进别的组；planned Spec（bots.md 输出 17）与计划的 S3 按此收窄，开工时改 |
| 2026-12-01 | 计划第 2 稿末尾待定第 3–12 项开发者答“都按推荐”；“岗位”一行并进“主对话”一组同意 |

## 当前状态

- 2026-11-30 经 nbdev 新建。第 1 轮静态稿（草稿 worktree `.worktree/w00043-t21-drafts`，Lab `drafts/w00043-t21`）的两项选择见决定。
- 2026-11-30：Spec 已写成 planned（提交 `619ab220d`）：[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 输出 6、7、9 的 planned 句与新输出 10–19、失败表、验收 3、4；[`bots/view.md`](../../../../../docs/specs/bots/view.md) 输出 2、新输出 6、验收 5。`settings/settings-window.md` 不用改（现有的页面分区加 `layers: ["user"]` 已覆盖书房）。
- [计划](plan.md)第 1 稿已写，待开发者确认，文末“待定”12 项。
- 评审板答复的附言（`artifacts/review/answers/20261130T122226667Z-3dff675d.json`）还没处理：“‘Bot’页有点丑，重新设计”、设置窗口左栏太多与宽窗右侧留白、二级菜单、默认高度、bot 能否设表情包、槽能否在设置里装。计划“待定”第 1、2 项给了推荐。
- 2026-12-01 按第 2 轮的决定收窄：bots.md 输出 17 只留审批模式、加“岗位”一行（跳到 Profile 页选中岗位 Profile），输出 15 的头像与名字按第 2 轮稿，搜索词去掉模型、推理档；profile-settings.md 加输出 30（Profile 页认 `focus`）；计划改成第 2 稿（合同升到 4，S3 收窄）。
- 2026-12-01 S1、S2 做完（Opus coder，分支 `w00043-t21/bot-settings`）：`9227be913`（合同 4、名字规则、`rename`、头像 PUT/DELETE、版本、写入排队、清 `.upload-*`）、`97790566a`（会话主人头像地址带版本、随 `botsChanged` 更新）、`8418b4513`（变异补的停止用例）；bots 52 条、vitest 77 条、typecheck 通过，21 个变异全抓到。coder 报的 Spec 缺口已补（`e9c50fc23`：合同写成升到 4、`custom` 的含义、两个诊断）。快速审查开审：Opus 与 omp `@review`（审查 worktree 固定在 `8418b4513`）。
- 2026-12-01 S1、S2 Opus 审查 8 条（重要 2、建议 6），[处理表](evidences/s12-review-opus-disposition.txt)：第 1、3、4、5、6、8 条修在 `d8bfc7b12`（读不了的头像不再让 bot 消失、启动删不掉暂存文件只写诊断、停止时没开始的写入直接 503、改名后列表跟上存储、补“写入等读完记录”的用例、`invalid-name` 带 `problem`），bots 57 条通过、11 个变异抓到；第 7 条改 Spec，第 2 条记已知限制。Spec 补两个诊断与头像写入的时序。omp `@review` 还在审 `8418b4513`。
- 2026-12-01 S1、S2 omp `@review` 12 条（阻断 1、重要 7、建议 4，审的是修正前的提交），[处理表](evidences/s12-review-omp-disposition.txt)：5 条已由 `d8bfc7b12` 修；目录核对从容器起（阻断）、启动读坏记录时改名得 `storage-failed`、失败后照磁盘重算版本、同地址取图失败不永久记住、回包不带服务端路径、断开的排队恢复不删，派 coder 修；案头只跟名字（view.md 输出 6 已改）。t22 合入后 S3 开工：Spec 补 agent/conversation.md 输出 67（别处嵌的审批模式控件），Opus coder 在 `.worktree/w00043-t21-s3`（分支 `w00043-t21/s3`，从 master 开）。
- 2026-12-01 omp 审查修正在 `e9e722cba`（目录从容器起核对、记录读不到时写入与改名得 `storage-failed`/`write-failed`、失败后照磁盘推送、同地址取图失败只算那一次、回包不带路径、断开的排队恢复不删；第 2 条在 `d8bfc7b12` 上其实没修好，这次让接纳的头像写入登记进宿主的排空：停止从 20 秒降到 62 毫秒）；bots 59 条、nb-agent-ui 全过，12 个变异抓到。借用的是 `registerEventStream`（合同是“不计入排空等待、排空开始时调 close 并等它”，语义对得上，名字偏窄），不改 nb-host。Spec 补 `bots.avatar-write-failed` 与 `write-failed` 的几种情形。遗留：后台任务在接纳记录之前就失败时改名仍报 `unknown-bot`，并进 S4 前的修正。
- 2026-12-01 S3 做完（`77adf5ff4`，Opus coder）：`session-settings.ts` 共用审批模式列表、服务 `approvalModeControlKey` 与 `ApprovalModeControl`（7 个 Lab 场景）、Profile 页认 `focus`；session-host 126 条、vitest 83 条通过，14 个变异抓到。Spec 跟进输出 67 的失败形状与停用的两种情形、profile-settings 输出 30 的窄布局。S3 并进分支（`84bcdc020`），前端审查派 Sonnet；S4、S5（设置页与裁切）派 Opus coder，顺带修“接纳记录之前就失败时改名报 unknown-bot”。
- 2026-12-01 S3 前端审查（Sonnet，9 条：重要 2），[处理表](evidences/s3-review-disposition.txt)；修正在分支 `w00043-t21/s3-fix` 的 `60dd0a49a`（没找到可复用的会话同步代码，留在控件里；用真实会话补 21 条时序用例，审查列的 12 个变异与另外 10 个全抓到；写用例时查出并修了回执追上后弹回旧值的缺陷；瞬时重取失败不停用、快照在途的帧之后补取、文案、停用原因高度过渡、四档列表合一、英文窄布局场景）。Spec 输出 67 补重取失败、重订与订不上的规则。S4、S5 在 t21 worktree 跑完后再并 s3-fix。备注：“订阅帧 + 快照 + 按 seq 去重”各处各写一份，没有共用工具，记为后续可收的结构问题。
- 2026-12-01 S4、S5 做完（Opus coder）：`cf1e9daa1`（接纳记录之前失败也按读不到处理）、`9edd34057`（“Bot”页、左列、头像与名字、主对话两行、Lab 场景）、`a468370f2`（“调整头像”对话框、裁切几何与导出、上传接线）、`a3317dc0b`（截图后修窄宽）；bots 97 条、vitest 115 条通过，21 个变异抓到 20 个（选完不清掉选择那个留给 e2e）。S3 修正并进分支（`f9170f482`）。Spec 跟进：`list()` 项带 `profile`、写入中按钮用 `aria-disabled`、主对话一行的“重试”只管 `ensureMain` 失败与控件取不到。主 Agent 看了截图：390 宽下两行的控件不齐，交前端审查（Sonnet）一起看。
- 2026-12-01 S4、S5 前端审查（Sonnet，14 条：重要 3），[处理表](evidences/s45-review-disposition.txt)；修正 `61ce85801`（主对话一行的各种失败落到重试、拖动按总位移算、`SettingsActionRow` 加 `stackNarrow` 让窄宽控件换行左对齐、补组件层用例 9 个变异全抓到、回执叠加防回旧名与头像闪回、上传绑定选文件时的 bot、搜索词中英、去掉 maxlength、说明行占位、失败文案说人话、取景区角色、Lab 不再引 agent 的 web 组件、头像请求失败写诊断）；bots 108 条、vitest 192 条、用到 `SettingsActionRow` 的其它页 105 条通过；390 宽截图核对两行已对齐。Spec 输出 14 搜索词改为按界面语言。

- 2026-12-01 S7 e2e 做完（Sonnet coder，`54055d98b`、`5914994ab`）：`e2e/bot-settings.e2e.ts` 7 条全过，7 个产品源码变异全抓到；`bots-chat`、`settings`、`lab-scenes` 改后与基线同为 30 过 5 败（原有失败与负载）。
- 2026-12-01 收口：并入 master 两次，没有冲突；`test:affected --since master` 因并入的 master 改动范围很大、负载约 40，挂 59 条，绝大多数是 t21 没碰的区域里的超时。落在 t21 范围的逐个单独重跑都过，只有架构检查是真问题：S4 的 `bots/web/plugin.ts` 直接导入了 agent 的 `shared/remote` 与 `shared/settings`，修在 `0bd0bab23`（agent 的 `contracts.ts` 重新导出 `agentSessionsContract`、`PROFILES_SECTION`，`TASK_ID` 挪进 `remote.ts` 免得两个文件在运行时互相导入）。S4 与它的审查只跑了 bots 的用例，没跑架构测试，所以当时没发现。

- 2026-12-02 S6 做完并合入 master（Opus coder，`fddfc38d6`，合并 `a3d264462`；[报告](/tmp/w00043-t21/s6-report.txt) 要点）：`BotMemoryGroup` 两行（“打开”人设、“在资源管理器中显示” bot 目录），只在绑定作品的窗口显示，命令失败记诊断并发工作台通知；dom 新 5 条、bot-settings e2e 新 1 条（作品窗口点两个按钮，补上 t09 留下的 `reveal bots://lyra` 点击）；vitest 38、bun 191（含架构测试）、typecheck 通过，bot-settings 8 条全过、files-explorer 只挂已知的 245、634；四个变异抓到。主会话看过中英文与 390 宽截图。命令服务取不到时这一组也不显示（Spec 没写，属边角，不加）。worktree 与分支已删。

- 2026-12-02 晋升 `implemented`：逐句核对（后端 Opus：可晋升 65、实现了没测试 5、字面不符 2；前端 Sonnet：字面不符 5、若干小项没测试；[后端](evidences/promotion-check-back.txt)、[前端](evidences/promotion-check-front.txt)）。补测三路合入 master：后端 `21fb2188e`（暂存后就位、改名不等头像、先算头像再交列表、停止后请求体断开的诊断；[报告](evidences/promotion-tests-back.txt)）、前端 `ed71cbac4`（看板娘改名、失败原因整句、头像按钮可访问性、卸载补发改名等；[报告](evidences/promotion-tests-front.txt)）、第二轮 `008262388`（声明字段、导航顺序与窄页下拉、角标与失败行、回车空格开菜单、取主对话时的占位；[报告](evidences/promotion-tests-2.txt)）；变异都抓到，没查出产品缺陷。Spec 晋升 `2857d3e01`（去 54 处标记，按实现改写名字框、依赖、两个诊断码、输出 67 的重取时机、view 验收 5，补 `bots.avatar-receipt-unreadable`），`ea4db6e4c`（纯外观的描述交给组件说明，关键不变量并成五条）及本次证据更新。
- 没有用例的两处：`bots.avatar-undo-failed`（真实文件权限造不出撤回失败，不为它加注入点）、`approvalModeControl` 的 `load()` 两次交回同一个组件（要替十几个服务写替身）。

## 下一步

无。
