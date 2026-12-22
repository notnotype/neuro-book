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

2026-12-22 停在提交点（派单 task_a380aec38993，上下文压缩过一次，按派单先回报）。切片 A 到 D 做完，E 做了主体，F、G 没开始。

- **分支** `notnotype/w66-nomodel-impl`（没推送、没合入），在 `c0d97f023` 之上 12 个提交：
  - `ec371bd11` 修设置文件越写越长（见下面“卡死的原因”）。
  - `739bba035` 切片 A：`check` 分清没有这个模型（`model-not-found`）与地址不对（`not-found`）；Claude 用密钥添加，名字“Anthropic (Claude)”；`templateModels`，合同版本 7。
  - `be0617c75` 切片 B：`plugins/models/shared/` 的 `connector.ts`、`connect-failure.ts`、`provider-guides.json/.ts`、`cny.ts`、`needs-model.ts`，经 `contracts.ts` 转出。
  - `3c5d958f9` 切片 C：引导的 `connect-ai.ts` 改用共用流程；失败码加 `busy`、`model`。`aa51c568e` 变更记录。
  - `47e2b79fc`、`6d74def6f`、`bc4dc8f7b`、`7782f6b5e` 切片 D：`models/web/connect/panel-state.ts`（六页：选一家、问答、全部、填密钥、选模型、全部模型）、`format.ts`；窗口服务 `connectPanelKey`（入口 `connect-entry.ts`，组件动态加载）；`web/components/connect/` 九个组件各带 `.md`；Lab 场景 `ConnectPanel` 19 个（七种失败、英文、390 宽）；`ConnectPanel.dom.test.ts`。
  - `7be979230`、`0e527732d` 切片 E 主体：`agent/web/model-gate.ts`（`hasModelOf` 按 Profile 指名的服务商判断；`createModelConnect` 管面板开在哪个位置，有了模型自动收起，没有面板服务时回落到设置）；`ModelDoor.vue`（定稿第一屏，插图复制自定稿 `lyra-tea.webp`）；`ContactCover` 加 `no-model` 一步、面板画在盖层里；消息视图、写作搭子、书房面板三处都接上，旧的“添加服务商”按钮删掉；文案改成“现在就能写 / 接上模型”。
  - `8ae06680b` 两份组件文档的 frontmatter、英文“能读多少字”的占位符（改为 `{{wan}}0k`）。
- **测过的**：nb-models 全部；`plugins/models/` 全部加 `architecture.test.ts`；connector、panel-state、provider-guides、cny、connect-failure；`onboarding/` 全部；vitest `src/plugins/agent/web` 与 `lab/web/fixtures` 共 163 条；bun `src/plugins/agent/web` 134 条；应用 typecheck 三段都过；`governance:check`、`docs:check` 通过（0 失败，存量警告 261 条不在范围）；e2e `bots-chat.e2e.ts` 的“没有配模型的状态根点星璃”一条通过（第一屏写出星璃、有“接上模型”）。变异检查：“原来就有的模型不删”改坏后用例失败。
- **没做、没测的**：
  - 切片 E 剩下：输入框上方的“没有服务商”提示卡（`model-notice.ts` 的 `add-provider`）仍是去设置，没改成在原处打开面板；帮助菜单的 `nbook.help.connect-model`、`nbook.help.learn-agent` 命令与公开状态 `nbook.agent/needsModel`、`canLearn`；入口激活后就读模型快照。
  - 切片 F（四步教学：nb-agent-ui 的 `composer-top` 插槽、`composer.fill` 的 transient、`lesson.ts`、`LessonBar.vue`，撤回端口传 null）没开始。
  - 切片 G：`e2e/no-model.e2e.ts`（七种失败走一遍）没写；引导的 e2e 没重跑；真实页面截图（1600×900、1366×768、亮暗、390 宽，与定稿并排）没截；Spec 核对晋升没做。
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

1. 切片 E 收尾：`model-notice.ts` 的提示卡改成在原处打开面板；帮助菜单两条命令与公开状态；入口激活即读快照。
2. 切片 F、G 照 `plan.md`。G 的截图用 `nbdev dev start` 起开发服务，在消息视图与写作搭子里各截第一屏、面板七种失败与选模型。
3. 合入前：e2e 三个文件（no-model、bots-chat、onboarding）、`governance:check`、`docs:check`、Spec 核对晋升（service 输出 30 到 32、connect、first-run 7、conversation 76、79 到 81）。
4. 合入要主人点头。
