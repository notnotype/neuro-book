# w00043 t36 实施计划（草稿 1）：bot 的状态与审批说清楚

状态：草稿 1，2026-12-13 Sonnet 写，未经审查、未实施。依据代码读的是 master 4b4fb4650。只写计划，没有改产品代码，没有跑真实模型。

细节拆在 `plan/`：[design.md](plan/design.md)（五项设计与读代码得到的事实）、[spec-draft.md](plan/spec-draft.md)（Spec 改动草稿全文，标 planned）、[tests.md](plan/tests.md)（用例映射、变异、e2e）。派实施子代理时给本文件与它那一片。

## 1. Context

来源：[user.txt](../../research/2026-12-12-bot-experience/user.txt) 条目 12、19、20、21；[daily.txt](../../research/2026-12-12-bot-experience/daily.txt) 发现 7（审批）与发现 8（人设、记忆）；Work README 2026-12-12 决定（按主题建 t35 到 t39）。条目 22（“记忆”与“设定”的说明）不做：开发者偏好界面不写解释内部处理的文字。

### 问题清单

名词：快照是会话在“建会话、压缩、/reload、清空”四个时刻读下的人设与常驻记忆（[bots/memory.md](../../../../../docs/specs/bots/memory.md) 输出 5），平时不跟着磁盘走（为了提示词稳定）。必败调用是调用方在批准之前就能确定会失败的调用。

| 编号 | 研究里说的 | 现状（读代码核实） | 是不是真问题 | 处理 |
|---|---|---|---|---|
| P1 | 条目 12：改了人设保存后没有任何提示要 /reload；/reload 只在输入 / 之后才看到 | 快照只在四个时刻取（`bots/backend/memory.ts:465-478`，`take`），没有任何东西比较磁盘与快照；/reload 命令在 `agent/web/session-host.ts:1711` 起的 `contextCommand`，只有斜杠菜单入口 | 是。不是缺陷而是设计的副作用，用户却没有线索 | S4：快照过期时在对话里出一个可点的小条，点一下等于 /reload |
| P2 | 发现 8：人设清空、被删、成垃圾，frontmatter 写坏，常驻记忆超上限，/reload 之后都静默，界面仍说“已重新读取” | 人设空、缺、垃圾都给“无人设块”（回落岗位默认，bots.md 输出 3，是设计）；frontmatter 写坏只写诊断 `bots.memory-frontmatter-invalid`、人设或目录读不到只写 `bots.memory-unreadable`（memory.md 输出 9），常驻合计超 32 KiB 只在给模型的 `memory` 块末尾写一行（输出 7），用户界面三处都没有；`memory.md` 已知限制第 30 行明写“照样画已重新读取的线，原因只在诊断里” | 部分是。人设为空是设计、不提示；读不了、frontmatter 坏、超上限被截断是用户以为生效实际没生效，要提示 | S4：同一个小条覆盖这三类，状态驱动；人设为空不提示 |
| P3 | 发现 7 s5c、条目 20：必败的写入先让用户批准，批准后才失败 | 批准钩子 `nb-harness/src/kit/approval/hook.ts:71-155` 没有“批准前检查”这一步；canon 工具缺 project 时到 `shared/book-ref.ts` 的 `withBook` 才失败（`no-project`，canon/agent-tools.ts 各工具）；文件级的 protected-path、not-found、invalid-address 同样在批准之后才判（`files/backend/mounted.ts#denial`） | 是，canon 缺 project 是常见的；文件级三种极少发生 | S2：给工具一个可选的批准前检查，只做 canon 的“没指明书”；文件级三种记已知限制 |
| P4 | 发现 7：拒绝类结果只有“permission-denied: bots://lyra/avatar.webp：permission-denied”，没有原因 | `files/shared/schemes.ts:98,112` 的 `AuthorizeResult` 只有码；`mounted.ts` 约 12 处用 `!== true` 比较，拒绝文字由 `denial()` 拼，无原因 | 是，模型无从知道改写哪里 | S1：方案可选地给“码 → 原因”，`denial()` 附在码后；`authorizeBots` 给文字 |
| P5 | 条目 19：canon_write 的审批卡标题“修改文件”，参数是一行原始 JSON；“以后都允许”范围没说 | 根因在 `agent/web/session-host.ts:233-240` 的 `displayToolName`（`nbook.canon.write` 截成 `write`）与 `nb-agent-ui/src/vue/wizard/AgentApprovalWizard.vue:46` 的标题判断（`tool==="edit"\|\|"write"` 即“修改文件”）；参数由 `showArgs` 画成一行 JSON | 是。标题错是撞名造成的缺陷 | S3：标题“修改设定”，参数换成一句话（谁在哪本书里新建/改/删什么），原始 JSON 折叠；“以后都允许”的范围见待确认 3 |
| P6 | 条目 21：写设定成功后聊天里没有“她改了什么”，只有“1 次操作” | “改了 N 个文件”的标签来自工具结果的 `details.files`（`nb-agent-ui/src/tool-formats.ts`、`conversation-turns.ts:747`）；canon 写入的 `details` 是 `{revision, version, ids}`（`canon/agent-tools.ts:282`），没有 `files` | 是 | S3：用 `agent.toolCards` 给 `nbook.canon.write` 登记一行（presentation `line`），内容“新建：人物 老陈”，点击打开条目；折叠行写“改了设定” |

### 已由别的 Task 解决，这里不做

- t13（审批简化，done）：bot 自己目录里的写入不问、审批卡第一行写原因（`cause`）、shell 永不算只读。发现 7 里“bot://memory/笔记.md 不问直接写”是 t13 的结果，正常。
- t34（done）：canon 工具的 `project` 参数。P3 的前提，不改它。
- t35（done）：出错后继续。与本 Task 无交集。
- t38：通用预设与 bot 叫法；t39：停止清空与措辞；t37：插件作者的几项。条目 13、15、16 不在这里。

## 2. 技术选型

不引新库。复用的现成机制，逐项核对过（design.md 里有行号）：

- 小条的载体：`agent.statusItems`（contributions.md 输出 22），声明 `defaultVisible: true`，组件在没事时什么都不画。不新增扩展点。`AgentNoticeCard` 会把输入框改成只读，不合适；`trayItems` 在注册表里有类型，没有任何视图使用，不用。
- 工具卡：`agent.toolCards`（contributions.md 输出 28；`plugins/feedback/web/tool-cards.ts` 是现成用例）。
- 批准前检查：在 `ApprovalHookOptions` 与 `AgentToolImplementation`（`agent/shared/points.ts:143`）各加一个可选项，沿用 `subjects` 的接线方式（`agent/backend/tools.ts:208`）。
- 拒绝原因：`MountedSchemeSpec` 加可选 `denyReason`，不改 `AuthorizeResult` 的联合类型（12 处调用点不动）。

## 3. 关键设计

设计正文在 [design.md](plan/design.md)，这里只列要点与标题。

- **`bots/backend/memory.ts`（S4）**：扩展每次取快照时，把“这一份是怎么读出来的”（人设读不了、frontmatter 坏的文件、被截断）与渲染结果的指纹记在会话旁；新增只读的远程接口 `botHealth(sessionId)`，现读磁盘算出“当前会得到的快照”，与会话那份比：不同为“已变”，再加上上面三类。浏览器在“打开会话、一轮结束、这个 bot 目录有文件变动”时问一次。
- **`agent/web` 与 `bots/web`（S4）**：状态栏项 `nbook.bots.memory-health`；点击执行 `reload` 命令（走 `contextCommand("reload")`，不另造通路）。
- **`nb-harness/src/kit/approval/hook.ts` 与 `agent/backend/tools.ts`（S2）**：可选 `precheck(tool, args)`，返回 `{reason}` 时直接给 `deny` 判定，内核按现成路径交回“已拒绝（码）原因”，用户一次都不被问。
- **`files/shared/schemes.ts` 与 `mounted.ts`、`bots/backend/scheme.ts`（S1）**：见 design.md。
- **`agent/web/session-host.ts`、`nb-agent-ui` 审批卡与 `canon/web`（S3）**：见 design.md。

## 4. Spec 与文档改动

全文在 [spec-draft.md](plan/spec-draft.md)，都标 planned，实施合入后晋升。涉及：bots/memory.md（输出 9 与已知限制第 30 行、新增状态输出）、bots/view.md（新增小条）、agent/permissions.md（批准前检查与拒绝原因）、agent/conversation.md（输出 63 审批卡、输出 71 工具卡）、agent/contributions.md（输出 28 的用例）、canon/agent-tools.md（写入的卡与没指明书）。

## 5. 切片

按依赖排：S1 与 S2 是后端，互不依赖；S3、S4 是前端。每片一个提交、可单独验证。

| 片 | 内容 | 依赖 | 大小 |
|---|---|---|---|
| S1 | P4：方案的拒绝原因，`authorizeBots` 的文字 | 无 | 小 |
| S2 | P3：批准前检查，canon 没指明书 | 无 | 中 |
| S3 | P5 加 P6：canon_write 的审批卡与结果行 | S2 完成后 canon 的“没指明书”文字可复用 | 中 |
| S4 | P1 加 P2：状态小条与健康接口 | 无 | 大 |

建议顺序 S1、S2、S3、S4。S4 最大也最需要走查，放最后一并交界面走查。

## 6. 验收映射

Spec 编号以 spec-draft.md 的新增输出为准（写法“新增 n”）。用例映射、变异与现有用例的改写见 [tests.md](plan/tests.md)，摘要：

| 验收 | 用例 |
|---|---|
| 拒绝文字带原因（S1） | `files/backend` 的 mounted 用例、`bots/backend/scheme.test.ts` |
| 缺 project 的 canon_write 不被问、模型收到原因（S2） | `nb-harness/src/kit/approval/hook.test.ts`、`canon` 的 agent-tools 用例、`agent` 的 tools 合同用例 |
| 审批卡标题与一句话（S3） | `nb-agent-ui/src/wizard.test.ts`、`agent/web/session-host` 的映射用例、`AgentApprovalWizard` dom 用例 |
| 写设定后的结果行与跳转（S3） | `agent/web/tool-cards.dom.test.ts` 风格的 canon 用例、e2e |
| 小条出现、点击重新读取、恢复后消失（S4） | `bots/backend/memory.test.ts`（健康接口）、bots web dom 用例、e2e |

## 7. 验证

- 受影响包的测试：`nb-harness`（hook、tools）、`neuro-book` 的 `files`、`bots`、`canon`、`agent` 目录、`nb-agent-ui`；用 `bun run test:affected`，不跑全量。
- 类型：后端 tsc 也查 `src/shared` 与测试；vue-tsc 三段分开跑，加 `NODE_OPTIONS=--max-old-space-size=6144`。
- `governance:check`，改了 Spec 与 CHANGELOG（用户可见的改动，`[Unreleased]` 补条目）。
- e2e 合入前清单（共 6 个文件，在 8 个以内，不需要 `NB_E2E_WIDE`）：`bots-chat.e2e.ts`、`bot-settings.e2e.ts`、`canon-write.e2e.ts`，另新增或扩 `bots-health.e2e.ts`、`agent-approval-canon.e2e.ts`，再加覆盖审批卡的现有 agent 用例（实施时 `grep` 定具体文件）。
- 改完后只重跑覆盖改动的文件与失败项；e2e 前看负载（低于 14 且稳定）；e2e 要停掉多余服务；UI 改动在开发服务上点一遍。
- 没有真实模型调用：审批与工具结果走假模型端点；“bots 状态小条”不依赖模型。

## 8. 测试分工

本 Task 预计一次上下文做得完（四片、改动面中等），主会话自己写，不并行派 e2e 子代理。若 S4 的 e2e 写得很重，再按“测试与业务并行”单拆。约定的 `data-*`：`data-nb-bot-health="stale|unreadable|truncated"` 挂在小条的外层组件上（不写死元素），`data-nb-approval-title` 挂在审批卡标题上。

## 9. 不做与风险

不做：

- 不让 /reload 的结果行写原因（原因只在小条里状态化提示，避免两处各一份）。
- 不为“人设为空”提示：回落岗位默认是设计。
- 不做文件级必败（protected-path、not-found、invalid-address）的批准前检查，记已知限制：极少发生，P4 之后批准后失败的结果至少有原因。需要它要给文件服务加“只判定不执行”的干跑接口，成本不对等。
- 不改“本会话都批准”在主对话的含义（发现 7 里提的），归入 t39 的措辞类。
- 不做旧数据迁移。

风险：

- S4 的“当前会得到的快照”要读 bot 目录，最多 1000 个文件的头（`SCAN_LIMIT`）；一轮结束时读一次可接受，目录变动触发要去抖（design.md）。
- `statusItems` 的缺省是用户可关的；用户关了就看不到小条。可接受：这是用户自己的选择。
- 会话如何对应到 bot 要在 S4 开工时核对（主对话有确定的 `mainSessionId(botId)`；其它会话是否带 bot 在 design.md 列了待核）。

## 待确认

名词：小条是对话状态栏里的一小块，只在人设或记忆“没按预期进入会话”时出现。

1. **小条的载体与形态。** 候选 A：状态栏项（`agent.statusItems`，缺省开）。候选 B：输入框上方的整行提示条（要新开一个扩展点，改 nb-agent-ui）。候选 C：只丰富 /reload 的结果行（不解决“不知道要 reload”）。推荐 A：不新增机制，状态变化自带动效，用户可关；缺点是状态栏不如输入框上方显眼。改回成本：A 到 B 要新增扩展点与改版式，中等。
2. **“已变”的判据。** 候选 A：现读磁盘渲染后与会话快照比（准，没有“碰过但没变”的误报）。候选 B：只比文件修改时间（便宜，保存一次内容没变也会报）。推荐 A，实施时若拿不到会话快照再退到 B。改回成本：小。
3. **“以后都允许”的范围。** 现状：这是记入规则的一条（谁、哪个工具、哪个主体）；研究问“所有 bot？所有书？”。候选 A：不改行为，只在卡里把范围用一句话写出来（不写解释内部处理的话，所以以按钮旁的次要文字呈现）。候选 B：不动。推荐 B：开发者偏好“界面不写说明”，且 bot 档不常用；先看 design.md 里读到的实际范围，若与用户预期差得远再回头。改回成本：小。
4. **必败调用的处理。** 候选 A（推荐）：批准钩子直接 `deny`，模型收到原因，用户不被打扰，界面显示为一行“没有执行”而不是红色失败。候选 B：内核在判定之前把它当参数错误（状态 error，卡上红色失败，模型同样收到原因），一致性好但要改内核判定顺序。推荐 A：改动小、不碰内核时序。代价：要给“没有执行”加一条自己的副文字，否则落到“已被规则拒绝”（见 design.md）；画法上它不算失败。改回成本：中。
