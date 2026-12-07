/**
 * 状态迁移没有放行启动时服务端进程的退出码（docs/specs/runtime/state-migrations.md 输出 4、runtime/server-host.md 的退出码表）。
 * 桌面壳凭它们给用户不同的说明，不读服务端输出的文字，所以两边必须同版本发布。
 *
 * 本文件不导入任何东西：桌面壳只为这两个常量引它，不能顺带把迁移运行器拖进壳的进程。
 */

export const STATE_MIGRATION_EXIT = {
    /** 状态根数据的整理没有完成（一条迁移失败或账本读不懂）：处理之后重试会接着整理。 */
    failed: 78,
    /** 状态根已被更新的版本整理过（账本里有本版本不认识的迁移，或 `schema` 更高）：重试没用，要装回不低于它的版本。 */
    newer: 79,
} as const;
