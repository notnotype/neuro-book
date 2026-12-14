/**
 * 会话视图的取数时序（docs/specs/workbench/files-explorer.md 的“会话视图”）。来源是按产品合同写的内存实现：每个 `page` 请求挂着，
 * 由测试决定成败与回来的先后；时间用手动时钟。真实来源的分页范围与顺序在 agent 的测试里。
 */

import {describe, expect, it} from "bun:test";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {shallowRef} from "@vue/reactivity";

import type {ConversationPageInput, ConversationPageResult, ConversationSummary, ExplorerConversationSource} from "../../shared/contracts";
import {createSessionList, RETRY_DELAYS_MS, SEARCH_DEBOUNCE_MS, SESSION_BATCH} from "./session-list";
import type {SessionScope} from "./session-list";

const tick = async (): Promise<void> => {
    for (let round = 0; round < 8; round += 1) await Promise.resolve();
};

/** `count` 个会话，编号小的在前（最近）。 */
const sessions = (count: number): ConversationSummary[] => Array.from({length: count}, (_, index) => ({id: `s${String(index + 1)}`, title: `会话 ${String(index + 1)}`, updatedAt: 1_000_000 - index, hasTemps: false}));

function fakeSource(all: ConversationSummary[]) {
    const open = shallowRef<ReturnType<ExplorerConversationSource["open"]>>([]);
    const requests: {readonly input: ConversationPageInput; answer(ok?: boolean): Promise<void>}[] = [];
    const listeners = new Set<() => void>();
    const store = {all};
    const resolve = (input: ConversationPageInput): ConversationPageResult => {
        if (input.ids !== undefined) return {ok: true, items: store.all.filter((item) => input.ids!.includes(item.id)), nextCursor: null, total: input.ids.length};
        const matched = store.all.filter((item) => input.query === undefined || item.title!.includes(input.query));
        const from = input.cursor === undefined ? 0 : Number(input.cursor);
        const end = from + (input.limit ?? SESSION_BATCH);
        return {ok: true, items: matched.slice(from, end), nextCursor: end < matched.length ? String(end) : null, total: matched.length};
    };
    const source: ExplorerConversationSource = {
        open: () => open.value,
        page: (input) => new Promise((done) => {
            requests.push({input, answer: async (ok = true) => {
                done(ok ? resolve(input) : {ok: false, code: "storage-failed"});
                await tick();
            }});
        }),
        changed: (listener) => {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        focus: () => undefined,
        create: () => undefined,
    };
    return {source, open, requests, store, changed: () => {
        for (const listener of listeners) listener();
    }, listeners};
}

function setup(count: number, scope: SessionScope = "all") {
    const fake = fakeSource(sessions(count));
    const clock = new ManualClock();
    const current = shallowRef<SessionScope>(scope);
    const visible = shallowRef(true);
    const source = shallowRef<ExplorerConversationSource | null>(fake.source);
    const list = createSessionList({source: () => source.value, scope: () => current.value, visible: () => visible.value, clock});
    const ids = () => list.items.value.map((item) => item.id);
    /** 最后一个分页请求（不算按 id 取摘要的）。 */
    const last = () => fake.requests.filter((request) => request.input.ids === undefined).at(-1)!;
    const pages = () => fake.requests.filter((request) => request.input.ids === undefined).length;
    return {fake, clock, list, scope: current, visible, source, ids, last, pages};
}

describe("全部：分批", () => {
    it("首批取到后滚到底取下一批，在途时不重复发，到底之后不再发", async () => {
        const at = setup(45);
        expect(at.pages()).toBe(1);
        expect(at.list.status.value).toBe("loading");
        expect(at.list.context.value).toBe("initial");
        await at.last().answer();
        expect(at.ids()).toHaveLength(20);
        expect(at.list.total.value).toBe(45);
        at.list.reachEnd(200);
        expect(at.pages()).toBe(1);
        at.list.reachEnd(10);
        at.list.reachEnd(0);
        expect(at.pages()).toBe(2);
        expect(at.list.context.value).toBe("more");
        await at.last().answer();
        at.list.reachEnd(0);
        await at.last().answer();
        expect(at.ids()).toHaveLength(45);
        expect(at.list.hasMore.value).toBe(false);
        at.list.reachEnd(0);
        expect(at.pages()).toBe(3);
    });

    it("失败先隔一会儿自动重试两次，仍失败停在失败；已有的行不动；手动重试接着取", async () => {
        const at = setup(45);
        await at.last().answer();
        at.list.reachEnd(0);
        await at.last().answer(false);
        for (const delay of RETRY_DELAYS_MS) {
            expect(at.list.status.value).toBe("loading");
            const before = at.pages();
            at.clock.advance(delay - 1);
            expect(at.pages()).toBe(before);
            at.clock.advance(1);
            expect(at.pages()).toBe(before + 1);
            await at.last().answer(false);
        }
        expect(at.list.status.value).toBe("failed");
        expect(at.ids()).toHaveLength(20);
        at.clock.advance(60_000);
        expect(at.pages()).toBe(4);
        // 停着失败时，原地在底部不算再试；离开一段再滚回来才算。
        at.list.reachEnd(0);
        expect(at.pages()).toBe(4);
        at.list.reachEnd(100);
        at.list.reachEnd(10);
        expect(at.pages()).toBe(5);
        await at.last().answer(false);
        // 这一次同样有两次自动重试。
        at.clock.advance(RETRY_DELAYS_MS[0]!);
        await at.last().answer(false);
        at.clock.advance(RETRY_DELAYS_MS[1]!);
        await at.last().answer(false);
        expect(at.list.status.value).toBe("failed");
        at.list.retry();
        await at.last().answer();
        expect(at.list.status.value).toBe("ready");
        expect(at.ids()).toHaveLength(40);
    });

    it("搜索停下 250 毫秒才发；换词之后旧请求的结果与旧的重试作废；清掉搜索立刻回到全部", async () => {
        const at = setup(45);
        const first = at.last();
        at.list.setQuery("会话 4");
        at.clock.advance(SEARCH_DEBOUNCE_MS - 1);
        expect(at.pages()).toBe(1);
        at.list.setQuery("会话 3");
        at.clock.advance(SEARCH_DEBOUNCE_MS);
        expect(at.last().input.query).toBe("会话 3");
        expect(at.list.context.value).toBe("search");
        // 旧请求这时才回来：不算数。
        await first.answer();
        expect(at.ids()).toEqual([]);
        await at.last().answer(false);
        at.list.setQuery("");
        expect(at.last().input.query).toBeUndefined();
        const sent = at.pages();
        at.clock.advance(60_000);
        expect(at.pages()).toBe(sent);
        await at.last().answer();
        expect(at.ids()).toHaveLength(20);
    });

    it("来源说变了：按已加载的条数从头重取、整份换掉", async () => {
        const at = setup(45);
        await at.last().answer();
        at.list.reachEnd(0);
        await at.last().answer();
        expect(at.ids()).toHaveLength(40);
        // 追加之后树离底远了。
        at.list.reachEnd(500);
        // 一个没加载到的老会话有了新消息，跳到最前；另一个被归档没了。
        at.fake.store.all = [at.fake.store.all[44]!, ...at.fake.store.all.slice(0, 44).filter((item) => item.id !== "s2")];
        at.fake.changed();
        await at.last().answer();
        expect(at.ids().slice(0, 3)).toEqual(["s45", "s1", "s3"]);
        expect(at.ids()).toHaveLength(40);
        expect(at.ids()).not.toContain("s2");
        // 刷新失败时留着现有的，不报失败。
        at.fake.changed();
        await at.last().answer(false);
        expect(at.ids()).toHaveLength(40);
        expect(at.list.status.value).toBe("ready");
    });

    it("看不见时不订阅、不计时；重新看得见时补取一次", async () => {
        const at = setup(45);
        await at.last().answer();
        at.list.reachEnd(0);
        await at.last().answer(false);
        at.visible.value = false;
        await tick();
        expect(at.fake.listeners.size).toBe(0);
        const sent = at.pages();
        at.clock.advance(60_000);
        expect(at.pages()).toBe(sent);
        at.visible.value = true;
        await tick();
        expect(at.pages()).toBe(sent + 1);
        await at.last().answer();
        expect(at.ids()).toHaveLength(40);
    });

    it("没有来源时什么也没有；来源换了从头来", async () => {
        const at = setup(5);
        await at.last().answer();
        expect(at.ids()).toHaveLength(5);
        at.source.value = null;
        await tick();
        expect(at.list.available.value).toBe(false);
        expect(at.ids()).toEqual([]);
        const other = fakeSource(sessions(3));
        at.source.value = other.source;
        await tick();
        await other.requests.at(-1)!.answer();
        expect(at.ids()).toEqual(["s1", "s2", "s3"]);
    });
});

describe("全部：刷新与取批交错", () => {
    it("到底之后刷新又露出下一批（行数没变）：停在底部时接着取", async () => {
        const at = setup(20);
        await at.last().answer();
        at.list.reachEnd(0);
        expect(at.list.hasMore.value).toBe(false);
        // 来了一个新会话：按原条数重取，最旧的一个掉到下一批。
        at.fake.store.all = [{id: "new", title: "新", updatedAt: 2_000_000, hasTemps: false}, ...at.fake.store.all];
        at.fake.changed();
        await at.last().answer();
        await at.last().answer();
        expect(at.ids()).toHaveLength(21);
        expect(at.list.hasMore.value).toBe(false);
    });

    it("刷新在途时滚到底：刷新回来后取下一批", async () => {
        const at = setup(45);
        await at.last().answer();
        at.fake.changed();
        const refreshing = at.last();
        at.list.reachEnd(0);
        await refreshing.answer();
        await at.last().answer();
        expect(at.ids()).toHaveLength(40);
    });

    it("等着自动重试时来了变化：不打断重试，取成后再刷新；列表不会停在加载中", async () => {
        const at = setup(45);
        await at.last().answer();
        at.list.reachEnd(0);
        await at.last().answer(false);
        at.list.reachEnd(200);
        const before = at.pages();
        at.fake.changed();
        expect(at.pages()).toBe(before);
        at.clock.advance(RETRY_DELAYS_MS[0]!);
        await at.last().answer();
        // 取成之后补上刚才那次刷新。
        await at.last().answer();
        expect(at.list.status.value).toBe("ready");
        expect(at.ids()).toHaveLength(40);
    });

    it("首批在途时的变化在取到后补刷新", async () => {
        const at = setup(5);
        const first = at.last();
        at.fake.changed();
        expect(at.pages()).toBe(1);
        await first.answer();
        // 首批的结果可能是变化之前的：再取一次。
        expect(at.pages()).toBe(2);
        at.fake.store.all = sessions(6);
        await at.last().answer();
        expect(at.ids()).toHaveLength(6);
    });
});

describe("开着的", () => {
    it("按来源给的先后列，当前的带标记；标题与时间按 id 另取，取到之前行照样在", async () => {
        const at = setup(10, "open");
        expect(at.ids()).toEqual([]);
        at.fake.open.value = [{sessionId: "s7", current: true}, {sessionId: "s2", current: false}];
        await tick();
        expect(at.list.items.value).toMatchObject([{id: "s7", title: null, current: true, open: true}, {id: "s2", current: false}]);
        await at.fake.requests.at(-1)!.answer();
        expect(at.list.items.value.map((item) => item.title)).toEqual(["会话 7", "会话 2"]);
        expect(at.pages()).toBe(0);
        // “全部”里开着的照样标得出来。
        at.scope.value = "all";
        await tick();
        await at.last().answer();
        expect(at.list.items.value.filter((item) => item.open).map((item) => [item.id, item.current])).toEqual([["s2", false], ["s7", true]]);
    });

    // agent/conversation.md 输出 72：来源说归属还没判出来的会话（`pending`）先不列、也不去取它的摘要，判完才出现；`pending(id)` 供跟随等它。
    it("来源标了 pending 的会话先不列，也不按 id 取摘要；判完不再带 pending 时列出来", async () => {
        const at = setup(10, "open");
        at.fake.open.value = [{sessionId: "s7", current: true}, {sessionId: "s2", current: false, pending: true}];
        await tick();
        expect(at.ids()).toEqual(["s7"]);
        expect(at.list.pending("s2")).toBe(true);
        expect(at.list.pending("s7")).toBe(false);
        expect(at.fake.requests.at(-1)!.input.ids).toEqual(["s7"]);
        at.fake.open.value = [{sessionId: "s7", current: true}, {sessionId: "s2", current: false}];
        await tick();
        expect(at.ids()).toEqual(["s7", "s2"]);
        expect(at.list.pending("s2")).toBe(false);
    });
});
