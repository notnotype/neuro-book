/** 卡片界面在窗口一侧（docs/specs/roleplay/trial.md 输出 40 到 42）：填进输入框的规矩，以及什么时候再问用户。 */

import {describe, expect, test} from "bun:test";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {nextTick} from "vue";

import type {CardAnswer} from "../shared/card-client";
import type {CardFrontendView, GameView} from "../shared/contracts";
import {createDesk} from "./desk";
import {CARD_FRONTEND, GAME} from "./lab/samples";
import {createRoleplayStore} from "./store";
import type {RoleplayRemote} from "./store";

/** 远程只有卡片用到的几个方法是活的：答什么由用例给，局停在给定的样子。 */
async function desk(frontend: Partial<CardFrontendView> = {}, page: string | null = "<p>案头</p>") {
    const calls: string[] = [];
    const changes: object[] = [];
    let answer: CardAnswer = {ok: true, value: null};
    let game: GameView = {...GAME, frontend: {...CARD_FRONTEND, ...frontend}};
    const quiet = {subscribe: async () => ({ok: true, value: {release: () => undefined}})};
    const remote = {
        game: async () => ({ok: true, value: game}),
        library: async () => ({ok: true, value: {cards: [], games: []}}),
        cardCall: async ({method}: {readonly method: string}) => {
            calls.push(method);
            return {ok: true, value: answer};
        },
        cardReport: async () => ({ok: true, value: {}}),
        setFrontend: async (change: object) => {
            changes.push(change);
            return {ok: true, value: {}};
        },
        events: {changed: quiet, streaming: quiet},
    } as unknown as RoleplayRemote;
    const store = createRoleplayStore({remote, readFile: async () => ({ok: false, code: "unavailable", detail: ""}), book: null, failed: () => undefined, report: () => undefined, newId: () => "id"});
    const ports = {showLore: () => undefined, openModels: () => undefined, showStage: () => undefined, copy: async () => true, notify: () => undefined, readPage: async () => page};
    const made = createDesk(store, null, ports);
    await store.openGame(GAME.id);
    await waitUntil("整页取完", () => made.card.phase.value !== "loading" || !game.frontend!.on);
    return {
        made, calls, changes,
        answers: (next: CardAnswer) => (answer = next),
        now: async (next: Partial<GameView>) => {
            game = {...game, ...next};
            await store.openGame(GAME.id);
            await nextTick();
        },
    };
}
const DENIED: CardAnswer = {ok: false, kind: "PermissionDenied", message: ""};

describe("卡片填输入框", () => {
    test("空着就填上，再填一句换掉上一句；玩家写过的字留着，接在后面；从不发出去", async () => {
        const {made, calls} = await desk();
        await made.card.call("fillDraft", {text: "我上塔。"}, false);
        await made.card.call("fillDraft", {text: "我等钟声。"}, false);
        expect(made.compose.value).toBe("我等钟声。");
        made.compose.value = "我等钟声。顺手关上门。";
        await made.card.call("fillDraft", {text: "我上塔。"}, false);
        expect(made.compose.value).toBe("我等钟声。顺手关上门。\n我上塔。");
        expect(calls).toEqual(["fillDraft", "fillDraft", "fillDraft"]);
    });

    test("服务端没答应就不填", async () => {
        const {made, answers} = await desk();
        answers(DENIED);
        await made.card.call("fillDraft", {text: "我上塔。"}, false);
        expect(made.compose.value).toBe("");
    });
});

describe("什么时候问", () => {
    test("首次开启问全部；决定以后，只有用户点出来的那一次再问，每项只再问一次", async () => {
        const first = await desk({grants: {}});
        expect(first.made.card.asking.value).toEqual(CARD_FRONTEND.wants);
        const {made, answers} = await desk();
        expect(made.card.asking.value).toEqual([]);
        answers(DENIED);
        await made.card.call("generateScoped", {slot: "omen"}, false);
        expect(made.card.asking.value).toEqual([]);
        await made.card.call("generateScoped", {slot: "omen"}, true);
        expect(made.card.asking.value).toEqual(["generate"]);
        made.card.dismiss();
        await made.card.call("generateScoped", {slot: "omen"}, true);
        expect(made.card.asking.value).toEqual([]);
    });

    test("都不允许：没决定过的记成不允许，已经允许的不动", async () => {
        const {made, changes} = await desk({grants: {dice: true}});
        made.card.dismiss();
        expect(changes).toEqual([{game: GAME.id, grants: {draft: false, dice: true, vars: false, submit: false, generate: false}}]);
    });
});

describe("告诉卡片变了", () => {
    test("状态变了才换记号；多了一条拦截记录不算，免得来回循环", async () => {
        const {made, now} = await desk();
        const before = made.card.revision.value;
        await now({frontend: {...CARD_FRONTEND, audit: {blocked: 3, rows: []}}});
        expect(made.card.view.value!.audit.blocked).toBe(3);
        expect(made.card.revision.value).toBe(before);
        await now({state: {...GAME.state, scene: {...GAME.state.scene, mood: {value: "静", was: null}}}});
        expect(made.card.revision.value).not.toBe(before);
    });

    test("取不到整页时说没取到；开了兼容才先要一份快照", async () => {
        const {made, calls} = await desk({compat: true}, null);
        expect(made.card.phase.value).toBe("failed");
        expect(calls).toEqual(["getSnapshot"]);
        expect((await desk()).calls).toEqual([]);
    });
});
