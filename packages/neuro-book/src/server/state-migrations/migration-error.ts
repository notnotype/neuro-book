/**
 * 迁移做不完时抛的错误。单独成文件，是因为迁移文件（`0001-…ts`）要用它，而运行器经清单引用迁移文件：
 * 迁移文件若从 `runner.ts` 取它，加载次序一变就会碰到循环引用的未初始化绑定。
 */

/** `code` 是 Spec 失败表里的码（例如 `both-present`），`detail` 给人看。 */
export class MigrationError extends Error {
    constructor(readonly code: string, readonly detail: string, options?: ErrorOptions) {
        super(`${code}：${detail}`, options);
        this.name = "MigrationError";
    }
}
