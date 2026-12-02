---
schema: nbook.task/v2
taskId: t09-bot-memory
status: done
updated: 2026-12-02
---

# bot 的记忆

## 目标与范围

[bot 提案](../../../../../docs/proposals/neurobot.md)第四节第 9、10 小节：`bots://` 方案登记、单数地址 `bot://` 与按 `owner` 的自有根（`persona.md` 除外）、写授权以 bot 记录里的主对话 id 为准、人设与记忆种子、frontmatter 常驻注入（`opening` 快照与上限）；`bots://` 照 w00058 的挂载方案在资源管理器与编辑器里可见可改（取代提案的“只读查看”，见决定）；星璃预设与 w00050 配合（[w00050 t04](../../../w00050-lyra-persona-and-prompts/tasks/t04-profile-memory-init-and-permissions/README.md) 的三项由这里覆盖）。不做日记。

合同：新建 `docs/specs/bots/memory.md`；改 [`agent/resources.md`](../../../../../docs/specs/agent/resources.md)、[`agent/permissions.md`](../../../../../docs/specs/agent/permissions.md)、[`workspace/resources.md`](../../../../../docs/specs/workspace/resources.md) 与 [`workbench/files-explorer.md`](../../../../../docs/specs/workbench/files-explorer.md)（挂载方案的根）。

依赖：t06、[t13](../t13-approval-simplification/README.md)（自有目录）、[w00058 t01](../../../w00058-agent-resources-in-workbench/tasks/t01-resources-design/README.md)（浏览器访问已注册的方案，已合入；它把 `bots://` 留给本 Task）。人设与常驻记忆要随 `/reload`、`/clear` 重取（[t22](../t22-reload-and-clear/README.md)），必须经内核的 `opening()` 进开场，或在自己的扩展里同样处理 `reloaded`、`contextCleared` 两个事件。

来源：w00043 的 [Task 规划](../../README.md#task-规划)（2026-11-18 按已接受的 [bot 提案](../../../../../docs/proposals/neurobot.md) 与 [缓冲区提案](../../../../../docs/proposals/agent-input-buffer-states.md) 重排）。

## 决定

| 日期 | 决定 |
|---|---|
| 2026-11-30 | 开发者选“资源管理器加编辑器”：`bots://` 照 w00058 的挂载方案登记，出现在资源管理器的 Agent 组，用户能直接打开、修改 `persona.md` 与 `memory/`；不再在 bot 视图里另做只读的记忆查看；对话里 `bot://` 的改动标签在编辑器里打开。偏离提案第四节第 9 小节“用户怎么看”，按规则在提案决策记录里追加一行 |
| 2026-11-30 | 开发者问“改了人设何时生效”时，选择把 `/reload`（所有会话都能用，重取开场快照）与 bot 的 `/clear` 单独做成 [t22](../t22-reload-and-clear/README.md)；本 Task 的常驻注入仍按提案在创建与压缩后取快照 |
| 2026-11-30 | 更正：t06 建 bot 时已经在 `<状态根>/user/bots/<id>/` 写下 `persona.md`、头像与 `memory/`（[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 输出 5 与“数据”），本 Task 只要把这个目录登记成 `bots://` 方案、接进自有目录与挂载方案，不用补建 |
| 2026-12-01 | 起草 Spec 时的三问开发者都按推荐：(1) bot 目录从 `<状态根>/user/bots/` 搬到 `<状态根>/bots/`，启动时迁移一次（一个文件一个地址，`user://bots/...` 的别名会绕过 `bots://` 的写授权；v0.18.0 已带旧位置发出，迁移要处理已发版本的用户目录）；(2) 星璃的预设 t09 不带记忆种子，等 w00050 定稿；(3) 常驻上限 32 KiB，同规则文件 |
| 2026-12-01 | 设计要点给开发者看时，开发者指出搬迁代码不进业务代码（“要么就直接不兼容旧设计，要么就是统一做一个 migrate 脚本”），选统一的迁移脚本，另建 [t27](../t27-state-migrations/README.md)。t09 不做搬迁（去掉 S0）：bot 目录暂留 `<状态根>/user/bots/`，`user://bots/...` 的别名记为已知限制，t27 做出来后由它的第一个迁移搬走。设计要点①–③开发者没有异议 |
| 2026-12-01 | 设计审查指出常驻记忆（`alwaysLoad: true`）不问就能写、效力同人设，“改人设要问”挡不住自写长期指令；开发者定“照旧不问，Spec 写明”：信任边界写明常驻记忆与人设同等、不受审批保护 |
| 2026-12-01 | 设计第二稿问“bot 的主对话不用内置岗位 Profile 时要不要人设与记忆”，开发者原话：“bot 应该必须绑定一个 Profile，Profile 不可用 bot 跟着不可用，所以都有人设和记忆”。定为：(1) 每个 bot 不论绑哪个 Profile 都有人设与记忆；(2) 主对话不再换 Profile 兜底，记录里的 Profile 解析不到或装配不了时 bot 不可用，Profile 回来后照常（改 t06 已实现的 main-conversation 输出 4） |
| 2026-12-01 | 挂载方案写新文件、整批移动不按真实落点重新授权的缺口（影响所有可写挂载方案）开发者定另建 [t28](../t28-mounted-real-path-auth/README.md) 修，t09 等它合入；t09 计划去掉这一片 |
| 2026-12-01 | 第 2 轮设计审查（Opus 10 条、omp 22 条，阻断 3）仍卡在“不论绑哪个 Profile 都要有人设”：模板可以不摆开场、Profile 可以排除扩展。开发者给出槽位的信息关系（官方约定的槽位、Profile 引用插件槽位、插件给全部或特定 Profile 提供槽位内容由 Profile 作者安排位置、能用槽位就不用改上下文的扩展），定为：人设与常驻记忆做成官方槽位 `persona`、`memory`，内容由 `nbook.bots` 只在归属 bot 的会话里提供，摆在哪交给 Profile 作者（内置岗位 Profile 明确摆好，缺省布局经稳定通配槽带上，自写模板不摆或排除插件扩展是作者的选择、内容丢弃并诊断）；bot 能不能用只看绑的 Profile 能否解析，去掉“扩展装没装、模板摆没摆”的判定；“Profile 不可用 bot 跟着不可用”不变。槽位与扩展的整套约定并进 [t25](../t25-profile-extensions-in-settings/README.md) |
| 2026-12-01 | 第 3 轮设计审查（审查轮数上限）的 6 条都是 S5、S6 的时序与接线细节，已改进计划与 Spec。开发者选“直接实施”：不做第 4 轮设计审查，S5、S6 实现后照常做实现审查兜底 |

## 当前状态

2026-11-10 经 nbdev 新建，尚未开工；2026-11-18 按 bot 提案改范围，不再依赖省钱压缩（t08 搁置）。

- 2026-12-01 planned Spec 与计划落到 master（`865d35c3f`，Opus 起草、按开发者的决定改了两轮）：新建 `bots/memory.md`，改 `agent/resources.md`（`agent.ownerRoots`、单数地址按归属改写、`no-owner-root`）、`agent/permissions.md`（输出 26 三行、验收 19）、`workspace/resources.md`、`workbench/files-explorer.md`、`agent/conversation.md` 输出 58、`bots/bots.md`、`bots/view.md`，提案决策记录追加一行；[计划](plan.md) S1–S4。设计审查开审：Opus 与 omp `@review`（审查 worktree 固定在 `865d35c3f`）。
- 2026-12-01 设计审查第 1 轮：Opus 14 条（重要 5）、omp `@review` 24 条（阻断 3、重要 19），大量重叠；最要紧的是挂载方案写新文件不按真实路径授权（可经链接写到 bot 根下）、单数地址的登记层放错（运行时拒收、浏览器读不到）、写记忆不问与用户规则冲突、bot 用别的 Profile 时没有快照。处理方向见 [evidences/design-review-guidance.txt](evidences/design-review-guidance.txt)，Opus 出第二稿。
- 2026-12-01 设计第二稿落到 master（`4bfcd1c71`）：S1 修挂载方案写新文件按真实路径授权（所有可写方案受益）；人设与记忆的两个扩展改为 `nbook.bots` 的自动扩展（不论绑哪个 Profile，只在归属 bot 的会话起作用；代价是普通会话每次建立与压缩多一次空片写入、已有会话下次打开多一条 `profileChanged`）；Profile 不可用时 bot 不可用（main-conversation 新输出 10，原输出 4 删）、主对话拒绝 `changeProfile`、`agentKey` 加 `onProfilesChanged`、bots 合同升到 5；计划 S1–S7。逐条处理见 [evidences/design-review-disposition.txt](evidences/design-review-disposition.txt)。设计审查第 2 轮开审（Opus 与 omp）。
- 2026-12-01 设计第三稿落到 master：人设与常驻记忆是官方槽位 `persona`、`memory`（`nbook.bots.memory` 一个扩展在建立、压缩、`/reload`、`/clear` 四个时刻取快照，普通会话只 `set(null)`、不写日志；官方槽位清单登记在 `agent/contributions.md`）；可用性只看 Profile（`unknown-profile`、`profile-unavailable`、`profile-invalid`）；挂载授权归 t28；第 2 轮 32 条逐条处理见 [evidences/design-review-r2-disposition.txt](evidences/design-review-r2-disposition.txt)（要改 24、已知限制 2、不再适用 4、移交 2）；`nbook.agent/sessions` 合同升到 4；计划切片 S1–S6，新 S2 起点要含 t28。开工前要在真实运行时核实三点（诊断帧带的码、`onAgentSession:open` 不成环、Profile 回来时重新装配的窗口）。

- 2026-12-01 设计审查第 3 轮：Opus 2 条、omp `@review` 4 条（omp 因上游 524 超时跑满 120 分钟被截停，续跑只补报告），全部成立，处理见 [evidences/design-review-r3-disposition.md](evidences/design-review-r3-disposition.md)：`#hold` 先订阅、再判、判过才推 `held`，从 `unavailable` 重判不推 `opening`；联系人打开的结果只按序号作废；按会话 id 的分流只放在 `focus-session` 与消息视图的恢复；缺工具夹具改成必需的 `foreground` 工具；人设位置的三处措辞。设计定稿，开工。

- 2026-12-01 S1 做完（Opus coder，`.worktree/w00043-t09`，分支 `w00043-t09/impl`：`291eee49f`、`1c4aea13d`）：`agent.ownerRoots` 贡献点、单数地址改写、自有目录布局、七处接线与浏览器 `globalOf`；typecheck、docs、governance 通过，`agent-conversation.e2e.ts` 改前改后都是 35 过，4 个变异抓到（第一个起初漏掉是用例写错，已改）。[交付报告](evidences/s1-report.txt)。Spec 跟进（`0ae2a3603`）：验收 12 的“入口激活失败”改为“方案不在”（测试场地有入口激活失败就起不来）；`ask` 下写展开不了的单数地址同 `unknown-scheme` 先问、批准后才失败，记为已知限制。Opus 实现审查开审；omp 按计划与 S2 合成一个提交范围审。t21 已合入 master。

- 2026-12-02 S1 Opus 实现审查 7 条（重要 2、建议 5），[处理](evidences/s1-review-opus-disposition.md)：拒绝 `bot://` 写的规则会拦住普通会话的每次调用，开发者定“确定不适用的按不匹配”，`permissions.md` 输出 8 与新验收 20 写明（`f9f8b04a7`），顺带修好没有作品时 `project://` 规则的同一问题；修正在 `015b3e6d2`（nb-harness 的 `ROOT_ABSENT`、`owner.id` 校验、补用例），五个变异抓到；输出 26 表里 `auto` 列一行贴实现（`1c818ad0d`）。t21、t28 已合入 master 并进分支，S2 派 Opus coder。

- 2026-12-02 S2 做完（Opus coder，`51874f73b`、`932ca9965`，[交付报告](evidences/s2-report.txt)）：`bots://` 挂载方案与写授权、`bot://` 登记、建 bot 建 `memory/`；4 个变异抓到，`files-explorer`、`bots-chat` e2e 与基线同。S4 之前资源管理器里新根显示为 “bots”。实现审查：Opus 审 S2（3 条）、omp 审 S1+S2（3 条，另记 1 条原有问题），[处理](evidences/s2-review-disposition.md)：开发者定审批规则保持最低限度、不再为它加机制，“没有作品的会话经全局地址写作品不受 `project://` 规则约束”记为已知限制；目录复制成 `persona.md` 记为已知限制；Spec 补容器诊断、`root-gone` 与表格一行；补用例在 `5fbb58573`（照字面比的近似名字、真实冷启动的根推送，3 个变异抓到）。S3 派 Opus coder。
- 后续（不在本 Task）：bot 的容器目录被换成普通文件时，已有 bot 从列表消失（原有，omp S1+S2 审查另记）。

- 2026-12-02 S3 做完（Opus coder，`e817f72f0`、`657e52127`，[交付报告](evidences/s3-report.txt)）：`nbook.bots.memory` 交 `persona`、`memory` 两个槽、`nbook.bots.memory-limit` 写入后提示超限、岗位 Profile 模板摆好两个槽（版本 3）；`onAgentSession:open` 拉起 `nbook.bots` 不成环已在真实宿主核实；11 个变异抓到，`bots-chat.e2e.ts` 9 过。agent 的 contracts 转出 `agentExtension`、`EXTENSIONS_POINT`（架构规则要求）。Spec 补三处读法（`e8facdf18`）。Sonnet 后端审查 8 条（重要 2），[处理](evidences/s3-review-disposition.md)，Spec 跟进（`03d2663b9`），修正在 `ce679f3b2`（超时用例竞态、两个范围变异补用例、外链的 `memory` 写诊断、标签额度先到时的提示、清理），[修正报告](evidences/s3-fix-report.txt)。S4 派 Sonnet coder。

- 2026-12-02 S4 做完（Sonnet coder，`caf401de7`，[交付报告](evidences/s4-report.txt)）：`SCHEME_TITLES` 加 `bots`（“Bot”）、`reveal` 接受挂载方案地址；单测与 e2e（files-explorer 验收 38、memory 验收 5）；两个变异抓到。产品改动两行，主会话自审，不另派审查。验收 38 的“执行 `reveal {address: "bots://lyra"}`”在 e2e 里没有入口（“Bot”页的按钮属 t21 S6），由单测覆盖，t21 S6 后在 bot-settings 的 e2e 补点击。S5 派 Opus coder。
- 后续（不在本 Task）：资源管理器里删头像被拒之后，再从标签“在资源管理器中显示”揭示 `persona.md`，选中的是 `avatar.webp`（S4 coder 发现，疑似 `confirmDelete` 先挪了选择，未查）。

- 2026-12-02 S5 做完（Opus coder，`850d23997`、`95adf83d6`、`55733ce95`，[交付报告](evidences/s5-report.txt)）：主对话拒绝 `changeProfile`（sessions 合同 4）、`onProfilesChanged`、bot 不可用的判定与持有时序（先订阅、再判、判过才推 `held`）、目录变化重判、未读冻结（bots 合同 5）；开工核实三项成立，14 个变异抓到。审查：Opus 4 条建议、omp（S3+S5）6 条（重要 2），[处理](evidences/s5-review-disposition.md)；修正 `0fa1773ed`、`0ec40c01f`（停止时先判封住、恢复后未数完显示冻结值、只重判不可用与已持有、读快照失败写诊断、写明先订阅再读快照的依赖）与 `808169614`、`0dee6780c`（外链人设按读失败、派发中途退订、`source` 转义、超限拦截只认内置写入工具）；`foreground` 必需工具与同进程类型缺 `owned-session` 接受取舍。S6 派 Opus coder。

- 2026-12-02 S6 做完（Opus coder，`dfaf51b70`，[交付报告](evidences/s6-report.txt)）：联系人带 `unavailable`、聊天区盖层只写原因与“重试”、`contactOpener.openSession`（`focus-session` 有归属分支与消息视图 `restore` 改走它）、“Bot”页那一行在 `held`、`none` 时重新 `ensureMain`。Sonnet 前端审查 5 条，[处理](evidences/s6-review-disposition.md)，修正 `bf9005812`、`55ae2b061`（[报告](evidences/s6-fix-report.txt)：`host.open` 回来后再判联系人、长原因整行折行不截断、`restore` 的等待期间用户换了或新建会话就作废、失败分支先取联系人此刻的原因、三个组件补英文用例）。主会话在开发服务上看过盖层（中英、390 宽）与“Bot”页那一行。
- 2026-12-02 收口并合入 master（`2d1bd25d5`）：两包类型检查、docs、governance 通过；`test:affected --since master` 查出 nb-harness 的 `attribute.ts` 注释写了应用名（“与应用无关”测试），改掉（`72a960e4a`）；bots 与 workspace-files 各一条 5 秒超时（负载 23），单独重跑通过。e2e 五个文件 104 过、4 挂，全是已知的原有失败（`agent-messages-rail` 720、780，`files-explorer` 245、634）。worktree 与分支已删。
- 2026-12-02 开发者批准晋升 `implemented`；逐句核对已派出（报告在 `/tmp/w00043-promo/`），按报告改 Spec 后补证据。
- 2026-12-02 Spec 晋升 `implemented`（逐句核对见 `evidences/promotion-check*.txt`；补测两组见 [A 组](evidences/promotion-tests-a.txt) 与 [B 组](evidences/promotion-tests-b.txt)，合入 master `958ec3d1b`、`5c0751b0b`，没查出产品缺陷）。提交 `62584f3a4`。说法不符按实现改：main-conversation 验收 7 改“同进程视图”、view 输出 3 写清 `ensureMain` 交回详情、`open` 交回文字。没补的：`focus-session` 与路由注入两处接线走到“联系人不能用”、书房里点 `bot://` 链接，只有装配好的工作台能测，留给以后的 e2e；`restore` 里 `asked !== routing` 那道守卫与别的守卫冗余，现有用例去掉它照过。

## 下一步

1. 后续（未修）：资源管理器在拒绝删除后选中 `avatar.webp`；bot 容器被换成文件时 bot 消失。
