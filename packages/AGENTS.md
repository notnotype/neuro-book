# packages 目录规则

- Monorepo 包按逻辑 Module 管理；包说明负责人、稳定合同、依赖方向、模块验证和产品集成验证。
- 当前 workspace 成员以根 `package.json` 的 `workspaces` 为准，这里不另列清单；各包的职责见根 `AGENTS.md` 的仓库结构，是否发布看包自己 `package.json` 的 `private` 与[发布手册](../docs/standards/releasing.md)。
- `neuro-book-legacy` 只作代码与行为参照：依赖照装，不参加类型检查、测试与治理检查，不在其中修改代码。`neuro-agent-harness` 已冻结，只服务 `llmlint`，待由 `nb-harness` 取代后退役。
- 所有 `packages/*` 默认继承 monorepo 根规则、技能、临时根、安全和 Git 规则。包可用自己的 `AGENTS.md`、`docs/`、legacy `.agents/tasks/` 和 `PROJECT-STATUS.md` 覆盖项目专属行为，但 current Work/Task 只在根 `.agents/works/` 创建；只要建立任一包级治理资产，就必须由 `AGENTS.md` 引用 `../../AGENTS.md`。
- 早期从独立仓库收编的几个包（`nb-history`、`nb-workflow`、`nb-memory`、`nb-ui`、`neuro-agent-harness`、`llmlint`）保留 `.agents/tasks` 历史记录、`docs`、`PROJECT-STATUS.md` 和项目专属 `AGENTS.md`，只作历史，不再检查；跨包与包内新工作均由根 Work/Task 表达，身份与当前快照只在 `.agents/works/` 定义。
- `packages/neuro-book-legacy/.agents/tasks/` 只承载根 ownership manifest 登记的 legacy 应用 Task；稳定 Task 名未登记时仍解析到根 legacy `.agents/tasks/`，不允许候选 root fallback，也不接收 `nbook.task/v2`。
- `packages/*/.agent/` 与 `packages/*/.local/` 是被忽略且不得跟踪的包级运行态；`.agent/tasks`（单数）不是治理入口。`packages/*/.worktree/` 只允许迁移期间短暂存在，checkpoint 前必须清理。
- 包不得反向依赖应用特例或 root-only runtime；跨包依赖使用 workspace package 名与声明版本，应用只能消费领域包，领域包不得依赖 `@notnotype/neuro-book` 或 `@notnotype/neuro-book-legacy`。
- 许可证、公开包名、版本、exports 和发布合同变化必须先记录为跨 Module 决策，再修改消费者。
- 改了要发布的包（应用、SDK 与以源码发布的包）里用户看得到的行为，同一个提交在它的 `CHANGELOG.md` 的 `## [Unreleased]` 下补一条；写法与“写在哪个包”见 [发布手册的“写变更记录”](../docs/standards/releasing.md#写变更记录)。
- 测试运行器与临时根按 [`docs/testing/README.md`](../docs/testing/README.md) 执行：通用包使用 `bun test`，应用包按自身 Vitest 配置；不创建仓库 `.agent/tmp/`。
