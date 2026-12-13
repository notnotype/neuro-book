# t36 测试、变异与 e2e（草稿 2）

规则：测行为，不测实现；新增的用例都要有“没有这个改动时会失败”的断言（变异检查：先提交，改坏，确认挂，再用 `git show HEAD:<文件> > <文件>` 恢复）。Spec 编号见 [spec-draft.md](spec-draft.md)，写“新增 n”。

## 用例映射

| Spec | 用例（文件，用例的意思） |
|---|---|
| 新增 2（拒绝原因） | `plugins/bots/backend/scheme.test.ts`：写头像、写 bot 根下新文件、非主对话写、读回执，各自文字带对应的原因；`plugins/files/backend` 的 mounted 用例：经 `files.write("bots://lyra/avatar.webp")` 这类真实入口，四处拼接（字面授权的三处与 `#denial`）各一条；方案不给原因时文字与现在一字不差 |
| 新增 1（必填声明） | `plugins/agent/backend` 的工具声明用例：无所属书的会话，带 `book` 的工具 `required` 含 `project`、version 带 `+book`，有所属书的会话与现在一致；`canon` 的 agent-tools 用例：缺 `project` 的 `canon_write` 不进批准、返回 `invalid-arguments`，且 `canon_lookup`、plot 的写入同样；eval 嵌套调用缺 `project` 同样被拒（用真实 eval 工具，不用替身）；nb-harness 日志用例：同一 id 同一 version 下不同会话声明不同，回放与分叉不出 `tools-changed` 以外的提示 |
| 新增 3（审批卡） | `packages/nb-agent-ui/src/wizard.test.ts`、`AgentApprovalWizard.dom.test.ts`、`AgentWizard`、`AgentDock` 的 dom 用例：带 `toolId` 为 canon 写入时标题“修改设定”、一句话含书名与动作、原始 JSON 在折叠里；显示名叫 `shell`、`edit` 的插件工具不被画错；同批 canon 写入与内置 `write`，“本会话都批准”一个不带过另一个；内置 `write` 仍是“修改文件”；`agent/web` 的 `pendingView` 映射用例：`toolId`、`title`、`summary` 都填；`tool-cards` 的 `approval` 抛错当没有 |
| 输出 71、新增 8（结果行） | 仿 `agent/web/tool-cards.feedback.dom.test.ts` 的 `tool-cards.canon.dom.test.ts`：登记的点 id 与常量一致；行标题按运行中、成功、被拒、出错、还原各一；新建条目在窗口绑定的是被写的书时可点（触发 `nbook.canon.open-entry`），换一本书时不可点；`process-summary.test.ts`：登记 `phrase` 后折叠行写“改了设定”“查了设定”，canon 的读不再算进“读了 N 个文件”，被拒的不计入；`canon` 的 agent-tools 用例：`details.project` 在 |
| 新增 6（宿主提醒） | `AgentStatusBar.dom.test.ts`：给 `ctx.reminders` 出现一块，有警示色类与 `data-status-reminder`；窄宽时不收起；有动作时是按钮，点击发 `reminder.act`；运行中 `aria-disabled` 且点击不发动作；`busy` 时不可重复；消失时读屏区有文字；`prefers-reduced-motion` 下无过渡类；与断线、费用告警同时出现时顺序与宽度计入 `reserved`；焦点在按钮上它消失后焦点回输入框。`agent/web/session-host` 用例：`reminder.act` 走 `reloadSession`，不写草稿；运行中被拒时通知用 `RELOAD_REJECT_KEYS` 的文字；服务端调用的是同一条宿主命令 |
| 新增 5（属主给提醒） | `plugins/agent/web/owner-providers.test.ts`：`gatedProvider` 透传 `reminders`，提供方没发布时为空；`ownersReceiver` 用例：非 bot 会话没有提醒 |
| 新增 7（人设与记忆的提醒） | `plugins/bots/backend/memory.test.ts`：`memoryHealth` 各状态（人设已变，人设读不了，非 UTF-8，frontmatter 坏，放不全含标签上限与扫描截断），状态可同时存在；改记忆内容不报；`reloaded`、`contextCleared`、`compaction` 之后刷新；检查不写诊断（断言诊断条数不变）；同一 bot 并发检查只读一次磁盘（单飞，数读盘次数）；指纹表在 `mount` 登记，重启后打开已有会话改人设仍报；会话结束表被清理。`plugins/bots/web` dom 用例：`createOwnerProvider` 的 `reminders` 随 store 状态变，“人设已变”带动作，记忆问题无动作 |

## 要改写的现有用例

- `memory.md` 已知限制第 30 行对应的用例（`memory.test.ts` 里“读不到”一组）：断言增加提醒状态，原来的诊断断言保留。
- 写死标题“修改文件”的审批向导用例：核对是否内置 `write`；是则不变。
- `AgentStatusBar.dom.test.ts` 里数提醒块子元素个数的断言（若有）按新结构改。

## 变异检查

- 声明里去掉对 `project` 的必填补充：缺 `project` 的用例必须挂；对 eval 嵌套调用的用例单独挂。
- 四处拼接逐处改回不带原因：对应各自用例必须挂。
- 审批卡标题改回按显示名判断：“`shell` 插件工具不被画错”必须挂。
- 指纹比较改成恒等：“人设已变”必须挂；`mount` 不登记：重启场景必须挂；`report` 改回会写诊断的那个：诊断条数用例必须挂。
- 提醒块在无提醒时也渲染：dom 用例必须挂（否定断言要先变异，防空过）；运行中动作不禁用：必须挂。
- 防回调用例空过：“运行中点击不发动作”先断言按钮存在且被禁用，再断言回调没被调。

## Lab 场景（`plugins/lab/web/fixtures/nb-agent-ui/` 登记）

- 状态栏：宿主提醒的几种组合各一个场景：人设已变、记忆有问题、两块并存、运行中禁用、忙碌；每种有中文与英文一份，另有 390 宽一份（两块并存的最窄情形）。夹具用 `AgentStatusBarFixture.vue`。
- 审批卡：canon 写入的卡（中英文、390 宽），内置 `write` 的卡对照，“以后都允许”按钮不加说明。
- 结果行：运行中、成功（同书可点、异书不可点）、被拒、出错、还原各一，折叠行一个。
- 新文件要碰一下 `component-index.ts`；走查后交开发者在开发服务上点一遍（提醒的出现与消失过渡、禁用态）。

## e2e（合入前，7 个文件，不超 8，不需要 `NB_E2E_WIDE`）

每个文件在改动之前先跑一遍基线，已知的原有失败对 `e2e-known-preexisting-failures` 的行号，不重跑：`bots-chat.e2e.ts`、`bot-settings.e2e.ts`（人设保存与重载）、`canon-write.e2e.ts`、`agent-conversation.e2e.ts`（审批向导）、`lab-agent-ui.e2e.ts`（Lab 场景登记）；新增 `bots-health.e2e.ts`（含 B5 的重启场景：重启后打开已有主对话，改人设，提醒出现；点“应用”后消失，对话里出“已重新读取”线；人设文件写坏时记忆提醒在、没有动作；运行中动作禁用）、`agent-approval-canon.e2e.ts`（假模型端点排 `canon_write`：不带 `project` 且会话无书时不出审批卡、模型收到参数错误后重试；带 `project` 时卡标题“修改设定”与一句话；写成功后出结果行并点开条目；同批 canon 写入与内置 `write` 的“本会话都批准”互不带过）。

- e2e 用 1440 视口；跑前看负载（低于 14 且稳定）与多余服务；排除 agent 时要连 bots 一起排。
- 新增 canon 的 `tool-cards` 登记，要跑 `server.test.ts` 的插件名单（若按入口列）与 `architecture.test.ts`（跨插件导入）。
- 没有真实模型调用，审批与工具结果走假模型端点。
