import {afterEach, describe, expect, test} from "bun:test";
import {rmSync} from "node:fs";
import {join} from "node:path";

import {
    MemoryDefinitionRegistry,
    SignalConflictError,
    TimerConflictError,
    workflowBackendConformanceCases,
    WorkflowRunner,
    workflowRunnerBackendConformanceCases,
} from "@notnotype/nb-workflow";
import type {WorkflowDefinition} from "@notnotype/nb-workflow";
import {SqliteSignalStore, SqliteTimerStore, SqliteWorkflowBackend} from "@notnotype/nb-workflow/bun-sqlite";

import {openCosmosDatabase} from "cosmos/plugins/storage/backend/database";
import type {CosmosDatabaseHandle} from "cosmos/plugins/storage/backend/database";
import {makeCosmosTempDir} from "cosmos/server/testing/temp-dir";

const createdDirs: string[] = [];
const openHandles: CosmosDatabaseHandle[] = [];

function createTempDb(): {readonly dir: string; readonly dbPath: string; readonly handle: CosmosDatabaseHandle} {
    const dir = makeCosmosTempDir("cosmos-workflows-");
    createdDirs.push(dir);
    const dbPath = join(dir, "cosmos.sqlite");
    const handle = openCosmosDatabase({dbPath});
    openHandles.push(handle);
    return {dir, dbPath, handle};
}

afterEach(() => {
    while (openHandles.length > 0) {
        openHandles.pop()!.close();
    }
    while (createdDirs.length > 0) {
        rmSync(createdDirs.pop()!, {recursive: true, force: true});
    }
});

describe("cosmos.workflows — nb-workflow conformance suites", () => {
    for (const conformanceCase of workflowBackendConformanceCases) {
        test(`[backend conformance] ${conformanceCase.name}`, async () => {
            await conformanceCase.run(() => {
                const {handle} = createTempDb();
                return new SqliteWorkflowBackend(handle.db);
            });
        });
    }

    for (const conformanceCase of workflowRunnerBackendConformanceCases) {
        test(`[runner conformance] ${conformanceCase.name}`, async () => {
            await conformanceCase.run(() => {
                const {handle} = createTempDb();
                return new SqliteWorkflowBackend(handle.db);
            });
        });
    }
});

describe("cosmos.workflows — durable SQLite timers & signals across restart", () => {
    test("SqliteTimerStore 跨重启保持首次 dueAt 并在到期后经 rerun 恢复完成", async () => {
        const dir = makeCosmosTempDir("cosmos-wf-timer-");
        createdDirs.push(dir);
        const dbPath = join(dir, "cosmos.sqlite");

        let currentMs = Date.parse("2026-12-17T08:00:00.000Z");
        const clock = {now: () => new Date(currentMs)};
        const definition: WorkflowDefinition = {
            key: "cosmos-sleep-demo",
            manifestHash: "sha256:cosmos-sleep-demo-v1",
            run: async (wf) => {
                await wf.sleep(60_000);
                return {woke: true};
            },
        };

        const db1 = openCosmosDatabase({dbPath});
        let runId: string;
        try {
            const definitions = new MemoryDefinitionRegistry();
            const runner1 = new WorkflowRunner({}, {}, {
                backend: new SqliteWorkflowBackend(db1.db),
                timers: new SqliteTimerStore(db1.db),
                definitions,
                clock,
            });
            const waiting = await runner1.start(definition, null);
            expect(waiting.status).toBe("waiting");
            runId = waiting.runId;
        } finally {
            db1.close();
        }

        // 模拟进程重启并推进注入时钟到到期时刻
        currentMs += 60_000;
        const db2 = openCosmosDatabase({dbPath});
        try {
            const timers2 = new SqliteTimerStore(db2.db);
            const due = timers2.listDueTimers(new Date(currentMs).toISOString());
            expect(due.some((item) => item.runId === runId)).toBe(true);

            // 带 UTC 偏移的合法时间也要按真实时刻比较，而不是按文本字典序
            const withOffset = (ms: number) => `${new Date(ms + 2 * 3_600_000).toISOString().slice(0, -1)}+02:00`;
            expect(timers2.listDueTimers(withOffset(currentMs)).some((item) => item.runId === runId)).toBe(true);
            expect(timers2.listDueTimers(withOffset(currentMs - 1)).some((item) => item.runId === runId)).toBe(false);

            const definitions = new MemoryDefinitionRegistry();
            definitions.register(definition);
            const runner2 = new WorkflowRunner({}, {}, {
                backend: new SqliteWorkflowBackend(db2.db),
                timers: timers2,
                definitions,
                clock,
            });
            const completed = await runner2.rerun(runId);
            expect(completed.status).toBe("completed");
            expect(completed.result).toEqual({woke: true});

            // 不同 duration 复用同 idempotencyKey 抛 TimerConflictError
            const firstDue = due[0]!;
            await expect(
                timers2.wait({
                    runId,
                    durationMs: 999,
                    now: new Date(currentMs).toISOString(),
                    context: {
                        runId,
                        idempotencyKey: firstDue.idempotencyKey,
                        activity: {key: "root#0", path: "root", seq: 0, kind: "timer", fingerprint: "fp"},
                        signal: new AbortController().signal,
                    },
                }),
            ).rejects.toBeInstanceOf(TimerConflictError);
        } finally {
            db2.close();
        }
    });

    test("SqliteSignalStore 跨重启持久投递信号并检测幂等冲突", async () => {
        const dir = makeCosmosTempDir("cosmos-wf-signal-");
        createdDirs.push(dir);
        const dbPath = join(dir, "cosmos.sqlite");

        const definition: WorkflowDefinition = {
            key: "cosmos-signal-demo",
            manifestHash: "sha256:cosmos-signal-demo-v1",
            run: async (wf) => {
                const payload = await wf.waitForSignal("approval");
                return {approved: payload};
            },
        };

        const db1 = openCosmosDatabase({dbPath});
        let runId: string;
        try {
            const definitions = new MemoryDefinitionRegistry();
            const runner1 = new WorkflowRunner({}, {}, {
                backend: new SqliteWorkflowBackend(db1.db),
                signals: new SqliteSignalStore(db1.db),
                definitions,
            });
            const waiting = await runner1.start(definition, null);
            expect(waiting.status).toBe("waiting");
            runId = waiting.runId;
        } finally {
            db1.close();
        }

        const db2 = openCosmosDatabase({dbPath});
        try {
            const signals2 = new SqliteSignalStore(db2.db);
            const definitions = new MemoryDefinitionRegistry();
            definitions.register(definition);
            const runner2 = new WorkflowRunner({}, {}, {
                backend: new SqliteWorkflowBackend(db2.db),
                signals: signals2,
                definitions,
            });

            // 相同幂等键 + 不同值必须冲突
            await signals2.publish({runId, reference: "approval", value: {ok: true}, idempotencyKey: "sig-1"});
            await expect(
                signals2.publish({runId, reference: "approval", value: {ok: false}, idempotencyKey: "sig-1"}),
            ).rejects.toBeInstanceOf(SignalConflictError);

            const completed = await runner2.rerun(runId);
            expect(completed.status).toBe("completed");
            expect(completed.result).toEqual({approved: {ok: true}});
        } finally {
            db2.close();
        }
    });
});
