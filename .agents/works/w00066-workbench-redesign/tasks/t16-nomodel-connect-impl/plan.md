# 实施计划：“还没有模型”装进真实工作台

## 1. Context

主人 12-20 在 w00066 t15 的评审板 `nomodel` v2 选“就按它做”。现在没有模型的人点进消息视图，只看到“添加服务商”，按了打开一整页设置。要换成：第一屏、选一家、贴密钥、确认模型、学一遍，全在右边栏里。

- 合同：[`models/connect.md`](../../../../../docs/specs/models/connect.md)（新）、[`models/service.md`](../../../../../docs/specs/models/service.md) 输出 30 到 32、[`onboarding/first-run.md`](../../../../../docs/specs/onboarding/first-run.md) 输出 7、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 76、79 到 81。
- 定稿（只读）：worktree `w66-t15-ide-finish` 的 `.local/ide-finish/nomodel-2/`。
- 已定：接上只绑主力；教学的“撤回”一步留接口、不做假的；每家的资料放一份数据；没核实的不写；价钱来自模型目录；接入流程与失败分类和新手引导共用；没有正文时用自带的样例。
- 约束：分支 `notnotype/w66-nomodel-impl`，不推送，合入要主人点头；不碰真实作品与真实密钥；重任务 `heavy.ts --slots 1`。

## 2. 技术选型

| 问题 | 选用 | 理由 |
|---|---|---|
| 面板状态机 | 手写，`shallowRef` 加序号作废 | 与 `connect-ai.ts`、`contact-opener.ts` 同一种写法；引状态机库只为九页不值 |
| 下拉、搜索框、折叠、开关 | nb-ui 现有组件 | 规范要求 |
| 资料校验 | TypeBox | 仓库已有 |
| 网址外开 | 沿用窗口现有的外链打开方式 | 不新增出口 |

## 3. 关键设计

### 3.1 `packages/nb-models`

- `core/model-missing.ts`（新）：`missingOf({status, code, message}) → "model-not-found" | "not-found" | null`。404 或 400 且错误的类型、码指向模型（`model_not_found`、`not_found_error` 加 `model:`、`Model Not Exist`、`models/x is not found`、Ollama 的 `model "x" not found`）为前者；其它 404、405 为后者。`check()` 失败且 `kind` 为 `provider` 时用它填 `code`，`kind` 不动，对话请求的归类不动。
- `contract/settings-spec.ts`：加只读方法 `templateModels({template, ids ≤ 20})`，行是 `{id, name, contextWindow, price}`；合同版本 7。实现读打包目录，不读在线目录。
- `core/templates.ts`：`anthropic` 的 `reason` 为 null、`access: "key"`、名字“Anthropic (Claude)”。例外只写这一家并注明依据（官方接口认 `x-api-key`，12-20 用假密钥实测回 401 `invalid x-api-key`）。`addProvider` 读的是同一张表。要用测试证实发出的是 `x-api-key`，不是 `Authorization`。

### 3.2 `plugins/models/shared/`：共用的流程与资料

- `connector.ts`：`createModelConnector({remote, clock, listingTimeoutMs})`，纯逻辑、不碰 DOM。`connect(request, {signal, progress})` 依次：
  1. 找到或建出服务商。目录模板按模板 id 复用已有的；空白模板只复用调用方给的 id。
  2. `updateProvider` 只写用户改过的项（地区、地址、格式、认证、请求头、代理、自动加入）。
  3. `setKey`。放在第 2 步之后：密钥一写下服务端就去拉列表，要用对的地址与代理。
  4. 手填了模型名时 `upsertModel`，否则等列表落定再挑。列表报错按原因映射：`auth`、`no-credentials`→`auth`；`not-found`、`bad-response`→`address`；`unreachable`、`timeout`、`proxy`→`network`，本机模板→`local`。已有可用成员（目录自带）时列表报错不拦，由第 5 步下结论。
  5. `check`，失败经 `connectFailureOf({kind, code, template})`。手填的模型名得到 `model` 时 `removeModel`。
  - `bindMain(reference)` 单独，由调用方决定什么时候绑。
  - 进度：`connecting`、`listed(n)`、`checking`。`signal` 作废后不再写任何东西，已写下的留着。
- `connect-failure.ts`：失败码表与映射，唯一一份。真实的 `kind` 是 `network | rate_limit | auth | quota | context_overflow | provider | local`；引导现在写的 `rate-limit`、`billing`、`permission`、`not-found` 都不存在，删掉。
- `provider-guides.json` 加 `provider-guides.ts`：每家 `{name, aliases, site, keyUrl?, topUpUrl?, keyPrefix?, abroad?, plan?, prefer?, checked: {date, basis}}`。引导的 `prefer` 搬来，两处同一张表。没核实的键不写。测试核对：模板存在、`https`、没有多余的键、有网址就有 `checked`。
- `cny.ts`：汇率 7 与一字一个计费单位的口径只在这里；交回 `{kind: "none" | "free" | "plan" | "below-cent" | "amount", …}`，文字由界面写。
- `needs-model.ts`：`needsModel(snapshot)`，没有任何角色绑着模型。
- `contracts.ts` 转出以上，另加窗口服务 `connectPanelKey`。

### 3.3 `plugins/models/web/connect/`：面板

- `models/web/plugin.ts` 加第二个浏览器入口 `connect`：`onStartup`、`provides: [connectPanelKey]`；设置页入口的激活时机不变。服务是 `{load(): Promise<Component>, reset(): void}`，组件动态导入。
- `panel-state.ts`：每窗口一份。`page` 为 `pick | ask | all | key | pick-model | all-models`，加 `from`（返回去哪）、每家的草稿、`phase`、`failure`。返回即作废在途连接。
- 组件（各有同名 `.md` 与 Lab 场景）：`ConnectPanel.vue`（头、换页过渡、Esc、焦点）、`PickProvider.vue`、`ModelQuestions.vue`、`AllProviders.vue`、`ProviderKeyForm.vue`、`ConnectMore.vue`、`ConnectFailureNote.vue`、`PickModel.vue`、`AllModelsList.vue`。`HeadersEditor`、`ProviderIcon` 复用。
- 可观察状态：根 `data-connect-page`、`data-connect-phase`、`data-connect-failure`；主按钮 `data-connect-submit`；行 `data-connect-provider`。
- “测一下”先按现在填的存下（同第 1、2、3 步），再 `detectApi`、`adoptApi`。

### 3.4 `plugins/onboarding`

`connect-ai.ts` 去掉自己的 `ensureProvider`、`pickModel`、`failureOf`，改用 3.2；视图形状与对外行为不变（主力已绑着别的时不换）。失败码加 `busy`、`model`，两种语言各加一句；`quota` 那句去掉“或者请求太频繁”。

### 3.5 `plugins/agent/web`：第一屏、命令、菜单

- `model-gate.ts`：`createModelGate({snapshot, failed, profileNamesModel})` 交回 `hasModel`（读失败为真、没读到为 null、否则 `!(needsModel && 没有 Profile 指名模型)`）、`connecting`（哪个位置开着面板）、`open(position)`、`leave()`，以及 `onConnected`：`connecting` 不为空而 `needsModel` 由真变假时报一次，随后清掉 `connecting`。判“接好了”只看快照，不看面板的 `done`：快照可能先于 `setRole` 的返回到达，那时面板已经被拿掉。
- 打开流程不改：`contact-opener.ts` 现在就会在 `hasModel` 变真时接着打开等着的联系人。
- `ContactCover.vue`：加 `{kind: "no-model"}`，`no-model` 一步与它同一画法；面板开着时在盖层里画 `connectPanelKey` 的组件。`components/ModelDoor.vue`（新）画第一屏。`MessagesHost` 在没有会话、`hasModel` 为 false 时盖它（先于 `pick-bot`）；`WritingCompanion` 的空态与 `DeskCompanion` 同样。没点过联系人时，接好后打开第一个联系人。
- 面板服务不在时，按钮回落到 `openModelSettings()`。
- `model-notice.ts`：`noProvider` 卡的动作改成 `connect-model`，由宿主揭示消息视图并打开面板。已有服务商而没绑角色的仍是 `roleUnbound` 卡。
- 命令 `nbook.help.connect-model`、`nbook.help.learn-agent`，帮助菜单两项各以 `when.requires` 挂在新的公开状态 `nbook.agent/needsModel`、`nbook.agent/canLearn` 上。

### 3.6 教学

- `packages/nb-agent-ui`：`AgentConversationView` 加插槽 `composer-top`（停靠区与输入框之间）与属性 `attention?: "send" | "approve" | null`，写在根的 `data-attention` 上；发送与“批准”按钮的光只由这里的样式画，减弱动效时是静止的一圈。包里不认识“教学”。
- `agent/web/lesson.ts`：`createLesson({host, chapter, undo, texts})`，步骤 `send | approve | undo | next`。只读 `host.ctx`（`run.status`、`pendingInputs`、会话 id）与发 `composer.fill`、`composer.submit`；不改运行时。
  - 开始时收着原草稿，发出或跳过之后放回。发出的判断：运行开始。出现本会话的审批进 `approve`；审批没了而运行还在时不画；运行结束进 `undo` 或 `next`。回话失败、换会话、关位置都收起。
  - `undo: LessonUndoPort | null`：`{available(): boolean; target: string}`。现在传 null，这一步不出现、不计圆点。w00048 做好后给一个实现即可。
- `agent/web/lesson-chapter.ts`：活动文档是 `project://` 下章节时用它，否则按 `manuscripts.binder` 的次序取第一个有正文的；都没有交回 null，第一句改用自带样例（写在文案里，只放进这句话）。
- `components/LessonBar.vue`（新）：圆点、标题、一句话、“跳过”；最后一步三句开场白；跳过后的一行可以关。

## 4. Spec 与文档改动

- `models/connect.md`：“还没有模型”的定义补“也没有 Profile 指名模型”；`done` 事件去掉，宿主看快照。
- `agent/conversation.md` 输出 80：补回话失败时收起。
- 核对后晋升；各组件 `.md`、两种语言的文案、`CHANGELOG.md` 的 `[Unreleased]`。

## 5. 切片

| 片 | 内容 | 自跑 |
|---|---|---|
| A | 3.1 | nb-models 与 `plugins/models` 的 bun 测试 |
| B | 3.2 | 同上，加 `connector.test.ts`（真实服务端加本机假端点） |
| C | 3.4 | `onboarding/connect-ai.test.ts`、`locales.test.ts` |
| D | 3.3 | 面板的状态与 dom 测试、Lab |
| E | 3.5 | `messages-model`、`session-host`、各 dom 测试、`architecture.test.ts` |
| F | 3.6 | nb-agent-ui 的 dom 测试、`lesson.test.ts` |
| G | e2e、并排图、晋升 | 见第 7 节 |

每片一个提交，测试先于实现写出失败方式；否定断言（没有撤回一步、没有单价不显示、手填失败不留行）做变异检查。

## 6. 验收映射

| 条目 | 覆盖 |
|---|---|
| service 30 | nb-models 单测，五家的真实错误形状 |
| service 31、32 | `models.test.ts`：版本、上限、未知模板；Claude 加得上且发 `x-api-key` |
| connect 8、10 到 13 | `connector.test.ts` |
| connect 14、15 | `provider-guides.test.ts`、`cny.test.ts` |
| connect 1 到 7、9、16 | `panel-state.test.ts`、`ConnectPanel.dom.test.ts`；焦点与返回再由 e2e 走 |
| first-run 7 | `connect-ai.test.ts` |
| conversation 79、81 | `ContactCover`、`WritingCompanion`、`DeskCompanion` 的 dom 测试，e2e |
| conversation 80 | `lesson.test.ts`，e2e（真实的编辑工具与审批） |
| connect 验收 1 到 4 | `e2e/no-model.e2e.ts` |

## 7. 验证

- 起点基线：改动前先跑 `bots-chat.e2e.ts` 与 `onboarding` 的 e2e 各一次。
- 合入前：上面的单测与 dom 测试；typecheck；`governance:check`；`docs:check`；e2e 三个文件（`no-model`、`bots-chat`、引导）。都经 `heavy.ts --slots 1`。改完只重跑覆盖改动的文件。
- 真实页面：开发服务带样例作品，假服务商；1600×900 与 1366×768、亮暗两色，逐屏与定稿并排，差别逐条写。
- 不验：真实服务商的真实密钥；各家原文换了说法之后 `missingOf` 认不认得（认不出时退回“地址不对”或“其它”，原话照样能看）。

## 8. 测试分工

主会话自己写，不派子代理（派单要求）。

## 9. 不做与风险

- 不做：AI 改动的撤回、订阅账号登录、绑其它角色、改消息与 Bot 侧栏（别的席位在改）。
- `ContactCover`、`MessagesHost` 与 t15 的消息侧栏改动可能撞：只动盖层与它的条件，不动列表。
- “还没有模型”从“没有服务商”变成“没有绑角色”：加过服务商没绑角色的人点联系人会先看到第一屏，进去一步就能绑。会话里直接选了模型的照常用。
- 判“没有这个模型”靠服务商的原文：用真实形状的样本测，认不出时不误报成“密钥不对”。
- 教学依赖模型真的申请改稿：不申请就直接到最后一步，不卡住。
