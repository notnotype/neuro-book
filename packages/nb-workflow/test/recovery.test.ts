/**
 * 宿主最常遇到的恢复场景：进程被杀、换进程接着做、重来、升级、回答不对、失败、取消、移出内存。
 * 全部用真实的 SQLite 文件；“换一个进程”用新的连接与 Runner，被杀的那次用真实子进程。
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import { createTestTmpRoot } from "@notnotype/neuro-book-test-support/tmp";

import {
    MemoryActivityExecutor,
    MemoryDefinitionRegistry,
    MemoryWorkflowBackend,
    WorkflowDefinitionNotFoundError,
    WorkflowPersistenceError,
    WorkflowRunner,
    type JsonValue,
    type RunView,
    type WorkflowContext,
    type WorkflowDefinition,
    type WorkflowEvent,
} from "../src/index";
import { SqliteValueStore } from "../src/bun-sqlite";
import { openDatabase, openHost, pipeline } from "./support/pipeline";

let root: string;
let fileCount = 0;

beforeAll(async () => {
    root = await createTestTmpRoot("nb-workflow", "recovery");
});

afterAll(async () => {
    await rm(root, { recursive: true, force: true });
});

function newPath(): string {
    fileCount += 1;
    return join(root, `${fileCount}.sqlite`);
}

/** 起真实子进程跑到第一步中间再强杀，交回留在库里的运行 id。 */
async function killMidStep(path: string): Promise<string> {
    const child = Bun.spawn([
        process.execPath,
        join(import.meta.dir, "support/killed-mid-step.ts"),
        path,
    ], { stdout: "pipe", stderr: "inherit" });
    let output = "";
    const decoder = new TextDecoder();
    for await (const chunk of child.stdout) {
        output += decoder.decode(chunk, { stream: true });
        if (output.includes("STARTED")) {
            break;
        }
    }
    child.kill("SIGKILL");
    await child.exited;
    const [stored] = await openHost(path).runner.listStored();
    expect(stored?.status).toBe("running");
    return stored!.runId;
}

function askKey(view: RunView): string {
    const [ask] = view.pendingAsks;
    if (!ask) {
        throw new Error(`run ${view.runId} has no pending ask`);
    }
    return ask.key;
}

function answer(view: RunView, value: JsonValue): Record<string, JsonValue> {
    return { [askKey(view)]: value };
}

const approve = { go: true, note: "" };

describe("进程被强杀之后", () => {
    test("A 接着做：被打断的那一步再执行一次，然后停到提问", async () => {
        const path = newPath();
        const runId = await killMidStep(path);

        const host = openHost(path);
        const view = await host.runner.rerun(runId);

        expect(view.status).toBe("waiting");
        expect(host.calls).toEqual({ "gen.world@1": 1 });
    });

    test("B 取消留在 running 的运行：立刻成为已取消，不执行任何步骤", async () => {
        const path = newPath();
        const runId = await killMidStep(path);

        const events: WorkflowEvent[] = [];
        const host = openHost(path, { onEvent: (event) => events.push(event) });
        const view = await host.runner.cancel(runId);

        expect(view.status).toBe("cancelled");
        expect(view.cancelRequestedAt).not.toBeNull();
        expect(events).toEqual([
            { type: "status", runId, status: "cancelled" },
        ]);
        expect((await openHost(path).runner.loadView(runId)).status)
            .toBe("cancelled");
        await expect(host.runner.rerun(runId)).rejects.toThrow("已取消");
        expect(host.calls).toEqual({});
    });

    test("接着做与取消同时到：两边用同一份运行，最后是已取消", async () => {
        const path = newPath();
        const runId = await killMidStep(path);

        const { runner } = openHost(path);
        const [rerun] = await Promise.all([
            runner.rerun(runId),
            runner.cancel(runId),
        ]);

        expect(rerun.status).toBe("cancelled");
        expect((await openHost(path).runner.loadView(runId)).status)
            .toBe("cancelled");
    });
});

describe("等确认", () => {
    test("C 每一步都换进程：带要求重来一次再确认，做完的步骤不重跑", async () => {
        const path = newPath();
        const actions = {
            "gen.world@1": (input: JsonValue) => ({
                text: (input as { note: string }).note || "初版",
            }),
        };
        const first = openHost(path, { actions });
        const draft = await first.runner.start(pipeline(), { idea: "x" });
        const second = openHost(path, { actions });
        const redrafted = await second.runner.resume(
            draft.runId,
            answer(draft, { go: false, note: "更黑暗" }),
        );
        const third = openHost(path, { actions });
        const done = await third.runner.resume(
            draft.runId,
            answer(redrafted, approve),
        );

        expect([draft.status, redrafted.status, done.status])
            .toEqual(["waiting", "waiting", "completed"]);
        expect(done.result).toEqual({
            world: { text: "更黑暗" },
            outline: { text: "大纲" },
        });
        expect(second.calls).toEqual({ "gen.world@1": 1 });
        expect(third.calls).toEqual({ "gen.outline@1": 1 });
    });

    test("D 定义换了内容：接不上，但运行还读得出、还在等", async () => {
        const path = newPath();
        const open = await openHost(path).runner.start(pipeline(), null);

        const upgraded = openHost(path, {
            definition: pipeline({ manifestHash: "sha256:pipeline-v2" }),
        });
        await expect(upgraded.runner.resume(open.runId, answer(open, approve)))
            .rejects.toBeInstanceOf(WorkflowDefinitionNotFoundError);

        const stored = await upgraded.runner.loadView(open.runId);
        expect(stored.status).toBe("waiting");
        expect(stored.pendingAsks).toEqual(open.pendingAsks);
    });

    test("D2 标识没换、提问的文字换了：回答作废，重新等一次", async () => {
        const path = newPath();
        const open = await openHost(path).runner.start(pipeline(), null);

        const edited = openHost(path, {
            definition: pipeline({ askTitle: "世界观（改）" }),
        });
        const view = await edited.runner.resume(
            open.runId,
            answer(open, approve),
        );

        expect(view.status).toBe("waiting");
        expect(view.pendingAsks[0]?.spec.title).toBe("世界观（改）");
        expect(edited.calls).toEqual({});
    });

    test("E 提问带着 ref，换进程后仍能认出是哪一个，先挡下坏回答", async () => {
        const path = newPath();
        const open = await openHost(path).runner.start(pipeline(), null);

        const host = openHost(path);
        const stored = await host.runner.loadView(open.runId);
        expect(stored.pendingAsks[0]?.spec.ref).toBe("confirm-world");

        // 引擎自己不认识回答的形状：坏回答一旦交进去就进了账本，重跑也救不回来。
        const broken = await host.runner.resume(
            open.runId,
            answer(stored, "随便一句"),
        );
        expect(broken.status).toBe("failed");
        expect((await openHost(path).runner.rerun(open.runId)).status)
            .toBe("failed");
    });

    test("E ref 不是去掉首尾空白的非空文字时，提问被拒绝", async () => {
        for (const ref of ["", " confirm", 3]) {
            const { runner } = openHost(newPath());
            const view = await runner.start({
                key: "bad-ref",
                manifestHash: "sha256:bad-ref",
                run: async (workflow: WorkflowContext) => await workflow.ask({
                    kind: "text",
                    title: "t",
                    ref: ref as string,
                }),
            }, null);
            expect(view.status).toBe("failed");
            expect(view.error).toContain("ref");
        }
    });
});

describe("步骤失败", () => {
    test("F 错误码随失败存下，再试只重跑失败的那一步，成功后错误码清掉", async () => {
        const path = newPath();
        const open = await openHost(path).runner.start(pipeline(), null);
        const failed = await openHost(path, {
            actions: {
                "gen.outline@1": () => {
                    throw Object.assign(
                        new Error("too many requests"),
                        { code: "rate-limit" },
                    );
                },
            },
        }).runner.resume(open.runId, answer(open, approve));
        expect(failed.status).toBe("failed");
        expect(failed.errorCode).toBe("rate-limit");

        const host = openHost(path);
        const stored = await host.runner.loadView(open.runId);
        expect(stored.error).toBe("too many requests");
        expect(stored.errorCode).toBe("rate-limit");

        const retried = await host.runner.rerun(open.runId);
        expect(retried.status).toBe("completed");
        expect(retried.errorCode).toBeUndefined();
        expect(host.calls).toEqual({ "gen.outline@1": 1 });
    });

    test("F 没有错误码、或错误码不是文字时，视图里没有错误码", async () => {
        for (const thrown of [
            new Error("plain"),
            Object.assign(new Error("numeric"), { code: 429 }),
            "just text",
            null,
        ]) {
            const { runner } = openHost(newPath(), {
                actions: { "gen.world@1": () => { throw thrown; } },
            });
            const view = await runner.start(pipeline(), null);
            expect(view.status).toBe("failed");
            expect(view.errorCode).toBeUndefined();
        }
    });

    test("G 超过内联上限的产出存成大值，换进程后照样读得到", async () => {
        const path = newPath();
        const text = "字".repeat(30_000);
        const open = await openHost(path, {
            actions: { "gen.world@1": () => ({ text }) },
            values: new SqliteValueStore(openDatabase(path)),
        }).runner.start(pipeline(), null);
        expect(open.status).toBe("waiting");

        const host = openHost(path, {
            values: new SqliteValueStore(openDatabase(path)),
        });
        const done = await host.runner.resume(
            open.runId,
            answer(open, approve),
        );
        expect(done.result).toEqual({
            world: { text },
            outline: { text: "大纲" },
        });
        expect(host.calls).toEqual({ "gen.outline@1": 1 });
    });

    test("H 时限原样交给步骤执行器，由它负责", async () => {
        const timeouts: (number | undefined)[] = [];
        const definition: WorkflowDefinition = {
            key: "timed",
            manifestHash: "sha256:timed",
            run: async (workflow) => await workflow.callAction(
                "timed@1",
                null,
                { timeoutMs: 20 },
            ),
        };
        const { runner } = openHost(newPath(), {
            definition,
            actions: {
                "timed@1": (_input, options) => {
                    timeouts.push(options.timeoutMs);
                    return null;
                },
            },
        });
        expect((await runner.start(definition, null)).status)
            .toBe("completed");
        expect(timeouts).toEqual([20]);
    });
});

describe("取消正在推进的运行", () => {
    test("I 步骤不理会取消时，等它返回才成为已取消，结果不要", async () => {
        const step = Promise.withResolvers<JsonValue>();
        const entered = Promise.withResolvers<void>();
        const { runner } = openHost(newPath(), {
            actions: {
                "gen.world@1": async () => {
                    entered.resolve();
                    return await step.promise;
                },
            },
        });
        const { runId, done } = runner.begin(pipeline(), null);
        await entered.promise;

        expect((await runner.cancel(runId)).status).toBe("running");
        step.resolve({ text: "迟到" });

        const final = await done;
        expect(final.status).toBe("cancelled");
        expect(final.journal).toEqual([]);
    });

    test("Backend 不支持跨进程恢复时，别的 Runner 取消只留下请求", async () => {
        const step = Promise.withResolvers<JsonValue>();
        const entered = Promise.withResolvers<void>();
        const activities = new MemoryActivityExecutor();
        activities.registerAction("gen.world@1", async () => {
            entered.resolve();
            return await step.promise;
        });
        const shared = {
            backend: new MemoryWorkflowBackend(),
            definitions: new MemoryDefinitionRegistry([pipeline()]),
            activities,
        };
        const { runId, done } = new WorkflowRunner({}, {}, shared)
            .begin(pipeline(), null);
        await entered.promise;

        const view = await new WorkflowRunner({}, {}, shared).cancel(runId);

        expect(view.status).toBe("running");
        expect(view.cancelRequestedAt).not.toBeNull();
        step.resolve(null);
        // 存储里的版本已经被取消请求推进，原来那次执行存不进去，于是停下。
        await expect(done).rejects.toBeInstanceOf(WorkflowPersistenceError);
    });

    test("回答正在存盘时取消：由那次执行收尾，只宣布一次已取消", async () => {
        const path = newPath();
        const open = await openHost(path).runner.start(pipeline(), null);

        const statuses: string[] = [];
        const host = openHost(path, {
            onEvent: (event) => {
                if (event.type === "status") {
                    statuses.push(event.status);
                }
            },
        });
        const saving = Promise.withResolvers<void>();
        const release = Promise.withResolvers<void>();
        const saveRun = host.backend.saveRun.bind(host.backend);
        host.backend.saveRun = async (next, revision) => {
            saving.resolve();
            await release.promise;
            return await saveRun(next, revision);
        };

        const resumed = host.runner.resume(open.runId, answer(open, approve));
        await saving.promise;
        const cancelled = host.runner.cancel(open.runId);
        release.resolve();
        await cancelled;

        expect((await resumed).status).toBe("cancelled");
        expect(statuses).toEqual(["running", "cancelled"]);
        expect(host.calls).toEqual({});
    });
});

describe("移出内存", () => {
    test("等确认的运行移出后不再占内存，回答时从存储接上", async () => {
        const { runner, calls } = openHost(newPath());
        const open = await runner.start(pipeline(), null);

        runner.release(open.runId);

        expect(runner.list()).toEqual([]);
        expect(() => runner.view(open.runId)).toThrow("不存在");
        const done = await runner.resume(open.runId, answer(open, approve));
        expect(done.status).toBe("completed");
        expect(calls).toEqual({ "gen.world@1": 1, "gen.outline@1": 1 });
    });

    test("存盘失败过的运行移出后可以从最后存好的地方接着做", async () => {
        const { runner, backend } = openHost(newPath());
        const open = await runner.start(pipeline(), null);
        const saveRun = backend.saveRun.bind(backend);
        backend.saveRun = async () => {
            throw new Error("disk full");
        };
        await expect(runner.resume(open.runId, answer(open, approve)))
            .rejects.toBeInstanceOf(WorkflowPersistenceError);
        backend.saveRun = saveRun;

        runner.release(open.runId);

        const done = await runner.resume(open.runId, answer(open, approve));
        expect(done.status).toBe("completed");
    });

    test("步骤执行中、取消还没存好时拒绝移出", async () => {
        const step = Promise.withResolvers<JsonValue>();
        const entered = Promise.withResolvers<void>();
        const { runner, backend } = openHost(newPath(), {
            actions: {
                "gen.world@1": async () => {
                    entered.resolve();
                    return await step.promise;
                },
            },
        });
        const { runId, done } = runner.begin(pipeline(), null);
        expect(() => runner.release(runId)).toThrow("正在执行");
        await entered.promise;
        expect(() => runner.release(runId)).toThrow("正在执行");
        step.resolve({ text: "世界" });
        await done;

        const saving = Promise.withResolvers<void>();
        const proceed = Promise.withResolvers<void>();
        const saveRun = backend.saveRun.bind(backend);
        backend.saveRun = async (next, revision) => {
            saving.resolve();
            await proceed.promise;
            return await saveRun(next, revision);
        };
        const cancelled = runner.cancel(runId);
        await saving.promise;
        expect(() => runner.release(runId)).toThrow("正在执行");
        proceed.resolve();
        await cancelled;

        runner.release(runId);
        expect((await runner.loadView(runId)).status).toBe("cancelled");
    });

    test("不在内存里的运行：什么也不做", () => {
        expect(() => openHost(newPath()).runner.release("run_unknown"))
            .not.toThrow();
    });
});
