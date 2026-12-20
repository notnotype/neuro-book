---
schema: nbook.task/v2
taskId: t16-nomodel-connect-impl
status: active
updated: 2026-12-20
---

# “还没有模型”装进真实工作台：接上模型与四步教学

## 目标与范围

把主人选定的“还没有模型”定稿装进真实工作台：第一屏、选一家、填密钥、选模型、七种接不上的说法、接上后的教学与“帮助”里再学一遍；接入流程与失败分类和新手引导共用一份。

合同：[`models/connect.md`](../../../../../docs/specs/models/connect.md)、[`models/service.md`](../../../../../docs/specs/models/service.md) 输出 30 到 32、[`onboarding/first-run.md`](../../../../../docs/specs/onboarding/first-run.md) 输出 7、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 76 与 79 到 81。做法见 [`plan.md`](plan.md)。

## 当前状态

2026-12-20 17:50 暂停：协调者因额度快满让停在提交点，不是受阻。

- **做完的**：Spec 写成 planned（`2e37db114`）；计划过了一次独立审查（[`evidences/plan-review.md`](evidences/plan-review.md)，17 条），意见已改进计划与 Spec（`ccc9d3e3a`）。
- **代码**：分支 `notnotype/w66-nomodel-impl` 没有任何产品代码改动，工作树干净，停在起点 `c0d97f023`。切片 A 只做了探针，探针已删。
- **测过的**：改动前的 e2e 基线，`bots-chat` 与 `onboarding` 共 23 条全过；`docs:check` 通过。
- **没测的**：新功能的一切（还没写）；类型检查没跑过。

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

### 没查清的问题：服务商加到第六家时服务端满核卡死

原有代码就这样，与本 Task 的改动无关。复现：用 `plugins/models/testing/world.ts` 的 `modelsWorld`，连续做“`addProvider`（`blank-openai`，给本机假端点的地址）、`setKey`、`upsertModel`（手填 `x`，窗口 8000）、`check`”，名字依次 `p0` 到 `p5`。第六家停在 `upsertModel`，进程占满一个核，`SIGTERM` 也不理，只能 `SIGKILL`。两次都停在同一处；另一次混着三种空白模板时停在第七家。

只有一家时，换模板、正文、密钥、名字都不卡。没有看调用栈，原因不明，也没在真实应用里试过；测试场地自己的问题还没排除。

## 下一步

1. 先查上面的卡死：取调用栈（例如 `bun --cpu-prof`，或在 `upsertModel` 的写入路径上逐段打点），分清是产品还是测试场地。是产品问题就报给协调者，定在这里修还是另开 Task。
2. 按 `plan.md` 写切片 A（`nb-models`：认“没有这个模型”、`templateModels`、Claude 用密钥），再依次 B 到 G。
3. 合入要主人点头。
