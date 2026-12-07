/** 子进程测试用的假迁移清单（经 `NBOOK_TEST_MIGRATIONS`）：唯一的一条总是失败。 */

import {MigrationError} from "../runner";
import type {StateMigration} from "../runner";

export const FAILING_MIGRATION_ID = "0001-test-fails";

export const migrations: ReadonlyArray<StateMigration> = [{
    id: FAILING_MIGRATION_ID,
    run: () => Promise.reject(new MigrationError("test-failure", "假迁移按要求失败")),
}];
