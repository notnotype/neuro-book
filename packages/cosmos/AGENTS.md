# Cosmos Agent 入口

本包是 `packages/cosmos`（`@notnotype/cosmos`），与 `packages/neuro-book` 并排的本地优先个人情报与研究工作台。仓库通用规则、测试规范与 Git 流程继承根 [`../../AGENTS.md`](../../AGENTS.md) 与 [`../../docs/modules/monorepo-boundaries.md`](../../docs/modules/monorepo-boundaries.md)。

## 架构与依赖边界

- 只经 `workspace:*` 公开导出消费 `nb-host`、`nb-runtime`、`nb-models`、`nb-harness`、`nb-workflow`、`nb-file-lock`、`nb-flock`、`nb-ui`、`nb-layout`、`nb-workbench-layout`、`nb-agent-ui`、`nb-form`、`nb-markdown`、`nb-markdown-core`；禁止相对路径深导入其它包源码。
- 严禁依赖 `@notnotype/neuro-book`、`@notnotype/neuro-book-legacy`、`#scripts/*` 或直接依赖 `proper-lockfile`。
- `dependencies` 仅放后端 Bun 进程导入的包；仅进前端 Vite 构建与测试的包放在 `devDependencies`。
- 插件目录位于 `src/plugins/`，不得命名为 `web`、`backend`、`testing`。
- 所有插件 Hono 路由必挂 `.onError(rethrowRouteError)`；所有 SSE 路由必调 `env.registerEventStream(close)`。
- 所有 `.vue` 组件必须配同名 `.md` 契约文档并遵守 `docs/standards/code/components.md` 与 `scripts/ci/ui-conventions.ts`。

## 垂直闭环后端（Phase 3）

路由都挂在 `/api/<插件 id>/…`；错误统一 `{error:{code,message}}`（`src/shared/http.ts` 的 `apiError`）。

| 插件 | 职责 | 要点 |
|---|---|---|
| `cosmos.collectors.rss` | RSS2、Atom、JSON Feed 采集 | 拒绝 DOCTYPE 与 ENTITY；重定向逐跳校验，外部源不得跳到本机或内网；ETag 与 Last-Modified 条件请求；退避与限速；定时与手动都走 `cosmos.workflows`，无事可做的 tick 不落工作流运行 |
| `cosmos.channels.qq` | LLBot（OneBot 11）收发 | 令牌、真实群号只进 `cosmos.secrets`；库、日志、LLM 上下文只有别名；出站走 `cosmos.network` 回环直连，LLBot 地址只收回环；推送文字以消息段发出，不经 CQ 解析；未配令牌时事件入口（`/onebot/event`）仅靠回环绑定保护 |
| `cosmos.watchdog` | 规则、告警、SSE、QQ 与邮件通知 | 告警一律入库，通知走独立队列、受冷却限制且 SMTP 有总截止时间；SMTP 凭据进 `cosmos.secrets` 并绑定 host:port:security，改动即清除，`none` 只允许回环；正则规则在可强杀的子进程里匹配，超时即停用且可见；语义规则经 `cosmos.agent` 分诊并受次数预算与调用超时限制 |
| `cosmos.research-bot` | 研究机器人对话与工具 | 只能写 `memory/` 下的 `PROFILE.md`、`vocab.md`、`notes.md`；工具结果过 `qq.redact` |
| `cosmos.digest` | 个性化信息流、深读、每日简报、词汇、QQ 话题 | 简报必须过 `cosmos.safe-html` 校验且证据引用真实条目，否则整份丢弃 |
| `cosmos.onboarding` | 两阶段开箱引导 | 第一阶段不调模型，凭据只进加密存储；第二阶段幂等，返回结构化步骤日志 |

- 模型：`cosmos.models` 解析不出时由 `cosmos.agent` 的兜底模型口接手（设置 `agent.model` 加密钥 `sec_model_default`）。
- 测试台在 `src/server/testing/`：真实启动整套服务，外部系统（订阅源、LLBot、SMTP、模型）都是本机回环的真实 HTTP 或 SMTP 假服务，时钟用 `ManualClock`；测试不得访问公网或真实 QQ 群。

## 默认端口与环境变量

- HTTP 默认端口：`4600`（`COSMOS_PORT`）；RPC 默认端口：`4601`（`COSMOS_RPC_PORT`）；开发模式后端 HTTP 默认 `4602`（`COSMOS_DEV_BACKEND_PORT`）。
- 状态根：`COSMOS_STATE_ROOT`（显式配置；开发模式默认使用被 Git 忽略的 `.dev-state/`）。
- 主机默认回环 `127.0.0.1`（`COSMOS_HOST`）；生产静态页目录由 `COSMOS_WEB_ROOT` 指定。

## 常用验证命令

- 类型检查：`bun run --cwd packages/cosmos typecheck`
- 测试（Bun + Vitest）：`bun run --cwd packages/cosmos test`
- 构建（服务端 + 前端）：`bun run --cwd packages/cosmos build`
- 开发服务：`bun run --cwd packages/cosmos dev`
