import type { Database } from "bun:sqlite";

import { SystemClock } from "../backend";
import { canonicalJson } from "../fingerprint";
import type { Clock, ValueStore } from "../ports";
import type { JsonValue, ValueRef } from "../types";
import {
    WorkflowValueNotFoundError,
    decodeContent,
    referenceContent,
} from "../values";
import { ensureWorkflowTables } from "./schema";

/**
 * 内容寻址的大值，与 `SqliteWorkflowBackend` 放在同一个库里：谁引用了哪份由它在保存运行时记下，
 * 没人引用的由它的 `deleteRun` 与 `sweepValues` 清掉。
 */
export class SqliteValueStore implements ValueStore {
    private readonly clock: Clock;

    constructor(
        private readonly db: Database,
        options: { clock?: Clock } = {},
    ) {
        this.clock = options.clock ?? new SystemClock();
        ensureWorkflowTables(db);
    }

    async put(value: JsonValue): Promise<ValueRef> {
        const content = canonicalJson(value);
        const reference = referenceContent(content);
        // 内容已经在也要更新时刻：原来引用它的运行可能正要被删，见清理时的保护期。
        this.db.query(
            `INSERT INTO workflow_values (value_key, value_json, touched_at)
            VALUES (?, ?, ?)
            ON CONFLICT (value_key)
                DO UPDATE SET touched_at = excluded.touched_at`,
        ).run(reference.key, content, this.clock.now().getTime());
        return reference;
    }

    async get(reference: ValueRef): Promise<JsonValue> {
        const row = this.db.query<{ value_json: string }, [string]>(
            "SELECT value_json FROM workflow_values WHERE value_key = ?",
        ).get(reference.key);
        if (!row) {
            throw new WorkflowValueNotFoundError(reference);
        }
        return decodeContent(row.value_json, reference);
    }
}
