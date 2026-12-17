# Cosmos Agent 入口

本包是 `packages/cosmos`（`@notnotype/cosmos`），与 `packages/neuro-book` 并排的本地优先个人情报与研究工作台。仓库通用规则、测试规范与 Git 流程继承根 [`../../AGENTS.md`](../../AGENTS.md) 与 [`../../docs/modules/monorepo-boundaries.md`](../../docs/modules/monorepo-boundaries.md)。

## 架构与依赖边界

- 只经 `workspace:*` 公开导出消费 `nb-host`、`nb-runtime`、`nb-models`、`nb-harness`、`nb-workflow`、`nb-file-lock`、`nb-flock`、`nb-ui`、`nb-layout`、`nb-workbench-layout`、`nb-agent-ui`、`nb-form`、`nb-markdown`、`nb-markdown-core`；禁止相对路径深导入其它包源码。
- 严禁依赖 `@notnotype/neuro-book`、`@notnotype/neuro-book-legacy`、`#scripts/*` 或直接依赖 `proper-lockfile`。
- `dependencies` 仅放后端 Bun 进程导入的包；仅进前端 Vite 构建与测试的包放在 `devDependencies`。
- 插件目录位于 `src/plugins/`，不得命名为 `web`、`backend`、`testing`。
- 所有插件 Hono 路由必挂 `.onError(rethrowRouteError)`；所有 SSE 路由必调 `env.registerEventStream(close)`。
- 所有 `.vue` 组件必须配同名 `.md` 契约文档并遵守 `docs/standards/code/components.md` 与 `scripts/ci/ui-conventions.ts`。

## 默认端口与环境变量

- HTTP 默认端口：`4600`（`COSMOS_PORT`）；RPC 默认端口：`4601`（`COSMOS_RPC_PORT`）；开发模式后端 HTTP 默认 `4602`（`COSMOS_DEV_BACKEND_PORT`）。
- 状态根：`COSMOS_STATE_ROOT`（显式配置；开发模式默认使用被 Git 忽略的 `.dev-state/`）。
- 主机默认回环 `127.0.0.1`（`COSMOS_HOST`）；生产静态页目录由 `COSMOS_WEB_ROOT` 指定。

## 常用验证命令

- 类型检查：`bun run --cwd packages/cosmos typecheck`
- 测试（Bun + Vitest）：`bun run --cwd packages/cosmos test`
- 构建（服务端 + 前端）：`bun run --cwd packages/cosmos build`
- 开发服务：`bun run --cwd packages/cosmos dev`
