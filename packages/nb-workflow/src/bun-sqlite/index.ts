/**
 * `@notnotype/nb-workflow/bun-sqlite`：用 `bun:sqlite` 持久化运行、大值、定时器与信号。
 *
 * 只有这个子路径涉及 Bun，主入口不引用它。库由宿主打开、设 PRAGMA、关闭，几个 store 传同一个连接。
 */
export {
    SqliteWorkflowBackend,
    sqliteWorkflowCapabilities,
    type WorkflowRunSummary,
} from "./backend";
export {
    WORKFLOW_SCHEMA_VERSION,
    WorkflowSchemaVersionError,
    ensureWorkflowTables,
} from "./schema";
export { SqliteValueStore } from "./values";
export {
    SqliteSignalStore,
    SqliteTimerStore,
    type DurableTimerRecord,
} from "./waits";
