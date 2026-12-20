# t16 实施计划审查

范围：plan.md、docs/specs/models/connect.md（planned）及其引用的 service、first-run、conversation 条目，对照 worktree w66-nomodel-impl（无改动）的真实代码。
证据路径除特别说明外都相对 worktree 的 `packages/`。带“实测”的是在系统临时目录跑一次性 bun 脚本（用 `neuro-book/src/plugins/models/testing/world.ts` 的真实服务端加本机假端点，autoUpdate 开）得到的结果，脚本已删。
级别：必须改 / 应当改 / 可以不改；“未核实”表示只是从代码推断。

## 1. 必须改：连接流程假定“写下密钥服务端就会拉列表”，换到另外几条路径就拉不到

- 哪里：plan 3.2 connector 第 3、4 步（“密钥一写下服务端就去拉列表”“等列表落定再挑”）；connect.md 状态与转换第三条同一说法。
- 问题：服务端只在 `setKey`、`addProvider` 时发一次“隐含”拉取，且只有 `start()` 之后、`catalogAutoUpdate` 开着才发；`updateProvider` 改地址不触发。后果有三条路径等不到列表：
  1. 本机服务（blank-local，不要密钥，本就没有 `setKey` 这一步）：`addProvider` 时拉的是占位地址，之后 `updateProvider` 改成用户填的地址，不再拉。
  2. 复用已存密钥（框里“已经填过”留空）同时改了地址：不走 `setKey`；实测改地址后 `source.state` 变 `changed`、`refreshing` 为 false、没有新一次拉取。
  3. 用户在网络页关了“自动更新”（`catalogAutoUpdate` 缺省开，但用户可关）：任何路径都不拉，等到超时才报 `no-model`。
  现有 `onboarding/web/connect-ai.ts` 的 `pickModel` 正是为此对空白模板补了一次 `refreshSource`（该文件 182-185 行的 `refreshSource` 补发及注释），计划把它删掉改用 connector 时没有保留这一步。
- 证据：`nb-models/src/core/sources.ts:246-248`（implicit 且 `!started || !autoUpdate` 直接返回）；`core/core.ts:886`、`:1103` 是仅有的两处 implicit 拉取；`core/core.ts:1114-1121` `refreshSource` 以 `user` 起因“任何时候都受理”；`onboarding/web/connect-ai.ts` 的 `pickModel`。实测：`updateProvider` 改地址后快照为 `{"state":"changed","refreshing":false,"checkedAt":null,"error":null}`。
- 另一个相关点：`entry.error` 只在拉取成功时清除（`sources.ts:225`），新一轮拉取开始时旧错误仍留在快照里。connector 判“落定”必须同时要求 `refreshing` 为 false 且这一轮确实发过（`setKey` 与 `refreshSource` 返回时 `refreshing` 已同步为 true，实测），不能只看 `error`，否则重试会读到上一轮的旧错误。
- 建议：connector 写完设置后固定调一次 `refreshSource`（`no-credentials` 视为“没有可拉的”，不是失败），再轮询到 `refreshing` 为 false；把“`error` 是旧的”写进状态机说明和 `connector.test.ts`（用例：换密钥重试、复用密钥改地址、关掉自动更新）。

## 2. 应当改：列表报错 `bad-response` 一律映射成 `address`，会把限流、欠费、服务端错误说成“地址不对”

- 哪里：plan 3.2 connector 第 4 步“`not-found`、`bad-response`→`address`”。
- 问题：列表失败的原因里 `bad-response` 是“状态码不是 200、401、403、404、405 的全部情形”加“200 但正文不是合法列表”。所以列表请求遇到 402（余额）、429（限流）、500、502 或网关页，都会被报成“地址不对”，而 connect.md 输出 10 要求它们分别是 `quota`、`busy`、`network`。对没有目录成员的家（中转站、本机、自定义）这是唯一的判据，错报后用户去改一个本来对的地址。快照里的 `error` 只有 `reason` 与 `message`，没有状态码字段，connector 拿不到状态码。
- 证据：`nb-harness/src/models/listing.ts:136-138`（401/403→auth，404/405→not-found，其余非 200→bad-response）、`:165`、`:176-179`；`listing.ts:38` 的结果其实带 `status`，`sources.ts:204` 存进快照时丢掉了；`nb-models/src/contract/shapes.ts:97` 的 `error` 形状。实测中转站列表返回 429/402 时快照为 `{"reason":"bad-response","message":"the endpoint answered 429"}` 与 `...402`；404 为 `not-found`。
- 建议：二选一。要么合同 7 里给列表错误加 `status`（本任务本就要升版本，正好一起升），connector 按 402→quota、429→busy、5xx→network、其余→address 映射；要么 `bad-response` 不在列表阶段定论，一律交给第 5 步的 `check` 下结论（对没有成员的空白模板则落到 `no-model`，说“在更多里填模型名”）。`cancelled`、`storage` 两个原因计划没有映射，也要写明（`cancelled` 是被新一轮替换，应忽略；`storage` 是写盘失败，不是用户能处理的，归 `other`）。

## 3. 应当改：`check` 的失败要按“kind 加 code”整张表映射，计划只给了 kind 的集合，`local` 一类会被说错

- 哪里：plan 3.2 `connect-failure.ts`（“失败码表与映射，唯一一份”）与 connect.md 输出 10 的表。
- 问题：真实返回里 `kind: "local"` 不是“本机软件没有回应”。它承载的是：代理走不通（`proxy-unsupported`、`proxy-invalid`、`proxy-unreadable`）、请求前核对失败（地址或认证换了）、`model-incomplete`（模型没填一次能读多少）、`unknown-model`。而“本机软件没有回应”（连接被拒）的真实形状是 `kind: "network"`、`code: null`、原文 `Couldn't connect to 127.0.0.1:1 (connection refused)…`。按 kind 直接映射会出现：代理出错被说成 `local`（Spec 要求是 `network` 且给代理一格）、没填窗口被说成 `local`（Spec 要求 `window`，当场有一格填）。`kind: "auth"` 加 `code: "missing-key"` 是没有密钥的真实形状，应归 `auth`（计划已经想到 `no-credentials`，但那是列表的原因，不是 `check` 的）。
- 证据：`nb-harness/src/kernel/model/omp.ts:395-401`、`:507-512`（`failed("local", …, {code})` 的来源）；`nb-models/src/core/core.ts:805`（`model-incomplete`→local）；`neuro-book/src/plugins/models/models.test.ts:595`（`kind: "local", code: "proxy-unsupported"`）。实测：无密钥 `check` 为 `{"kind":"auth","code":"missing-key"}`；未填窗口的手填行 `check` 为 `{"kind":"local","code":"model-incomplete"}`；连接被拒为 `{"kind":"network","code":null,…connection refused…}`；402→`quota`，429→`rate_limit`，401→`auth`，404、400 带模型说法→`provider`。
- 建议：在 plan 3.2 里写出 `connectFailureOf` 的真值表（kind、code、template→失败码），至少含：`network`→`network`，且模板是本机服务时→`local`；`local`+`proxy-*`→`network`；`local`+`model-incomplete`→`window`；`auth`→`auth`；`quota`→`quota`；`rate_limit`→`busy`；`provider`+`model-not-found`→`model`；`provider`+`not-found`→`address`；其余→`other`。`connect-failure.test.ts` 用上面几条实测形状做用例。

## 4. 应当改：教学“收着原草稿”只在内存里，`composer.fill` 会把示例句存成该会话的草稿，刷新或关位置后原草稿丢了

- 哪里：plan 3.6 `lesson.ts`（“开始时收着原草稿，发出或跳过之后放回”“关位置都收起”）；conversation.md 输出 80 末条。
- 问题：`composer.fill` 在宿主里走 `setDraft`，会 `noteDraft` 并在延时后写进草稿存储，等于覆盖这个会话已经存着的草稿。计划的“收着”只在 lesson 对象的变量里。用户在教学条在的时候刷新页面、关掉位置、崩溃，教学对象没有机会放回，存储里留的是示例句，原草稿没了；下次打开会话，输入框里是那句示例。命令“再学一遍”可以在任何有真实草稿的会话里触发，所以不只发生在刚接好的新会话里。另外“换会话”时，放回要写到原会话，而 `host.act` 只作用于当前会话，换走之后无法再写回。
- 证据：`neuro-book/src/plugins/agent/web/session-host.ts:2309-2312`（`composer.fill`→`setDraft`）、`:626-632`（`setDraft` 调 `noteDraft`）、`:615-623`（`flushDraft` 写 `deps.drafts`）。
- 建议：给宿主加一个不落盘的填充（例如 `composer.fill` 带 `transient`，只改视图草稿、不 `noteDraft`；放回时同样不落盘），或开始教学时先 `flushDraft` 记下“存储里的原值”并在 lesson 的任何收起路径（含 dispose）写回。同时把“换会话时在原会话放回”的做法写进计划，或者明确“换会话直接丢掉示例句、存储里原草稿未被改过”（用不落盘的填充即可做到）。

## 5. 应当改：教学“approve”步只按“有待处理项”判断，没分种类与来源，几种路径会卡灯或误亮

- 哪里：plan 3.6（“出现本会话的审批进 approve；审批没了而运行还在时不画”）、`attention: "approve"`。
- 问题：
  1. `pendingInputs` 里有三种：审批、提问（`kind: "questions"`）、切换模式（`mode-switch`）。星璃回话中问了问题或申请切模式，也是阻塞项、输入框也被替换；若只按“有阻塞项”进 approve，会给“批准”按钮亮灯，而画面上根本没有批准按钮。
  2. 审批向导是一批：每步先选“批准”，全部选完还要点“提交”（`data-approval-submit`）。只给“批准”按钮亮光，多调用的一批里用户选完最后一个后，灯灭而事情没完成，没有任何指引。
  3. 子代理的审批带 `source`，进停靠区（`AgentDock`），不替换输入框，也没有同样的“批准”按钮标记；计划写的是“本会话的审批”，但没写如何排除带 `source` 的项，也没写停靠区的批准按钮要不要亮。选“不画”则用户要在停靠区批准而教学条没了，运行结束才回来，可以接受，但要写明。
  4. “回话失败”的判据没给：`run.status` 只有 idle、running、waiting、stopping；失败结束时 `status` 回 idle，要靠 `composer.resume`（`error`、`error-fix`、`error-wait`、`interrupted`）区分失败、中断、成功。用户点“停止”的 `interrupted` 在计划里归到“结束”，会进最后一步“会了，接下来做什么”，不是失败也不是学完，要定。
- 证据：`nb-agent-ui/src/types.ts:420`（三种 `PendingInputView`）、`:291`（`RunStatus`）、`:319`、`:563`（`ResumeState` 与 `composer.resume`）；`nb-agent-ui/src/wizard.ts:123`（`isDocked`：带 `source` 或异步提问）；`nb-agent-ui/src/vue/AgentConversationView.vue:361-362`、`:380`；`nb-agent-ui/src/vue/wizard/AgentApprovalWizard.vue:131-141`（`data-approval-decision` 与 `data-approval-submit`）。
- 建议：lesson 只在“本会话、非停靠、`kind` 为审批”的待处理项出现时进 approve；`attention` 增加 `"submit"`（或在批准选完后转给提交按钮）；明写 `interrupted` 去向和失败判据（`composer.resume` 的取值）；`lesson.test.ts` 用例补：提问、模式切换、子代理审批、一批两个调用、用户停止。

## 6. 应当改：接好后“没点过联系人就打开第一个联系人”，从提示卡进来时会把用户正开着的会话顶掉

- 哪里：plan 3.5 最后一句（“没点过联系人时，接好后打开第一个联系人”）与 `onConnected`；conversation.md 输出 79 第三条与第一条的关系。
- 问题：输出 79 第一条说，已经开着的会话里提示卡按钮换成“接上模型”，按了在消息视图里打开面板。这条路径里 `connecting` 不为空、用户正在读一个已开着的会话（例如 Profile 解析不到模型的写作助手会话），没有“点过的联系人”。按计划的字面，面板交回后宿主会“打开第一个联系人”，把用户正用的会话换成星璃。输出 79 第三条的“点过的联系人、没点过时第一个联系人”应只管“没有打开会话时的第一屏”这条路径，而不是所有路径。同理教学（输出 80）在这条路径里要不要自动开始、在哪个会话里开始也没写：教学读的是 `host.ctx`，开着的若是别的 Profile 的会话，示例句会填进去。
- 证据：`neuro-book/src/plugins/agent/web/contact-opener.ts:266-276`（现有的接着打开只在 `pending` 不为空时发生）；`MessagesHost.vue:113-134`（只有舞台模式会自动开第一个联系人）；`agent/web/model-notice.ts:58`（提示卡出现在已有会话里）。
- 建议：在 `createModelGate` 里记下 `open(position)` 时是不是“有会话开着”；接好后只有“没有会话且没有 pending”时才打开第一个联系人，开着会话的路径只让提示卡按新快照重算；教学起点同理限定在“刚由第一屏接好”或开着的会话属于联系人时才自动开始，其余路径只留“再学一遍”命令。

## 7. 应当改：Spec 自己没改全，提示卡与命令的几处同时存在两种说法

- 哪里：conversation.md 输出 42 第一条与输出 79 第一条；输出 79 末条与 plan 3.5 命令；plan 第 4 节的改动清单。
- 问题：
  1. 输出 42 第一条仍写“一家服务商都没有：按钮‘添加服务商’，打开服务商页并打开添加对话框”，而输出 79 第一条说同一张卡按钮换成“接上模型”并在消息视图打开面板。两条都不带 planned 的差别，晋升时会互相矛盾。plan 第 4 节只列了改输出 80，没有改 42。
  2. 输出 79 末条：`nbook.help.connect-model`“没有打开作品时打开设置的服务商页”。plan 3.5 的命令只写“揭示消息视图并打开面板”，没有这条回落；而书房（没有作品）里右栏消息视图不一定存在，只有看板娘面板（desk 位置）。命令在书房里应打开哪一个、或回落设置页，计划没说。
  3. plan 第 4 节第一条“`models/connect.md`：定义补‘也没有 Profile 指名模型’；`done` 事件去掉”，主工作区的 connect.md 已经是这样写的（术语“还没有模型”一条、边界与兼容“别的插件只拿组件与一个事件 `leave`”）。第二条“输出 80 补回话失败时收起”，输出 80 末句也已写“回话失败、换到别的会话、刷新页面，教学结束”。这两条是过时的待办，照做会改出重复；真正缺的是“关掉位置时收起”与输出 42。
  4. service.md 输出 12 的“版本 6”与方法表要在实现片 A 一并改到 7 并加 `templateModels` 一行（plan 只写了“合同版本 7”，没列 Spec 改动）。
- 证据：`docs/specs/agent/conversation.md` 输出 42（第 117-118 行）、79（第 274-278 行）、80 末行；`docs/specs/models/connect.md` 第 25、97-98 行；`docs/specs/models/service.md` 第 125 行。
- 建议：第 4 节改成：改输出 42 第一条（与 79 并成一处）；输出 79 末条补命令的作用域；删掉已完成的两条；service.md 输出 12 加 `templateModels`、改版本。

## 8. 应当改：`nbook.agent/needsModel` 要等某个对话位置挂上才有值，帮助菜单的“接上模型”恰在最需要时可能不出现

- 哪里：plan 3.5 命令与帮助菜单两项（`when.requires` 挂在 `nbook.agent/needsModel`、`nbook.agent/canLearn`）。
- 问题：模型快照是懒读的：`ensureModels` 只在 `ensureStarted` 里调，而 `ensureStarted` 只在命令执行、视图或页面组件挂上、书房面板挂上时才跑。公开状态现在都靠 `unready: false` 兜底。右栏收起或窗口刚启动、还没有任何对话位置挂上时，`needsModel` 一直是“还没读到”（按 unready 为 false），“接上模型”菜单项不出现。这正是计划要解决的“没有模型的人”的入口之一（新用户收起右栏后找不到入口）。`canLearn` 同理，还要“打开了作品”的判断，计划没说从哪个公开状态读作品是否已打开（未核实：没找到现成的、agent 插件可读的“作品已打开”状态键）。
- 证据：`neuro-book/src/plugins/agent/web/plugin.ts:343-381`（`ensureModels` 懒启动，`modelsStarted`）、`:155-166`（`definePublicState` 的 `unready: false`）、`:1223`（`bindingsOf`）。
- 建议：公开状态首次被读时（或插件 onStartup 后）就调 `ensureModels`；或在计划里写明这条菜单项依赖消息视图已挂，并补一个“右栏收起时仍出现”的用例。

## 9. 应当改：`profileNamesModel` 取哪个 Profile、从哪里读，计划没定，放宽或收紧都会让一部分人被挡

- 哪里：plan 3.5 `createModelGate({snapshot, failed, profileNamesModel})`。
- 问题：服务端解析模型的顺序是：会话里选的模型、Profile 设置里的 `model`、Profile 设置或声明的 `role`（缺省 main）。所以“Profile 指名模型”按 Profile 区分：只设了 Bot A 的 Profile 模型，点 Bot B 照样没有模型。计划的 gate 是一个全局的 `hasModel`，没有说是“任一 Profile 指名了”还是“当前联系人的 Profile 指名了”。取“任一”会让点 Bot B 的人跳过第一屏、进到对话里看见 `role-unbound` 卡；取“联系人的”则 gate 要按联系人算，而现在 `hasModel` 是无参的。另外第一屏（没点联系人）时没有联系人，只能取“任一”。
- 证据：`neuro-book/src/plugins/agent/backend/agent.ts:298-302`（`profileDefaults`：`setting.model`、`setting.role ?? defaultRole`）；`nb-models/src/core/choice.ts:17-24`（`settings.model`、`defaults.model`、`defaults.role`）；`agent/web/plugin.ts:300`（现在的 `hasModel` 无参）；`agent/web/plugin.ts:275`、`:1231` 说明浏览器侧能读 `agentSettings.settings.profileSettings`。
- 建议：定为“任一 Profile 的设置里写了 `model`，且该引用在快照里有这家服务商”，写进 connect.md 术语并注明已知限制（点别的 bot 仍可能看到 `role-unbound` 卡）；`model-gate.test.ts` 加这个用例。
## 10. 应当改：中转站与本机服务每走一遍第一屏就建一份新服务商，计划“风险”一节说的“进去一步就能绑”只对目录模板成立

- 哪里：plan 3.2 connector 第 1 步（“空白模板只复用调用方给的 id”）、第 9 节风险第三条；connect.md 输出 4 末条。
- 问题：新定义把“加过服务商但没绑角色”也算还没有模型。目录模板（DeepSeek、OpenAI 等）会按模板 id 复用已有的一家，密钥已存时留空即可接上；但空白模板（中转站、本机、自定义）只复用“这次自己建的”，而面板状态不跨刷新。老用户之前在设置里加了一家中转站或 Ollama、还没绑角色，点联系人进第一屏：选“中转站”要重填地址与密钥，接上后设置里多出第二份。重复添加不会报错，实测：连续两次 `addProvider({template: "blank-openai", name: "relay.example.com", …})` 得到 `relay.example.com` 与 `relay.example.com-2`（名称“relay.example.com 2”）。接不上的那一家也按输出 13 留着，所以每失败一次再重来（刷新后）就多一份。
- 证据：实测同上；`neuro-book/src/plugins/onboarding/web/connect-ai.ts:135-153`（`ensureProvider`：空白模板只认 `created` 里本次建的，只有 `address === "none"` 的目录模板才按模板找已有的）；plan 第 9 节“进去一步就能绑”。
- 建议：第一屏或“选一家”页在快照里已有“没有绑过角色的服务商”时，先把它们列在最上面（“已有的”），点了直接进“选模型”（若没密钥进“填密钥”并沿用这一家）；或者至少让空白模板按“同一地址、同一模板”复用已有的一家。若主人要保持现状，第 9 节的说法应改成“只对目录模板成立，中转站与本机会多建一份”。

## 11. 应当改：教学取章节的数据来源和“没有作品”的路径没写清

- 哪里：plan 3.6 `lesson-chapter.ts`；conversation.md 输出 80 第 1 步。
- 问题：计划写“活动文档是 `project://` 下章节时用它，否则按 `manuscripts.binder` 的次序取第一个有正文的”，但没写这个读取走哪个服务：`manuscripts.binder/` 是 `binder.xml` 加章节文件，次序在 plot/canon 一侧（`BinderManager`、世界服务），agent 插件现在只依赖 `files` 的合同；跨插件的运行时导入只能指向对方的 `shared/contracts.ts`（`architecture.test.ts` 机检），所以要么用 `files` 的 `chapter://` 提供者按编排列出，要么新增合同，计划都没选。活动文档读取有现成的公开状态键 `nbook.editor/activeDocument`（`editor/shared/contracts.ts:108`）。另外书房没有作品时，`filesKey` 或 `chapter://` 读取会失败或服务不在，lesson-chapter 要把这当 `null`（用样例），而不是抛错让教学起不来；命令“再学一遍”规定了只在打开作品时出现，但“接好后自动开始”的路径没有这个门槛，在书房（desk 位置、没有项目）接好模型后会自动开始教学，示例句也只能是自带样例。
- 证据：`agent/web/plugin.ts:24`（只导入 `files/shared/contracts`）；`neuro-book/src/architecture.test.ts:3、:93`（跨插件只能引 `shared/contracts`）；`files/shared/contracts.ts:58`（`binder` 文件夹种类）。
- 建议：计划里点名数据来源（`filesKey` 的按编排列章，或在 plot 合同里加一个只读的“第一章”），写明读失败即无作品；并写明书房接好后教学是否自动开始（建议：没有作品时不自动开始，只留“再学一遍”之后再说，因为样例路径没有第 2、3 步，只是一句话，意义不大）。

## 12. 可以不改：连不上的网络上，等列表加检测最长约一分钟，进度文案会不符

- 哪里：plan 3.2 connector 第 4、5 步；connect.md 输出 6（进度与真实进度一致）。
- 问题：服务端拉列表的超时是 30 秒，`check` 的超时也是 30 秒。国内直连 OpenAI、Gemini、Claude 这类“要开代理”的家，目标往往是丢包而不是拒绝连接，目录模板在“列表报错不拦”的规则下会先等列表（connector 自己的 `listingTimeoutMs` 默认值计划没写）再发 `check`，用户看到按钮停在“正在连”最多近一分钟才说“连不上”。这不是错误，只是体验。
- 证据：`nb-models/src/core/sources.ts:26`（`LISTING_TIMEOUT_MS = 30_000`）；`nb-models/src/core/core.ts:46`（`CHECK_TIMEOUT_MS = 30_000`）；现有 `connect-ai.ts:94` 的等列表上限 20 秒。
- 建议：目录模板有成员时不必等列表落定就发 `check`（列表晚到则忽略），或把等列表上限压到 8 到 10 秒并写进计划。

## 13. 可以不改：手填模型名失败后的 `removeModel` 会删掉已经存在的同名行

- 哪里：plan 3.2 connector 第 5 步（“手填的模型名得到 `model` 时 `removeModel`”）；connect.md 输出 12 说的是“把这次加进列表的那一行去掉”。
- 问题：`upsertModel` 对已存在的同名行是覆盖，`removeModel` 又会删掉它（同时对绑着它的角色解绑）；若这个 id 在来源列表里，`withRemoved` 还会把它记进 `excluded`，从此不再自动出现。复用已有服务商、手填一个本来就有的 id 又被服务商否认时，会把用户原有的行一并删了。后果小（本就是服务商说没有的模型）。
- 证据：`nb-models/src/core/core.ts:1013-1019`、`:1020-1027`、`:696-701`。
- 建议：connector 在 `upsertModel` 前看一眼快照里这个 id 是否已有行，只对“这次新加的”调 `removeModel`；`connector.test.ts` 加“已有同名行不被删”。
## 14. 应当改：教学在“接好”那一刻就创建，但联系人的会话此时还没打开，随后的“换会话”会让它立刻收起

- 哪里：plan 3.5 `onConnected`（“`connecting` 不为空而 `needsModel` 由真变假时报一次”）与 3.6 `lesson.ts`（“换会话……都收起”，只读 `host.ctx` 的会话 id）；conversation.md 输出 79 第三条“面板交回之后……对话在原处打开，接着是输出 80 的教学”。
- 问题：快照一变（实测事件比 `setRole` 的返回早约 0.2 毫秒到达），`hasModel` 变真，`contact-opener` 才开始 `provider.open(...)`（一次服务端往返）再 `host.open(sessionId)`。`onConnected` 与这个流程是并行的：若教学在 `onConnected` 里启动，它读到的 `host.sessionId` 还是 `null` 或旧会话，等联系人的主对话打开、会话 id 变成新值时，按计划的“换会话收起”规则，教学一开始就被收掉；若改成等会话打开再开始，计划没写这个起点，也没说记下哪个会话 id。
- 证据：`neuro-book/src/plugins/agent/web/contact-opener.ts:266-276`（`watch(hasModel)` 里 `void ask(...)`）、`:216-235`（`await found.provider.open` 之后才 `host.open`，`pending` 在这之后才清）；`agent/web/session-host.ts:1325-1340`（打开会话时才读草稿）。实测事件先于返回：三次运行 `event main=x/m1 @120.2` 先于 `setRole resolved @120.4`。
- 建议：教学的起点定为“`onConnected` 之后，联系人流程的 `pending` 清空且 `host.sessionId` 非空”的那一刻，记下这个会话 id 作为之后“换会话”的基准；写进 `lesson.test.ts`（先接好后开会话、开会话失败、开会话期间用户点了别的联系人）。

## 15. 应当改：验收映射漏了几条，也有对不上的

- 哪里：plan 第 5、6 节。
- 问题：
  1. `model-gate`（`hasModel` 的真、假、null 与读失败、Profile 指名模型）是这次最容易回归的逻辑，但切片 E 的自跑清单里没有 `model-gate.test.ts`，验收映射里也没有。
  2. connect.md 输出 8（替用户选哪个模型，两处同一张表）、输出 4（同模板已有一家就复用、“已经填过”可以留空）、输出 5（只写用户改过的项）没有映射到 `connector.test.ts`（映射表只写了“connect 8、10 到 13”，其中 8 的内容是 connector 的，4、5 只在 e2e 验收 3 里看）；输出 5 的“还原”“测一下改了输入结果收掉”也只到 dom 测试。
  3. conversation.md 输出 81（帮助菜单的 `when.requires` 与两个命令）被映射到 `ContactCover`、`WritingCompanion`、`DeskCompanion` 的 dom 测试，这些测不到菜单；应映射到 agent 插件级测试（命令与菜单登记，`commands/shared/menus.test.ts` 一类）加 `needsModel`、`canLearn` 的公开状态测试。
  4. conversation.md 输出 42、53 的改动（提示卡按钮换成“接上模型”、没有模型的联系人流程）没有映射；`model-notice.ts` 现在没有单测文件。
  5. connect.md 输入与前置条件“最窄 320 像素”、状态与转换“一次只有一次连接在途”没有映射（后者可由 `connector.test.ts` 覆盖）。
  6. 计划里“`bots-chat.e2e.ts` 与 onboarding 的 e2e 各跑一次作基线”：`bots-chat` 的“没有模型”相关用例的现有定位点（`data-messages-add-provider`、`data-companion-add-model`）会被新第一屏替换，改定位点前先搜 e2e 辅助函数（见记忆“改定位点前先改 e2e 辅助函数”），计划没有列出这一步。
- 证据：`neuro-book/src/plugins/agent/web/components/ContactCover.vue:68`（`data-messages-add-provider`）、`WritingCompanion.vue:297`（`data-companion-add-model`）；两个定位点在 `neuro-book/e2e/bots-chat.e2e.ts` 与 `WritingCompanion.dom.test.ts` 里有引用；plan 第 5 节切片 E、第 6 节表。
- 建议：补上述映射；切片 E 加 `model-gate.test.ts`、`model-notice` 单测、命令菜单测试；在切片 E 开头加“搜 e2e 对旧定位点的引用并同步改”。

## 16. 可以不改：Spec 80 里“星璃回话期间这一条不在”与第 2 步在回话期间出现，字面上冲突

- 哪里：conversation.md 输出 80 的第 2 步与倒数第二条。
- 问题：第 2 步“星璃申请改这一章时出现”，此时运行状态是 running/waiting（回话还没结束），倒数第二条却说“星璃回话期间这一条不在”。计划把它读成“除审批等待外回话期间不画”，实现没有问题；只是 Spec 晋升后读者会困惑。
- 建议：晋升时把倒数第二条改成“回话期间（等你批准时除外）这一条不在”。

## 17. 可以不改：合同升到 7 与 Cosmos 等使用方的影响面（已核对，列出要同步改的测试）

- Cosmos 的 `cosmos.models/settings` 只是 `{id, ...modelsSettingsSpec}`（`cosmos/src/plugins/models/shared/contracts.ts:15-18`），服务端用同一个核心的远程实现，所以版本升到 7 与新增 `templateModels` 会自动带上；Cosmos 只有后端，没有浏览器端页面消费者，没有版本断言（`cosmos/src/plugins/models/models.test.ts` 里没有 `version`、`anthropic`）。浏览器与服务端同一构建，不存在跨版本调用。
- Claude 变成可添加后，Cosmos 里也能添加（行为变化，无冲突）。
- 要同步改的现有测试：`nb-models/src/contract/settings-spec.test.ts:32`（`version: 6`）、`nb-models/src/core/providers.test.ts:92、126`（anthropic 为 `addable: false, reason: "login"`、`addProvider` 得 `template-unavailable`）、`neuro-book/src/plugins/models/web/components/AddProviderDialog.dom.test.ts:44、69`（以 anthropic 作“要登录”的样例，需换一个仍要登录的模板，如 `openai-codex`）、Lab 的 `models/web/lab/fixtures.ts:162`。计划切片 A 只写“nb-models 与 plugins/models 的 bun 测试”，没点名这几处。
- `anthropic` 的认证头：`listing.ts:75` 对 Anthropic“跟随模板”用 `x-api-key`，对话请求按接口格式缺省也是 `x-api-key`（`target.ts:33` 的注释）；计划要求的“用测试证实发出的是 x-api-key”合理，未核实的是 pi-ai 的 Anthropic 适配器对 `sk-ant-oat…`（订阅令牌）形状的密钥会不会改走 Bearer，建议测试里同时给一个 `sk-ant-api03-…` 形状的假密钥。

## 已核对、计划依赖且成立的几点（不用改）

- 事件与返回的先后：`setRole` 写入后快照事件先到、返回后到（三次实测），计划“只看快照判接好”的设计正确。
- `hasModel` 变真后接着打开等着的联系人：`contact-opener.ts:266-276` 确实存在，但只对 `pending` 不为空的联系人起作用（见第 6、14 条）。
- `setKey` 返回时服务端的列表拉取已经在途（实测 `refreshing: true`），只在自动更新开着、已启动时成立（见第 1 条）。
- 目录自带成员与列表报错：目录模板在列表失败或没有列表时成员来自目录，且设了密钥即可用（实测 DeepSeek 无密钥 0 个可用、设密钥后 4/4 可用，快照里 `source.error` 为 null、`state: none`），“列表报错不拦”成立。
- `quota`、`auth`、`busy`（`rate_limit`）、`network`（连接被拒）、`model`（404 或 400 带模型说法，原文里带 `model_not_found`、`not_found_error`、`Model Not Exist`、Ollama 的 `model "x" not found`）都能从真实 `check` 返回得到；`address` 需要 `not-found` 的新判据（`check` 现在 404 一律是 `provider` 且 `code: null`）；`local` 与 `window` 见第 3 条。
- 跨插件边界：onboarding 与 agent 对 models 的运行时导入只能走 `shared/contracts.ts`，计划“`contracts.ts` 转出”符合 `architecture.test.ts` 的规则；`connectPanelKey` 用窗口服务键经 `services.resolve` 取、取不到回落设置页的做法，与 agent 现有取 `markdownKey` 的写法一致。
