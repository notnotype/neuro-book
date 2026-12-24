/** 窗口里的扮演状态（docs/specs/roleplay/trial.md 输出 2、7、14、15）：先后不齐的取回、翻更早的段、写进作品半成时的再确认。 */

import {describe, expect, test} from "bun:test";

import type {GameView, StageNode} from "../shared/contracts";
import type {Book, BookOutcome} from "./book";
import {createDesk} from "./desk";
import type {HarvestPlan} from "./draft";
import {createRoleplayStore} from "./store";
import type {RoleplayRemote} from "./store";

const node = (id: string): StageNode => ({id, parent: null, kind: "host", text: id, at: 0, partial: false, place: 1, siblings: 1, previous: null, next: null, picked: false, lore: [], thought: "", rolls: [], shown: null, simulated: false, check: null});
const view = (id: string, ids: readonly string[], earlier = 0): GameView => ({
    id, name: id, card: {id: "c", name: "灯塔", creator: "", tags: [], cover: false, entries: 0, openings: 1, excerpt: "", removed: 0, importedAt: 0},
    frontend: null, player: {name: "旅人", description: ""}, nodes: ids.map(node), earlier, head: ids.at(-1) ?? null, rounds: 0, branches: [], saves: [], picks: 0, picked: [],
    state: {scene: {time: {value: "", was: null}, place: {value: "", was: null}, mood: {value: "", was: null}}, cast: [], vars: [], secrets: [], status: "idle", code: "", canSettle: true, auto: true},
    lore: {chars: 0, limit: 10, rows: [], more: 0}, project: null, run: null, mode: "narrate", check: null, failure: null, model: {name: "m", problem: null}, rules: {off: [], aliases: [], custom: []}, packs: [], rulesets: [], ruleset: null, cache: {last: null, average: null, epoch: {id: 0, folded: 0, degraded: false}},
});
const ok = <T>(value: T) => ({ok: true as const, value});

function rig(methods: Record<string, (input: never) => Promise<unknown>>, book: Book | null = null) {
    const failures: string[] = [];
    let changed: (message: {game: string | null}) => void = () => undefined;
    const subscription = (onListen?: (listener: never) => void) => ({subscribe: async (_filter: unknown, listener: never) => {
        onListen?.(listener);
        return ok({release: () => undefined});
    }});
    const remote = {
        library: async () => ok({cards: [], games: []}),
        ...methods,
        events: {changed: subscription((listener) => (changed = listener)), streaming: subscription()},
    } as unknown as RoleplayRemote;
    const store = createRoleplayStore({remote, readFile: async () => ({ok: false, code: "aborted", detail: ""}), book, failed: (code) => failures.push(code), report: () => undefined, newId: () => "id"});
    return {store, failures, change: (game: string) => changed({game})};
}
/** 手动放行的回答。 */
function gate<T>() {
    let open: (value: T) => void = () => undefined;
    const promise = new Promise<T>((resolve) => (open = resolve));
    return {promise, open};
}
const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};

describe("取回来的局", () => {
    test("先换了局，前一局晚到的回答不盖掉现在这一局", async () => {
        const slow = gate<unknown>();
        const {store} = rig({game: async ({game}: {game: string}) => (game === "a" ? slow.promise : ok(view("b", ["b1"]))) as never});
        const first = store.openGame("a");
        await store.openGame("b");
        slow.open(ok(view("a", ["a1"])));
        await first;
        expect(store.game.value?.id).toBe("b");
        expect(store.page.value).toBe("stage");
    });

    test("翻出来的更早几段接在前面；换了走向就不再接", async () => {
        let current = view("a", ["n3", "n4"], 2);
        const {store, change} = rig({game: async ({before}: {before?: string}) => ok(before === undefined ? current : view("a", ["n1", "n2"], 0)) as never});
        await store.start(new AbortController().signal);
        await store.openGame("a");
        await store.showEarlier();
        expect(store.nodes.value.map((item) => item.id)).toEqual(["n1", "n2", "n3", "n4"]);
        expect(store.earlier.value).toBe(0);
        current = view("a", ["m1"], 0);
        change("a");
        await settle();
        expect(store.nodes.value.map((item) => item.id)).toEqual(["m1"]);
    });

    test("局被别的窗口删掉时回到卡架", async () => {
        let gone = false;
        const {store, change, failures} = rig({game: async () => (gone ? {ok: false, code: "not-found", detail: {what: "game"}} : ok(view("a", ["n1"]))) as never});
        await store.start(new AbortController().signal);
        await store.openGame("a");
        gone = true;
        change("a");
        await settle();
        expect(store.game.value).toBeNull();
        expect(store.page.value).toBe("shelf");
        expect(failures).toEqual([]);
    });
});

describe("发出一句话", () => {
    const deskOf = (store: ReturnType<typeof rig>["store"]) => createDesk(store, null, {showLore: () => undefined, openModels: () => undefined, showStage: () => undefined, copy: async () => true, notify: () => undefined, readPage: async () => null});

    test("成了才清空，没成原文还在并说明原因", async () => {
        let answer: unknown = {ok: false, code: "busy", detail: {}};
        const {store, failures} = rig({game: async () => ok(view("a", ["n1"])) as never, say: async () => answer as never});
        const desk = deskOf(store);
        await store.openGame("a");
        desk.compose.value = "我推门。";
        await desk.send();
        expect(desk.compose.value).toBe("我推门。");
        expect(failures).toEqual(["busy"]);
        answer = ok({});
        await desk.send();
        expect(desk.compose.value).toBe("");
    });

    test("每局各留没发出去的话", async () => {
        const {store} = rig({game: async ({game}: {game: string}) => ok(view(game, ["n1"])) as never});
        const desk = deskOf(store);
        await store.openGame("a");
        desk.compose.value = "甲";
        await store.openGame("b");
        expect(desk.compose.value).toBe("");
        await store.openGame("a");
        expect(desk.compose.value).toBe("甲");
    });
});

describe("收拢入书", () => {
    const plan: HarvestPlan = {chapter: {title: "一", text: "雨。"}, entries: [{id: 0, name: "灯塔", kind: "地点", text: "旧的", checked: true}]};

    test("章写成而设定没写成时留着弹窗，再确认只补设定，成了才清掉采摘", async () => {
        const seen: HarvestPlan[] = [];
        const outcomes: BookOutcome[] = [{chapter: {ok: true}, lore: {ok: false, code: "conflict"}}, {chapter: null, lore: {ok: true, code: ""}}];
        let cleared = 0;
        const {store} = rig({
            game: async () => ok(view("a", ["n1"])) as never,
            picks: async () => ok([{node: "n1", kind: "host", speaker: "灯塔", text: "雨。"}]) as never,
            clearPicks: async () => {
                cleared += 1;
                return ok({}) as never;
            },
        }, {project: "p", title: "书", write: async (wanted) => {
            seen.push(wanted);
            return outcomes.shift()!;
        }});
        await store.openGame("a");
        await store.openHarvest();
        await store.confirmHarvest(plan);
        expect(store.harvest.value).toMatchObject({chapterDone: true, loreDone: false, busy: false});
        expect(cleared).toBe(0);
        await store.confirmHarvest(plan);
        expect(seen[1]).toEqual({chapter: null, entries: plan.entries});
        expect(store.harvest.value).toBeNull();
        expect(cleared).toBe(1);
    });

    test("找设定时关掉弹窗，晚到的候选不出现", async () => {
        const slow = gate<unknown>();
        const {store} = rig({game: async () => ok(view("a", ["n1"])) as never, picks: async () => ok([]) as never, extract: async () => slow.promise as never});
        await store.openGame("a");
        await store.openHarvest();
        const asking = store.extract(["n1"]);
        store.closeHarvest();
        await store.openHarvest();
        slow.open(ok([{name: "灯塔", kind: "地点", text: "旧的"}]));
        await asking;
        expect(store.harvest.value?.candidates).toBeNull();
    });
});
