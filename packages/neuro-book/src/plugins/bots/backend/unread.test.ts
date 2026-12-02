/**
 * 未读在 bot 不可用时冻结（docs/specs/bots/main-conversation.md 输出 10 与未读）：放掉持有时已数完的计数与最后一句话留着，恢复后
 * 新一轮数完才换；补数在途时放掉的，之后的页不读、不写。补数要卡在两页之间，真实会话造不出这个时刻（一页 1,000 条），所以 `agentKey`
 * 用照门面合同写的替身：`session(id).subscribe()` 与 `session(id).log()` 的交回形状与真实门面相同（真实的未读与冻结由 `bots.test.ts`
 * 验收 7 测）；“看到”的记录用只在内存里的替身（真实存储的读写由 `bots.test.ts` 的未读一条测）。
 */

import {describe, expect, test} from "bun:test";

import type {LogEvent} from "@notnotype/nb-harness/kernel/contracts";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {AgentService} from "nbook/plugins/agent/shared/contracts";
import type {StorageService} from "nbook/shared/storage";

import {UnreadTracker} from "./unread";

type Page = {readonly events: readonly LogEvent[]; readonly head: number; readonly more: boolean; readonly through: number};

const message = (seq: number, text: string): LogEvent => ({seq, at: seq * 1000, type: "assistant", data: {content: [{kind: "text", text}]}}) as unknown as LogEvent;

/** 门面的替身：`log` 每次取 `pages` 里排着的下一页（可以是挂着的 Promise），`reads` 记下读了几页。 */
function agent(): {readonly service: AgentService; pages: Array<Page | Promise<Page>>; reads: number} {
    const state = {pages: [] as Array<Page | Promise<Page>>, reads: 0, service: null as unknown as AgentService};
    state.service = {
        session: () => ({
            subscribe: () => () => undefined,
            log: async () => {
                state.reads += 1;
                const next = state.pages.shift();
                if (next === undefined) throw new Error("没有排好的页");
                return next;
            },
        }),
    } as unknown as AgentService;
    return state;
}

/** “看到”的记录的替身：只在内存里，按存储的 `update` 合并。`gate` 给了时每次写入等它放行（造“写存储在途”）。 */
function memoryStorage(gate?: () => Promise<void>): StorageService {
    let value: unknown = null;
    const handle = {
        read: async () => ({status: "missing"}),
        update: async (merge: (current: unknown) => unknown) => {
            await gate?.();
            value = merge(value);
            return {ok: true, value};
        },
    };
    return {open: async () => ({ok: true, handle})} as unknown as StorageService;
}

describe("未读的冻结（main-conversation.md 输出 10）", () => {
    test("数完的那份在放掉持有时冻结，补数在途时放掉的那一轮之后的页不读、不改冻结的数；恢复后新一轮数完才换", async () => {
        const fake = agent();
        let changed = 0;
        const unread = new UnreadTracker({agent: fake.service, storage: null as unknown as StorageService, report: () => undefined, changed: () => {
            changed += 1;
        }});

        // 第一轮：一页里两条计数消息，数完后冻结。
        fake.pages.push({events: [message(1, "一"), message(2, "二")], head: 2, more: false, through: 2});
        unread.track("lyra");
        await waitUntil("第一轮数完", () => unread.item("lyra").unread === 2);
        unread.untrack("lyra", {freeze: true});
        const frozen = {unread: 2, latestSeq: 2, seenSeq: 0, last: {text: "二", at: 2000}};
        expect(unread.item("lyra")).toEqual(frozen);

        // 第二轮：第一页在途时又放掉（bot 又不可用了）。之后那一页不读，冻结的数不变，也不推变化。
        let answer!: (page: Page) => void;
        fake.pages.push(new Promise<Page>((resolve) => {
            answer = resolve;
        }));
        fake.pages.push({events: [message(1_500, "不该读到")], head: 1_500, more: false, through: 1_500});
        const readsBefore = fake.reads;
        unread.track("lyra");
        await waitUntil("第二轮开始读第一页", () => fake.reads === readsBefore + 1);
        unread.untrack("lyra", {freeze: true});
        const changedBefore = changed;
        answer({events: [message(3, "三")], head: 1_500, more: true, through: 1_000});
        // 等第一页交回后的那一步走完：下一页若要读，就在这之后立即发出。
        for (let round = 0; round < 10; round += 1) await new Promise((resolve) => setImmediate(resolve));
        expect(fake.reads).toBe(readsBefore + 1);
        expect(changed).toBe(changedBefore);
        expect(unread.item("lyra")).toEqual(frozen);

        // 第三轮：恢复后重新持有，数完换成新一轮的；之后不带 freeze 放掉，未读回到 null（冻结的那份在新一轮数完时已作废）。
        fake.pages.splice(0);
        fake.pages.push({events: [message(5, "五")], head: 5, more: false, through: 5});
        unread.track("lyra");
        await waitUntil("第三轮数完", () => unread.item("lyra").unread === 1);
        expect(unread.item("lyra")).toEqual({unread: 1, latestSeq: 5, seenSeq: 0, last: {text: "五", at: 5000}});
        unread.untrack("lyra");
        expect(unread.item("lyra")).toEqual({unread: null, latestSeq: 0, seenSeq: 0, last: null});
    });

    test("恢复持有后新一轮还没数完时照旧显示冻结的那份（这期间标记看到也截它），数完再换；补数失败时一直显示冻结的", async () => {
        const fake = agent();
        const reported: string[] = [];
        const unread = new UnreadTracker({agent: fake.service, storage: memoryStorage(), report: (code) => reported.push(code), changed: () => undefined});
        await unread.load();

        fake.pages.push({events: [message(1, "一"), message(2, "二")], head: 2, more: false, through: 2});
        unread.track("lyra");
        await waitUntil("第一轮数完", () => unread.item("lyra").unread === 2);
        unread.untrack("lyra", {freeze: true});
        const frozen = {unread: 2, latestSeq: 2, seenSeq: 0, last: {text: "二", at: 2000}};
        expect(unread.item("lyra")).toEqual(frozen);

        // 恢复持有：新一轮的第一页挂着，未读与最后一句不变成 null。
        let answer!: (page: Page) => void;
        fake.pages.push(new Promise<Page>((resolve) => {
            answer = resolve;
        }));
        const readsBefore = fake.reads;
        unread.track("lyra");
        await waitUntil("新一轮开始读", () => fake.reads === readsBefore + 1);
        expect(unread.item("lyra")).toEqual(frozen);
        // 这期间标记看到第一条：显示的那份跟着少一条。
        expect(await unread.markSeen("lyra", 1)).toEqual({ok: true, seenSeq: 1});
        expect(unread.item("lyra")).toEqual({unread: 1, latestSeq: 2, seenSeq: 1, last: {text: "二", at: 2000}});
        answer({events: [message(2, "二"), message(3, "三")], head: 3, more: false, through: 3});
        await waitUntil("新一轮数完", () => unread.item("lyra").latestSeq === 3);
        expect(unread.item("lyra")).toEqual({unread: 2, latestSeq: 3, seenSeq: 1, last: {text: "三", at: 3000}});

        // 再放掉、再恢复，这次补数失败（读日志出错）：写 unread-failed，一直显示冻结的那份。
        unread.untrack("lyra", {freeze: true});
        const refrozen = unread.item("lyra");
        unread.track("lyra");
        await waitUntil("补数失败", () => reported.includes("unread-failed"));
        expect(unread.item("lyra")).toEqual(refrozen);
    });
});

describe("删除之后的未读（bots.md 输出 23 第 5 步）", () => {
    test("forget 丢掉冻结的计数与“看到”；删除之前已接纳、还在写存储的 markSeen 写完后不再把它放回来", async () => {
        const fake = agent();
        let release!: () => void;
        let writing = false;
        const storage = memoryStorage(() => {
            writing = true;
            return new Promise<void>((resolve) => {
                release = resolve;
            });
        });
        const unread = new UnreadTracker({agent: fake.service, storage, report: () => undefined, changed: () => undefined});
        await unread.load();
        fake.pages.push({events: [message(1, "一"), message(2, "二")], head: 2, more: false, through: 2});
        unread.track("nova");
        await waitUntil("数完", () => unread.item("nova").unread === 2);
        const marking = unread.markSeen("nova", 2);
        await waitUntil("在写存储", () => writing);
        unread.untrack("nova", {freeze: true});
        unread.forget("nova");
        const gone = {unread: null, latestSeq: 0, seenSeq: 0, last: null};
        expect(unread.item("nova")).toEqual(gone);
        release();
        expect(await marking).toEqual({ok: true, seenSeq: 2});
        expect(unread.item("nova")).toEqual(gone);
    });
});
