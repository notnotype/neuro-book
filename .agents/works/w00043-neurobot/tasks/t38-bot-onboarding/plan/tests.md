# t38 验收映射与验证

回到 [plan.md](../plan.md)。条目字母见 [spec-draft.md](spec-draft.md)。用例都测可观察结果；写法规则见 testing README 的“测试写法”。否定断言（不出现、不改动）一律先变异再信：变异前先提交，恢复用 `git show HEAD:<文件> > <文件>`。草稿 4 撤掉了头部替身的用例（原 B、F 行与 `bots-chat.e2e.ts` 的封面头部断言）。

## 验收映射

| 条目 | 用例（层） | 关键断言 | 变异检查 |
|---|---|---|---|
| A | `nb-agent-ui` dom，改写 `AgentConversationView.dom.test.ts:1116`（原“canCreate 为假不画第一屏”） | 会话带 identity 且 `recent` 非空：画头像、名字、起手式，`[data-welcome-recent]`、`[data-welcome-session]`、`[data-welcome-all]` 都不存在，副标题是“有起手式”或“没有起手式”那句、不是“从最近对话继续”；不带 identity 且 `canCreate` 为假：什么都不画；`canCreate` 为真：与基线一致；头像 404 后退回星标徽章 | `recent` 的过滤改回不看 identity，“不画最近对话”与“副标题”应失败；去掉 identity 条件，“不带不画”应失败 |
| A2 | 同上文件，加 `availability` 为 `profile-unavailable` 与 `archived` 两例；会话档同一例 | 起手式带 `aria-disabled`，点了不发 `composer.fill`；悬停写 `availability.title`；`[data-welcome-action]` 的按钮点了发 `availability.act`，输入框上方提示卡的 `[data-availability-action]` 仍只有一份；`ready` 时起手式可点 | 去掉 disabled 判断，点击断言失败 |
| C | 新增 dom：渲染真实 `AgentConversationTurn`（dock 带 identity、dock 不带 identity、会话档各一组），Q1、Q2 定后按定的结果写 | dock 带 identity：角色行是 bot 名加头像、用户侧是“我”；dock 不带 identity：写会话 Profile 名（不是 `title`）；会话档：写 `profileName`，为空写“助手”；模型标签与用量行按 Q1、Q2 的结果在或不在 DOM；用量行隐藏后改动文件标签仍在、没有空 footer（`.acv-turn-end` 没有子元素时不存在）；头像 404 退回图标 | 去掉 dock 条件，两组之一失败；让角色行读 `session.title`，“不带 identity”一例失败；footer 条件改回旧的，空 footer 一例失败 |
| D | `locales.test.ts:43-44、53、102` 与 `AgentConversationView.dom.test.ts:602、613、616` 改写；`agent-conversation.e2e.ts:1326、1340` | 渲染出的文字含“N 次操作”“已做 N 次操作”“模型回了 N 次”“我”“助手”，不含旧词；整轮摘要同一行里“操作”只指工具调用 | 把键值改回旧词，用例失败 |
| D2 | `broken-avatar.test.ts` 与 Head、联系人列表、角色行、第一屏各一例（dom） | 头像 404 后退回图标/首字/徽章；换地址后重新取；换回出错的那个地址也重新取；`<img>` 晚到的 error 事件（地址已换）不记 | 把比较改成永远记，“换回重新取”失败；比较写死 `session.avatar`，第一屏一例失败 |
| E | 新增纯函数单测 `welcome-of.test.ts`；`agent-conversation.e2e.ts:396` 附近防会话档回归 | owned 会话：起手式来自它自己的岗位；`sessionProfile()` 为 null 与目录里没有该岗位时 `starters` 为空且不含写作助手的三条，`recent` 为空；会话档：最近 3 个加写作助手起手式不变 | 让未到时退回 `profileKey()`，“起手式为空”应失败 |
| G | `ContactCover` 的 dom 用例 | 没有模型的封面正文含 bot 名字 | 去掉 `{{name}}` 传参，用例失败 |
| H | `bots/bots.test.ts`，照 `:2069`（布局验收 1）与 `:2752`（验收 9，系统标签）写助手版；声明部分照 `:752-758` | 声明：`nbook.bots.general` 的 `name` 是“通用助手”，有 `description`、`icon`，不设 hidden，`agents` 为 `{allowed:["nbook.agent.adhoc"], recommended:["nbook.agent.adhoc"]}`，`skills` 为 `{allowed:"all"}`，没有 `stickers`；system 块不含“写作助手”“Master”“章节”“设定”“大纲”；有 persona 槽与记忆槽，没有 `slot-unplaced`；记忆引导出现；有项目与没有项目两种 ROLE 各一例；星璃的 system 与改前逐字一致 | 在 ROLE 里加回“写作助手”或“Master”，用例失败；去掉 persona 槽，`slot-unplaced` 断言失败；去掉 `agents`，声明用例失败 |
| H2 | `agent/web/profile-view.test.ts`，用助手的声明形状（不设 hidden）构造一个 entry | 审批行与 Skill 一节出现；设 `hidden: true` 的对照两项都没有 | 去掉 `hidden` 判断，对照一例失败 |
| I | `bots/bots.test.ts` 与 `welcome-of.test.ts` | 两个岗位 starters 各 3 条且文字与计划一致；星璃改 starters 后岗位 VERSION 仍 "4" | 删掉星璃 starters，用例失败 |
| J | `bots/bots.test.ts` | 助手 persona 文件有标题与正文，不含名字，不含 `<!--`；新建后复制到 bot 目录的内容与内置文件一致；同预设建两个同名 bot 都成功 | 在模板里写入名字或注释，用例失败 |
| 输出 2、3、20 与 182 行 | `bots/bots.test.ts:853`（改为 `[星璃, 助手]`）、第三方装置（`:922` 一带）加完整顺序、`bot-settings-page.dom.test.ts`（约 `:1083`）、`NewBotDialog` dom 用例、`bot-settings.e2e.ts:553-578` | `presets()` 是星璃、助手、第三方；缺省预设不可用时其余顺序不变；对话框缺省选星璃，单选组出现；关窗确认的条件对列表第一个预设 | 把排序改回只按插件 id、预设 id，助手排前，缺省断言失败 |
| 输出 19、25（service）与 30、157、236 行 | `nb-models/src/core/providers.test.ts:98`（改为四个空白模板）、新增本机服务用例；`AddProviderDialog.dom.test.ts:45` | 本机服务添加后 `auth` 为 none、不要密钥；`/v1/models` 不带类型的模型被自动加入；不带窗口的模型不启用；名称预填模板显示名、地址预填 11434、地址下面有端口小字；第一步列表行末有“不要密钥”徽章；添加后 `setAuth` 改回默认、设密钥，列表请求带 `Authorization`（已知限制的出路） | 把 `blank-local` 改成 `access: "key"`，免密钥用例失败；去掉名称预填，预填用例失败 |
| K | `nb-harness` listing 单测 | 带 `max_model_len` 的行读出窗口；缺失留空；`context_length` 的既有读法不变 | 让缺失时填默认值，用例失败 |
| L | `providers.test.ts` | 添加前后四个角色的绑定不变，包括全空仍全空 | 在 `addProvider` 里顺手绑 main，“全空仍全空”失败 |
| M | `models` dom（`ModelRow`、`ModelEditDialog`）加 `models.e2e.ts` | 缺窗口的行里有按钮，点了编辑对话框打开且窗口字段获得焦点；填好后开关可用 | 把按钮改回纯文字，用例失败；去掉初始焦点，焦点断言失败 |
| 搜索（settings-pages 输出 3） | `AddProviderDialog.dom.test.ts:45` 一带 | 搜“Ollama”“自定义”命中本机服务；原有的名字、地区命中不变 | 把 `matches()` 改回只搜名字，用例失败 |
| 打包 | `packages/neuro-book/scripts/pack-app.test.ts:62` | 安装包里 `package/bots/` 下是 `general/avatar.webp`、`general/persona.md`、`lyra/avatar.webp`、`lyra/persona.md` 四个文件 | 从目录里拿掉 `general`，用例失败 |
| 选 Profile | `agent-profiles.e2e.ts:147-187` | 新增“通用助手”后：可选组前两项仍是写作助手、星璃；后台组不变；新建会话的选择框第一项仍是写作助手、`/星璃/` 只有一个、`/通用助手/` 有一个 | （对既有断言的回归，不做变异） |

## Lab 场景

- bot 第一屏：一个新场景，中文与英文 390 宽两个变体；含有起手式、无起手式、起手式晚到（先无后有）、岗位不可用、头像加载失败、长名字六态。
- bot 档角色行：显与隐对照（Q1、Q2 定后保留一种）、dock 不带 identity、会话档写 Profile 名。
- 新建 bot 对话框：现有 multiple 场景在 `bots/web/lab/fixtures.ts:64`，补“内置两个预设”，用真实头像。
- 加服务商对话框：`lab/sample.ts:108-110`、`lab/fixtures.ts:105` 补第四个空白模板。
- 封面期间头部不做，不出场景。
- 新建组件文件后要碰一下 `component-index.ts`，再开服务；改了 exports 或加了文案键后重启开发服务。

## e2e 清单（收口）

范围（7 个文件，不超过 8）：`bots-chat.e2e.ts`（助手预设新建、bot 第一屏与角色行、没有模型的封面）、`models.e2e.ts`（本机服务添加、补窗口入口）、`agent-conversation.e2e.ts`（会话档空态防回归、`:1326、1340` 措辞）、`agent-profiles.e2e.ts`（`:147-187`，只跑这两个用例）、`bot-settings.e2e.ts`（`:553-578` 一个用例）、`lab-agent-ui.e2e.ts`（Lab 场景登记与 `:414`）、一个工作台冷启动用例；其余按改动面再加，超过 8 个写 `NB_E2E_WIDE`。开工前先在 master 上对这几个文件跑基线，已知原有失败对 e2e 已知清单的行号。负载低于 14 并稳定再跑；停掉别的开发服务；先构建三份产物。`bots-chat.e2e.ts:69` 等断言头部标题“星璃”的地方因封面期间头部照现状，不受影响。

## 其他验证

- `bun run test:affected`；typecheck 分三段，vue-tsc 加内存上限。
- 新内置岗位与预设：跑 bots 插件测试；没有新插件，`server.test.ts` 不改；打包布局核对落在 `pack-app.test.ts:62`。
- 每个界面切片在开发服务上点一遍真实页面（e2e 是生产构建加减弱动效，过渡卡住只有开发构建看得到），截图用亮色；冷启动右栏的 bot 第一屏看起手式晚到时头像名字不动。
- 合入前 `governance:check` 与 `docs:check`；测试规则按行匹配，字符串里的 `Bun.sleep` 也会被报。

## 测试分工

本任务不大，主会话自己写；不派 e2e 子代理。
