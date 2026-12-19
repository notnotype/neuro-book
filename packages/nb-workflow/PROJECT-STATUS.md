# nb-workflow 项目状态

## 当前快照

- **身份**：`@notnotype/nb-workflow`，版本 `0.1.2`，Composable script-first Workflow Kernel。
- **状态**：已收编到 monorepo；canonical source 在 `packages/nb-workflow`，源 checkout 与 T02 worktree 均保持只读未改写。
- **范围**：包含 Activity/Backend/ValueStore/Signal/Timer/Child Workflow、Agent/Session Extension、journal replay、等待恢复、取消和投影 API。
- **使用方**：`packages/cosmos`。新应用 `packages/neuro-book` 还没有接入，方案在根 w00070 t03；旧应用只作参照。
- **入口**：`.` 是引擎，不引用 Bun 专有模块；`./bun-sqlite` 是基于 `bun:sqlite` 的持久化（运行、大值、定时器、信号），只在 Bun 里用。
- **包治理**：monorepo 包为 `private: true`，两个 `exports` 都指向 `src/` 源码；本次保留包级 `test`、`demo` scripts，不新增 build、pack 或发布入口。

## 近期变化

2026-12-19（根 w00070 t03 段 A），都是只加不改：

- 新子路径 `./bun-sqlite`：从 cosmos 的实现搬来，加大值存储、表结构版本、摘要列表与按运行删除。
- 失败的运行带 `errorCode`；`AskSpec` 可以带 `ref`；`runner.release(runId)` 把不在执行的运行移出内存。
- 修正：上个进程留在 `running` 的运行，取消后当场变成 `cancelled`（原来只留下取消请求，要再 `rerun` 一次）；重启后取消与其它控制命令同时到时，不再各读一份运行、互相撞版本。

已知的限制：引擎不检查回答的形状（宿主按 `ref` 校验后再 `resume`）；`timeoutMs` 只交给步骤执行器，引擎不执行；定义的 manifest 换了以后，旧运行只能读，`resume`、`rerun` 与 `cancel` 都会报 `WorkflowDefinitionNotFoundError`。

## 来源与语义合并

本次快照以 `nb-workflow@cf34d156` 当前 checkout 和 dirty T02 worktree `aa691270` 为只读输入，在系统临时根完成 scratch merge。`src/index.ts`、`src/ports.ts`、`src/runner.ts`、`src/types.ts` 与 `test/kernel.test.ts` 的重叠 hunk 采用 T02 完整 API；其取消、Agent signal、唯一 Run ID 和 usage 合同已由 canonical 源验证存在。

## 文档与任务

- 概念、特性和 API 参考位于本包 `docs/`。
- `01-kernel-stabilization` 与 `02-audit-hardening` 历史 Task 位于 [`.agents/tasks/`](.agents/tasks/)。
- 根 T149 Task 记录跨包同步、源仓只读边界和联合验收；本包后续行为变化记在根 `.agents/works/` 的 Task 里。

## 验证状态

在包目录运行 `bun test`。持久化用例用真实的 SQLite 文件；进程被强杀、两个进程同时写用真实子进程。
