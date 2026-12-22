---
schema: nbook.task/v2
taskId: t16-nomodel-connect-impl
status: active
updated: 2026-12-21
---

# “还没有模型”装进真实工作台：接上模型与四步教学

## 目标与范围

把主人选定的“还没有模型”定稿装进真实工作台：第一屏、选一家、填密钥、选模型、七种接不上的说法、接上后的教学与“帮助”里再学一遍；接入流程与失败分类和新手引导共用一份。

合同：[`models/connect.md`](../../../../../docs/specs/models/connect.md)、[`models/service.md`](../../../../../docs/specs/models/service.md) 输出 30 到 32、[`onboarding/first-run.md`](../../../../../docs/specs/onboarding/first-run.md) 输出 7、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 76 与 79 到 81。做法见 [`plan.md`](plan.md)。

## 当前状态

2026-12-22 切片 A 到 G 做完，停在干净的提交点（派单 task_37cb8a66f56a）。没推送、没合入 master，合入等主人点头。

- **分支** `notnotype/w66-nomodel-impl`，在 `c0d97f023` 之上 18 个提交。前 12 个：
  - `ec371bd11` 修设置文件越写越长（见下面“卡死的原因”）。
  - `739bba035` 切片 A：`check` 分清没有这个模型（`model-not-found`）与地址不对（`not-found`）；Claude 用密钥添加，名字“Anthropic (Claude)”；`templateModels`，合同版本 7。
  - `be0617c75` 切片 B：`plugins/models/shared/` 的 `connector.ts`、`connect-failure.ts`、`provider-guides.json/.ts`、`cny.ts`、`needs-model.ts`，经 `contracts.ts` 转出。
  - `3c5d958f9` 切片 C：引导的 `connect-ai.ts` 改用共用流程；失败码加 `busy`、`model`。`aa51c568e` 变更记录。
  - `47e2b79fc`、`6d74def6f`、`bc4dc8f7b`、`7782f6b5e` 切片 D：`models/web/connect/panel-state.ts`（六页：选一家、问答、全部、填密钥、选模型、全部模型）、`format.ts`；窗口服务 `connectPanelKey`（入口 `connect-entry.ts`，组件动态加载）；`web/components/connect/` 九个组件各带 `.md`；Lab 场景 `ConnectPanel` 19 个（七种失败、英文、390 宽）；`ConnectPanel.dom.test.ts`。
  - `7be979230`、`0e527732d` 切片 E 主体：`agent/web/model-gate.ts`（`hasModelOf` 按 Profile 指名的服务商判断；`createModelConnect` 管面板开在哪个位置，有了模型自动收起，没有面板服务时回落到设置）；`ModelDoor.vue`（定稿第一屏，插图复制自定稿 `lyra-tea.webp`）；`ContactCover` 加 `no-model` 一步、面板画在盖层里；消息视图、写作搭子、书房面板三处都接上，旧的“添加服务商”按钮删掉；文案改成“现在就能写 / 接上模型”。
  - `8ae06680b` 两份组件文档的 frontmatter、英文“能读多少字”的占位符（改为 `{{wan}}0k`）。
  这一轮 6 个：
  - `bd66b6a7f` nb-agent-ui 的对话视图加 `composer-top` 插槽与 `attention`（要点的按钮外扩一圈光，审批选完移到“提交”；时长取 `--motion-base` 的十倍）；`composer.fill` 加 `transient`，只换输入框的字、不存草稿。
  - `d8ee93026` 切片 E 收尾与 F：`lesson.ts`（发送、批准、撤回、最后一步；撤回端口现在传 null，不出现、不计步）、`lesson-chapter.ts`（活动标签的章节，否则活页夹第一个有正文的，否则自带样例）、`LessonBar.vue`（带同名文档、Lab 6 个场景、dom 测试）；提示卡“接上模型”在消息视图原处开面板，盖在会话上，返回回到会话；帮助菜单两条命令 `nbook.help.connect-model`、`nbook.help.learn-agent` 与公开状态 `nbook.agent/needsModel`、`canLearn`；模型快照改为入口激活就读（Lab 除外）；由第一屏接好后打开第一个联系人，打开了作品时开始学一遍。
  - `29bee02df` `no-model.e2e.ts`；e2e 跑出的缺陷：自动挑的模型被说没有时标题写成“没有“”这个模型”，连接结果带上试过的模型 id；第一屏没有联系人写“AI”、别的 bot 用自己的头像。
  - `4ce0b052e` 收掉对话位置时结束学一遍；书房面板的第一屏写看板娘的名字。
  - `2a293af91` 第一屏的“接上模型”用定稿的浅底按钮（nb-ui 没有这种变体，在组件里覆写）；CHANGELOG 两条。
  - `c09999a49` 中转站与本机接上后的标题写主机名或软件名（真实页面截图里看出来的）。
- **主工作区**：Spec 提交 `4148c61d3`：conversation.md 输出 79 到 81 晋升（只留“一批审批选完光移到‘提交’”一句 planned，那是纯样式、没有断言）、输出 42 与失败表改成“接上模型”、公开状态与命令登记进边界；service.md 输出 30 到 32 晋升、输出 12 改版本 7 并加 `templateModels`；first-run.md 的连接流程一条晋升；connect.md 写了实现合同，仍是 `planned`、注册表标“待晋升”（见下面“没验的”）。
- **验收结论**（2026-12-22，最后一次构建之后）：
  - 应用 typecheck 过；vitest `models/web`、`agent/web`、`lab/web/fixtures` 29 个文件 233 条过；bun `agent/web`、`models`、`onboarding`、`architecture.test.ts` 355 条过；nb-agent-ui 的 `AgentConversationView.dom.test.ts` 与 `style-tokens.dom.test.ts` 过；session-host 全部过（一条后端的“5000 个会话 50 毫秒”在负载 13 时超时，单独重跑过，与改动无关）。
  - e2e：`no-model.e2e.ts` 5 条过（验收 1 到 4；七种失败里 auth、quota、busy、address、model 在一条里走，network、local 在另一条）；`bots-chat.e2e.ts` 没有模型那条与验收 1 到 4 共 8 条过（引导的 e2e 没重跑，见下）。
  - `governance:check` 0 失败（存量警告 261 条不在范围）；worktree 与主工作区的 `docs:check` 都 0 失败。
  - 变异检查：`transient` 回声不存草稿的那一行改坏后用例失败。
- **截图**：主工作区 `.local/nomodel-impl-shots/`。`side-*.png` 22 张是实现（左）与定稿 nomodel-2（右）并排，1600×900 亮暗、1366×768；`raw/` 是原图；`side-390-lab.png` 与 `lab-390/` 是 390 宽亮暗（Lab 场景：第一屏、选一家、学一遍最后一步），`lab:shot` 报告横向溢出 0。390 宽下工作台不让右栏展开（窗口太窄），产品页面里看不到消息视图，所以 390 只能在 Lab 里截。截图脚本在 worktree 的 `.local/nomodel-shots.mts`（不进仓库），拼图脚本 `compose.py`。
- **和定稿不一样的地方**：消息视图头上仍是工作台的“新对话”或联系人名一行（定稿没有）；学一遍第 1 步时 bot 第一屏仍画“试试这些”开场指令（定稿只有立绘与一句问候）；定稿第 3 步“撤回”没做（按派单留端口）；选一家在 Lab 样例里少智谱（样例目录没有它，产品里有）。
- **没验的**：
  - connect.md 里没有断言守着的句子：填密钥页的官网链接在系统浏览器打开、密钥框“看一眼”、回车等同点“接上”、“更多”里地址的“还原”与 `env:`、选模型页的菜单与“全部 N 个”、没绑成时的原因、换页方向、到别的页的焦点、进度对读屏播报（进度现在只在按钮文字里，读屏不播）、“他们的原话”、提醒色与错误色。补测试或补实现后再晋升。
  - 引导（onboarding）的 e2e 没重跑；改动只碰它共用的 connector（单测全过）。
  - 学一遍的“批准”一步只有单测与 dom 测试，e2e 用的是没有章节的样例（两步），没走真实的改稿审批。
  - 命令“接上模型”在没有打开作品时去设置那一支没有测试。
- **与计划不同的地方**：
  - Claude 在官方地址上只发 `x-api-key`，是从 pi-ai 的 `anthropic-headers.ts` 读出来的：本机测试只能用非官方地址，那时 pi-ai 另加 `Authorization: Bearer`，所以“发的是 x-api-key”这条没有实测，只测了加得上、认得 Anthropic 说没有这个模型。
  - 引导里自定义服务商没填名称或地址时，现在一个远程调用都不发（以前先读一次快照）；同一地址的中转站沿用原来那一家（connect.md 输出 4），引导的测试照这两点改了。
  - 引导没有“本机没回应”的单独说法，`local` 与连不上用同一句。

### 卡死的原因（已修）

不是卡死，是越来越慢：每多一家，添加与写模型的耗时约乘十（第五家 1 秒、第六家 13 秒）。设置文件涨到 8.5 MB，几乎全是空格。`settings/shared/layer-text.ts` 的 `formatting()` 拿“第一处以空白开头的键”的缩进当缩进单位；根对象的键与 `{` 同一行时（测试场地用 `JSON.stringify` 写的初始文件就是这样），第一处缩进的键在嵌套值里，每写一次缩进单位更大。产品问题：用户手写或别的工具写出这种首行时一样会中招；产品自己建的文件不会。改成只从独占行首的顶层键推断，看不出时用四个空格，`layer-text.test.ts` 补了一条反复写的用例。

### 实测到、实施时要用的事实

- `check` 遇到“没有这个模型”时 `kind` 是 `provider`、`code` 是 null，只能从 `raw` 认。各家原文（本机假端点，正文照各家的形状写）：
  - OpenAI：`404 The model … does not exist or you do not have access to it. … (type=… param=model_not_found)`
  - DeepSeek：`400 Model Not Exist …`
  - Ollama：`404 model "x" not found, try pulling it first …`
  - Anthropic：`404 {"type":"error","error":{"type":"not_found_error","message":"model: claude-9"}}`
  - Gemini：`Google API error (404): models/gemini-9 is not found for API version v1beta …`
- 地址不对时：`404 Not Found: /v1/chat/completions`、`404 nope`、`404 status code (no body)`。HTML 的 404 可能带 `/v1beta/models/x:…` 这样的路径，判据不能把路径里的 `models/` 当成说模型。
- 拿密钥的网址，在官方文档里找到的：DeepSeek `platform.deepseek.com/api_keys`；Kimi `platform.kimi.com/console/api-keys`，国际站 `platform.kimi.ai/console/api-keys`；智谱套餐 `bigmodel.cn/apikey/coding-plan-per`（定稿里是旧地址）；OpenAI `platform.openai.com/api-keys`；Gemini `aistudio.google.com/apikey`；xAI `console.x.ai/team/default/api-keys`；OpenRouter `openrouter.ai/settings/keys`，充值 `openrouter.ai/settings/credits`；MiniMax `platform.minimax.cn/user-center/basic-information/interface-key`，国际站换成 `platform.minimax.io`。
- 没找到官方依据、先不写进资料的：DeepSeek 与 Kimi 的充值页、Mistral 的密钥页。

## 下一步

1. 主人看并排图（`.local/nomodel-impl-shots/side-*.png`）与上面“和定稿不一样的地方”，点头后合入。
2. 合入时在 connect.md 的“证据”补三行（实现入口 `shared/connector.ts`、`web/connect/panel-state.ts`、`web/components/connect/ConnectPanel.vue`；合同测试 `shared/connector.test.ts`、`shared/connect-failure.test.ts`、`web/connect/panel-state.test.ts`、`web/components/connect/ConnectPanel.dom.test.ts`；Smoke `e2e/no-model.e2e.ts`）：这些文件进 master 之前链接过不了 `docs:check`。
3. connect.md 晋升前补“没验的”第一条里的测试；合入后重跑引导的 e2e。
