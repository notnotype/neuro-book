/**
 * 子进程测试用的假迁移清单（经 `NBOOK_TEST_MIGRATIONS` 交给 `testing/fixture-entry.ts`）：一条迁移，
 * `NBOOK_TEST_MIGRATION_HOLD=1` 时进来就在状态根写 `migration-entered`，等测试写出 `migration-release` 才继续；
 * 做完写 `migration-done`。没有这个变量时直接做完，用来测“被杀之后再起一次收敛”。
 */

import {access, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {StateMigration} from "../runner";

export const HELD_MIGRATION_ID = "0001-test-held";

const exists = (path: string): Promise<boolean> => access(path).then(() => true, () => false);

export const migrations: ReadonlyArray<StateMigration> = [{
    id: HELD_MIGRATION_ID,
    run: async (context) => {
        if (process.env.NBOOK_TEST_MIGRATION_HOLD === "1") {
            await writeFile(join(context.stateRoot, "migration-entered"), String(process.pid));
            await waitUntil("测试放行假迁移", () => exists(join(context.stateRoot, "migration-release")), {timeoutMs: 60_000, intervalMs: 20});
        }
        await writeFile(join(context.stateRoot, "migration-done"), "done");
    },
}];
