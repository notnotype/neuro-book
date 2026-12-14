# t38 验收映射与验证

回到 [plan.md](../plan.md)。条目字母见 [spec-draft.md](spec-draft.md)。用例都测可观察结果；写法规则见 testing README 的“测试写法”。否定断言（不出现、不改动）一律先变异再信：变异前先提交，恢复用 `git show HEAD:<文件> > <文件>`。

## 验收映射

| 条目 | 用例（层） | 关键断言 | 变异检查 |
|---|---|---|---|
| A | `nb-agent-ui` dom，改写 `AgentConversationView.dom.test.ts:1116`（原“canCreate 为假不画第一屏”） | 带 identity 且 `recent` 非空：画头像、名字、起手式，`[data-welcome-recent]`、`[data-welcome-session]`、`[data-welcome-all]` 都不存在；不带 identity 且 `canCreate` 为假：什么都不画；`canCreate` 为真：与基线一致 | 去掉 `:show-recent="canCreate"`，“不画最近对话”应失败；去掉 identity 条件，“不带不画”应失败 |
| B | `agent/web/messages-model.test.ts` 单测加 `bots-chat.e2e.ts`；Head 的 dom 用例 | pending 时 `headAs` 是联系人名字与头像，选联系人页是“全部 bot”加图标，其余 null；e2e 里正在打开时头部是 bot 名而不是前一个会话 | 让 `headAs` 恒为 null，单测与 e2e 失败；pending 不带头像，头像断言失败 |
| C | 新增 dom：渲染真实 `AgentConversationTurn`（dock 与非 dock 各一组） | dock：角色行是 bot 名加头像、用户侧是“我”、模型标签与用量行不在 DOM；非 dock：模型标签与用量行仍在 | 去掉 dock 条件，两组之一失败；头像加载失败退回图标另有一例 |
| D | `locales.test.ts:43-54` 与 `AgentConversationView.dom.test.ts:602、616` 改写 | 渲染出的文字含“想了 N 轮”“做了 N 步”“我”“助手”，不含旧词 | 把键值改回旧词，用例失败 |
| E | 新增纯函数单测 `welcome-of.test.ts`；`agent-conversation.e2e.ts:396` 附近防会话档回归 | owned 会话：identity 来自 owner，起手式来自它自己的岗位，岗位元数据未到时 `starters` 为空且不含写作助手的三条，`recent` 为空；会话档：最近 3 个加写作助手起手式不变 | 让元数据未到时退回 `profileKey()`，“起手式为空”应失败 |
| F | 同 B，加 `bots-chat.e2e.ts` 的封面检查（`:535`、`:680`） | 同 B | 同 B |
| G | `ContactCover` 的 dom 用例 | 没有模型的封面正文含 bot 名字 | 去掉 `{{name}}` 传参，用例失败 |
| H | `bots.test.ts`，照 `:2069`（布局验收 1）与 `:2752`（验收 9，系统标签）写助手版 | `nbook.bots.general` 的 system 块不含“写作助手”；有 persona 槽与记忆槽，没有 `slot-unplaced`；记忆引导出现；不设 hidden 且有审批行与 Skill 一节；写作助手的提示词与改前一致 | 在 ROLE 里加回“写作助手”，用例失败；去掉 persona 槽，`slot-unplaced` 断言失败 |
| I | `bots.test.ts` 与 `welcome-of.test.ts` | 两个岗位 starters 各 3 条且文字与计划一致；星璃改 starters 后岗位 VERSION 仍 "4" | 删掉星璃 starters，用例失败 |
| J | `bots.test.ts` | 助手 persona 文件有标题与正文，不含名字；新建后复制到 bot 目录的内容与内置文件一致 | 在模板里写入名字，用例失败 |
| 输出 2、3、20 与 182 行 | `bots.test.ts:853`（改为两个预设）、`bot-settings-page.dom.test.ts`（约 `:1083`）、`NewBotDialog` dom 用例 | 预设列表是星璃与助手；对话框缺省选星璃，不管声明顺序如何都排第一；单选组出现 | 把对话框改回取 `list[0]` 并让助手排前，缺省断言失败 |
| 输出 19、25、26（service） | `providers.test.ts:98`（改为四个空白模板）、新增本机服务用例 | 本机服务添加后 `auth` 为 none、不要密钥；`/v1/models` 不带类型的模型被自动加入；不带窗口的模型不启用；地址缺省预填 11434 | 把 `blank-local` 改成 `access: "key"`，免密钥用例失败 |
| K | `nb-harness` listing 单测 | 带 `max_model_len` 的行读出窗口；缺失留空；`context_length` 的既有读法不变 | 让缺失时填默认值，用例失败 |
| L | `providers.test.ts` | 添加前后四个角色的绑定不变，包括全空仍全空 | 在 `addProvider` 里顺手绑 main，“全空仍全空”失败 |
| M | `models` dom（`ModelRow`、`ModelEditDialog`）加 `models.e2e.ts` | 缺窗口的行里有按钮，点了编辑对话框打开且窗口字段获得焦点；填好后开关可用 | 把按钮改回纯文字，用例失败；去掉初始焦点，焦点断言失败 |
| 搜索（settings-pages 输出 3） | `AddProviderDialog.dom.test.ts:45` 一带 | 搜“Ollama”“自定义”命中本机服务；原有的名字、地区命中不变 | 把 `matches()` 改回只搜名字，用例失败 |

## Lab 场景

- bot 第一屏：一个新场景，中文与英文 390 宽两个变体；含有起手式、无起手式、没有模型三态。
- 头部替身：正在打开与选联系人各一个。
- bot 档角色行：显与隐对照（Q1 定后保留一种）。
- 新建 bot 对话框：现有 multiple 场景在 `bots/web/lab/fixtures.ts:64`，补“内置两个预设”，用真实头像。
- 加供应商对话框：`lab/sample.ts:108`、`lab/fixtures.ts:105` 补第四个空白模板。
- 新建组件文件后要碰一下 `component-index.ts`，再开服务；改了 exports 或加了文案键后重启开发服务。

## e2e 清单（收口，不超过 8 个文件）

范围：`bots-chat.e2e.ts`（头部替身、封面、助手预设新建）、`models.e2e.ts`（本机服务添加、补窗口入口）、`agent-conversation.e2e.ts`（会话档空态防回归）、一个工作台冷启动用例；其余按改动面再加，超过 8 个写 `NB_E2E_WIDE`。开工前先在 master 上对这几个文件跑基线，已知原有失败对 e2e 已知清单的行号。负载低于 14 并稳定再跑；停掉别的开发服务；先构建三份产物；`bots-chat.e2e.ts:69` 等断言头部标题“星璃”的地方要先核对在“正在打开”阶段仍成立。

## 其他验证

- `bun run test:affected`；typecheck 分三段，vue-tsc 加内存上限。
- 新内置岗位与预设：跑 bots 插件测试；没有新插件，`server.test.ts` 不改；打包与安装布局下核对 `general/persona.md` 与 `general/avatar.webp` 找得到（`locateBuiltinBots`）。
- 每个界面切片在开发服务上点一遍真实页面（e2e 是生产构建加减弱动效，过渡卡住只有开发构建看得到），截图用亮色。
- 合入前 `governance:check`；测试规则按行匹配，字符串里的 `Bun.sleep` 也会被报。

## 测试分工

本任务不大，主会话自己写；不派 e2e 子代理。
