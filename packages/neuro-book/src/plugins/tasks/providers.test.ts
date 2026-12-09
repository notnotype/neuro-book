/**
 * 提供方的合同测试（docs/specs/workbench/background-tasks.md 输出 18–24、26 的服务端部分、27，验收 7–9）：真实服务端入口与经 JSON
 * 编解码的远程链路；测试插件经真实的按调用方门面登记成提供方，窗口经远程合同读行、订阅与停止。推送的合并与停止的等待按手动时钟推进。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createTasksCore} from "./backend/core";
import {PROVIDER_ROW_LIMIT, STOP_WAIT_MS} from "./backend/providers";
import {PUSH_INTERVAL_MS} from "./backend/remote";
import type {OwnPayload, ProvidedRow, RowGroup, RowsPayload, StopOutcome, TaskProvider} from "./shared/contracts";
import {tasksWorld} from "./testing/world";
import type {TasksClient, TasksWorld} from "./testing/world";

let root = "";
let counter = 0;
const worlds: TasksWorld[] = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-tasks", "providers");
});
afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

async function world(): Promise<TasksWorld> {
    counter += 1;
    const created = await tasksWorld(join(root, `world-${String(counter)}`));
    worlds.push(created);
    return created;
}

function value<T>(result: {readonly ok: true; readonly value: T} | {readonly ok: false; readonly code: string}): T {
    if (!result.ok) throw new Error(`remote call failed: ${result.code}`);
    return result.value;
}

const value_ = value;

function diagnostics(w: TasksWorld, event: string): unknown[] {
    return w.settings.diagnostics("hub").query({}).records.filter((record) => record.event === event);
}

/** 一个可以从测试里改行、看停止调用的提供方。`stop` 的结果由 `answer` 定（缺省已受理）。 */
function provider(initial: readonly ProvidedRow[] = []) {
    let rows: readonly ProvidedRow[] = initial;
    let notify: (() => void) | null = null;
    const state = {
        stops: [] as {readonly row: string; readonly signal: AbortSignal}[],
        unsubscribed: 0,
        answer: (_row: string, _signal: AbortSignal): Promise<StopOutcome> => Promise.resolve({kind: "accepted"}),
        throwOnRows: false,
        /** `rows()` 被调了几次。 */
        reads: 0,
    };
    const value: TaskProvider = {
        rows: () => {
            state.reads += 1;
            if (state.throwOnRows) throw new Error("rows broke");
            return rows;
        },
        subscribe: (listener) => {
            notify = listener;
            return () => {
                state.unsubscribed += 1;
            };
        },
        stop: (row, signal) => {
            state.stops.push({row, signal});
            return state.answer(row, signal);
        },
    };
    return {
        value,
        state,
        /** 清单交给它的 `notify`（撤回之后仍留着，用来看旧的还起不起作用）。 */
        get notify() {
            return notify;
        },
        set(next: readonly ProvidedRow[]) {
            rows = next;
            notify?.();
        },
    };
}

const row = (id: string, over: Partial<ProvidedRow> = {}): ProvidedRow => ({
    id,
    title: `行 ${id}`,
    state: "running",
    kind: "work",
    kindLabel: "工作",
    form: "once",
    owner: {kind: "app"},
    startedAt: 1_000,
    stoppable: true,
    ...over,
});

const ALL = {project: null, all: true} as const;

async function rows(client: TasksClient, filter: {readonly project: string | null; readonly all: boolean} = ALL): Promise<RowsPayload> {
    return value(await client.rows(filter));
}

const keys = (payload: RowsPayload): string[] => payload.groups.flatMap((group) => [...(group.kind === "session" && group.head !== null ? [group.head.key] : []), ...group.rows.map((item) => item.key)]);
const titles = (payload: RowsPayload): unknown[] => payload.groups.flatMap((group) => [...(group.kind === "session" && group.head !== null ? [group.head.title] : []), ...group.rows.map((item) => item.title)]);

describe("提供方登记（输出 18、19）", () => {
    test("一个调用方同一时刻一个；撤回之后可以再登记，键换了代次；种类盖上插件前缀", async () => {
        const w = await world();
        const client = await w.window("a");
        const a = await w.owner("a");
        const first = provider([row("1")]);
        const revoke = a.tasks.provide(first.value);
        expect(() => a.tasks.provide(provider().value)).toThrow(TypeError);
        const before = await rows(client);
        expect(before.groups).toMatchObject([{kind: "app", rows: [{kind: "test.tasks-owner-a.work", kindLabel: "工作", source: {kind: "provider", plugin: "test.tasks-owner-a"}}]}]);
        revoke();
        revoke();
        expect(keys(await rows(client))).toEqual([]);
        const second = provider([row("1")]);
        a.tasks.provide(second.value);
        const after = await rows(client);
        expect(keys(after)).toHaveLength(1);
        expect(keys(after)[0]).not.toBe(keys(before)[0]);
        // 同一个调用方、同 id 的行：旧一代的键停不到新一代（验收 7）。
        expect(await client.stop({key: keys(before)[0]!})).toMatchObject({ok: false, code: "row-gone"});
        expect(second.state.stops).toEqual([]);
    });

    test("不合格的行逐行丢掉、记诊断；同 id 留第一个；打开别人的命令不收", async () => {
        const w = await world();
        const client = await w.window("a");
        const a = await w.owner("a");
        a.tasks.provide(provider([
            row("ok"),
            row("ok", {title: "重复"}),
            row("bad-kind", {kind: "Work"}),
            row("bad-state", {state: "paused" as ProvidedRow["state"]}),
            row("foreign-open", {open: {command: "nbook.agent.focus-session"}}),
            row("own-open", {open: {command: "test.tasks-owner-a.open", args: {id: "1"}}}),
            row("huge", {message: "长".repeat(500), kindLabel: "长".repeat(200), title: {"zh-CN": "长".repeat(400), "en-US": "x".repeat(400)}}),
        ]).value);
        const payload = await rows(client);
        expect(titles(payload).sort()).toEqual(["行 ok", "行 own-open"]);
        expect(diagnostics(w, "tasks.provider-row-invalid")).toHaveLength(4);
    });

    test("时刻超出 Date 能表示的范围、按发出去的样子超过 2 KiB 的行丢掉；同一行同一原因只记一次诊断", async () => {
        const w = await world();
        const client = await w.window("a");
        const p = provider([row("ok"), row("far", {startedAt: 1e16}), row("big", {message: "长".repeat(500), kindLabel: "种".repeat(200)})]);
        (await w.owner("a")).tasks.provide(p.value);
        expect(titles(await rows(client))).toEqual(["行 ok"]);
        for (let round = 0; round < 3; round += 1) {
            p.set([row("ok", {message: `第 ${String(round)} 次`}), row("far", {startedAt: 1e16}), row("big", {message: "长".repeat(500), kindLabel: "种".repeat(200)})]);
            await rows(client);
        }
        expect(diagnostics(w, "tasks.provider-row-invalid").map((record) => (record as {data: {row: string}}).data.row).sort()).toEqual(["big", "far"]);
    });

    test("取某一行的字段时抛错：当作这一家出错，行清空、记一次诊断，别家照常", async () => {
        const w = await world();
        const client = await w.window("a");
        const bad = provider([row("b1")]);
        (await w.owner("bad")).tasks.provide(bad.value);
        (await w.owner("good")).tasks.provide(provider([row("g1")]).value);
        expect(keys(await rows(client))).toHaveLength(2);
        bad.set([Object.defineProperty({...row("b2")}, "title", {get: () => {
            throw new Error("getter broke");
        }}) as ProvidedRow]);
        expect(titles(await rows(client))).toEqual(["行 g1"]);
        expect(diagnostics(w, "tasks.provider-failed")).toHaveLength(1);
    });

    test("一家超过 100 行的只计数：列出 100 行，其余计进 more 与后台工作的件数，诊断记一次", async () => {
        const w = await world();
        const client = await w.window("a");
        const many = (round: number) => Array.from({length: 150}, (_, index) => row(`r${String(index)}`, {message: `第 ${String(round)} 轮`}));
        const p = provider(many(0));
        (await w.owner("a")).tasks.provide(p.value);
        const payload = await rows(client);
        expect(keys(payload)).toHaveLength(PROVIDER_ROW_LIMIT);
        expect(payload.more).toBe(50);
        expect(value(await client.own({})).background.count).toBe(150);
        p.set(many(1));
        await rows(client);
        expect(diagnostics(w, "tasks.provider-rows-capped")).toHaveLength(1);
    });

    test("start 的归属：不给是应用，不合格或带 open 同步抛 TypeError", async () => {
        const w = await world();
        expect(w.tasks.start({title: "应用的"}).id).toBeString();
        expect(() => w.tasks.start({title: "坏", owner: {kind: "project", project: "", title: "雾港"}})).toThrow(TypeError);
        expect(() => w.tasks.start({title: "坏", owner: {kind: "session", session: "s1", title: "会话", open: {command: "x.y"}} as never})).toThrow(TypeError);
        const client = await w.window("a");
        expect(value(await client.own({})).tasks.map((task) => task.owner)).toEqual([{kind: "app"}]);
    });

    test("一家超过 100 行：先留在跑与等用户的，结束的按结束时刻新到旧补满", async () => {
        const w = await world();
        const client = await w.window("a");
        const a = await w.owner("a");
        const ended = Array.from({length: PROVIDER_ROW_LIMIT}, (_, index) => row(`e${String(index)}`, {state: "succeeded", endedAt: 10_000 + index}));
        a.tasks.provide(provider([...ended, row("live"), row("wait", {state: "waiting"})]).value);
        const listed = keys(await rows(client));
        expect(listed).toHaveLength(PROVIDER_ROW_LIMIT);
        expect(listed.some((key) => key.endsWith(":live"))).toBe(true);
        expect(listed.some((key) => key.endsWith(":wait"))).toBe(true);
        expect(listed.some((key) => key.endsWith(":e0"))).toBe(false);
        expect(listed.some((key) => key.endsWith(`:e${String(PROVIDER_ROW_LIMIT - 1)}`))).toBe(true);
    });
});

describe("隔离与撤回（输出 20、21，验收 7、8）", () => {
    test("一家 rows() 抛错只清它自己的行，诊断只记一次；别家照常更新", async () => {
        const w = await world();
        const client = await w.window("a");
        const bad = provider([row("b1")]);
        const good = provider([row("g1")]);
        (await w.owner("bad")).tasks.provide(bad.value);
        (await w.owner("good")).tasks.provide(good.value);
        expect(keys(await rows(client))).toHaveLength(2);
        bad.state.throwOnRows = true;
        bad.set([row("b2")]);
        good.set([row("g2")]);
        expect(titles(await rows(client))).toEqual(["行 g2"]);
        bad.set([row("b3")]);
        await rows(client);
        expect(diagnostics(w, "tasks.provider-failed")).toHaveLength(1);
        bad.state.throwOnRows = false;
        bad.set([row("b4")]);
        expect(titles(await rows(client)).sort()).toEqual(["行 b4", "行 g2"]);
    });

    test("登记方的入口停止：行没了、退订，旧的 notify 不起作用；旧一代的键停不到新一代", async () => {
        const w = await world();
        const client = await w.window("a");
        const owner = await w.owner("a");
        const old = provider([row("1")]);
        owner.tasks.provide(old.value);
        const [oldKey] = keys(await rows(client));
        await owner.stop();
        expect(old.state.unsubscribed).toBe(1);
        expect(keys(await rows(client))).toEqual([]);
        const again = await w.owner("a2");
        const fresh = provider([row("1")]);
        again.tasks.provide(fresh.value);
        expect(await client.stop({key: oldKey!})).toMatchObject({ok: false, code: "row-gone"});
        expect(fresh.state.stops).toEqual([]);
    });
});

describe("撤回与读行的次数（输出 18、20、21）", () => {
    test("撤回函数只第一次起作用：重新登记之后再调旧的，新一代不受影响；撤回之后旧的 notify 不再让清单读它的行", async () => {
        const w = await world();
        const client = await w.window("a");
        const owner = await w.owner("a");
        const first = provider([row("1")]);
        const revoke = owner.tasks.provide(first.value);
        expect(titles(await rows(client))).toEqual(["行 1"]);
        const oldNotify = first.notify!;
        revoke();
        const second = provider([row("2")]);
        owner.tasks.provide(second.value);
        revoke();
        expect(titles(await rows(client))).toEqual(["行 2"]);
        const readsBefore = first.state.reads;
        oldNotify();
        expect(titles(await rows(client))).toEqual(["行 2"]);
        expect(first.state.reads).toBe(readsBefore);
    });

    test("两个窗口都订阅着，提供方变一次，清单只读一次它的行", async () => {
        const w = await world();
        const a = await w.window("a");
        const b = await w.window("b");
        const p = provider([row("1")]);
        (await w.owner("a")).tasks.provide(p.value);
        const seen: {a: RowsPayload[]; b: RowsPayload[]} = {a: [], b: []};
        expect((await a.events.rowsChanged.subscribe(ALL, (payload) => void seen.a.push(payload))).ok).toBe(true);
        expect((await b.events.rowsChanged.subscribe(ALL, (payload) => void seen.b.push(payload))).ok).toBe(true);
        await rows(a);
        await rows(b);
        const before = p.state.reads;
        p.set([row("1"), row("2")]);
        await waitUntil("两个窗口都收到两行", () => {
            w.settings.clock.advance(PUSH_INTERVAL_MS);
            return [seen.a, seen.b].every((list) => list.some((payload) => keys(payload).length === 2));
        });
        expect(p.state.reads - before).toBe(1);
    });

    test("输出 26：组里在跑与等你处理的在上、结束的在下，各按新到旧（不按开始时刻混排）", async () => {
        const w = await world();
        const client = await w.window("a");
        (await w.owner("a")).tasks.provide(provider([
            row("ended-late", {state: "succeeded", startedAt: 8_000, endedAt: 9_000}),
            row("running-old", {startedAt: 1_000}),
            row("ended-early", {state: "failed", startedAt: 6_000, endedAt: 7_000}),
            row("waiting-new", {state: "waiting", startedAt: 5_000}),
        ]).value);
        expect(titles(await rows(client))).toEqual(["行 waiting-new", "行 running-old", "行 ended-late", "行 ended-early"]);
    });
});

describe("撤回推一次（输出 21）", () => {
    test("撤回之后没有别的变化，订阅也收到去掉这一家的那一份", async () => {
        const w = await world();
        const client = await w.window("a");
        const seen: RowsPayload[] = [];
        expect((await client.events.rowsChanged.subscribe(ALL, (payload) => void seen.push(payload))).ok).toBe(true);
        const revoke = (await w.owner("a")).tasks.provide(provider([row("1")]).value);
        await waitUntil("推到这一行", () => {
            w.settings.clock.advance(PUSH_INTERVAL_MS);
            return seen.at(-1) !== undefined && keys(seen.at(-1)!).length === 1;
        });
        revoke();
        await waitUntil("推到去掉之后的那一份", () => {
            w.settings.clock.advance(PUSH_INTERVAL_MS);
            return keys(seen.at(-1)!).length === 0;
        });
    });
});

describe("停止（输出 24，验收 9）", () => {
    test("按最新读到的行查键：提供方刚去掉的行，窗口手里的旧键得 row-gone，不转给提供方", async () => {
        const w = await world();
        const client = await w.window("a");
        const p = provider([row("1")]);
        (await w.owner("a")).tasks.provide(p.value);
        const [key] = keys(await rows(client));
        p.set([]);
        expect(await client.stop({key: key!})).toMatchObject({ok: false, code: "row-gone"});
        expect(p.state.stops).toEqual([]);
    });

    test("交回提供方的结果：已受理、被拒带原因；不可停的得 not-stoppable，没有的行得 row-gone", async () => {
        const w = await world();
        const client = await w.window("a");
        const p = provider([row("go"), row("no"), row("fixed", {stoppable: false})]);
        p.state.answer = (id) => Promise.resolve(id === "no" ? {kind: "rejected", reason: "已经结束"} : {kind: "accepted"});
        (await w.owner("a")).tasks.provide(p.value);
        const keyOf = async (id: string) => keys(await rows(client)).find((key) => key.endsWith(`:${id}`))!;
        expect(value(await client.stop({key: await keyOf("go")}))).toEqual({outcome: "accepted"});
        expect(value(await client.stop({key: await keyOf("no")}))).toEqual({outcome: "rejected", reason: "已经结束"});
        expect(await client.stop({key: await keyOf("fixed")})).toMatchObject({ok: false, code: "not-stoppable"});
        expect(await client.stop({key: "p:test.tasks-owner-a:1:none"})).toMatchObject({ok: false, code: "row-gone"});
        expect(p.state.stops.map((item) => item.row)).toEqual(["go", "no"]);
    });

    test("提供方 10 秒没有结果：交回未知、abort 它的信号；撤回时在途的立即交回未知", async () => {
        const w = await world();
        const client = await w.window("a");
        const p = provider([row("slow"), row("hang")]);
        p.state.answer = () => new Promise(() => {});
        const revoke = (await w.owner("a")).tasks.provide(p.value);
        const listed = keys(await rows(client));
        const slow = client.stop({key: listed.find((key) => key.endsWith(":slow"))!});
        await waitUntil("提供方收到停止", () => p.state.stops.length === 1);
        w.settings.clock.advance(STOP_WAIT_MS - 1);
        expect(p.state.stops[0]!.signal.aborted).toBe(false);
        w.settings.clock.advance(1);
        expect(value(await slow)).toEqual({outcome: "unknown"});
        expect(p.state.stops[0]!.signal.aborted).toBe(true);

        const hang = client.stop({key: listed.find((key) => key.endsWith(":hang"))!});
        await waitUntil("提供方收到第二次停止", () => p.state.stops.length === 2);
        revoke();
        expect(value(await hang)).toEqual({outcome: "unknown"});
        expect(p.state.stops[1]!.signal.aborted).toBe(true);
    });

    test("提供方交回不合格的结果或抛错：交回未知、记诊断", async () => {
        const w = await world();
        const client = await w.window("a");
        const p = provider([row("odd"), row("boom")]);
        p.state.answer = (id) => (id === "odd" ? Promise.resolve({kind: "rejected"} as unknown as StopOutcome) : Promise.reject(new Error("boom")));
        (await w.owner("a")).tasks.provide(p.value);
        const listed = keys(await rows(client));
        for (const id of ["odd", "boom"]) expect(value(await client.stop({key: listed.find((key) => key.endsWith(`:${id}`))!}))).toEqual({outcome: "unknown"});
        expect(diagnostics(w, "tasks.provider-stop-invalid")).toHaveLength(1);
        expect(diagnostics(w, "tasks.provider-stop-failed")).toHaveLength(1);
    });
});

describe("归属、范围与分组（输出 22、23、26 的服务端部分）", () => {
    test("当前项目范围留应用、这个项目与全部会话；别的项目在跑的计进 elsewhere；全部项目时当前项目在前", async () => {
        const w = await world();
        const client = await w.window("a");
        w.tasks.start({title: "应用的"});
        w.tasks.start({title: "雾港的", owner: {kind: "project", project: "p-fog", title: "雾港"}});
        w.tasks.start({title: "长夜的", owner: {kind: "project", project: "p-night", title: "长夜"}});
        (await w.owner("a")).tasks.provide(provider([row("s", {owner: {kind: "session", session: "root-1", title: "第十二章修订"}})]).value);
        const current = await rows(client, {project: "p-night", all: false});
        expect(current.groups.map((group) => group.kind)).toEqual(["session", "project", "app"]);
        expect(current.groups[1]).toMatchObject({project: "p-night", current: true});
        expect(current.elsewhere).toBe(1);
        const all = await rows(client, {project: "p-night", all: true});
        expect(all.groups.filter((group) => group.kind === "project").map((group) => (group as {project: string}).project)).toEqual(["p-night", "p-fog"]);
        expect(all.elsewhere).toBe(0);
    });

    test("会话块：组头取 head 行；块里有等用户的就算等你处理、排在前面；其余按组头开始时刻新的在前", async () => {
        const w = await world();
        const client = await w.window("a");
        const open = {command: "test.tasks-owner-a.open", args: {session: "r"}};
        (await w.owner("a")).tasks.provide(provider([
            row("head-old", {head: true, foreground: true, startedAt: 1_000, owner: {kind: "session", session: "old", title: "早的"}}),
            row("head-new", {head: true, foreground: true, startedAt: 5_000, owner: {kind: "session", session: "new", title: "晚的"}}),
            row("job-new", {startedAt: 9_000, owner: {kind: "session", session: "old", title: "早的"}}),
            row("idle-root-job", {startedAt: 2_000, owner: {kind: "session", session: "idle", title: "空闲的", open}}),
            row("waiting-job", {state: "waiting", startedAt: 500, owner: {kind: "session", session: "asks", title: "等你的"}}),
        ]).value);
        const groups = (await rows(client)).groups as Extract<RowGroup, {kind: "session"}>[];
        expect(groups.map((group) => group.session)).toEqual(["asks", "new", "idle", "old"]);
        expect(groups[0]).toMatchObject({waiting: true, head: null});
        expect(groups.find((group) => group.session === "old")).toMatchObject({head: {title: "行 head-old"}, rows: [{title: "行 job-new"}]});
        expect(groups.find((group) => group.session === "idle")).toMatchObject({head: null, title: "空闲的", open: {plugin: "test.tasks-owner-a", target: open}});
    });

    test("几家交了同一个根会话的组头：认最早登记的那家，别家的当普通行，记诊断一次", async () => {
        const w = await world();
        const client = await w.window("a");
        const owner = {kind: "session", session: "root", title: "同一个"} as const;
        (await w.owner("first")).tasks.provide(provider([row("h1", {head: true, owner})]).value);
        (await w.owner("second")).tasks.provide(provider([row("h2", {head: true, owner})]).value);
        const [group] = (await rows(client)).groups as Extract<RowGroup, {kind: "session"}>[];
        expect(group!.head!.source).toEqual({kind: "provider", plugin: "test.tasks-owner-first"});
        expect(group!.rows.map((item) => item.title)).toEqual(["行 h2"]);
        await rows(client);
        expect(diagnostics(w, "tasks.provider-head-conflict")).toHaveLength(1);
    });

    test("整份超过上限：先不列提供方结束的行，再不列在跑的，组头最后；自己失败的任务一直列", async () => {
        const w = await world();
        const client = await w.window("a");
        // 每行编码后约 1.9 KiB（上限 2 KiB），三家各 100 行约 570 KiB，超过整份的 512 KiB。
        const long = (id: string, over: Partial<ProvidedRow> = {}) => row(id, {message: "长".repeat(420), title: "题".repeat(100), ...over});
        const failed = w.tasks.start({title: "自己的失败"});
        failed.fail({message: "坏了"});
        for (const name of ["x", "y", "z"]) {
            const owner = {kind: "session", session: `root-${name}`, title: name} as const;
            (await w.owner(name)).tasks.provide(provider([
                long(`${name}-head`, {head: true, owner}),
                ...Array.from({length: 40}, (_, index) => long(`${name}-end-${String(index)}`, {state: "succeeded", endedAt: 2_000 + index, owner})),
                ...Array.from({length: 59}, (_, index) => long(`${name}-run-${String(index)}`, {owner, startedAt: 3_000 + index})),
            ]).value);
        }
        const payload = await rows(client);
        expect(diagnostics(w, "tasks.provider-row-invalid")).toEqual([]);
        expect(Buffer.byteLength(JSON.stringify(payload), "utf8")).toBeLessThanOrEqual(512 * 1024);
        expect(payload.more).toBeGreaterThan(0);
        const listed = keys(payload);
        // 只去掉了结束的行：在跑的与组头一件不少，留下的结束行是结束得最晚的。
        expect(listed.filter((key) => key.includes("-head")).length).toBe(3);
        expect(listed.filter((key) => key.includes("-run-")).length).toBe(3 * 59);
        const ended = listed.filter((key) => key.includes("-end-")).map((key) => Number(key.split("-end-")[1]));
        expect(ended.length).toBe(3 * 40 - payload.more);
        expect(Math.min(...ended)).toBeGreaterThan(Math.floor(payload.more / 3) - 1);
        expect(payload.groups.find((group) => group.kind === "app")?.rows.map((item) => item.title)).toEqual(["自己的失败"]);
    });
});

describe("ownChanged 与后台工作（输出 23、27）", () => {
    test("background 数自己在跑的与提供方不是前台的在跑行；提供方只改前台的行时 ownChanged 不重推", async () => {
        const w = await world();
        const client = await w.window("a");
        const seen: OwnPayload[] = [];
        expect((await client.events.ownChanged.subscribe({}, (payload) => void seen.push(payload))).ok).toBe(true);
        const p = provider([row("bg"), row("fg", {foreground: true}), row("done", {state: "succeeded", endedAt: 3_000})]);
        (await w.owner("a")).tasks.provide(p.value);
        w.tasks.start({title: "自己的"});
        await waitUntil("推到两件后台工作", () => {
            w.settings.clock.advance(PUSH_INTERVAL_MS);
            return seen.at(-1)?.background.count === 2;
        });
        const pushes = seen.length;
        p.set([row("bg"), row("fg", {foreground: true, message: "换了一句"}), row("done", {state: "succeeded", endedAt: 3_000})]);
        for (let step = 0; step < 4; step += 1) w.settings.clock.advance(PUSH_INTERVAL_MS);
        await client.own({});
        expect(seen.length).toBe(pushes);
    });

    test("rowsChanged 按订阅的范围推，内容没变不重推", async () => {
        const w = await world();
        const client = await w.window("a");
        const seen: RowsPayload[] = [];
        expect((await client.events.rowsChanged.subscribe({project: "p-fog", all: false}, (payload) => void seen.push(payload))).ok).toBe(true);
        const p = provider([row("1")]);
        (await w.owner("a")).tasks.provide(p.value);
        await waitUntil("推到这一行", () => {
            w.settings.clock.advance(PUSH_INTERVAL_MS);
            return seen.at(-1) !== undefined && keys(seen.at(-1)!).length === 1;
        });
        const pushes = seen.length;
        p.set([row("1")]);
        for (let step = 0; step < 4; step += 1) w.settings.clock.advance(PUSH_INTERVAL_MS);
        await client.own({});
        expect(seen.length).toBe(pushes);
        w.tasks.start({title: "别的项目", owner: {kind: "project", project: "p-night", title: "长夜"}});
        await waitUntil("别的项目计进 elsewhere", () => {
            w.settings.clock.advance(PUSH_INTERVAL_MS);
            return seen.at(-1)?.elsewhere === 1;
        });
    });
});

describe("清单关闭时提供方还登记着（输出 21）", () => {
    // 真实装配里登记方依赖 `tasksKey`，门面总是先于清单释放；这里直接用核心，覆盖可选依赖时清单先停的那一路。
    test("close：每家退订，在途的停止交回未知并 abort 信号；之后的撤回函数是空操作", async () => {
        const consumer = {instanceId: "i-1", location: "server", client: null, plugin: "test.closing", entry: "server", generation: 1, via: null} as const;
        const reports: string[] = [];
        const core = createTasksCore({clock: {now: () => 0, schedule: () => () => undefined}, newId: () => "1", report: (event) => void reports.push(event)});
        const p = provider([row("hang")]);
        p.state.answer = () => new Promise(() => {});
        const revoke = core.facade(consumer).provide(p.value);
        const [key] = keys(core.rows(ALL));
        const pending = core.stop(key!);
        await waitUntil("提供方收到停止", () => p.state.stops.length === 1);
        core.close();
        expect(await pending).toEqual({ok: true, value: {outcome: "unknown"}});
        expect(p.state.stops[0]!.signal.aborted).toBe(true);
        expect(p.state.unsubscribed).toBe(1);
        revoke();
        expect(p.state.unsubscribed).toBe(1);
        expect(reports).toEqual([]);
    });
});

describe("清单关闭（输出 21）", () => {
    test("服务停止：每家退订，在途的停止交回未知并 abort 信号", async () => {
        const w = await world();
        const client = await w.window("a");
        const p = provider([row("hang")]);
        p.state.answer = () => new Promise(() => {});
        (await w.owner("a")).tasks.provide(p.value);
        const [key] = keys(await rows(client));
        const pending = client.stop({key: key!});
        await waitUntil("提供方收到停止", () => p.state.stops.length === 1);
        expect(await w.settings.hub.stop()).toMatchObject({status: "closed"});
        expect(p.state.stops[0]!.signal.aborted).toBe(true);
        expect(p.state.unsubscribed).toBe(1);
        // 链路随服务一起关：调用要么在关之前拿到“未知”，要么以链路断开结束，不会一直挂着。
        const result = await pending;
        expect(result.ok ? result.value : result.code).toSatisfy((value: unknown) => JSON.stringify(value) === JSON.stringify({outcome: "unknown"}) || typeof value === "string");
    });
});

describe("实现审查补的边界（第 1 片 omp）", () => {
    test("撤回只能在调过提供方之后：同一段里先调 stop 再退订，撤回之后的停止得 row-gone、不再调它", async () => {
        const w = await world();
        const client = await w.window("a");
        const order: string[] = [];
        let revoke: () => void = () => undefined;
        let revokeOnRead = false;
        let notify: () => void = () => undefined;
        const value: TaskProvider = {
            // 读行时排一次撤回（微任务）：停止在查键时读行，撤回只能落在调过 stop 之后。
            rows: () => {
                if (revokeOnRead) queueMicrotask(revoke);
                return [row("1")];
            },
            subscribe: (listener) => {
                notify = listener;
                return () => void order.push("unsubscribe");
            },
            stop: () => {
                order.push("stop");
                return new Promise(() => {});
            },
        };
        revoke = (await w.owner("a")).tasks.provide(value);
        const [key] = keys(await rows(client));
        revokeOnRead = true;
        notify();
        expect(value_(await client.stop({key: key!}))).toEqual({outcome: "unknown"});
        expect(order).toEqual(["stop", "unsubscribe"]);
        expect(await client.stop({key: key!})).toMatchObject({ok: false, code: "row-gone"});
        expect(order).toEqual(["stop", "unsubscribe"]);
    });

    test("停止的结果读字段时抛错：当场交回未知、记诊断，不留未处理的拒绝", async () => {
        const w = await world();
        const client = await w.window("a");
        const p = provider([row("1")]);
        p.state.answer = () => Promise.resolve(Object.defineProperty({kind: "rejected"}, "reason", {get: () => {
            throw new Error("reason broke");
        }}) as StopOutcome);
        (await w.owner("a")).tasks.provide(p.value);
        const [key] = keys(await rows(client));
        expect(value_(await client.stop({key: key!}))).toEqual({outcome: "unknown"});
        expect(diagnostics(w, "tasks.provider-stop-failed")).toHaveLength(1);
    });

    test("布尔字段不是布尔值的行丢掉、记诊断", async () => {
        const w = await world();
        const client = await w.window("a");
        (await w.owner("a")).tasks.provide(provider([row("ok"), row("bad", {foreground: "yes" as unknown as boolean})]).value);
        expect(titles(await rows(client))).toEqual(["行 ok"]);
        expect(diagnostics(w, "tasks.provider-row-invalid")).toHaveLength(1);
    });

    test("会话块有组头时，打开只取组头那一家的，不拼别家的", async () => {
        const w = await world();
        const client = await w.window("a");
        (await w.owner("early")).tasks.provide(provider([row("job", {owner: {kind: "session", session: "r", title: "根", open: {command: "test.tasks-owner-early.open", args: {session: "other"}}}})]).value);
        (await w.owner("late")).tasks.provide(provider([row("head", {head: true, owner: {kind: "session", session: "r", title: "根", open: {command: "test.tasks-owner-late.open", args: {session: "r"}}}})]).value);
        const [group] = (await rows(client)).groups as Extract<RowGroup, {kind: "session"}>[];
        expect(group!.head!.source).toEqual({kind: "provider", plugin: "test.tasks-owner-late"});
        expect(group!.open).toEqual({plugin: "test.tasks-owner-late", target: {command: "test.tasks-owner-late.open", args: {session: "r"}}});
    });

    test("会话块没有组头时，打开取最早登记的那家，并写明是哪家：块里排在前面的是别家的行也一样", async () => {
        const w = await world();
        const client = await w.window("a");
        (await w.owner("early")).tasks.provide(provider([row("ended", {state: "succeeded", endedAt: 2_000, owner: {kind: "session", session: "r", title: "根", open: {command: "test.tasks-owner-early.open", args: {session: "r"}}}})]).value);
        (await w.owner("late")).tasks.provide(provider([row("live", {startedAt: 9_000, owner: {kind: "session", session: "r", title: "根", open: {command: "test.tasks-owner-late.open", args: {session: "r"}}}})]).value);
        const [group] = (await rows(client)).groups as Extract<RowGroup, {kind: "session"}>[];
        expect(group!.rows[0]!.source).toEqual({kind: "provider", plugin: "test.tasks-owner-late"});
        expect(group!.open).toEqual({plugin: "test.tasks-owner-early", target: {command: "test.tasks-owner-early.open", args: {session: "r"}}});
    });

    test("门面释放：自己的任务先落定为中断，退订回调里再调句柄不起作用", async () => {
        const w = await world();
        const client = await w.window("a");
        const owner = await w.owner("a");
        const handle = owner.tasks.start({title: "导出"});
        owner.tasks.provide({rows: () => [], subscribe: () => () => handle.succeed("退订时报成功"), stop: async () => ({kind: "accepted"})});
        await owner.stop();
        expect(value_(await client.own({})).tasks.find((task) => task.id === handle.id)).toMatchObject({state: "interrupted"});
    });

    test("只有提供方的变化也推：后台工作的件数随提供方的行变，分组行跟着推", async () => {
        const w = await world();
        const client = await w.window("a");
        const own: OwnPayload[] = [];
        const grouped: RowsPayload[] = [];
        expect((await client.events.ownChanged.subscribe({}, (payload) => void own.push(payload))).ok).toBe(true);
        expect((await client.events.rowsChanged.subscribe(ALL, (payload) => void grouped.push(payload))).ok).toBe(true);
        const p = provider([]);
        (await w.owner("a")).tasks.provide(p.value);
        p.set([row("1")]);
        await waitUntil("两路都推到这一行", () => {
            w.settings.clock.advance(PUSH_INTERVAL_MS);
            return own.at(-1)?.background.count === 1 && grouped.at(-1) !== undefined && keys(grouped.at(-1)!).length === 1;
        });
    });

    test("撤回发生在算好之后、发出之前：那一份不发，下一份去掉这一家", async () => {
        const w = await world();
        const client = await w.window("a");
        const grouped: RowsPayload[] = [];
        expect((await client.events.rowsChanged.subscribe(ALL, (payload) => void grouped.push(payload))).ok).toBe(true);
        let current: readonly ProvidedRow[] = [row("original")];
        let notify: () => void = () => undefined;
        let revoke: () => void = () => undefined;
        revoke = (await w.owner("a")).tasks.provide({rows: () => {
            const rows_ = current;
            if (rows_[0]?.id === "obsolete") queueMicrotask(revoke);
            return rows_;
        }, subscribe: (listener) => {
            notify = listener;
            return () => undefined;
        }, stop: async () => ({kind: "accepted"})});
        await waitUntil("推到 original", () => {
            w.settings.clock.advance(PUSH_INTERVAL_MS);
            return grouped.some((payload) => keys(payload).some((key) => key.endsWith(":original")));
        });
        current = [row("obsolete")];
        notify();
        for (let step = 0; step < 6; step += 1) {
            w.settings.clock.advance(PUSH_INTERVAL_MS);
            await Promise.resolve();
        }
        await waitUntil("推到去掉之后的那一份", () => {
            w.settings.clock.advance(PUSH_INTERVAL_MS);
            return keys(grouped.at(-1)!).length === 0;
        });
        expect(grouped.some((payload) => keys(payload).some((key) => key.endsWith(":obsolete")))).toBe(false);
    });

    test("自己 50 件失败的任务字段写满、各在一个会话里：分组行仍不超过 512 KiB，一件不少", async () => {
        const w = await world();
        const client = await w.window("a");
        const nul = "\u0000";
        for (let index = 0; index < 50; index += 1) {
            const handle = w.tasks.start({title: nul.repeat(200), owner: {kind: "session", session: `s${String(index)}`, title: nul.repeat(200)}});
            handle.fail({message: nul.repeat(500)});
        }
        const payload = await rows(client);
        expect(Buffer.byteLength(JSON.stringify(payload), "utf8")).toBeLessThanOrEqual(512 * 1024);
        expect(payload.groups).toHaveLength(50);
        expect(payload.more).toBe(0);
    });

    test("几百个小组不会被每组的余量裁空；删空一组时退回它的外壳，不多裁", async () => {
        const w = await world();
        const client = await w.window("a");
        for (let index = 0; index < 260; index += 1) w.tasks.start({title: `t${String(index)}`, owner: {kind: "project", project: `p${String(index)}`, title: `项目 ${String(index)}`}});
        const small = await rows(client);
        expect(small.groups).toHaveLength(260);
        expect(small.more).toBe(0);
        // 再加 400 个组，各一件进展写满的在跑任务（结束的至多留 50 件，不够超出），整份超出上限：修剪删掉在跑的行，删空的组退回外壳，
        // 留下的仍贴近上限。
        for (let index = 0; index < 400; index += 1) w.tasks.start({title: `e${String(index)}`, message: "长".repeat(500), owner: {kind: "project", project: `q${String(index)}`, title: `项目 q${String(index)}`}});
        const trimmed = await rows(client);
        expect(trimmed.more).toBeGreaterThan(0);
        const bytes = Buffer.byteLength(JSON.stringify(trimmed), "utf8");
        expect(bytes).toBeLessThanOrEqual(512 * 1024);
        expect(bytes).toBeGreaterThan(400 * 1024);
    });

    test("只有在跑的行也超出上限时：先不列不是组头的在跑行（最早开始的先），组头留着", async () => {
        const w = await world();
        const client = await w.window("a");
        const long = (id: string, over: Partial<ProvidedRow> = {}) => row(id, {message: "长".repeat(420), title: "题".repeat(100), ...over});
        for (const name of ["x", "y", "z"]) {
            const owner = {kind: "session", session: `root-${name}`, title: name} as const;
            (await w.owner(name)).tasks.provide(provider([long(`${name}-head`, {head: true, owner, startedAt: 0}), ...Array.from({length: 99}, (_, index) => long(`${name}-run-${String(index)}`, {owner, startedAt: 1_000 + index}))]).value);
        }
        const payload = await rows(client);
        expect(payload.more).toBeGreaterThan(0);
        const listed = keys(payload);
        expect(listed.filter((key) => key.endsWith("-head"))).toHaveLength(3);
        const kept = listed.filter((key) => key.includes("-run-")).map((key) => Number(key.split("-run-")[1]));
        expect(kept.length).toBe(3 * 99 - payload.more);
        expect(Math.min(...kept)).toBeGreaterThanOrEqual(Math.floor(payload.more / 3) - 1);
    });
});

describe("输出 23：后台工作的前 20 件与超限时的修剪先后（t44 补）", () => {
    test("background 只带最新开始的前 20 件、按开始时刻新到旧，件数是全部；开始先后与登记顺序不重合", async () => {
        const w = await world();
        const client = await w.window("a");
        // 25 行在跑，登记顺序 r0..r24；7 与 25 互质，开始时刻是 0..24 的一个打乱的排列，所以“最新的 20 件”不是登记顺序的前或后 20 件。
        const startedAt = (index: number): number => 1_000 + ((index * 7) % 25) * 100;
        const running = Array.from({length: 25}, (_, index) => row(`r${String(index)}`, {startedAt: startedAt(index)}));
        // 前台的行与结束的行开始得更晚，也不进后台工作。
        (await w.owner("a")).tasks.provide(provider([...running, row("fg", {foreground: true, startedAt: 90_000}), row("done", {state: "succeeded", startedAt: 90_000, endedAt: 91_000})]).value);
        const {background} = value(await client.own({}));
        expect(background.count).toBe(25);
        const expected = running.toSorted((a, b) => b.startedAt - a.startedAt).slice(0, 20).map((item) => item.title);
        expect(background.items.map((item) => item.title)).toEqual(expected);
    });

    test("整份超过上限：先不列提供方结束的行，再不列自己成功的任务（最早结束的先），在跑的与自己失败的一件不少", async () => {
        const w = await world();
        const client = await w.window("a");
        // 提供方的行约 1.9 KiB；自己的任务约 2.4 KiB（标题 200 个“题”、进展 500 个“长”）。在跑的 237 行约 450 KiB，
        // 提供方结束的 15 行约 28 KiB，自己成功的 48 件约 115 KiB（结束的任务至多留 50 件，再加两件失败的）：全列超出，去掉提供方结束的仍然超出，再去掉最早结束的二十件上下才够。
        const long = (id: string, over: Partial<ProvidedRow> = {}) => row(id, {message: "长".repeat(420), title: "题".repeat(100), ...over});
        for (let index = 0; index < 48; index += 1) {
            w.tasks.start({title: `${String(index).padStart(2, "0")}${"题".repeat(198)}`, message: "长".repeat(500)}).succeed("长".repeat(500));
            w.settings.clock.advance(1);
        }
        for (const id of ["f0", "f1"]) w.tasks.start({title: id}).fail({message: "坏了"});
        for (const name of ["x", "y", "z"]) {
            (await w.owner(name)).tasks.provide(provider([
                ...Array.from({length: 79}, (_, index) => long(`${name}-run-${String(index)}`, {startedAt: 3_000 + index})),
                ...Array.from({length: 5}, (_, index) => long(`${name}-end-${String(index)}`, {state: "succeeded", endedAt: 2_000 + index})),
            ]).value);
        }
        const payload = await rows(client);
        expect(Buffer.byteLength(JSON.stringify(payload), "utf8")).toBeLessThanOrEqual(512 * 1024);
        const listed = payload.groups.flatMap((group) => group.rows);
        expect(listed.filter((item) => item.source.kind === "provider" && item.state === "succeeded")).toEqual([]);
        expect(listed.filter((item) => item.source.kind === "provider" && item.state === "running")).toHaveLength(3 * 79);
        expect(listed.filter((item) => item.title === "f0" || item.title === "f1")).toHaveLength(2);
        const kept = listed.filter((item) => item.own !== null && item.state === "succeeded").map((item) => Number(String(item.title).slice(0, 2))).sort((a, b) => a - b);
        // 自己成功的任务去掉了一部分、不是全部，留下的是结束得最晚的那些。
        expect(kept.length).toBeGreaterThan(0);
        expect(kept.length).toBeLessThan(48);
        expect(kept).toEqual(Array.from({length: kept.length}, (_, index) => 48 - kept.length + index));
        expect(payload.more).toBe(15 + 48 - kept.length);
    });
});

describe("输出 19：行的上限与诊断（t44 补）", () => {
    test("行 id 至多 200 个字符、kind 至多 40、RowOpen 至多 4 个参数且值至多 200：恰在上限的收，超一个的丢并各记一条诊断", async () => {
        const w = await world();
        const client = await w.window("a");
        const open = (args: Record<string, string>) => ({command: "test.tasks-owner-a.open", args});
        const fourArgs = {a: "1", b: "2", c: "3", d: "4"};
        const p = provider([
            row("i".repeat(200), {title: "id 200"}),
            row("i".repeat(201), {title: "id 201"}),
            row("kind-40", {kind: `k${"a".repeat(39)}`, title: "kind 40"}),
            row("kind-41", {kind: `k${"a".repeat(40)}`, title: "kind 41"}),
            row("args-4", {open: open(fourArgs), title: "args 4"}),
            row("args-5", {open: open({...fourArgs, e: "5"}), title: "args 5"}),
            row("value-200", {open: open({v: "v".repeat(200)}), title: "value 200"}),
            row("value-201", {open: open({v: "v".repeat(201)}), title: "value 201"}),
            row("owner-ns", {owner: {kind: "project", project: "p", title: {kind: "text", ns: "nbook.tasks", key: "groups.app"}}, title: "owner ns"}),
            row("owner-bare", {owner: {kind: "project", project: "p", title: {kind: "text", key: "groups.app"}}, title: "owner bare"}),
        ]);
        (await w.owner("a")).tasks.provide(p.value);
        expect(titles(await rows(client)).sort()).toEqual(["args 4", "id 200", "kind 40", "owner ns", "value 200"]);
        const dropped = diagnostics(w, "tasks.provider-row-invalid").map((record) => (record as {data: {row: string}}).data.row);
        expect(dropped.sort()).toEqual(["i".repeat(201), "kind-41", "args-5", "value-201", "owner-bare"].sort());
    });

    test("诊断带行 id 与原因，不含行的正文：标题、进展、归属标题都不出现在诊断里", async () => {
        const w = await world();
        const client = await w.window("a");
        (await w.owner("a")).tasks.provide(provider([
            row("secret-kind", {kind: "Bad", title: "机密标题甲", message: "机密进展乙", owner: {kind: "session", session: "s", title: "机密会话丙"}}),
            row("secret-title", {title: 7 as never, message: "机密进展丁", owner: {kind: "session", session: "s", title: "机密会话戊"}}),
        ]).value);
        expect(titles(await rows(client))).toEqual([]);
        const records = diagnostics(w, "tasks.provider-row-invalid");
        expect(records.map((record) => (record as {data: {row: string}}).data.row).sort()).toEqual(["secret-kind", "secret-title"]);
        expect(JSON.stringify(records)).not.toMatch(/机密/u);
    });

    test("输出 7、8：清除已结束与自己第 51 件结束，都不碰提供方的行（结束的、在跑的都留着）", async () => {
        const w = await world();
        const client = await w.window("a");
        (await w.owner("a")).tasks.provide(provider([row("live"), row("gone", {state: "succeeded", endedAt: 2_000})]).value);
        const providerTitles = async (): Promise<unknown[]> => (await rows(client)).groups.flatMap((group) => group.rows).filter((item) => item.source.kind === "provider").map((item) => item.title).sort();
        expect(await providerTitles()).toEqual(["行 gone", "行 live"]);
        for (let index = 0; index < 3; index += 1) w.tasks.start({title: `自己 ${String(index)}`}).succeed();
        expect(value(await client.clearFinished({}))).toEqual({removed: 3});
        expect(await providerTitles()).toEqual(["行 gone", "行 live"]);
        for (let index = 0; index < 51; index += 1) w.tasks.start({title: `又 ${String(index)}`}).succeed();
        expect(value(await client.own({})).tasks).toHaveLength(50);
        expect(await providerTitles()).toEqual(["行 gone", "行 live"]);
    });
});

describe("输出 24：未知不重试、受理后行不自己变（t44 补）", () => {
    test("提供方交回未知（立即交回或 10 秒不交回）后不自动重试：stop 各只被调一次", async () => {
        const w = await world();
        const client = await w.window("a");
        const p = provider([row("quick"), row("hang")]);
        p.state.answer = (id) => (id === "quick" ? Promise.resolve({kind: "unknown"}) : new Promise(() => {}));
        (await w.owner("a")).tasks.provide(p.value);
        const listed = keys(await rows(client));
        const keyOf = (id: string) => listed.find((key) => key.endsWith(`:${id}`))!;
        expect(value(await client.stop({key: keyOf("quick")}))).toEqual({outcome: "unknown"});
        const hang = client.stop({key: keyOf("hang")});
        await waitUntil("提供方收到第二次停止", () => p.state.stops.length === 2);
        w.settings.clock.advance(STOP_WAIT_MS);
        expect(value(await hang)).toEqual({outcome: "unknown"});
        for (let step = 0; step < 4; step += 1) w.settings.clock.advance(PUSH_INTERVAL_MS);
        await rows(client);
        expect(p.state.stops.map((item) => item.row)).toEqual(["quick", "hang"]);
    });

    test("提供方受理之后清单不自己改这一行：行仍是提供方交出的状态，直到它交出新的行", async () => {
        const w = await world();
        const client = await w.window("a");
        const p = provider([row("go")]);
        (await w.owner("a")).tasks.provide(p.value);
        const [key] = keys(await rows(client));
        expect(value(await client.stop({key: key!}))).toEqual({outcome: "accepted"});
        const stateOf = async () => (await rows(client)).groups.flatMap((group) => group.rows).map((item) => [item.title, item.state, item.stoppable]);
        expect(await stateOf()).toEqual([["行 go", "running", true]]);
        p.set([row("go", {state: "cancelled", endedAt: 5_000})]);
        expect(await stateOf()).toEqual([["行 go", "cancelled", false]]);
    });
});

describe("输出 26：会话块的组头、打开与顺序（t44 补）", () => {
    test("几家交了同一个根会话的组头：认最早登记的那家，不按插件名的字母序（先登记的名字排在字母序后面）", async () => {
        const w = await world();
        const client = await w.window("a");
        const owner = {kind: "session", session: "root", title: "同一个"} as const;
        (await w.owner("z")).tasks.provide(provider([row("hz", {head: true, owner})]).value);
        (await w.owner("a")).tasks.provide(provider([row("ha", {head: true, owner})]).value);
        const [group] = (await rows(client)).groups as Extract<RowGroup, {kind: "session"}>[];
        expect(group!.head!.source).toEqual({kind: "provider", plugin: "test.tasks-owner-z"});
        expect(group!.rows.map((item) => item.title)).toEqual(["行 ha"]);
        expect(diagnostics(w, "tasks.provider-head-conflict")).toHaveLength(1);
    });

    test("会话块没有组头时，打开取最早登记的那家，不按插件名的字母序；只有自己的任务时没有打开", async () => {
        const w = await world();
        const client = await w.window("a");
        const session = (plugin: string) => ({kind: "session", session: "r", title: "根", open: {command: `test.tasks-owner-${plugin}.open`, args: {session: "r"}}}) as const;
        (await w.owner("z")).tasks.provide(provider([row("first", {owner: session("z")})]).value);
        (await w.owner("a")).tasks.provide(provider([row("second", {owner: session("a")})]).value);
        w.tasks.start({title: "只有自己的", owner: {kind: "session", session: "mine", title: "我的会话"}});
        const groups = (await rows(client)).groups as Extract<RowGroup, {kind: "session"}>[];
        expect(groups.find((group) => group.session === "r")!.open).toEqual({plugin: "test.tasks-owner-z", target: {command: "test.tasks-owner-z.open", args: {session: "r"}}});
        expect(groups.find((group) => group.session === "mine")).toMatchObject({head: null, open: null, rows: [{title: "只有自己的"}]});
    });

    test("没有组头的会话块按块里最早开始的一行排，不按最晚的", async () => {
        const w = await world();
        const client = await w.window("a");
        const owner = (session: string) => ({kind: "session", session, title: session}) as const;
        // 块 early 有两行（最早 100、最晚 9000），块 mid 一行 5000：按最早的一行排，mid 在前；按最晚的一行排则 early 在前。
        (await w.owner("a")).tasks.provide(provider([
            row("e1", {startedAt: 100, owner: owner("early")}),
            row("e2", {startedAt: 9_000, owner: owner("early")}),
            row("m1", {startedAt: 5_000, owner: owner("mid")}),
        ]).value);
        const groups = (await rows(client)).groups as Extract<RowGroup, {kind: "session"}>[];
        expect(groups.map((group) => group.session)).toEqual(["mid", "early"]);
    });
});

describe("验收 8：三家提供方（t44 补）", () => {
    test("一家 rows() 抛错、一家交出不合格的行：别家的行照常更新、可停，坏的只少了它自己的行，诊断各记一条", async () => {
        const w = await world();
        const client = await w.window("a");
        const throwing = provider([row("t1")]);
        const invalid = provider([row("v-ok"), row("v-bad", {kind: "Bad"})]);
        const good = provider([row("g1")]);
        (await w.owner("throwing")).tasks.provide(throwing.value);
        (await w.owner("invalid")).tasks.provide(invalid.value);
        (await w.owner("good")).tasks.provide(good.value);
        expect(titles(await rows(client)).sort()).toEqual(["行 g1", "行 t1", "行 v-ok"]);
        throwing.state.throwOnRows = true;
        throwing.set([row("t2")]);
        good.set([row("g2")]);
        const payload = await rows(client);
        // 抛错那一家的行清空，不合格那一家只丢了不合格的一行，好的那一家照常更新。
        expect(titles(payload).sort()).toEqual(["行 g2", "行 v-ok"]);
        const goodKey = keys(payload).find((key) => key.endsWith(":g2"))!;
        expect(value(await client.stop({key: goodKey}))).toEqual({outcome: "accepted"});
        expect(good.state.stops.map((item) => item.row)).toEqual(["g2"]);
        expect(diagnostics(w, "tasks.provider-failed")).toHaveLength(1);
        expect(diagnostics(w, "tasks.provider-row-invalid")).toHaveLength(1);
    });
});
