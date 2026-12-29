/**
 * 消息视图的状态（docs/specs/agent/conversation.md 输出 1–3、53，docs/specs/bots/view.md）。宿主与归属插件是只实现消息视图用到的那几样的
 * 响应式替身：真实宿主的档位与打开在 session-host.test.ts，真实的 bots 提供者在 bots.test.ts 与 e2e bots-chat。提供者同插件里那样经
 * `gatedProvider` 交给模型（句柄是一直发布着的替身）。
 */

import {describe, expect, it} from "bun:test";
import {nextTick, ref, shallowRef} from "vue";

import type {SessionOwner} from "@notnotype/nb-harness/kernel/contracts";

import type {OwnerContact, OwnerContactsState, SessionOwnerProvider} from "../shared/contracts";
import type {ActivityItem} from "../shared/remote";
import {createContactOpener} from "./contact-opener";
import {createMessagesModel} from "./messages-model";
import {gatedProvider} from "./owner-providers";

function deferred<T>(): {readonly promise: Promise<T>; resolve(value: T): void} {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((settle) => {
        resolve = settle;
    });
    return {promise, resolve};
}

type OpenResult = {readonly ok: true; readonly sessionId: string} | {readonly ok: false; readonly code: string; readonly unavailable?: string};

type PinAnswer = {readonly ok: true} | {readonly ok: false; readonly code: string};

function provider(initial: OwnerContact[] = [{id: "lyra", name: "星璃", unread: 2, seenSeq: 0, last: {text: "好了", at: 1}, sessionId: "bot-lyra", unavailable: null}, {id: "vega", name: "织女", unread: 0, seenSeq: 0, last: null, sessionId: "bot-vega", unavailable: null}]) {
    const opens: string[] = [];
    const seen: [string, number][] = [];
    let reloads = 0;
    let next: () => Promise<OpenResult> = async () => ({ok: true, sessionId: "bot-lyra"});
    const state = shallowRef<OwnerContactsState>({kind: "ready"});
    const contacts = shallowRef<readonly OwnerContact[]>(initial);
    const pins: [string, boolean][] = [];
    let pinAnswer: PinAnswer = {ok: true};
    const value: SessionOwnerProvider = {
        contacts,
        state,
        reload: () => {
            reloads += 1;
        },
        // 带会话 id 取的是那一场别的聊天，记那一场的会话 id。
        open: (id, sessionId) => {
            opens.push(sessionId ?? id);
            return next();
        },
        seen: ({sessionId}, seq) => void seen.push([sessionId, seq]),
        setPinned: async (id, pinned) => {
            pins.push([id, pinned]);
            return pinAnswer;
        },
    };
    return {value, opens, seen, pins, state, reloads: () => reloads, answer: (fn: typeof next) => {
        next = fn;
    }, pinAnswer: (answer: PinAnswer) => {
        pinAnswer = answer;
    }, /** 同真提供者随 `botsChanged` 换一份新列表：改 `id` 那一项。 */ change: (id: string, patch: Partial<OwnerContact>) => {
        contacts.value = contacts.value.map((contact) => (contact.id === id ? {...contact, ...patch} : contact));
    }, /** 同真提供者删掉一个 bot 后推来的新列表：没有 `id` 那一项。 */ remove: (id: string) => {
        contacts.value = contacts.value.filter((contact) => contact.id !== id);
    }};
}

/** 一直发布着的贡献句柄。 */
const published = (provider: SessionOwnerProvider) => gatedProvider({published: true, implementation: () => provider});

/** 会话头里的归属：`bot-lyra` 与 `bot-lyra.c1` 都是星璃的，别的会话没有归属。 */
const ownerOfId = (id: string): SessionOwner | null => (id.startsWith("bot-") ? {plugin: "nbook.bots", id: id.slice(4).split(".")[0]!} : null);

function setup(options: {hasModel?: boolean | null; contacts?: OwnerContact[]; externalUnread?: (sessionId: string) => boolean} = {}) {
    const bots = provider(options.contacts);
    const providers = shallowRef([{plugin: "nbook.bots", provider: published(bots.value)}]);
    const notices: string[] = [];
    const activity = shallowRef<readonly ActivityItem[]>([]);
    const hasModel = ref<boolean | null>(options.hasModel === undefined ? true : options.hasModel);
    const sessionId = ref<string | null>(null);
    const owner = ref<SessionOwner | null | undefined>(null);
    const shownSeq = ref(0);
    const openCount = ref(0);
    const opened: string[] = [];
    const selectedSessions: string[] = [];
    let detaches = 0;
    /** 给了就让下一次 `open` 停在订阅与读快照那一段，直到它 resolve（真宿主的 `open` 在那里 await）。 */
    let hold: Promise<void> | null = null;
    const host = {
        sessionId, owner, shownSeq, opened: openCount,
        open: async (id: string) => {
            opened.push(id);
            openCount.value += 1;
            sessionId.value = id;
            // 同真宿主：换了会话，已应用的 seq 从 0 起。
            shownSeq.value = 0;
            owner.value = ownerOfId(id);
            const waiting = hold;
            hold = null;
            if (waiting !== null) await waiting;
        },
        // 同真宿主：退订、不再显示，不算一次打开。
        detach: () => {
            detaches += 1;
            sessionId.value = null;
            owner.value = null;
            shownSeq.value = 0;
        },
    };
    const opener = createContactOpener({
        host,
        providers: () => providers.value,
        activity: () => activity.value,
        hasModel: () => hasModel.value,
        ownerOf: async (id) => ownerOfId(id),
    });
    const model = createMessagesModel({
        host,
        opener,
        ...(options.externalUnread === undefined ? {} : {externalUnread: options.externalUnread}),
        providers: () => providers.value,
        selectSession: (id) => {
            selectedSessions.push(id);
            void host.open(id);
        },
        statusOf: (sessionId) => (sessionId === "bot-lyra" && activity.value.some((item) => item.root === sessionId && item.state === "waiting") ? {kind: "waiting", text: "等你点头"} : null),
        texts: {contactsFailed: (code) => `读不到联系人（${code}）`, pinFailed: (pinned, code) => `${pinned ? "置顶" : "取消置顶"}失败：${code}`},
        notify: (message) => void notices.push(message),
    });
    return {model, opener, bots, providers, notices, activity, hasModel, host, opened, selectedSessions, detaches: () => detaches, holdOpen: (until: Promise<void>) => {
        hold = until;
    }};
}

describe("消息视图的状态", () => {
    it("联系人按归属插件分段，跟着提供者的发布与撤回变；头像的状态按会话树的根：子代理在等也算这个 bot 在等；第二行的状态由 statusOf 给；读不到写原因", async () => {
        const {model, providers, activity, bots} = setup();
        expect(model.sections.value[0]!.contacts[0]).toMatchObject({key: "nbook.bots/lyra", name: "星璃", unread: 2, activity: "idle", status: null});
        activity.value = [{id: "child-1", state: "waiting", root: "bot-lyra"}, {id: "bot-lyra", state: "running", root: "bot-lyra"}];
        expect(model.sections.value[0]!.contacts[0]!.activity).toBe("waiting");
        expect(model.sections.value[0]!.contacts[0]!.status).toEqual({kind: "waiting", text: "等你点头"});
        bots.state.value = {kind: "failed", code: "disconnected"};
        expect(model.sections.value[0]!.state).toEqual({kind: "failed", message: "读不到联系人（disconnected）"});
        providers.value = [];
        expect(model.sections.value).toEqual([]);
    });

    it("主对话换到外部模型后没看过的回复算进这个联系人的未读，看过就退回自己的数", () => {
        const outside = ref<readonly string[]>(["bot-vega"]);
        const {model} = setup({externalUnread: (id) => outside.value.includes(id)});
        const unread = () => model.sections.value[0]!.contacts.map((contact) => [contact.name, contact.unread]);
        expect(unread()).toEqual([["星璃", 2], ["织女", 1]]);
        outside.value = [];
        expect(unread()).toEqual([["星璃", 2], ["织女", 0]]);
    });

    it("点联系人：取到主对话后在聊天区打开、选中这个联系人；取不到写原因，重试再取", async () => {
        const {model, bots, opened} = setup();
        bots.answer(async () => ({ok: false, code: "session-busy"}));
        await model.openContact("nbook.bots/lyra");
        expect(model.pending.value).toMatchObject({step: "failed", code: "session-busy", name: "星璃"});
        expect(opened).toEqual([]);
        bots.answer(async () => ({ok: true, sessionId: "bot-lyra"}));
        await model.openContact("nbook.bots/lyra");
        await nextTick();
        expect(opened).toEqual(["bot-lyra"]);
        expect(model.pending.value).toBeNull();
        expect(model.selected.value).toEqual({kind: "contact", key: "nbook.bots/lyra"});
    });

    it("没有模型不取主对话、盖“没有模型”；配好了接着打开；还没读到时先等", async () => {
        const {model, bots, hasModel, opened} = setup({hasModel: false});
        await model.openContact("nbook.bots/lyra");
        expect(model.pending.value).toMatchObject({step: "no-model"});
        expect(bots.opens).toEqual([]);
        hasModel.value = true;
        await nextTick();
        await new Promise((resolve) => setImmediate(resolve));
        expect(bots.opens).toEqual(["lyra"]);
        expect(opened).toEqual(["bot-lyra"]);

        const waiting = setup({hasModel: null});
        await waiting.model.openContact("nbook.bots/lyra");
        expect(waiting.model.pending.value).toMatchObject({step: "opening"});
        expect(waiting.bots.opens).toEqual([]);
        waiting.hasModel.value = false;
        await nextTick();
        expect(waiting.model.pending.value).toMatchObject({step: "no-model"});
    });

    it("取主对话期间在“会话”视图里点了会话：较早的结果不再打开，选中跟着会话", async () => {
        const {model, bots, opened, selectedSessions} = setup();
        const slow = deferred<{readonly ok: true; readonly sessionId: string}>();
        bots.answer(() => slow.promise);
        const opening = model.openContact("nbook.bots/lyra");
        model.openSession("s1");
        slow.resolve({ok: true, sessionId: "bot-lyra"});
        await opening;
        await nextTick();
        expect(selectedSessions).toEqual(["s1"]);
        expect(opened).toEqual(["s1"]);
        expect(model.pending.value).toBeNull();
        expect(model.selected.value).toEqual({kind: "session", id: "s1"});
    });

    it("一进来没有会话时不写“选一个 bot”（聊天区能直接写）；开着会话时不写", async () => {
        const {model, host} = setup();
        expect(model.pickBot.value).toBe(false);
        await host.open("s1");
        expect(model.pickBot.value).toBe(false);
    });

    it("看到：有归属的会话开着、视图可见且窗口有焦点、没有盖层时才交；三样各自不满足时都不交", async () => {
        const {model, bots, host} = setup();
        const active = ref(false);
        const stop = model.watchSeen(() => active.value);
        await host.open("bot-lyra");
        host.shownSeq.value = 7;
        await nextTick();
        expect(bots.seen).toEqual([]);
        active.value = true;
        await nextTick();
        expect(bots.seen).toEqual([["bot-lyra", 7]]);
        await host.open("s1");
        host.shownSeq.value = 9;
        await nextTick();
        expect(bots.seen).toEqual([["bot-lyra", 7]]);
        await host.open("bot-lyra");
        bots.answer(() => new Promise(() => undefined));
        void model.openContact("nbook.bots/vega");
        host.shownSeq.value = 11;
        await nextTick();
        expect(bots.seen).toEqual([["bot-lyra", 7]]);
        stop();
    });

    it("盖层跟着宿主：别处打开了会话（命令、新建、状态栏）就撤掉、较早的结果作废；归属插件停了也撤；点已经开着的联系人什么都不做", async () => {
        const {model, bots, host, opened, providers} = setup();
        bots.answer(async () => ({ok: false, code: "session-busy"}));
        await model.openContact("nbook.bots/lyra");
        expect(model.pending.value).toMatchObject({step: "failed"});
        await host.open("s9");
        expect(model.pending.value).toBeNull();
        expect(model.selected.value).toEqual({kind: "session", id: "s9"});

        const slow = deferred<{readonly ok: true; readonly sessionId: string}>();
        bots.answer(() => slow.promise);
        const opening = model.openContact("nbook.bots/lyra");
        await host.open("s8");
        slow.resolve({ok: true, sessionId: "bot-lyra"});
        await opening;
        expect(opened.at(-1)).toBe("s8");

        bots.answer(() => new Promise(() => undefined));
        void model.openContact("nbook.bots/lyra");
        expect(model.pending.value).toMatchObject({step: "opening"});
        providers.value = [];
        await nextTick();
        expect(model.pending.value).toBeNull();

        const again = setup();
        await again.model.openContact("nbook.bots/lyra");
        await again.model.openContact("nbook.bots/lyra");
        expect(again.bots.opens).toEqual(["lyra"]);
        expect(again.opened).toEqual(["bot-lyra"]);
    });

    it("读不到联系人时重试：调那个归属插件的 reload", () => {
        const {model, bots} = setup();
        model.retryContacts("nbook.bots");
        expect(bots.reloads()).toBe(1);
    });
});

/** 让已经 resolve 的 `open` 与随后的 `host.open` 走完（替身都是马上完成的 Promise）。 */
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("联系人不能用（conversation.md 输出 53，bots/view.md 输出 3、7、验收 6）", () => {
    const REASON = "找不到岗位 Profile user.writer";

    it("点带 unavailable 的联系人：盖原因、不取主对话；变回 null 时自己取一次并打开，盖层撤掉", async () => {
        const {model, bots, opened} = setup();
        bots.change("lyra", {unavailable: REASON});
        await model.openContact("nbook.bots/lyra");
        expect(model.pending.value).toEqual({key: "nbook.bots/lyra", name: "星璃", step: "unavailable", reason: REASON});
        expect(bots.opens).toEqual([]);
        // 换了原因：盖层跟着换字，仍不取。
        bots.change("lyra", {unavailable: "岗位 Profile user.writer 装不起来"});
        expect(model.pending.value).toMatchObject({step: "unavailable", reason: "岗位 Profile user.writer 装不起来"});
        expect(bots.opens).toEqual([]);
        bots.change("lyra", {unavailable: null});
        await settle();
        expect(bots.opens).toEqual(["lyra"]);
        expect(opened).toEqual(["bot-lyra"]);
        expect(model.pending.value).toBeNull();
    });

    it("聊天区正开着主对话时联系人变不能用：宿主退订、不画它的会话，盖原因；变回能用自己回到主对话", async () => {
        const {model, bots, host, opened, detaches} = setup();
        await model.openContact("nbook.bots/lyra");
        expect(host.sessionId.value).toBe("bot-lyra");
        bots.change("lyra", {unavailable: REASON});
        expect(detaches()).toBe(1);
        expect(host.sessionId.value).toBeNull();
        expect(model.pending.value).toMatchObject({key: "nbook.bots/lyra", step: "unavailable", reason: REASON});
        expect(model.selected.value).toEqual({kind: "contact", key: "nbook.bots/lyra"});
        bots.change("lyra", {unavailable: null});
        await settle();
        expect(opened).toEqual(["bot-lyra", "bot-lyra"]);
        expect(model.pending.value).toBeNull();
    });

    it("open 的不能用失败：同一个盖层，不是普通失败；联系人随后带上原因、又变回能用时自己打开", async () => {
        const {model, bots, opened} = setup();
        bots.answer(async () => ({ok: false, code: "bot-unavailable", unavailable: REASON}));
        await model.openContact("nbook.bots/lyra");
        expect(model.pending.value).toEqual({key: "nbook.bots/lyra", name: "星璃", step: "unavailable", reason: REASON});
        bots.change("lyra", {unavailable: REASON});
        bots.answer(async () => ({ok: true, sessionId: "bot-lyra"}));
        bots.change("lyra", {unavailable: null});
        await settle();
        expect(bots.opens).toEqual(["lyra", "lyra"]);
        expect(opened).toEqual(["bot-lyra"]);
        expect(model.pending.value).toBeNull();
    });

    it("验收 6：在盖层上点“重试”照常取（得到同样的原因）；之后变回能用仍自己回到主对话", async () => {
        const {model, bots, opened} = setup();
        bots.change("lyra", {unavailable: REASON});
        await model.openContact("nbook.bots/lyra");
        bots.answer(async () => ({ok: false, code: "bot-unavailable", unavailable: REASON}));
        await model.retry("nbook.bots/lyra");
        expect(bots.opens).toEqual(["lyra"]);
        expect(model.pending.value).toMatchObject({step: "unavailable", reason: REASON});
        bots.answer(async () => ({ok: true, sessionId: "bot-lyra"}));
        bots.change("lyra", {unavailable: null});
        await settle();
        expect(bots.opens).toEqual(["lyra", "lyra"]);
        expect(opened).toEqual(["bot-lyra"]);
        expect(model.pending.value).toBeNull();
    });

    it("验收 6 的对照：普通的打开失败不自己重试，联系人怎么变都不再取", async () => {
        const {model, bots, opened} = setup();
        bots.answer(async () => ({ok: false, code: "session-busy"}));
        await model.openContact("nbook.bots/lyra");
        expect(model.pending.value).toMatchObject({step: "failed", code: "session-busy"});
        bots.change("lyra", {unread: 3, last: {text: "又一句", at: 2}});
        bots.change("lyra", {unavailable: REASON});
        bots.change("lyra", {unavailable: null});
        await settle();
        expect(bots.opens).toEqual(["lyra"]);
        expect(opened).toEqual([]);
        expect(model.pending.value).toMatchObject({step: "failed", code: "session-busy"});
    });

    it("另一场聊天：主对话不能用时照样经提供者的 open 打开；开着时联系人变不能用、变回来都不动它；看到只记这一场", async () => {
        const {opener, bots, opened, host, detaches} = setup();
        const stop = opener.watchSeen(() => true);
        bots.change("lyra", {unavailable: REASON});
        bots.answer(async () => ({ok: true, sessionId: "bot-lyra.c1"}));
        await opener.openSession("bot-lyra.c1");
        expect(bots.opens).toEqual(["bot-lyra.c1"]);
        expect(opened).toEqual(["bot-lyra.c1"]);
        host.shownSeq.value = 4;
        bots.change("lyra", {unavailable: null});
        bots.change("lyra", {unavailable: REASON});
        await settle();
        expect(detaches()).toBe(0);
        expect(host.sessionId.value).toBe("bot-lyra.c1");
        expect(opener.pending.value).toBeNull();
        expect(bots.seen).toEqual([["bot-lyra.c1", 4]]);
        // 已经开着，再按会话 id 进不重取。
        await opener.openSession("bot-lyra.c1");
        expect(opened).toEqual(["bot-lyra.c1"]);
        stop();
    });

    it("另一场聊天打不开只盖这一场：联系人的原因不换掉它的字，重试与变回能用取的都是这一场；点联系人照常进主对话", async () => {
        const {opener, bots, opened} = setup();
        bots.answer(async () => ({ok: false, code: "unknown-chat"}));
        await opener.openSession("bot-lyra.c1");
        expect(opener.pending.value).toEqual({key: "nbook.bots/lyra", name: "星璃", sessionId: "bot-lyra.c1", step: "failed", code: "unknown-chat"});
        bots.answer(async () => ({ok: false, code: "bot-unavailable", unavailable: "这一场的原因"}));
        await opener.retry("nbook.bots/lyra");
        bots.change("lyra", {unavailable: REASON});
        expect(opener.pending.value).toMatchObject({sessionId: "bot-lyra.c1", step: "unavailable", reason: "这一场的原因"});
        bots.answer(async () => ({ok: true, sessionId: "bot-lyra.c1"}));
        bots.change("lyra", {unavailable: null});
        await settle();
        expect(bots.opens).toEqual(["bot-lyra.c1", "bot-lyra.c1", "bot-lyra.c1"]);
        expect(opened).toEqual(["bot-lyra.c1"]);
        expect(opener.pending.value).toBeNull();
        bots.answer(async () => ({ok: true, sessionId: "bot-lyra"}));
        await opener.openContact("nbook.bots/lyra");
        expect(opened).toEqual(["bot-lyra.c1", "bot-lyra"]);
    });

    it("另一场聊天等模型：没有模型先盖着，配好了打开的是这一场；途中点了别的联系人就作废", async () => {
        const {opener, bots, opened, hasModel} = setup({hasModel: false});
        await opener.openSession("bot-lyra.c1");
        expect(opener.pending.value).toMatchObject({sessionId: "bot-lyra.c1", step: "no-model"});
        expect(bots.opens).toEqual([]);
        const slow = deferred<OpenResult>();
        bots.answer(() => slow.promise);
        hasModel.value = true;
        await settle();
        expect(bots.opens).toEqual(["bot-lyra.c1"]);
        bots.answer(async () => ({ok: true, sessionId: "bot-vega"}));
        await opener.openContact("nbook.bots/vega");
        slow.resolve({ok: true, sessionId: "bot-lyra.c1"});
        await settle();
        expect(opened).toEqual(["bot-vega"]);
    });

    it("首次点联系人只附着一次：取的途中联系人推成有主对话、未读与名字变了，这次取的结果照样打开", async () => {
        const {model, bots, opened} = setup();
        bots.change("lyra", {sessionId: null});
        const slow = deferred<OpenResult>();
        bots.answer(() => slow.promise);
        const opening = model.openContact("nbook.bots/lyra");
        // 这次 `ensureMain` 把持有状态推成 opening、held，给出 sessionId；途中又来了一句。
        bots.change("lyra", {sessionId: "bot-lyra"});
        bots.change("lyra", {unread: 3, name: "小璃"});
        slow.resolve({ok: true, sessionId: "bot-lyra"});
        await opening;
        expect(bots.opens).toEqual(["lyra"]);
        expect(opened).toEqual(["bot-lyra"]);
        expect(model.pending.value).toBeNull();
    });

    it("较早发出的 open 结果不盖过更新后的状态：取的途中变不能用，回执是取到也不附着；取的途中变回能用，回执是不能用就再取一次", async () => {
        const {model, bots, opened} = setup();
        const first = deferred<OpenResult>();
        bots.answer(() => first.promise);
        const opening = model.openContact("nbook.bots/lyra");
        bots.change("lyra", {unavailable: REASON});
        first.resolve({ok: true, sessionId: "bot-lyra"});
        await opening;
        expect(opened).toEqual([]);
        expect(model.pending.value).toMatchObject({step: "unavailable", reason: REASON});

        const second = deferred<OpenResult>();
        bots.answer(() => second.promise);
        const retrying = model.retry("nbook.bots/lyra");
        bots.change("lyra", {unavailable: null});
        bots.answer(async () => ({ok: true, sessionId: "bot-lyra"}));
        second.resolve({ok: false, code: "bot-unavailable", unavailable: REASON});
        await retrying;
        await settle();
        expect(bots.opens).toEqual(["lyra", "lyra", "lyra"]);
        expect(opened).toEqual(["bot-lyra"]);
        expect(model.pending.value).toBeNull();
    });

    it("宿主打开（订阅、读快照）的途中联系人变不能用：打开完不留着这个会话，退订并盖原因", async () => {
        const {model, bots, host, opened, detaches, holdOpen} = setup();
        const subscribing = deferred<void>();
        holdOpen(subscribing.promise);
        const opening = model.openContact("nbook.bots/lyra");
        await settle();
        expect(opened).toEqual(["bot-lyra"]);
        bots.change("lyra", {unavailable: REASON});
        subscribing.resolve();
        await opening;
        expect(detaches()).toBe(1);
        expect(host.sessionId.value).toBeNull();
        expect(model.pending.value).toEqual({key: "nbook.bots/lyra", name: "星璃", step: "unavailable", reason: REASON});
    });

    it("盖层在“正在打开”时联系人换了原因：回执带的旧原因不盖过联系人此刻的", async () => {
        const {model, bots} = setup();
        bots.change("lyra", {unavailable: "A"});
        await model.openContact("nbook.bots/lyra");
        const answer = deferred<OpenResult>();
        bots.answer(() => answer.promise);
        const retrying = model.retry("nbook.bots/lyra");
        bots.change("lyra", {unavailable: "B"});
        answer.resolve({ok: false, code: "bot-unavailable", unavailable: "A"});
        await retrying;
        expect(model.pending.value).toMatchObject({step: "unavailable", reason: "B"});
    });
});

describe("显示次序与置顶（conversation.md 输出 53，bots/view.md 输出 8）", () => {
    const contact = (id: string, patch: Partial<OwnerContact> = {}): OwnerContact => ({id, name: id, unread: 0, seenSeq: 0, last: null, sessionId: `bot-${id}`, unavailable: null, pinnedAt: null, ...patch});
    const keys = (model: ReturnType<typeof setup>["model"]) => model.sections.value[0]!.contacts.map((item) => item.key.slice("nbook.bots/".length));

    it("段内按显示次序交给组件：置顶的在前、后置顶的在上，其余按最后一条消息从新到旧，没有消息的新建的在前；置顶值与最后一条消息变了跟着重排", () => {
        const {model, bots} = setup({contacts: [contact("lyra", {last: {text: "早", at: 10}}), contact("nova"), contact("vega"), contact("altair", {last: {text: "晚", at: 20}})]});
        expect(keys(model)).toEqual(["altair", "lyra", "vega", "nova"]);
        bots.change("vega", {pinnedAt: 5});
        expect(keys(model)).toEqual(["vega", "altair", "lyra", "nova"]);
        expect(model.sections.value[0]!.contacts[0]).toMatchObject({key: "nbook.bots/vega", pinnedAt: 5});
        bots.change("nova", {pinnedAt: 6});
        expect(keys(model)).toEqual(["nova", "vega", "altair", "lyra"]);
        bots.change("lyra", {last: {text: "又说了", at: 30}});
        expect(keys(model)).toEqual(["nova", "vega", "lyra", "altair"]);
    });

    it("pinContact：调提供者的 setPinned（联系人 id 与目标值），不先改本地次序；失败发警告通知写原因；找不到联系人不调", async () => {
        const {model, bots, notices} = setup({contacts: [contact("lyra", {last: {text: "早", at: 10}}), contact("vega")]});
        await model.pinContact("nbook.bots/vega", true);
        expect(bots.pins).toEqual([["vega", true]]);
        expect(keys(model)).toEqual(["lyra", "vega"]);
        expect(notices).toEqual([]);

        bots.pinAnswer({ok: false, code: "storage-failed"});
        await model.pinContact("nbook.bots/lyra", false);
        expect(notices).toEqual(["取消置顶失败：storage-failed"]);
        await model.pinContact("nbook.bots/vega", true);
        expect(notices).toEqual(["取消置顶失败：storage-failed", "置顶失败：storage-failed"]);

        await model.pinContact("nbook.bots/nope", true);
        expect(bots.pins).toEqual([["vega", true], ["lyra", false], ["vega", true]]);
    });

    it("提供者不能置顶（没有 setPinned、联系人不带 pinnedAt）：联系人带 pinnable false、pinnedAt 为 null，pinContact 不做也不通知", async () => {
        const {model, providers, notices} = setup();
        const plain: SessionOwnerProvider = {
            contacts: shallowRef([{id: "lyra", name: "星璃", unread: 0, seenSeq: 0, last: null, sessionId: "bot-lyra", unavailable: null}]),
            state: shallowRef({kind: "ready" as const}),
            reload: () => undefined,
            open: async () => ({ok: true, sessionId: "bot-lyra"}),
            seen: () => undefined,
        };
        providers.value = [{plugin: "test.plain", provider: published(plain)}];
        expect(model.sections.value[0]!.contacts[0]).toMatchObject({key: "test.plain/lyra", pinnedAt: null, pinnable: false});
        await model.pinContact("test.plain/lyra", true);
        expect(notices).toEqual([]);
    });

    it("能置顶的提供者的联系人不带 pinnable（组件按能处理）", () => {
        const {model} = setup();
        expect(model.sections.value[0]!.contacts.every((item) => !("pinnable" in item))).toBe(true);
    });
});

describe("开着的联系人从列表里消失（conversation.md 输出 53）", () => {
    it("开着星璃的主对话时她从读完的列表里没了：宿主退订、回到“选一个 bot”；删的是别的联系人、列表还在读或读失败时都不动", async () => {
        const {model, bots, host, detaches} = setup();
        await model.openContact("nbook.bots/lyra");
        expect(host.sessionId.value).toBe("bot-lyra");

        bots.remove("vega");
        await nextTick();
        expect(detaches()).toBe(0);
        expect(host.sessionId.value).toBe("bot-lyra");

        // 列表还没读完、读失败：不算“不在了”。
        bots.state.value = {kind: "loading"};
        bots.remove("lyra");
        await nextTick();
        bots.state.value = {kind: "failed", code: "disconnected"};
        await nextTick();
        expect(detaches()).toBe(0);
        expect(host.sessionId.value).toBe("bot-lyra");

        bots.state.value = {kind: "ready"};
        await nextTick();
        expect(detaches()).toBe(1);
        expect(host.sessionId.value).toBeNull();
        expect(model.pending.value).toBeNull();
        expect(model.selected.value).toBeNull();
        expect(model.pickBot.value).toBe(true);
    });

    it("开着星璃的主对话时归属插件撤回（提供者表清空）：不算她消失，不退订，对话照旧", async () => {
        const {model, providers, host, detaches} = setup();
        await model.openContact("nbook.bots/lyra");
        expect(host.sessionId.value).toBe("bot-lyra");
        providers.value = [];
        await nextTick();
        expect(model.sections.value).toEqual([]);
        expect(detaches()).toBe(0);
        expect(host.sessionId.value).toBe("bot-lyra");
        expect(model.pickBot.value).toBe(false);
    });

    it("正在打开的联系人没了：作废这次打开，回执来了也不附着；宿主打开的途中没了，打开完退订", async () => {
        const {model, bots, host, opened} = setup();
        const slow = deferred<{readonly ok: true; readonly sessionId: string}>();
        bots.answer(() => slow.promise);
        const opening = model.openContact("nbook.bots/lyra");
        expect(model.pending.value).toMatchObject({key: "nbook.bots/lyra", step: "opening"});
        bots.remove("lyra");
        await nextTick();
        expect(model.pending.value).toBeNull();
        slow.resolve({ok: true, sessionId: "bot-lyra"});
        await opening;
        expect(opened).toEqual([]);
        expect(host.sessionId.value).toBeNull();

        const racing = setup();
        const release = deferred<void>();
        racing.holdOpen(release.promise);
        const attaching = racing.model.openContact("nbook.bots/lyra");
        await settle();
        expect(racing.opened).toEqual(["bot-lyra"]);
        racing.bots.remove("lyra");
        release.resolve();
        await attaching;
        await nextTick();
        expect(racing.host.sessionId.value).toBeNull();
        expect(racing.detaches()).toBe(1);
        expect(racing.model.pending.value).toBeNull();
    });

    it("聊天区开着的是没有归属的会话（子会话）时，联系人没了也不动；在打开别的联系人时开着的那个没了，只退订、不作废这次打开", async () => {
        const {model, bots, host, detaches} = setup();
        model.openSession("s1");
        await nextTick();
        bots.remove("lyra");
        await nextTick();
        expect(detaches()).toBe(0);
        expect(host.sessionId.value).toBe("s1");

        const other = setup();
        await other.model.openContact("nbook.bots/lyra");
        const slow = deferred<{readonly ok: true; readonly sessionId: string}>();
        other.bots.answer(() => slow.promise);
        const opening = other.model.openContact("nbook.bots/vega");
        other.bots.remove("lyra");
        await nextTick();
        expect(other.detaches()).toBe(1);
        expect(other.model.pending.value).toMatchObject({key: "nbook.bots/vega", step: "opening"});
        slow.resolve({ok: true, sessionId: "bot-vega"});
        await opening;
        expect(other.host.sessionId.value).toBe("bot-vega");
        expect(other.model.pending.value).toBeNull();
    });

    it("副聊天的动静冒到联系人上（bots/chats.md 输出 8）：等你处理先于在跑，主对话的在先；未读只是一点、不进数字；选中的聊天在打开途中就标到那一场", async () => {
        const {model, bots, activity, host} = setup();
        const row = () => model.sections.value[0]!.contacts[0]!;
        expect([row().activity, row().othersUnread, row().unread]).toEqual(["idle", false, 2]);
        bots.change("lyra", {chats: {unreadOthers: 4, waiting: 0, running: 1}});
        expect([row().activity, row().othersUnread, row().unread]).toEqual(["running", true, 2]);
        activity.value = [{id: "bot-lyra", root: "bot-lyra", state: "running"} as ActivityItem];
        bots.change("lyra", {chats: {unreadOthers: 0, waiting: 1, running: 0}});
        expect(row().activity).toBe("waiting");

        await model.openContact("nbook.bots/lyra");
        expect(model.selectedSession.value).toBe("bot-lyra");
        const gate = deferred<OpenResult>();
        bots.answer(() => gate.promise);
        const opening = model.openChat("bot-lyra.c1");
        await nextTick();
        await Promise.resolve();
        expect([model.selectedSession.value, host.sessionId.value]).toEqual(["bot-lyra.c1", "bot-lyra"]);
        gate.resolve({ok: true, sessionId: "bot-lyra.c1"});
        await opening;
        expect([model.selectedSession.value, host.sessionId.value]).toEqual(["bot-lyra.c1", "bot-lyra.c1"]);
    });
});
