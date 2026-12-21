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

2026-12-21 停在提交点：上下文到约七成，按派单先回报。切片 A、B、C 做完，D 到 G 没开始。

- **分支** `notnotype/w66-nomodel-impl`（没推送、没合入），在 `c0d97f023` 之上五个提交：
  - `ec371bd11` 修设置文件越写越长（见下面“卡死的原因”）。
  - `739bba035` 切片 A：`check` 分清没有这个模型（`model-not-found`）与地址不对（`not-found`）；Claude 用密钥添加，名字“Anthropic (Claude)”；`templateModels`，合同版本 7。
  - `be0617c75` 切片 B：`plugins/models/shared/` 的 `connector.ts`、`connect-failure.ts`、`provider-guides.json/.ts`、`cny.ts`、`needs-model.ts`，经 `contracts.ts` 转出。
  - `3c5d958f9` 切片 C：引导的 `connect-ai.ts` 改用共用流程；失败码加 `busy`、`model`，“额度”那句去掉“请求太频繁”；`rate-limit` 这类不存在的类别名随旧分类一起删掉。
  - `aa51c568e` 变更记录。
- **测过的**：nb-models 全部（105 条）；`plugins/models/` 全部；`connector.test.ts` 13 条（真服务端加本机假端点：401、402、429、没有这个模型、拒绝连接、本机没开、地址不对、缺窗口、作废、沿用同一家）；`provider-guides`、`cny`、`connect-failure` 的测试；`onboarding/` 全部；`AddProviderDialog.dom.test.ts`；`architecture.test.ts`；应用的 typecheck 三段都过。变异检查：“原来就有的模型不删”改坏后用例失败。
- **没测的**：e2e（还没写 `no-model.e2e.ts`，也没重跑 bots-chat 与引导的 e2e）；`governance:check`、`docs:check` 没跑；界面一处没做。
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

1. 切片 D：`plugins/models/web/connect/` 的面板（第二个浏览器入口与 `connectPanelKey`、`panel-state.ts`、九个组件各带 `.md` 与 Lab）。动手前重读 ui-development 的 SKILL、nb-ui 的两份规范、frontend.md、components.md 与定稿的 `src/app.js`、`src/style.css`。
2. 切片 E、F、G 照 `plan.md`。E 开头先搜 e2e 里的旧定位点（`data-messages-add-provider`、`data-companion-add-model`）。
3. 合入前：e2e 三个文件、`governance:check`、`docs:check`、Spec 核对晋升（service.md 输出 30 到 32 已有实现与测试，可以先核）。
4. 合入要主人点头。
