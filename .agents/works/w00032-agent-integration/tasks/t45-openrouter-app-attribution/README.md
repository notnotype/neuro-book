---
schema: nbook.task/v2
taskId: t45-openrouter-app-attribution
status: done
updated: 2026-12-10
---

# 给 OpenRouter 的请求带应用归属请求头

## 目标与范围

发往 OpenRouter 的模型请求带上应用归属请求头，让 NeuroBook 出现在 OpenRouter 的应用排行与分析里。由模型服务一侧负责，不属于遥测插件（开发者 2026-11-24）。

合同：[`models/service.md`](../../../../../docs/specs/models/service.md) 输出 27（新）。计划见 [`plan.md`](plan.md)。

## 决定

开发者 2026-12-10 在会话里定（都按推荐）：

1. `HTTP-Referer` 用 `https://neurobook.net`（主域名；不用账号站 `account.neurobook.net`）。
2. 在 OpenRouter 的排行里公开：不发 `X-OpenRouter-App-Visibility`。
3. 给用户关闭的开关，缺省开，放在模型服务的设置里。
4. 隐私政策“发给第三方的信息”在本 Task 合入时加 OpenRouter 一条。
5. 显示名 `NeuroBook`，分类只填 `creative-writing`；只对 OpenRouter 的地址发，其它服务商与中转站不发。

实现审查第 1 轮发现（[`evidences/impl-review-r1.txt`](evidences/impl-review-r1.txt)，主会话读 pi-ai 18.14.0 源码核实）：服务商用 OpenRouter 模板时，pi-ai（`utils/openrouter-headers.ts`）每次请求自己加 omp 的归属头（`https://omp.sh/`、`omp`、`cli-agent`）、`X-OpenRouter-Cache: true` 与 `X-OpenRouter-Cache-TTL: 3600`、`User-Agent: omp/18.14.0`。后果：开关关掉时照发 omp 的归属；用户配小写的同名头时两个值拼在一起发；OpenRouter 的响应缓存一直开着（文档 `https://openrouter.ai/docs/features/response-caching`：一小时内同一密钥发来逐字相同的请求，原样交回存着的回答、不计费，与 `temperature` 无关），什么都不改就重新生成会拿回同一段文字。开发者 2026-12-10 据此再定：

6. **在真正发出的那一层整理请求头**：开关开发我们的三条（替换 omp 的），开关关三条归属头都不发（含 omp 的与旧名 `X-Title`）；用户配了同名头时只留用户的值。
7. **关掉 OpenRouter 的响应缓存**：去掉 `X-OpenRouter-Cache` 与 `X-OpenRouter-Cache-TTL`（不论开关；用户自己配了的照发）。提示词缓存（服务商一侧）不受影响。
8. **User-Agent**：开关开时写成 `NeuroBook/<应用版本> omp/<版本>`（在原值前加一段），开关关时保持 pi-ai 的原值。

## 当前状态

2026-12-10 完成，Work 分支合入 master。

- 实现：模型请求发出前的最后一层（nb-harness `OmpTarget.adjustHeaders`，在交给请求记录之前）由 `nbook.models` 整理发往 OpenRouter 的请求头：开关开时发我们的归属三条、`User-Agent` 前加 `NeuroBook/<版本>`；开关关时不发任何归属头（含 pi-ai 自带的 omp 那三条）；不论开关去掉 pi-ai 默认打开的响应缓存头；用户配了同名头一律用用户的值。整理钩子抛错按 `local`、码 `adjust-headers-failed` 结束整次调用。请求记录里的头改为实际发出的那份。Spec：`models/service.md` 输出 27 与验收 8、`harness/models.md` 输出 21；隐私政策与变更记录各一条。
- 审查（Sonnet 两轮）：
  - 第 1 轮（[`evidences/impl-review-r1.txt`](evidences/impl-review-r1.txt)）：重要 2、建议 4。两条重要引出决定 6–8，按计划第二稿返工；建议 3–5 随返工解决，建议 6（设置项放在“运行可靠性”页）不改：放到遥测的“隐私”页要两个插件互相依赖。
  - 第 2 轮（[`evidences/impl-review-r2.txt`](evidences/impl-review-r2.txt)）：重要 2、建议 6。改了：钩子抛错立刻结束、不重试（补 Anthropic 协议用例，做过变异）；去掉空转的 `X-Title` 分支与 `User-Agent` 空值分支；Spec 写明整理在地址核对之前；变更记录补条目。不改：插件接线（`plugin.ts` 一行读设置）没有端到端用例，要测得给产品代码开测试专用的发送口子，取值逻辑与核心路径各有用例；`request.headers` 不进 `configured`（产品里没有写入方）；占位认证头剥除的覆盖本来就薄（审查实测四种协议无回归，不在本 Task 范围）；用户只配了 `HTTP-Referer` 时仍发我们的另两条（与 Spec 逐头判断一致）；`wire.ts` 与 `omp.ts` 各合并一次请求头（只是重复，行为一致）。
- 验证：nb-harness `src/kernel/model` 70、nb-models 89、`src/plugins/models` 与 `agent/requests.test.ts` 79 条通过；三个包类型检查与 `governance:check` 通过。变异检查：缓存头不删、开关关不删归属、不留用户值、不去末尾点、不加 `User-Agent` 前缀、内核不调钩子、整理结果不交给记录层、抛错不走拦截，均有用例失败。`watch.test.ts` 与 `TelemetryWizardStep.dom.test.ts` 的失败是原有的（master 上与退回 t45 改动后同样失败），不属本 Task。
- 已知限制：
  - pi-ai 升级后若对 OpenRouter 新加别的头，不在整理名单里；归属头的变化有用例能发现，新增无关头发现不了。
  - 没发过真实 OpenRouter 请求：NeuroBook 能否出现在 OpenRouter 的应用排行，要开发者用自己的密钥发一次后看。

2026-11-24 记下，未开工。来源：开发者在讨论遥测（[w00053 t02](../../../w00053-telemetry-feedback-stats/tasks/t02-collection-scope-and-terms/README.md)）时提出。

已知事实（2026-11-24 读 OpenRouter 文档 `https://openrouter.ai/docs/app-attribution`）：

- `HTTP-Referer` 必填，值是应用的网址，它是应用在排行里的唯一标识；没有它不会建应用页。
- `X-OpenRouter-Title` 是显示名（旧名 `X-Title` 仍可用），要与 `HTTP-Referer` 一起发才有效。
- `X-OpenRouter-Categories` 至多两个分类，认得的分类里有 `creative-writing`；不认识的被丢弃、不报错。
- `X-OpenRouter-App-Visibility: hidden` 只在第一次建应用时起作用，之后改可见性要联系对方客服。
- 仓库里现在没有发这些请求头的代码（在 `packages/nb-models`、`packages/nb-harness`、模型与网络插件范围内搜 `HTTP-Referer`、`X-Title`、`X-OpenRouter` 没有命中）；模型请求头在 `packages/nb-harness/src/kernel/model/omp.ts` 合并（服务商目标的 `headers` 加请求自带的 `headers`）。

开工时要定的：

- `HTTP-Referer` 用哪个网址。它一旦用上就是唯一标识，换网址会在排行里变成另一个应用；官方站的域名定下来之前不要发。
- 是否给用户一个关闭的开关。请求是用户用自己的密钥发的，这些请求头只告诉 OpenRouter “这次请求来自 NeuroBook”，不含用户信息；仍应写进隐私说明里“发给第三方的信息”一节。
- 只对 OpenRouter 的地址发，其它服务商与中转站不发。

## 下一步

无。开发者用自己的 OpenRouter 密钥发一次请求，看应用排行里有没有 NeuroBook。
