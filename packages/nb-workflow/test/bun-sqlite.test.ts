import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import {
    offendingSpecifiers,
    sourceFiles,
} from "@notnotype/neuro-book-test-support/import-boundary";
import { createTestTmpRoot } from "@notnotype/neuro-book-test-support/tmp";

import {
    MemoryDefinitionRegistry,
    MemoryValueStore,
    SignalConflictError,
    TimerConflictError,
    WorkflowBackendConflictError,
    WorkflowRunNotFoundError,
    WorkflowRunner,
    WorkflowValueNotFoundError,
    valueStoreConformanceCases,
    workflowBackendConformanceCases,
    workflowRunnerBackendConformanceCases,
    type ActivityExecutionContext,
    type WorkflowDefinition,
    type WorkflowValue,
} from "../src/index";
import {
    SqliteSignalStore,
    SqliteTimerStore,
    SqliteValueStore,
    SqliteWorkflowBackend,
    WORKFLOW_SCHEMA_VERSION,
    WorkflowSchemaVersionError,
} from "../src/bun-sqlite";
import { openDatabase } from "./support/pipeline";
import { sampleRunState } from "./support/run-state";

let root: string;
let fileCount = 0;

beforeAll(async () => {
    root = await createTestTmpRoot("nb-workflow", "bun-sqlite");
});

afterAll(async () => {
    await rm(root, { recursive: true, force: true });
});

function newPath(): string {
    fileCount += 1;
    return join(root, `${fileCount}.sqlite`);
}

function context(runId: string, idempotencyKey: string): ActivityExecutionContext {
    return {
        runId,
        idempotencyKey,
        activity: {
            key: "root#0",
            path: "root",
            seq: 0,
            kind: "test",
            fingerprint: "fp",
        },
        signal: new AbortController().signal,
    };
}

describe("引擎合同", () => {
    for (const conformanceCase of [
        ...workflowBackendConformanceCases,
        ...workflowRunnerBackendConformanceCases,
    ]) {
        test(conformanceCase.name, async () => {
            await conformanceCase.run(
                () => new SqliteWorkflowBackend(openDatabase(newPath())),
            );
        });
    }
    for (const conformanceCase of valueStoreConformanceCases) {
        test(conformanceCase.name, async () => {
            await conformanceCase.run(
                () => new SqliteValueStore(openDatabase(newPath())),
            );
        });
    }

    test("大值的引用与内存实现一致，取不到时报找不到", async () => {
        const store = new SqliteValueStore(openDatabase(newPath()));
        const value = { text: "字".repeat(10) };
        const reference = await store.put(value);
        expect(reference).toEqual(await new MemoryValueStore().put(value));

        const elsewhere = new SqliteValueStore(openDatabase(newPath()));
        await expect(elsewhere.get(reference))
            .rejects.toBeInstanceOf(WorkflowValueNotFoundError);
    });

    test("主入口不带 Bun 专有的导入", async () => {
        const source = join(import.meta.dir, "../src");
        const files = sourceFiles(source, new Set(["bun-sqlite"]));
        expect(files.length).toBeGreaterThan(10);
        for (const file of files) {
            expect(offendingSpecifiers(file, await readFile(file, "utf8"), {
                packages: [/^node:/u, /^typescript$/u],
                within: source,
                excluding: join(source, "bun-sqlite"),
            })).toEqual([]);
        }
    });
});

/** 没有版本表的旧库：cosmos 改用共用存储之前建的三张表。 */
const UNVERSIONED_DDL = `
    CREATE TABLE workflow_runs (
        run_id      TEXT PRIMARY KEY,
        revision    INTEGER NOT NULL,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL,
        state_json  TEXT NOT NULL
    );
    CREATE INDEX idx_workflow_runs_created ON workflow_runs(created_at ASC, run_id ASC);
    CREATE TABLE workflow_timers (
        idempotency_key TEXT PRIMARY KEY,
        run_id          TEXT NOT NULL,
        duration_ms     INTEGER NOT NULL,
        due_at          TEXT NOT NULL
    );
    CREATE TABLE workflow_signals (
        seq             INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id          TEXT NOT NULL,
        reference       TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        value_json      TEXT NOT NULL,
        consumed_by     TEXT,
        UNIQUE (run_id, idempotency_key)
    );`;

describe("表结构版本", () => {
    test("没有版本号的旧库：原有的运行、定时器与信号照样能用", async () => {
        const path = newPath();
        const old = openDatabase(path);
        old.exec(UNVERSIONED_DDL);
        const state = sampleRunState("run_old", { logs: ["旧的一行"] });
        old.query("INSERT INTO workflow_runs VALUES (?, ?, ?, ?, ?)").run(
            state.runId,
            0,
            state.createdAt,
            state.updatedAt,
            JSON.stringify(state),
        );
        old.query("INSERT INTO workflow_timers VALUES (?, ?, ?, ?)")
            .run("t1", "run_old", 1_000, "2026-12-19T08:00:01.000Z");
        old.query(
            "INSERT INTO workflow_signals (run_id, reference, idempotency_key, value_json) VALUES (?, ?, ?, ?)",
        ).run("run_old", "go", "s1", JSON.stringify({ ok: true }));
        old.close();

        const db = openDatabase(path);
        const backend = new SqliteWorkflowBackend(db);
        expect(await backend.loadRun("run_old")).toEqual(state);
        expect((await backend.saveRun({ ...state, logs: ["新的一行"] }, 0))
            .revision).toBe(1);
        expect(new SqliteTimerStore(db).listDueTimers("2026-12-19T08:00:01Z"))
            .toHaveLength(1);
        expect(await new SqliteSignalStore(db).consume({
            runId: "run_old",
            reference: "go",
            context: context("run_old", "c1"),
        })).toEqual({ status: "available", value: { ok: true } });
    });

    test("版本比认识的新：拒绝打开，文件一个字节也不改", async () => {
        const path = newPath();
        const db = new Database(path, { create: true });
        new SqliteWorkflowBackend(db);
        db.query("UPDATE workflow_schema SET version = ?")
            .run(WORKFLOW_SCHEMA_VERSION + 1);
        db.close();
        const before = await readFile(path);

        const reopened = new Database(path);
        for (const open of [
            () => new SqliteWorkflowBackend(reopened),
            () => new SqliteValueStore(reopened),
            () => new SqliteTimerStore(reopened),
            () => new SqliteSignalStore(reopened),
        ]) {
            expect(open).toThrow(WorkflowSchemaVersionError);
        }
        reopened.close();
        expect((await readFile(path)).equals(before)).toBe(true);
    });

    test("不动宿主自己的版本号与表", () => {
        const db = openDatabase(newPath());
        db.exec("PRAGMA user_version = 7");
        db.exec("CREATE TABLE schema_migrations (version INTEGER)");
        new SqliteWorkflowBackend(db);
        expect(db.query("PRAGMA user_version").get())
            .toEqual({ user_version: 7 });
        expect(db.query("SELECT * FROM schema_migrations").all()).toEqual([]);
    });
});

describe("并发写", () => {
    test("两个进程同时建表、同时写同一个运行：一条都不丢", async () => {
        const path = newPath();
        // 先切到 WAL：两个进程同时切换日志模式会撞锁，那是宿主开库的事，不是这里要测的。
        openDatabase(path).close();
        const count = 60;
        const writers = ["a", "b"].map((name) => Bun.spawn([
            process.execPath,
            join(import.meta.dir, "support/concurrent-writer.ts"),
            path,
            name,
            String(count),
        ], { stdin: "pipe", stdout: "pipe", stderr: "inherit" }));
        await Promise.all(writers.map(async (writer) => {
            for await (const _chunk of writer.stdout) {
                break;
            }
        }));
        for (const writer of writers) {
            writer.stdin.write("go\n");
            writer.stdin.end();
        }
        expect(await Promise.all(writers.map((writer) => writer.exited)))
            .toEqual([0, 0]);

        const stored = await new SqliteWorkflowBackend(openDatabase(path))
            .loadRun("run_shared");
        expect(stored?.revision).toBe(count * 2);
        expect(new Set(stored?.logs).size).toBe(count * 2);
    });

    test("写不进去不会被说成版本冲突", async () => {
        const path = newPath();
        const backend = new SqliteWorkflowBackend(openDatabase(path));
        const readonly = new Database(path, { readonly: true });
        const blocked = new SqliteWorkflowBackend(readonly);

        const error = await blocked.createRun(sampleRunState("run_ro"))
            .catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(Error);
        expect(error).not.toBeInstanceOf(WorkflowBackendConflictError);
        expect(await backend.loadRun("run_ro")).toBeNull();
    });
});

describe("摘要列表", () => {
    test("按创建先后列出，带当前提问与错误码，不带输入、账本与说明文字", async () => {
        const backend = new SqliteWorkflowBackend(openDatabase(newPath()));
        const secret: WorkflowValue = { kind: "inline", value: "没确认的草稿" };
        await backend.createRun(sampleRunState("run_b", {
            createdAt: "2026-12-19T09:00:00.000Z",
            status: "failed",
            error: "too many requests",
            errorCode: "rate-limit",
        }));
        await backend.createRun(sampleRunState("run_a", {
            status: "waiting",
            input: secret,
            progress: { phase: "world", done: 1, total: 3 },
            pendingAsks: [{
                key: "root#1",
                path: "root",
                seq: 1,
                fingerprint: "fp",
                spec: {
                    kind: "approve",
                    title: "世界观",
                    ref: "confirm-world",
                    description: "没确认的草稿",
                },
            }],
            journal: [{
                key: "root#0",
                path: "root",
                seq: 0,
                kind: "action",
                fingerprint: "fp",
                params: "没确认的草稿",
                result: secret,
            }],
        }));

        const summaries = await backend.listRunSummaries();

        expect(summaries).toEqual([
            {
                runId: "run_a",
                definition: {
                    key: "sample",
                    version: "1",
                    manifestHash: "sha256:sample",
                },
                status: "waiting",
                cancelRequestedAt: null,
                pendingAsks: [{
                    key: "root#1",
                    title: "世界观",
                    ref: "confirm-world",
                }],
                progress: { phase: "world", done: 1, total: 3 },
                revision: 0,
                createdAt: "2026-12-19T08:00:00.000Z",
                updatedAt: "2026-12-19T08:00:00.000Z",
            },
            expect.objectContaining({
                runId: "run_b",
                status: "failed",
                error: "too many requests",
                errorCode: "rate-limit",
                pendingAsks: [],
                progress: null,
            }),
        ]);
        expect(JSON.stringify(summaries)).not.toContain("没确认的草稿");
    });
});

describe("按运行删除", () => {
    /** 时钟由测试推进；刚存进来、还没被引用的大值有一分钟保护。 */
    function openStore() {
        let now = Date.parse("2026-12-19T08:00:00.000Z");
        const clock = { now: () => new Date(now) };
        const db = openDatabase(newPath());
        return {
            db,
            backend: new SqliteWorkflowBackend(db, { clock }),
            values: new SqliteValueStore(db, { clock }),
            advance: (ms: number) => { now += ms; },
        };
    }

    test("没人再引用的大值一起删，别的运行还在用的留着", async () => {
        const { backend, values, advance } = openStore();
        const own = await values.put({ text: "只有这次用" });
        const shared = await values.put({ text: "两次都用" });
        await backend.createRun(sampleRunState("run_gone", {
            input: { kind: "ref", ref: shared },
            checkpoint: { kind: "ref", ref: own },
        }));
        const input = await values.put({ text: "留着的输入" });
        const checkpoint = await values.put({ text: "留着的检查点" });
        await backend.createRun(sampleRunState("run_kept", {
            input: { kind: "ref", ref: input },
            checkpoint: { kind: "ref", ref: checkpoint },
            result: { kind: "ref", ref: shared },
        }));
        advance(60_001);

        expect(await backend.deleteRun("run_gone")).toBe(true);
        expect(await values.get(input)).toEqual({ text: "留着的输入" });
        expect(await values.get(checkpoint))
            .toEqual({ text: "留着的检查点" });

        expect(await backend.loadRun("run_gone")).toBeNull();
        await expect(values.get(own))
            .rejects.toBeInstanceOf(WorkflowValueNotFoundError);
        expect(await values.get(shared)).toEqual({ text: "两次都用" });

        await backend.deleteRun("run_kept");
        await expect(values.get(shared))
            .rejects.toBeInstanceOf(WorkflowValueNotFoundError);
    });

    test("账本里换掉的大值不再算引用，账本里还有的不删", async () => {
        const { backend, values, advance } = openStore();
        const record = (ref: Awaited<ReturnType<typeof values.put>>) => [{
            key: "root#0",
            path: "root",
            seq: 0,
            kind: "action",
            fingerprint: "fp",
            result: { kind: "ref" as const, ref },
        }];
        const draft = await values.put({ text: "旧稿" });
        const final = await values.put({ text: "新稿" });
        const created = await backend.createRun(
            sampleRunState("run_kept", { journal: record(draft) }),
        );
        await backend.saveRun({ ...created, journal: record(final) }, 0);
        await backend.createRun(sampleRunState("run_gone"));
        advance(60_001);

        await backend.deleteRun("run_gone");

        await expect(values.get(draft))
            .rejects.toBeInstanceOf(WorkflowValueNotFoundError);
        expect(await values.get(final)).toEqual({ text: "新稿" });
    });

    test("另一次运行刚存好、还没记进账本的同一份内容不会被删掉", async () => {
        const { backend, values, advance } = openStore();
        const text = { text: "两次碰巧写得一样" };
        await backend.createRun(sampleRunState("run_gone", {
            input: { kind: "ref", ref: await values.put(text) },
        }));
        advance(3_600_000);
        const inFlight = await values.put(text);

        await backend.deleteRun("run_gone");
        await backend.createRun(sampleRunState("run_next", {
            input: { kind: "ref", ref: inFlight },
        }));

        expect(await values.get(inFlight)).toEqual(text);
    });

    test("保护期里留下的大值，之后单独清一次就没了", async () => {
        const { backend, values, advance } = openStore();
        const reference = await values.put({ text: "刚写完就放弃" });
        await backend.createRun(sampleRunState("run_gone", {
            input: { kind: "ref", ref: reference },
        }));
        await backend.deleteRun("run_gone");
        expect(await values.get(reference)).toEqual({ text: "刚写完就放弃" });

        advance(60_001);
        await backend.sweepValues();
        await expect(values.get(reference))
            .rejects.toBeInstanceOf(WorkflowValueNotFoundError);
    });

    test("它的定时器与信号一起删，别的运行的不动；没有这个运行时交回 false", async () => {
        const { db, backend } = openStore();
        const timers = new SqliteTimerStore(db);
        const signals = new SqliteSignalStore(db);
        for (const runId of ["run_gone", "run_kept"]) {
            await backend.createRun(sampleRunState(runId));
            await timers.wait({
                runId,
                durationMs: 0,
                now: "2026-12-19T08:00:00.000Z",
                context: context(runId, `${runId}:timer`),
            });
            await signals.publish({
                runId,
                reference: "go",
                value: runId,
                idempotencyKey: "s1",
            });
        }

        expect(await backend.deleteRun("run_gone")).toBe(true);
        expect(await backend.deleteRun("run_gone")).toBe(false);

        expect(timers.listDueTimers("2026-12-19T08:00:00.000Z")
            .map((timer) => timer.runId)).toEqual(["run_kept"]);
        const consume = (runId: string) => signals.consume({
            runId,
            reference: "go",
            context: context(runId, `${runId}:consume`),
        });
        expect(await consume("run_gone")).toEqual({ status: "waiting" });
        expect(await consume("run_kept"))
            .toEqual({ status: "available", value: "run_kept" });
    });

    test("删掉以后再存盘会报找不到，不会把它写回来", async () => {
        const { backend } = openStore();
        const created = await backend.createRun(sampleRunState("run_gone"));
        await backend.deleteRun("run_gone");
        await expect(backend.saveRun(created, 0))
            .rejects.toBeInstanceOf(WorkflowRunNotFoundError);
        expect(await backend.listRuns()).toEqual([]);
    });
});

describe("定时器与信号跨重启", () => {
    test("到期时刻固定在第一次，到点后另一个进程能接着做", async () => {
        const path = newPath();
        let now = Date.parse("2026-12-19T08:00:00.000Z");
        const clock = { now: () => new Date(now) };
        const definition: WorkflowDefinition = {
            key: "sleeper",
            manifestHash: "sha256:sleeper",
            run: async (workflow) => {
                await workflow.sleep(60_000);
                return "醒了";
            },
        };
        const open = () => {
            const db = openDatabase(path);
            const timers = new SqliteTimerStore(db);
            const runner = new WorkflowRunner({}, {}, {
                backend: new SqliteWorkflowBackend(db),
                timers,
                definitions: new MemoryDefinitionRegistry([definition]),
                clock,
            });
            return { timers, runner };
        };
        const waiting = await open().runner.start(definition, null);
        expect(waiting.status).toBe("waiting");

        now += 60_000;
        const { timers, runner } = open();
        const due = timers.listDueTimers(clock.now().toISOString());
        expect(due.map((timer) => timer.runId)).toEqual([waiting.runId]);
        expect((await runner.rerun(waiting.runId)).result).toBe("醒了");

        // 同一时刻换个时区写法：按真实时刻比，不按文字比。
        const inParis = (ms: number) => (
            `${new Date(ms + 3_600_000).toISOString().slice(0, -1)}+01:00`
        );
        expect(timers.listDueTimers(inParis(now))).toHaveLength(1);
        expect(timers.listDueTimers(inParis(now - 1))).toHaveLength(0);
        await expect(timers.wait({
            runId: waiting.runId,
            durationMs: 999,
            now: clock.now().toISOString(),
            context: context(waiting.runId, due[0]!.idempotencyKey),
        })).rejects.toBeInstanceOf(TimerConflictError);
    });

    test("信号只送达一次，同一个键换了内容是冲突", async () => {
        const path = newPath();
        const publisher = new SqliteSignalStore(openDatabase(path));
        const signal = {
            runId: "run_1",
            reference: "go",
            idempotencyKey: "s1",
        };
        await publisher.publish({ ...signal, value: { ok: true } });
        await publisher.publish({ ...signal, value: { ok: true } });
        await expect(publisher.publish({ ...signal, value: { ok: false } }))
            .rejects.toBeInstanceOf(SignalConflictError);

        const consumer = new SqliteSignalStore(openDatabase(path));
        const consume = (key: string) => consumer.consume({
            runId: "run_1",
            reference: "go",
            context: context("run_1", key),
        });
        const delivered = { status: "available", value: { ok: true } } as const;
        expect(await consume("c1")).toEqual(delivered);
        expect(await consume("c1")).toEqual(delivered);
        expect(await consume("c2")).toEqual({ status: "waiting" });
    });
});
