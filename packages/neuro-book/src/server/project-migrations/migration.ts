/**
 * 一条作品迁移的形状（docs/specs/runtime/project-migrations.md）。单独成文件，是因为迁移文件要用它，而运行器经清单引用迁移文件，
 * 放在运行器里会循环引用。
 */

/** 这部作品现在的数据要不要这条迁移，由数据本身判定，不看账本。 */
export type ProjectMigrationNeed =
    | {readonly state: "not-needed"; readonly detail: string}
    | {readonly state: "needed"; readonly detail: string}
    /** 判不出来：数据读不懂。`code` 与执行时的失败码相同。 */
    | {readonly state: "blocked"; readonly code: string; readonly detail: string};

export interface ProjectMigrationReport {
    /** 改了（预演时是会改）作品里的数据。 */
    readonly changed: boolean;
    /** 给人看的说明或报告（中文，可以有多行）。 */
    readonly text: string;
    /** 给程序读的结果；字段由各条迁移的 Spec 定。 */
    readonly details: Readonly<Record<string, unknown>>;
    readonly warnings: ReadonlyArray<{readonly code: string; readonly text: string}>;
}

export interface ProjectMigrationContext {
    readonly root: string;
    /** 作者已经确认过要先问的事（例如转换后不能再整次还原的改动）；没确认时迁移以 `confirmation-required` 失败，什么也不写。 */
    readonly accept: boolean;
    /**
     * 第一次改动作品的数据之前必须等它完成：运行器在这里把账本写成 `running`。可以多次调用。只读的检查放在它之前做，
     * 这样检查没过时账本也原样。它失败时抛出的错要原样往外抛。
     */
    begin(): Promise<void>;
}

export interface ProjectMigration {
    /** `NNNN-<小写字母、数字与短横线>`；写进账本，发布之后不改。 */
    readonly id: string;
    /** 一句话说明，写给用户。 */
    readonly title: string;
    /** 只读。 */
    inspect(root: string): Promise<ProjectMigrationNeed>;
    /** 预演：不改作品里的任何文件。做不成时抛的错与 `run` 相同。 */
    preview(root: string): Promise<ProjectMigrationReport>;
    /** 幂等、可重跑；做不完时抛 `ProjectMigrationError`。 */
    run(context: ProjectMigrationContext): Promise<ProjectMigrationReport>;
}

/** `code` 是稳定的失败码，`detail` 给人看，`fields` 是附带的结构化字段。 */
export class ProjectMigrationError extends Error {
    constructor(readonly code: string, readonly detail: string, readonly fields: Readonly<Record<string, unknown>> = {}, options?: ErrorOptions) {
        super(`${code}：${detail}`, options);
        this.name = "ProjectMigrationError";
    }
}
