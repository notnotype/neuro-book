---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: agent.builtin-profiles
owners:
  - nbook.agent
---

# Agent 的内置 Profile

## 目标与非目标

`nbook.agent` 交出第一批内置 Profile：主创（通用写作助手）与会话标题（后台给会话生成标题和一句说明）。前台会话因此有可读的标题，用户写在 `AGENTS.md` 里的说明能进上下文。

不承诺：

- 内置 Skill、写手与文风预设、研究员、行内编辑；
- 提示词质量评测：这里只保证结构（有哪些节、绑哪些工具），不保证模型写得好；
- 界面：会话列表和顶栏怎样显示标题、说明，新建会话的菜单，由对话界面的 Spec 定义。

## 术语与参与者

- **主创**：key `nbook.agent.main`，用户新建会话时默认用的 Profile。
- **会话标题 Profile**：key `nbook.agent.session-title`，只有内核生成的 `yield` 工具。
- **前台会话**：会话头没有 `background`、也没有 `caller` 的会话。只有前台会话生成标题和说明。
- **说明**：会话的一句话摘要（`description`），与标题一起进快照和会话列表。
- **标题会话**：给某个前台会话生成标题和说明的后台会话，每个前台会话至多一个。
- **一轮结束**：`turnEnded{reason: "completed"}`。压缩运行没有轮，所以不算。

## 输入与前置条件

Profile 声明（[`contributions.md`](contributions.md) 的 `agent.profiles`）：

| key | 名字 | `tools.required` | `tools.optional` | 其它 |
|---|---|---|---|---|
| `nbook.agent.main` | 写作助手 | `read`、`write`、`grep`、`glob` | `edit-replace`、`shell`、`ask-form` | `icon` |
| `nbook.agent.session-title` | 会话标题 | 无 | 无 | `role: "tiny"`、`hidden: true`、`defaultTools: false` |
| `nbook.agent.external` | 外部调用 | 无 | 无 | `hidden: true`、`defaultTools: false` |

会话标题 Profile 的结果 schema：`{title: string（1 到 40 个字符）, description: string（1 到 120 个字符）}`，必须交回。

规则文件：`user://AGENTS.md` 与 `project://AGENTS.md`，都可以不存在。

## 输出与可观察行为

### 主创

1. 主创的提示词是中文，分节写：身份与工作范围、工作方式、写作约束、资源地址。升提示词时升 Profile 版本（[提示词规范](../../standards/prompts.md)）。
2. 主创绑 replace 那条 `edit`（`nbook.agent.edit-replace`）；用户可以用工具绑定换成 hashline 那条（这两个都是可选工具，`shell` 也能去掉）。`read`、`write`、`grep`、`glob`、`switch_mode` 是必需工具，缺了按 [`contributions.md`](contributions.md) 的不可用处理。
3. 主创装 Agent 模式（[`agent/modes.md`](modes.md)）。主创的提示词不提没有绑定的工具：`shell` 的说明只在生效工具集里有它时渲染。
4. 规则文件存在时进开场，用户的在前、书的在后，各自标明来源；不存在时开场里没有对应的部分，不写诊断；书不可用（没有打开书）与文件不存在同样处理。单个文件的 UTF-8 编码超过 32 KiB 时，只放前 32 KiB（不切开一个字符），并标明已截断、全文的地址。其它读取失败写诊断 `rules-unreadable`，这个文件不进开场，运行照常。
5. 规则文件在会话创建时与每次压缩之后各读一次；两次之间改了文件，到下一次压缩才生效。`fork` 出的会话沿用复制来的内容；用 `changeProfile` 换成主创的会话，到下一次压缩才读到规则文件。

### 标题和说明

6. 前台会话一轮结束、且这个会话还没有说明或还没有标题时，服务端异步生成标题和说明。不挡这个会话：下一条输入可以立刻发出。
7. 生成的材料是这个会话当前路径上第一条用户的话和第一条有文字的回复，各取前 2000 个字符；第一条用户的话没有文字时不生成。
8. 前台会话发生一次带摘要的压缩（`compaction.replacement` 不为 null）后，服务端用摘要的前 4000 个字符和当前标题重新生成，只更新说明。不带摘要的压缩不更新。
9. 生成跑在标题会话里，每次发一条新输入，上下文只有系统提示词和这条输入，不带上一次。标题会话不进 `list` 的缺省结果、`running()`、`sessions://` 的目录，按 id 仍然读得到；它的费用不计入前台会话的累计和费用上限。发给标题会话的话以 `nbook.agent` 的宿主身份发出（[`harness/runtime.md`](../harness/runtime.md) 输出 45）。（planned）标题会话有运行在跑时这次不发（看快照）。（planned）发出后没开起运行（`runId` 为空）时立即取消这条（取消失败记诊断），不提示用户。
10. 用户改过标题（最近一次 `titleChanged` 是 `by: "user"`）后，自动生成不再改标题，说明照常更新。生成进行中用户改名，用户的名字保留。
11. 会话标题 Profile 解析不到可用模型时不发请求：会话还没有标题就用第一条用户的话作标题（空白折叠成一个空格，取前 30 个字符），不写说明。之后每一轮结束再判断一次：一旦解析得到模型就正常生成，自动标题被生成的标题替换。
12. 生成失败（模型失败、运行没有以 `yield` 收尾）写诊断 `session-meta-failed`，不改标题和说明。第一轮的生成在下一轮结束时再试；压缩后的更新等下一次压缩，压缩失败不会变成生成标题。同一个前台会话同时只生成一次，后到的触发排在后面，轮到时按当时的状态重新判断。
13. 标题和说明都由服务端写，模型的输出只进这两个字段。对话内容在给模型的输入里标明是材料、不是指令。

14. adhoc：key `nbook.agent.adhoc`，名字“临时帮手”。初始输入 `{role: string}`（父 Agent 写的角色），任务从 `agent_spawn` 的 `prompt` 来；必需工具 read、write、grep、glob，可选 edit、shell 与任务中心的 wait、kill、jobs（`shell` 能转后台，没有这三个它起的后台命令取不到结果、停不掉），不带 todo 与子代理工具；装 Agent 模式扩展（[`modes.md`](modes.md) 输出 14）与按需规则文件扩展 `nbook.agent.rules`（输出 4、5、20：开场读入用户的 `user://AGENTS.md` 与书的 `project://AGENTS.md`，没有打开书时只有用户的，无文件不写诊断）；`defaultTools: false`；不进新建会话的菜单。提示词照提示词规范，按 `role` 定身份，写明结果交给派它的 Agent。提示词里书的路径对没有作品的会话也成立：写明书的文件在 `project://` 下，会话没有书时用 `projects://<短名>/…` 的地址（提示词说派它的 Agent 会给出地址）；没有作品的会话（例如 bot 的主对话）派出的临时帮手，系统提示词里也有这句，它仍不带设定工具。没有结果 schema，派发方给了 `outputSchema` 时按它交回（[`subagents.md`](subagents.md) 输出 2）。
15. 主创派子代理：主创加上子代理与任务中心的工具（`agent_spawn`、`agent_send`、`agent_answer`、`wait`、`kill`、`jobs`），声明 `agents: {allowed: ["nbook.agent.adhoc"], recommended: ["nbook.agent.adhoc"]}`，提示词加一句什么时候派、派了怎样用结果；升 Profile 版本。
16. 主创声明 `skills: {allowed: "all"}`：放进 `user://skills/` 的 Skill 马上能 `$`；临时帮手不声明 Skill（[`skills.md`](skills.md)）。主创声明 `stickers: {allowed: ["builtin.lyra"]}`，提示词里摆表情包的槽（[`stickers.md`](stickers.md) 输出 14）；内置的 `builtin.lyra-chibi` 与用户、插件的表情包要用户在 Profile 设置里加；临时帮手不声明表情包。
17. 主创声明三条开场指令（[contributions.md](contributions.md) 输出 21）：润色一段环境描写、规划一幕高潮的细纲、对当前章节做一致性体检，各带图标；临时帮手不声明。
18. 代码执行：主创与临时帮手的可选工具多一个 `nbook.agent.eval`（[`eval.md`](eval.md)），同 `shell`；提示词里 eval 的说明，以及写作一节里剧情账（对象 `canon`：写前简报、视角、体检）什么时候用，只在生效工具集里有它时渲染。可选工具缺省带上、可以在 Profile 页去掉（[`contributions.md`](contributions.md) 输出 4），所以主创缺省有 eval（开发者 2026-12-02 定：Agent 改设定以 eval 的对象 `canon` 为主，[`canon.agent-tools`](../canon/agent-tools.md)）。
19. 回复里的文件写成链接：主创的提示词（资源地址一节）要求回复里提到文件时写成 `[名字](地址)`，地址同工具里用的，作者点了在编辑器里打开（单数地址按消息所属的会话改写，[`conversation.md`](conversation.md) 输出 58）。临时帮手要求写工具结果里的完整地址（`sessions://<会话 id>/home/…`）：单数地址只在它自己的会话里成立，派它的 Agent 原样转给作者时仍指同一个文件。两个 Profile 随之升版本。这条靠模型照做，显示上不兜底：模型写成行内代码或裸地址时点不了（开发者 2026-11-29 定）。
20. 规则文件扩展按需交出：`nbook.agent.rules` 除了内嵌在主创里的那一份，也作为按需扩展（`install: "on-request"`，[`contributions.md`](contributions.md) 输出 26）交出，别的 Profile 在 `referencedExtensions` 里按这个 id 引用，它的会话就按输出 4、5 读规则文件（没有打开书时只有用户的）。主创不变：它的会话仍装内嵌的那一份，引用按需那一份的会话里也只有一份，同一个会话里不会两份并存、不得 `duplicate-extension-id`；主创的装配清单与 Profile 哈希因此不变，已有的主创会话打开时不多写 `profileChanged`。
21. 主创的 `optional` 里有 `nbook.feedback` 的 `feedback_draft`（[`feedback.messages`](../feedback/messages.md)）；bot 的星璃岗位用同一份工具表（[`bots/bots.md`](../bots/bots.md) 输出 3），随之有它；临时帮手没有。`report_issue` 是 `defaultForAll`，主创与星璃岗位因此都有；临时帮手声明了 `defaultTools: false`，在它的 `optional` 里显式列出 `report_issue`（[`feedback.issue-reports`](../feedback/issue-reports.md)）。
22. **外部会话的 Profile 与作品管理工具。** 外部 Agent 经命令行调用工具时用的会话（[`agent.external`](external.md)）使用隐藏的 `nbook.agent.external`：没有必选与可选工具，也不取缺省工具，所以这个会话本身没有任何工具，外部调用能调到的只是各工具声明里开放的那部分。作品管理的三个读工具 `project_list`、`project_info`、`project_check` 是 `defaultForAll`（[`runtime.projects`](../runtime/projects.md) 输出 24），各 Profile 缺省都有，但 `defaultTools: false` 的 Profile 没有；三个写工具 `project_create`、`project_add`、`project_fix` 只出现在主创的 `optional` 里，不是缺省工具，也不在其它 Profile 里；它们的审批与是否生效照 [`agent.permissions`](permissions.md) 与主创的工具绑定。

## 状态与转换

| 前台会话的状态 | 一轮结束时 | 压缩（带摘要）后 |
|---|---|---|
| 没有说明或没有标题，模型可用 | 生成标题和说明 | 只生成说明 |
| 没有说明或没有标题，模型不可用 | 没有标题时写兜底标题 | 不做 |
| 标题和说明都有，模型可用 | 不做 | 只生成说明 |
| 标题和说明都有，模型不可用 | 不做 | 不做 |

时序与寿命：

- 生成在一轮结束之后开始，不等这次运行结束，用户此时已经能发下一条或排队；生成的写入按它落到日志的先后排在后续事件之间。
- 插件停止时，进行中的生成随标题会话以 `interrupted` 收口，结果丢弃，不写诊断；下次启动后由下一轮结束再触发。
- `fork` 出的新会话没有标题和说明，自己的第一轮结束后生成（[`harness/runtime.md`](../harness/runtime.md) 输出 37）。回退不改标题和说明。

## 副作用与数据

- 前台会话的日志多 `titleChanged{by: "auto"}` 与 `descriptionChanged`（[`harness/runtime.md`](../harness/runtime.md)），`index.json` 多 `description`。
- 每个前台会话至多多一个标题会话目录，id 是 `session-title-` 加前台会话 id 的 SHA-256 前 32 位十六进制（前台 id 最长 128 个字符，直接拼会超过 id 上限），随状态根保存，不随书走，没有单独的清理。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `session-meta-failed`（诊断） | 一次生成失败 | 不用处理，按输出 12 再试 |
| `rules-unreadable`（诊断） | 规则文件存在但读不了 | 查文件权限或编码，下次压缩或新会话重读 |
| `session-meta-conflict`（诊断） | 标题会话的 id 被别的会话占了（Profile 或后台标记对不上） | 这个前台会话不生成，不往那个会话发内容 |

## 边界与兼容

- 内置 Profile 的 key 是公开的：其它插件和用户配置可以按 key 引用（`nbook.agent.profileSettings`、工具绑定、`startTask`）。
- 没有 `description` 的旧索引读作 null，不重建；旧会话下一轮结束后补上。
- `pluginExtensions: "none"` 的 Profile 收不到这里的触发，不生成标题和说明。

## 验收与 Smoke

1. 一个前台会话跑完第一轮：标题和说明写进快照与 `list`，主会话在生成完成前就能发下一条。
2. 用户在生成进行中改名：用户的名字保留，说明照写。
3. tiny 没绑模型：第一轮后是兜底标题；绑上后下一轮结束换成生成的标题。
4. 重启后打开旧会话（没有 `description`）：列表正常，下一轮结束后补上。
5. 主创的工具绑定里可选工具有 `project_create`、`project_add`、`project_fix`，缺省生效的只有读的三个；`nbook.agent.external` 会话的生效工具集为空；没有写工具的 Profile（例如临时帮手）看不到 `project_create`。
6. Smoke：真实模型跑主创改一个文件，并生成标题和说明（`builtin-profiles.llm.test.ts`）。

## 实现合同

- **公开入口**：Profile key `nbook.agent.main`、`nbook.agent.session-title`（常量 `MAIN_PROFILE`、`SESSION_TITLE_PROFILE`，在 `nbook/plugins/agent/shared/contracts`）；扩展 id `nbook.agent.session-meta`（标签 `session-meta`，Profile 可以按标签排除）、`nbook.agent.rules`。`nbook.agent.rules` 的 id 也经 `nbook/plugins/agent/shared/contracts` 导出成常量，别的插件的 Profile 声明经它引用（输出 20）。规则文件扩展有两份：内嵌在主创里一份、按需交出一份，两份各自只在自己的会话里装，同一个会话里不并存、不得 `duplicate-extension-id`，主创的 Profile 哈希因此不变（`builtin-profiles.test.ts`“规则文件扩展按需交出”）。
- **owner 与依赖方向**：`nbook.agent` 的服务端入口，既贡献也接收这两个 Profile；标题和说明的生成与触发扩展是 nb-harness 宿主套件的 `SessionMeta`、`sessionMetaExtension`（`@notnotype/nb-harness/kit/sessions`），扩展 id、标题 Profile 与两种材料的排版由 `nbook.agent` 给；标题和说明经内核只给宿主的 `setGeneratedMeta` 写（[`harness/runtime.md`](../harness/runtime.md) 输出 72）；模型角色的解析在 `nbook.models`。
- **关键不变量**：
  - 触发用 `turnEnded`，不用 `runEnded`：压缩运行也以 `runEnded{completed}` 收口，事件不带运行种类，而它没有轮（nb-harness 的 `kit/sessions/meta.test.ts`“触发器在真实内核上”）。
  - 碰会话的每一步各自经 `table.accept`，只有 `waitRun` 不经：停止要等 accept 的工作，而运行要等停止关会话才收口（`builtin-profiles.test.ts`“时序”）。
  - 同一个前台会话的生成排成一条队，轮到时按当时的状态重新判断，不记“上次失败了”（`builtin-profiles.test.ts`“同时触发只发一次”）。
  - 标题会话按快照里当前的 Profile 核对，不看会话头：会话头只记建会话时的（`builtin-profiles.test.ts`“被换成别的 Profile”）。
  - 主创的提示词文字只放常量，结构测试只锁节名与工具、不锁措辞：开发者按实际创作继续改（`builtin-profiles.test.ts`“主创”）。

## 证据

- 批准依据：w00032 t18 决定 1 到 5、8 到 14（[Task README](../../../.agents/works/w00032-agent-integration/tasks/t18-builtin-profiles/README.md)）；开发者 2026-11-05 确认计划，同日批准晋升为 `implemented`。第一屏与开场指令：[w00032 t36 计划](../../../.agents/works/w00032-agent-integration/tasks/t36-conversation-panel-redesign/plan.md)，开发者 2026-11-16 确认（t36 决定 1、5、9）；缓冲区条目的就绪与留着、放行、继续与停止的两个选项（本 Task 加的条目）依据 [提案：输入缓冲区](../../proposals/agent-input-buffer-states.md)（2026-11-18 接受）与 [w00043 t14](../../../.agents/works/w00043-neurobot/tasks/t14-input-buffer-states/README.md)，逐句核对后晋升（[核对处理](../../../.agents/works/w00043-neurobot/tasks/t14-input-buffer-states/evidences/promotion-check-disposition.md)）。
- 批准依据：输出 19 依据开发者 2026-11-29 在 [w00058 t03](../../../.agents/works/w00058-agent-resources-in-workbench/tasks/t03-agent-file-links/README.md) 的决定（只改提示词）；真实模型探针（deepseek-flash）改前 6 次都没有写成链接、改后跑完的 8 次里提到文件的都写成了链接，子代理的文件转述时是它会话的完整地址（记录在 Task 的 evidences，见 README）。
- 批准依据：输出 20 依据开发者 2026-12-03、2026-12-07 在 [w00043 t31](../../../.agents/works/w00043-neurobot/tasks/t31-lyra-profile/README.md) 的决定（星璃岗位在书里也读规则文件，写作助手不动）。
- 批准依据：输出 22（外部会话的 Profile、作品管理工具的绑定）与验收 5依据开发者 2026-12-15 的决定（[w00035 Work 决定 7 到 9](../../../.agents/works/w00035-nbook-cli/README.md)、[t01 决定 1 到 6](../../../.agents/works/w00035-nbook-cli/tasks/t01-design/README.md)）与已接受的 [t01 计划](../../../.agents/works/w00035-nbook-cli/tasks/t01-design/plan.md)。
- 实现入口：[`backend/builtin/profiles/index.ts`](../../../packages/neuro-book/src/plugins/agent/backend/builtin/profiles/index.ts)、[`main.ts`](../../../packages/neuro-book/src/plugins/agent/backend/builtin/profiles/main.ts)、[`session-title.ts`](../../../packages/neuro-book/src/plugins/agent/backend/builtin/profiles/session-title.ts)、[`rules.ts`](../../../packages/neuro-book/src/plugins/agent/backend/builtin/profiles/rules.ts)、[`backend/session-meta.ts`](../../../packages/neuro-book/src/plugins/agent/backend/session-meta.ts)（接线与文字）、nb-harness 的 [`kit/sessions/meta.ts`](../../../packages/nb-harness/src/kit/sessions/meta.ts)；输出 14 的提示词：[`backend/builtin/profiles/adhoc.ts`](../../../packages/neuro-book/src/plugins/agent/backend/builtin/profiles/adhoc.ts)；外部会话的 Profile：[`backend/builtin/profiles/external.ts`](../../../packages/neuro-book/src/plugins/agent/backend/builtin/profiles/external.ts)
- 合同测试：[`builtin-profiles.test.ts`](../../../packages/neuro-book/src/plugins/agent/builtin-profiles.test.ts)（真实内核、真实设置与文件服务、本机的 OpenAI 兼容端点）、[`agent.test.ts`](../../../packages/neuro-book/src/plugins/agent/agent.test.ts)（声明字段）、[`control.test.ts`](../../../packages/nb-harness/src/kernel/run/control.test.ts)（`setGeneratedMeta`）、[`kit/sessions/meta.test.ts`](../../../packages/nb-harness/src/kit/sessions/meta.test.ts)；主创的三条开场指令（输出 17）：[`builtin-profiles.test.ts`](../../../packages/neuro-book/src/plugins/agent/builtin-profiles.test.ts)；输出 9 的宿主身份：`builtin-profiles.test.ts`；输出 20：`builtin-profiles.test.ts`“规则文件扩展按需交出”（含已有主创会话重开不多写 `profileChanged`）；输出 14 的书的路径：`builtin-profiles.test.ts`“输出 14”一组，只锁两种地址写法与版本，不锁整句；输出 22、验收 5：[`external.test.ts`](../../../packages/neuro-book/src/plugins/agent/external.test.ts)、[`agent-tools.test.ts`](../../../packages/neuro-book/src/plugins/projects/agent-tools.test.ts)
- Smoke：[`builtin-profiles.llm.test.ts`](../../../packages/neuro-book/src/plugins/agent/builtin-profiles.llm.test.ts)（`test:llm`，DeepSeek）
