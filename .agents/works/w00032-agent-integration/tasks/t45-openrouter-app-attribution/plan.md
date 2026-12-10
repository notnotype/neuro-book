# t45 计划：给 OpenRouter 的请求带应用归属请求头

## 1. Context

让 NeuroBook 出现在 OpenRouter 的应用排行与分析里：发往 OpenRouter 的模型请求带上应用归属请求头。由模型服务负责，不属于遥测（开发者 2026-11-24）。原来卡在官方站域名，现已定为 `neurobook.net`（w00037 t13）。开发者 2026-12-10 的决定见 [README 的决定](README.md#决定)。依据：OpenRouter 文档 `https://openrouter.ai/docs/app-attribution`（已知事实记在 README）；Spec `docs/specs/models/service.md`。

## 2. 技术选型

无。

## 3. 关键设计

### packages/nb-models：宿主给的附加请求头

- `createModelsCore` 的依赖加一项可选的 `appHeaders?: (baseUrl: string) => Readonly<Record<string, string>>`，与 `routeFor` 同类：由应用给，本包不写应用名（`app-neutral.test.ts`）。
- 只在发请求用的解析里用（`core.ts` 的 `build`，即 `buildResolution(targetOf(provider), …)` 那一处）：按服务商的生效地址（`effectiveBaseUrl`）取一次，并在服务商与模型配置的请求头之下，名字按不分大小写比较，用户配了同名头时用户的赢、我们的不发。
- 不进 `targetOf`：`targetOf` 还参与凭据签名与身份（`requestAuth`、`identityOf`），开关一变会让在途的解析作废；列表请求与协议检测也不带。
- 每次解析时现取：设置改了，从下一次解析起生效，与压缩设置相同。

### packages/neuro-book/src/plugins/models：开关与取值

- 新设置项（与 `compaction` 同处声明、同样在设置窗口按 schema 画出）：布尔，缺省开。标题大意“向 OpenRouter 注明请求来自 NeuroBook”。
- `plugin.ts` 给 `createModelsCore` 传 `appHeaders`：开关开、且地址的主机是 `openrouter.ai`（或它的子域名）时交回：
  - `HTTP-Referer: https://neurobook.net`
  - `X-OpenRouter-Title: NeuroBook`
  - `X-OpenRouter-Categories: creative-writing`
  其余情况交回空。不发 `X-OpenRouter-App-Visibility`（缺省公开）。
- 判断按地址而不按模板：用户手加、地址指向 OpenRouter 的服务商也带；OpenRouter 模板改到中转站地址的不带。

## 4. Spec 与文档改动

- `docs/specs/models/service.md`：输出 27（新）写发给 OpenRouter 的归属请求头、开关、同名时用户的赢、只看地址。
- `packages/nb-site-web/src/legal/zh-CN/privacy.md` 的“发给第三方的信息”：加一条 OpenRouter（只说明请求来自 NeuroBook、不含你的信息，可在设置里关掉）。
- w00053 t08 的 `drafts/notes.txt` 第 6 条标已定。

## 5. 切片

一片：nb-models 依赖与合并、插件的设置项与取值、Spec 与隐私政策。派 Sonnet coder 在 Work worktree 里做，主会话审 diff、跑验证后合入。

## 6. 验收映射

- service.md 输出 27：
  - nb-models 单测（真实核心加本机假端点）：给了 `appHeaders` 时假端点实收到这些头；用户配了同名头（大小写不同）时实收的是用户的值；列表请求不带。
  - 插件单测：取值函数对 `https://openrouter.ai/api/v1` 交回三条头，对子域名也交回，对别的主机与开关关时交回空；开关缺省开。

## 7. 验证

`bun run test:affected`（nb-models、neuro-book 的 models 插件）；nb-models 与 neuro-book 的 typecheck；`governance:check`。不跑真实 OpenRouter 请求（要真实密钥）；排行里能否出现由开发者用自己的密钥发一次后在 OpenRouter 上看。

## 8. 不做与风险

- 不做英文版隐私政策（官方站第一版只有中文）。
- 风险：`HTTP-Referer` 一经发出即成为 OpenRouter 上的固定身份，换网址等于换应用；已按开发者决定用 `https://neurobook.net`。
