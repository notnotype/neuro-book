# nb-harness 包入口

本包位于 `packages/nb-harness`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)。本文件只保留本包的项目专属规则。

`@notnotype/nb-harness` 是 Agent harness：内核加宿主套件，NeuroBook 与 NeuroBot 共用，应用专有的地址、文字与 id 一律由宿主传入（`src/app-neutral.test.ts` 检查源码里不出现应用名、不导入应用包与 nb-runtime）。模型、传输与编辑直接以 OMP 包族（`@oh-my-pi/*`）为底座（模型取自 `pi-catalog`、传输用 `pi-ai` 的 `streamSimple`、编辑走 `pi-natives` 的 `EditSession`），通用能力由 OMP 覆盖，不另造平行抽象；循环不用 OMP 的 `Agent`，由内核自己写。行为合同是 [`docs/specs/harness/runtime.md`](../../docs/specs/harness/runtime.md)：只经 Profile 运行，工具只来自 Profile 的声明（内置的读、改文件工具也要宿主登记、Profile 声明才有）；领域工具由扩展与宿主贡献，不在本包内实现。

根入口 `src/index.ts` 只是宿主侧的模型与目录（`defineModel`、`resolveModel`、模型目录、进程收尾登记、`REDACTED_KEY`），合同是 [`harness/models.md`](../../docs/specs/harness/models.md) 的“宿主侧的模型与目录（根入口）”；会话运行时全在 `./kernel`。旧的 `createHarness`、`complete`、工具登记表、SSE 序列化与 `./testing` 已在 w00047 t01 删除（清单见 `CHANGELOG.md`），不要再往根入口加运行时的东西。

## 新内核 `src/kernel/`

`src/kernel/` 是 harness 的运行时（w00032 t20，[提案](../../docs/proposals/agent-harness-event-model.md)、[ADR 0035](../../docs/adr/0035-harness-log-driven-kernel.md)），不是 `nb-runtime` 的内核。它不套 OMP 的 `Agent`，循环自己写，只经 `model/` 的适配器用 OMP 的 `streamSimple`。旧运行时已删，`kernel/` 目前仍在这一层，整体上移一层另作后续（上移不改导入，因为目录内只用相对导入）。

- 行为合同：[`harness/runtime.md`](../../docs/specs/harness/runtime.md)（运行）、[`harness/session.md`](../../docs/specs/harness/session.md)（日志与会话目录）、[`harness/extensions.md`](../../docs/specs/harness/extensions.md)（扩展）、[`harness/models.md`](../../docs/specs/harness/models.md)（模型端口与宿主侧的模型）、[`harness/profile.md`](../../docs/specs/harness/profile.md)。
- 分层：`api/` 只放类型与码表；目录之间单向依赖、只用相对导入、不引用 `kernel/` 之外的文件；`node:fs` 只在 `log/`，OMP 只在 `model/`；产品代码不引 `testing/`。规则由 `src/kernel/architecture.test.ts` 检查，新增目录先在它的目录表里登记。
- 定稿类型的写错用例在 `tests/kernel/typetest.tsx`，由 `bun run typecheck` 检查；改类型时补用例，编号只追加。
- 各目录的模块头写这个目录的时序与不变量；行为规则链接 Spec，不复述。

## 宿主套件 `src/kit/`

宿主把内核装成产品时用的通用件（w00032 t32）：文件访问接口与本机参考实现、工具、审批判定、压缩方法与放回、运行守卫、会话句柄表。宿主给的文件访问的合同是 [`harness/host-kit.md`](../../docs/specs/harness/host-kit.md)，其余各块的行为仍以 `docs/specs/agent/` 下对应的 Spec 为准。

- 分层：单元之间按 `src/kit/architecture.test.ts` 的单元表单向依赖，新建单元先在表里登记；对内核只经公开入口（`kernel/index.js`、`kernel/contracts.js`），不引 `src/model.ts` 与 `src/models/`；kit 内只用相对导入。
- 浏览器会加载 `./kit/shapes` 与 `./kit/files`：这两条链只值导入 `typebox`，内核的类型只 `import type` 自 `kernel/contracts.js`，同一个测试顺着导入链检查。
- 写盘只在 `files/local.ts`（本机参考实现）：工具、压缩、审批对 `node:fs` 只许具名导入只读函数，不用 `Bun.write`、`Bun.spawn` 等写法；`tools/shell.ts` 的输出暂存与执行入口单独放行。
- 宿主专有的说明文字、提示词、扩展 id、原因串与诊断消息都由宿主传入，kit 不给缺省值；kit 只留与应用无关的文字。
- 对 nb-form 只用核心入口（`@notnotype/nb-form`）：不导入它的 `./vue`、`./locales`、`./lab-sources`，不依赖 nb-ui 与 vue；表单怎么画由宿主定。

## 开工前

- 读 [`docs/omp-capabilities.md`](docs/omp-capabilities.md)：OMP 包族的能力面、最小调用样例、`omp://` 文档入口与陷阱（裸 TS 入口、import 期 env 副作用、原生包体积、编辑语义）。
- 改公共接口前先确认调用方：`packages/nb-harness/src/index.ts`、`package.json` 的 `exports` 的导出面就是本包的合同；删导出先在全仓 grep 调用方，并写进 `CHANGELOG.md`。
- 依赖版本**精确锁定**（OMP 日更）；升级要一次改完所有 `@oh-my-pi/*`，并同步更新 `docs/omp-capabilities.md` 的版本表与测试。

## 实施

- 只通过 OMP 的公开子路径取能力；不要 import `@oh-my-pi/pi-coding-agent`（47 MB 级闭包，含 puppeteer 与 12 个 OTel 包）。
- 工具分声明（`ToolDeclaration`，冻结进会话快照）与实现（宿主给的工具端口）；内置的读、写、改、搜索、shell 等在 `src/kit/tools/`，由宿主登记。
- 预期失败不抛裸异常：工具失败交回工具结果的错误，内核启动期契约错误才抛错（并带可读 message）。
- 文字的语言按 [ADR 0034](../../docs/adr/0034-language-policy.md) 决策 4：新写的工具说明与提醒用中文；现有英文说明先不动；OMP 原生 `read`、`edit` 的错误文本原样保留；领域工具的失败在 `details` 给结构化 `code`。
- 测试用 `bun test`；临时目录用 `createTestTmpRoot`；脚本化的模型与会话用 `@notnotype/nb-harness/kernel/testing`（`createTestModel`、`createTestSession`）；需要 LLM 的用例真实调用 DeepSeek，缺凭据时 `skip` 并在记录里写「未验证」，禁止 mock 充当通过。
- Windows 上删除/移动包目录前，确认没有遗留 `bun test`/vitest 进程持有句柄。

## 完成门禁

```text
bun run typecheck
bun test
```

- 改内核时，`bun test` 已包含 `src/kernel/**` 与 `tests/kernel/` 的测试，`bun run typecheck` 包含 `tests/kernel/typetest.tsx`；`src/kernel/model/omp.test.ts` 用本机起的 OpenAI 兼容端点跑真实 OMP 适配器，不调用真实模型。
- 改宿主套件时，`bun test` 已包含 `src/kit/**` 的测试与 `src/app-neutral.test.ts`。
- 改根入口的模型与目录时，跑 `tests/catalog.test.ts`、`tests/define-model.test.ts`、`tests/models.test.ts` 与 `src/kernel/model/omp.test.ts` 里“宿主侧模型的密钥来源”一组。
- 涉及真实模型的改动再用 `bun run test:llm` 跑 `tests/kernel/kernel.llm.test.ts`（缺凭据时跳过，记为未验证）。
- 触及包级资产（`docs/`、本文件）时，另跑仓库门禁：`bun run governance:check` 与 `bun run docs:check`。
