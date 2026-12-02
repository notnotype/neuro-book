---
schema: nbook.task/v2
taskId: t13-approval-simplification
status: done
updated: 2026-12-02
---

# Agent 审批：自有目录、去掉地址表、询问写明来源

## 目标与范围

按已接受的提案 [Agent 审批：一份自有目录、去掉 Agent 的地址表、询问写明来源](../../../../../docs/proposals/agent-approval-simplification.md) 改 `planned` Spec 并实现：

- 只写自有目录的调用在任何 Agent 模式、任何审批模式下放行；自有目录不含宿主写的子目录（名字不分大小写），一次调用里有 `cd`、`pushd`、`popd` 时相对的写重定向算不出；
- 删掉 `nbook.agent` 的地址分类表与套件文件访问的 `classify`，布局换成 `own`、`autoWrites`、`confirmWrites`；
- nb-harness 内核的询问与放行带宿主定义的 `cause`，写进审批请求与 `toolStarted.approval`；
- 审批向导写明这次为什么问，记住按钮按是否起作用显示，工具调用详情显示放行来源，设置页的固定说明与“逐个确认”的文案。

合同：行为合同要改，清单见提案“对 Spec 的预期改动”：[`agent/permissions.md`](../../../../../docs/specs/agent/permissions.md)、[`agent/modes.md`](../../../../../docs/specs/agent/modes.md)、[`agent/resources.md`](../../../../../docs/specs/agent/resources.md)、[`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md)、[`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md)、[`harness/host-kit.md`](../../../../../docs/specs/harness/host-kit.md)、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md)、[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md)。

## 来源与决定

- 开发者 2026-11-18 嫌现行审批的四关太复杂，要求重理；第一稿（模式与审批模式都写成规则组）审查后撤回，第二稿经开发者同意两项待定、Opus 审查修订后接受。决定都记在提案的决策记录与 [w00043 README](../../README.md) 的决定表；两轮审查的处理在 [t01 的证据](../t01-direction/evidences/)（`approval-proposal-review-r1-disposition.md`、`approval-proposal-review-r2-disposition.md`）。
- bot 的 `bot://` 怎样进自有目录随 bot 的提案，不在本 Task。
- 2026-11-30 开发者对计划的两项待定都选推荐：(1) 去掉 `classify` 与 `ResourceClass` 按插件 API 的不兼容改动发，下次发版提 `PLUGIN_API_SINCE`、CHANGELOG 记“不兼容的改动”（选 A）；(2) 审批来源在视图层只收宿主写好的文字：沿用 `reason`，加 `always`、`approvedBy`，适配器选项 `approvalTextOf`（选 A），提案决策记录已追加。

## 当前状态

- 2026-11-18 建。
- 2026-11-30：九份 Spec 已按提案写成 `planned`（提交 `f1ab80ae7`；除提案列的八份外，[`workspace/resources.md`](../../../../../docs/specs/workspace/resources.md) 写 `user://` 一句改指向 permissions 输出 7）。对照代码核对提案时多出的几处（插件 SDK 公开面上的 `classify`、产品里 `ask` 叫“每次询问”、内核已有同名的 `cause`、浏览器调用方能写宿主子目录、要迁移的 e2e）写进了 Spec 与计划。
- [计划](plan.md)草稿已写；文末“要开发者定的”前两项开发者已选 A（见“来源与决定”）。
- 2026-11-30 设计审查已处理：后端 S1–S3 由 Opus `reviewer` 与 omp `@review`、前端 S4、S5 由 Sonnet `reviewer` 审，37 条去重为 29 条，28 条成立已改进 planned Spec（conversation 的审批来源改号为输出 63、64；permissions 输出 8、9、19、26、27 与新验收 16–18；host-kit 输出 10；runtime 输出 17、97；contributions 输出 5；agent-conversation-view 的向导与详情）与计划，1 条成立但接受取舍交开发者。处理表与三份报告在 [evidences/design-review-disposition.md](evidences/design-review-disposition.md)。

- 2026-11-30 S1–S3 由 Opus coder 在 `.worktree/w00043-t13`（分支 `w00043-t13/approval-simplification`）实现：S1 `bfc6ad46d`、S2 `2de18170d`、`33e5e26e0`、S3 `ce689c679`。nb-harness 1180 通过，neuro-book 受影响的 9 个文件 301 通过，typecheck 通过；变异 S1 4 个、S2 16 个、S3 6 个都被抓到。安全几条（`~`、通配符、根外链接、例外目录）在隔离 HOME 的子进程里用真实 shell 验过。记录在仓库外 `/tmp/w00043-t13/impl-report.txt`。
- 遗留一处：悬空的符号链接（指向 `$HOME/missing.txt`）在 plan 模式下仍能写进 HOME。NeuroBook 的文件服务把悬空链接报成不存在、挂载后的列出也把它藏起来，kit 里补的父目录检查经 NeuroBook 不触发。主 Agent 定：悬空链接一律不算自有（permissions 输出 26 已补一句），修在 files 插件（让解析对悬空链接交回能区分的结果），随 S1–S3 的审查修正一起做。

- 2026-11-30 S1–S3 的 Opus 实现审查 4 条（阻断 1：先免问写一份 git 配置到自己的目录、再跑“只读”的 git，配置里的命令被执行，真实 shell 复现；重要 1：Windows 8.3 短名写进宿主子目录；建议 2）。主 Agent 讲了这类问题与同类 Agent 的做法（Codex 的 GitPwned、CVE-2026-19592，Claude Code 的几个 CVE），开发者同意推荐：**git 整个移出只读白名单，照审批模式问**；单独成句的环境变量赋值（`HOME=x;`）算不只读；修正时把整份只读白名单过一遍，找会从模型能免问写的位置读配置、再执行程序的命令。等 omp 那份报告回来一起处理。

- 2026-11-30 第二段修正（`ce689c679`..`4e8f4cb4a`，15 个提交）：两份审查 12 条里 11 条修、1 条不改；git 移出只读白名单、单独成句的赋值算不只读、白名单逐个过（zsh -c、登录 shell、`printf -v`、`rg --hostname-bin`、`file -C` 不算只读）、悬空链接不算自有（files 插件列出时露出名字）、Windows 写法的 home 第一段一律拒写。
- 2026-12-01 第二轮实现审查：Opus 8 条（阻断 2：`sort --compress=sh` 长选项缩写免问执行、先建名为 `-delete` 的文件再 `find … -[d]elete` 免问删根外目录；重要 4、建议 2），omp 1 条（`printf` 用通配符绕过 `-v`）。同一结构（靠解析命令行判只读）第二轮又出新路径，主 Agent 讲了问题、同类 Agent 的做法（Claude Code 的 CVE-2025-66032、CVE-2025-55284、Flatt 的 git 长选项缩写，Codex 的沙箱与 GitPwned），建议一次性收口、不追第三轮，开发者“可以”：(1) 长选项只认白名单里精确写全的，缩写一律问；(2) 参数里的通配符与花括号在判定时按磁盘展开，展开出以 `-` 开头的名字就要问，普通 `grep x *.md` 照旧免问；(3) `tree` 这类会写文件的移出白名单；(4) `for HOME in …`、算术赋值改的是环境变量时算不只读；(5) 判定之后、执行之前文件被换掉，以及更隐蔽的组合，记为已知限制，需要时另立沙箱 Task；(6) t13 范围不收窄。
- 2026-12-01 一次收紧由 Opus coder 实现：`64ed8deef`（长选项只认全名、花括号与通配符展开后再判、改变量的写法不算只读、`tree` 移出）、`a4aa46e38`（可能是 Windows 别名的段收窄到 8.3 短名与 `~数字` 结尾）、`8bcb629ff`（隔离 HOME 的真实 shell 补这几条与 yolo 对照）、`e89d0e2ee`（通配符的读盘挪到审批、长词展开不再平方级）；主 Agent 补 `1b564e58d`（yolo 对照的脚本缩到 200 行，高负载下 3000 行等不完）。nb-harness 整包、两包 typecheck 通过，neuro-book 受影响 9 个文件除那条超时外全过、修后单独重跑 34 通过；`test:affected` 只有 nb-story 三条 5 秒超时（负载 11，t17 时同样出现过）。coder 停在验证途中没写交付报告；第 3 轮（最后一轮）实现审查派 Opus，报告 `/tmp/review-w00043-t13-r3/report-opus.txt`，omp 等 t17 那份审完再看要不要开。
- 2026-12-01 第 3 轮实现审查（Opus，最后一轮）：阻断 5（`${x@P}` 执行变量值、`uniq -` 写任意路径、brush 自带的 `jq` 带 `-i`、花括号展开出的通配符没再展开、`sed` 的方括号分隔符），重要 3，建议 3，阻断都在真实 shell 里复现。三轮都在同一结构上出新路径，主 Agent 交开发者，开发者选“`shell` 一律不算只读”：删掉白名单与展开判定，`readOnlyCommands` 删除，`shell` 的 `effect` 总是 `exec`，只读会话与 `plan` 下不能用 `shell`，`shell` 不算只写自有目录。Spec 已改（permissions 输出 7、12、16、17、22、26 与验收 10、12、16，modes、builtin-tools、resources 输出 4、runtime 输出 97），提案追加决策记录；实现按 [plan.md](plan.md) 的“第四段”派 coder。
- 2026-12-01 第四段由 Opus coder 实现（`31d1ae10c`..`9c4c0f1cd`），Opus 审查重要 3、建议 4（改变量能借记住的 `git diff *` 跑任意代码、花括号绕过拒绝规则、太宽名单按“读不问”定的），全部成立，修正 `39de58bce`、`9e5a46455`、`49be33259`；nb-harness 1143 通过，neuro-book 受影响 95 通过，两包 typecheck 通过，`test:affected` 的 7 条失败都在 agent 插件外、单独重跑判为负载或 master 上原有的偶发；三个变异都抓到。coder 列的残留（`cd`/`-C` 进自有目录后 `git` 读那里的配置、`trap`/`alias` 正文、跨调用的算术变量、包装命令的通配符、命令名花括号绕过拒绝规则）按 Spec“不承诺”里“规则不是安全边界”写成已知限制，不再追：同一结构（按命令行判断）第四次出新路径，主 Agent 不再打补丁，要更强的保证走沙箱。小写循环变量与 `LANG=` 前缀不豁免（`for f in …` 不能记），取简单。证据 `evidences/stage4-report.txt`、`impl-review-s4-*.txt`、`stage4-fix-report.txt`。
- 2026-12-01 第四段修正第 2 轮审查（Opus；omp `@review` 被上游安全过滤拦下、没写报告，没重试）：重要 4（记住 `hash *` 后 `hash -p` 把命令指向 `rm`；`[[ … HOME=1 ]]`、`(( _ ))` 的算术赋值；`sort`、`uniq`、`jq`、`file`、`tree` 仍能记；下标里的二次求值），建议 2。主 Agent 指出这是记住前缀这一层同样的结构，开发者选“留前缀，补名单后收口”：`hash` 算改变量，太宽名单加 `sort`、`uniq`、`jq`、`file`、`tree`、`hash`，Windows 写法的路径命令不能记；只能写整数的算术写法与以后再发现的同类按“规则不是安全边界”记成已知限制，不再开审查轮。Spec 输出 13、18 与“不承诺”已改。
- 2026-12-01 补名单收口 `5d44d3cc0`（`hash` 算改变量；太宽名单加 `sort`、`uniq`、`jq`、`file`、`tree`、`hash`；Windows 写法的路径命令不能记）：nb-harness 全量 1144 通过（一条 shell.test 60 秒超时单独重跑过），两包 typecheck、permissions 与 modes 60 通过，两个变异抓到。第四段结束。S4（nb-agent-ui）与 S5 宿主代码派 Opus coder，e2e 之后另派 Sonnet。
- 2026-12-01 S4 `7579b8b0a`（nb-agent-ui：第一行、规则询问没有“以后都允许”、工具详情的放行来源、翻页焦点）、S5 宿主代码 `0cb9223ae`（按 `cause` 写第一行与放行来源，删固定串，权限规则页的固定说明）由 Opus coder 做完：nb-agent-ui bun 313、vitest 245，neuro-book agent web 77、session-host 等 120，typecheck 通过，`test:affected` 的 12 条失败都在没改的文件、负载 11 时单独重跑全过；六个变异抓到。偏离：审批模型转人工没有理由时写“审批模型转给你”（conversation 输出 63 已补）；`approval-cause.test.ts` 用 bun 跑；权限规则页没加 Lab 场景（已有 7 个都画得出）。没做：英文文案的 `@designer` 顾问、开发服务上点一遍。下一步：前端审查（Sonnet）、e2e（Sonnet，自己的 worktree）、英文文案交 `@designer`，主会话最后在开发服务上走一遍。证据 `evidences/s4s5-report.txt`。
- 2026-12-01 前端审查（Sonnet）重要 2、建议 5，英文文案交 omp `@designer` 复核（`evidences/s4s5-designer-copy.txt`），处理表 `evidences/s4s5-review-disposition.txt`；修正 `5298979f2`（英文按顾问改、`data-tool-call-id` 取 invocation、权限规则页去掉引导句并把说明挪到页尾、放行来源一行改用 nb-ui `Collapsible` 连高度过渡、Lab 加真英文与 390 宽场景）。主 Agent 在开发服务上用 `nbdev shot` 截了 14 张 Lab 场景（向导、工具详情、权限规则页的中英与窄屏），没有溢出与报错；没在真实对话页上点（要真实模型）。

- 2026-12-01 e2e（Sonnet coder，分支 `w00043-t13/e2e`）：8 个文件迁移到“只写自有目录不问、询问写明来源”，补验收 15 的 4 条与 Lab 新场景 8 条，没发现产品缺陷；4 条失败在 master 上同样失败（原有）。报告 [evidences/e2e-report.txt](evidences/e2e-report.txt)。并进分支后主 Agent 跟上前端审查修正（`192e1f8ca`：放行来源按调用所在行取，不按模型的调用 id；英文场景断言换新文案），`agent-conversation`、`lab-agent-ui` 106 条全过。
- 2026-12-01 收口：并入 master（CHANGELOG 两边都留），三包 typecheck、`docs:check`、`governance:check` 通过；`test:affected --since master` 只有 nb-story qa.test 一条 5 秒超时（不在改动范围，单独重跑过）。合入 master（`c8d2fb598`）。
- 2026-12-02 开发者在真实页面上走查过，没有问题；批准晋升 `implemented`。逐句核对已派出（报告在 `/tmp/w00043-promo/`），按报告改 Spec 后补证据。
- 2026-12-02 Spec 晋升 `implemented`（逐句核对见 `evidences/promotion-check*.txt`；补测两组见 [A 组](../t09-bot-memory/evidences/promotion-tests-a.txt) 与 [B 组](../t09-bot-memory/evidences/promotion-tests-b.txt)，合入 master `958ec3d1b`、`5c0751b0b`，没查出产品缺陷）。提交 `2d65e4df9`。说法不符按实现改：输出 26 表 `write link` 的 auto 列改为按地址放行、输出 12 的引用改为输出 63、删掉过时的只读白名单不变量。放行来源把会话目录里的链接写成“写作品”，按审批规则保持最低限度不改。真实模型的 `permissions.llm.test.ts` 没跑。

## 下一步

无。
