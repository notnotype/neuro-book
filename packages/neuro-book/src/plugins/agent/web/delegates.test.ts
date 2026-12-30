/**
 * 名单的三层与委托单的宿主一半（docs/specs/bots/delegates.md）：几场聊天缺省收着、展开后跟着并借树；新开、改名、删除经归属插件与会话远程；
 * 委托单合起一位 bot 全部聊天的活、写明哪一场派的，在这里答的事项发给它所在的会话；换聊天、换 bot 就收起。
 * 远程与归属插件是记录调用的替身，树由测试直接推；真实的后端走法在 e2e bots-delegates。
 */

import {describe, expect, test} from "bun:test";
import {nextTick, ref, shallowRef} from "vue";

import type {DirectoryEntry, FilesService, WatchMessage} from "nbook/plugins/files/shared/contracts";
import type {SessionOwner} from "@notnotype/nb-harness/kernel/contracts";
import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../locales/zh-CN.json";
import type {OwnerChat, OwnerContactsState, SessionOwnerProvider} from "../shared/contracts";
import type {TreeItem, TreePending} from "../shared/subagents";
import {AGENT_TEXT_NAMESPACE} from "../shared/text";
import {createChatTrees} from "./chat-trees";
import type {ChatTreesHost} from "./chat-trees";
import {createDelegates} from "./delegates";
import type {DispatchTrees, RootTree} from "./dispatch";
import {gatedProvider} from "./owner-providers";
import {createRunResults} from "./subagents-panel";
import {agentCatalogs} from "./text";
import {createWorkViews} from "./work-detail";

const port = testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs});
const t = boundText<typeof zhCN>(port, AGENT_TEXT_NAMESPACE);
const KEY = "nbook.bots/lyra";
const MAIN = "bot-lyra";
const SIDE = "bot-lyra.c1";

const chat = (id: string, patch: Partial<OwnerChat> = {}): OwnerChat => ({id, sessionId: id === "main" ? MAIN : `${MAIN}.${id}`, main: id === "main", title: null, unread: 0, at: 1_000, activity: "idle", unavailable: null, ...patch});
const item = (id: string, parent: string, patch: Partial<TreeItem> = {}): TreeItem => ({id, parent, callId: null, invocation: null, forked: false, profile: null, name: id, state: "idle", runs: [{runId: `r-${id}`, reason: "completed", endedAt: 5_000}], ...patch});
const approval = (id: string): TreePending => ({id, kind: "approval", callId: `call-${id}`, request: {tool: "nbook.agent.write", args: {path: "project://第一章.md"}}});
const waiting = (id: string, parent: string, ask: string): TreeItem => item(id, parent, {state: "waiting", runId: `live-${id}`, runs: [], pending: [approval(ask)]});

function setup(options: {items?: readonly OwnerChat[]; chatty?: boolean} = {}) {
    const items = shallowRef<readonly OwnerChat[]>(options.items ?? [chat("main"), chat("c1", {title: "第二卷大纲"})]);
    const state = shallowRef<OwnerContactsState>({kind: "ready"});
    const chatCalls: string[] = [];
    const removal: {answer: {ok: true} | {ok: false; code: string; message: string}} = {answer: {ok: true}};
    const creation: {answer: {ok: true; sessionId: string} | {ok: false; code: string; message: string}} = {answer: {ok: true, sessionId: `${MAIN}.c2`}};
    const provider: SessionOwnerProvider = {
        contacts: shallowRef([{id: "lyra", name: "星璃", unread: 0, seenSeq: 0, last: null, sessionId: MAIN, unavailable: null}]),
        state: shallowRef({kind: "ready" as const}),
        reload: () => undefined,
        open: async () => ({ok: true, sessionId: MAIN}),
        seen: () => undefined,
        reminders: () => [{id: "persona-changed", text: "人设已变"}],
        files: (id) => ({persona: `bots://${id}/persona.md`, memory: `bots://${id}`, memories: `bots://${id}/memory`}),
        ...(options.chatty === false ? {} : {chats: {
            follow: (id) => {
                chatCalls.push(`follow ${id}`);
                return () => void chatCalls.push(`leave ${id}`);
            },
            of: () => ({state: state.value, items: items.value}),
            reload: (id) => void chatCalls.push(`reload ${id}`),
            create: async () => creation.answer,
            remove: async (_, chatId) => {
                chatCalls.push(`remove ${chatId}`);
                if (removal.answer.ok) items.value = items.value.filter((entry) => entry.id !== chatId);
                return removal.answer;
            },
        }}),
    };
    const gated = gatedProvider({published: true, implementation: () => provider});
    const trees = shallowRef<ReadonlyMap<string, RootTree>>(new Map());
    const push = (root: string, list: readonly TreeItem[] | null, failed = false): void => {
        trees.value = new Map(trees.value).set(root, {items: list, failed});
    };
    const borrowed: string[] = [];
    const fakeTrees: DispatchTrees = {trees, borrow: (root) => {
        borrowed.push(root);
        return () => void borrowed.splice(borrowed.indexOf(root), 1);
    }, reload: (root) => void chatCalls.push(`tree ${root}`), dispose: () => undefined};
    /** 记忆目录：地址到这一层的列出结果；没有这一项是还没建。 */
    const folders = new Map<string, readonly DirectoryEntry[]>();
    const listing: {failure: string | null} = {failure: null};
    const list = (async (address: string) => {
        if (listing.failure !== null) return {ok: false, code: listing.failure, detail: ""};
        const entries = folders.get(address);
        return entries === undefined ? {ok: false, code: "not-found", detail: ""} : {ok: true, value: {folder: "plain", contentRoot: null, entries}};
    }) as unknown as FilesService["list"];
    const watchers = new Set<(message: WatchMessage) => void>();
    const watch: FilesService["watch"] = (_, listener) => {
        watchers.add(listener);
        return () => void watchers.delete(listener);
    };
    const calls: [string, Record<string, unknown>][] = [];
    let refuse: string | null = null;
    const command = (name: string) => async (input: unknown) => {
        calls.push([name, input as Record<string, unknown>]);
        return refuse === null ? {ok: true as const, value: {}} : {ok: false as const, code: refuse};
    };
    const remote = {
        setTitle: command("setTitle"), abort: command("abort"), start: command("start"), resume: command("resume"), send: command("send"), resolve: command("resolve"),
        path: async () => ({ok: true as const, value: {items: [], more: false, next: 0}}),
        runResult: async () => ({ok: true as const, value: null}),
        approvalPreview: async () => ({ok: true as const, value: {kind: "inline", preview: {files: []}}}),
        previewChunk: async () => ({ok: false as const, code: "missing"}),
    } as never;
    const views = createWorkViews({remote, results: createRunResults(() => undefined), errorText: () => null, t, locale: () => "zh-CN", now: () => 10_000});
    const sessionId = shallowRef<string | null>(MAIN);
    const owner = ref<SessionOwner | null | undefined>({plugin: "nbook.bots", id: "lyra"});
    const openedChats: string[] = [];
    const selected: unknown[] = [];
    let ids = 0;
    const newId = (): string => `c${++ids}`;
    return {
        folders, listing, watchers, items, state, trees, push, borrowed, calls, chatCalls, removal, creation, sessionId, owner, openedChats, selected,
        provider: gated, fakeTrees, remote, views, newId,
        refuse: (code: string | null) => {
            refuse = code;
        },
        chatTrees: (storage?: Parameters<typeof createChatTrees>[0]["storage"]) => {
            const made = createChatTrees({providers: () => [{plugin: "nbook.bots", provider: gated}], trees: fakeTrees, remote, views, files: {list, watch}, t, newId, ...(storage === undefined ? {} : {storage})});
            const did: string[] = [];
            const hostOf = (surface?: string): ChatTreesHost => ({
                ...(surface === undefined ? {} : {surface}),
                openChat: (id) => void did.push(`open ${id}`),
                chatRemoved: (_, id) => void did.push(`removed ${id}`),
                showWork: (_, id, work) => void did.push(`work ${id} ${work}`),
                stopWork: (id, work) => void did.push(`stop ${id} ${work}`),
                openFile: (file, address) => void did.push(`${file} ${address}`),
            });
            return {did, tree: (surface?: string) => made.treeOf("nbook.bots", gated, gated.contacts.value[0]!, surface)!, handle: (action: Parameters<typeof made.handle>[1], surface?: string) => made.handle(KEY, action, hostOf(surface)), setSearchQuery: made.setSearchQuery, setFocus: made.setFocus, dispose: made.dispose};
        },
        delegates: (viewInSessions?: (root: string, workId: string) => void) => createDelegates({
            host: {sessionId, owner: owner as never, act: (action) => void selected.push(action)},
            providerOf: () => gated,
            trees: fakeTrees,
            remote,
            views,
            activity: () => [],
            profiles: () => [],
            card: undefined,
            translate: (value) => port.t(value),
            rememberRules: async () => ({ok: true}) as never,
            t,
            now: () => 10_000,
            newId,
            openChat: (id) => void openedChats.push(id),
            ...(viewInSessions === undefined ? {} : {viewInSessions}),
            report: () => undefined,
        }),
    };
}
const settle = async (): Promise<void> => {
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("名单的三层", () => {
    test("缺省收着，不跟聊天也不借树；展开后几场都在、没起名的写缺省的名字、各场的活在它下面；收起就还回去", async () => {
        const world = setup();
        const {tree, handle} = world.chatTrees();
        expect([tree().open, tree().chats, world.chatCalls, world.borrowed]).toEqual([false, [], [], []]);
        handle({type: "tree.toggle", open: true});
        await settle();
        expect([world.chatCalls, world.borrowed]).toEqual([["follow lyra"], [MAIN, SIDE]]);
        world.push(MAIN, [item("查旧俗", MAIN)]);
        expect(tree().chats.map((entry) => [entry.title, entry.main, entry.works?.map((work) => work.title) ?? null])).toEqual([["主聊天", true, ["查旧俗"]], ["第二卷大纲", false, null]]);
        expect(tree().files).toBeNull();
        handle({type: "tree.toggle", open: false});
        await settle();
        expect([world.chatCalls.at(-1), world.borrowed]).toEqual(["leave lyra", []]);
        expect(setup({chatty: false}).chatTrees().tree()).toBeNull();
    });

    test("展开状态持久化：默认收起，手动展开后写回本地存储，刷新后恢复展开态；搜索副聊天时临时跟踪并展露命中聊天，清空恢复原态", async () => {
        const box: {saved: {bots: string[]; chats: string[]; files: string[]; memories: string[]} | null} = {saved: null};
        const storage = {
            read: async () => box.saved,
            write: (next: {bots: string[]; chats: string[]; files: string[]; memories: string[]}) => {
                box.saved = next;
            },
        };
        const world1 = setup();
        const first = world1.chatTrees(storage);
        expect(first.tree().open).toBe(false);
        first.handle({type: "tree.toggle", open: true});
        first.handle({type: "chat.toggle", sessionId: MAIN, open: true});
        await settle();
        expect(box.saved).toEqual({bots: [KEY], chats: [MAIN], files: [], memories: []});
        first.dispose();

        // 模拟刷新重建：恢复已保存的展开态。
        const world2 = setup();
        const second = world2.chatTrees(storage);
        await settle();
        expect(second.tree().open).toBe(true);
        expect(second.tree().chats.find((entry) => entry.sessionId === MAIN)?.open).toBe(true);
        second.handle({type: "tree.toggle", open: false});
        await settle();
        expect(second.tree().open).toBe(false);

        // 收起态下搜索副聊天标题：临时跟踪并返回命中聊天；清空搜索回到收起态并停止跟踪。
        second.setSearchQuery("大纲");
        await settle();
        expect(second.tree().open).toBe(true);
        expect(second.tree().chats.map((entry) => entry.title)).toEqual(["第二卷大纲"]);
        second.setSearchQuery("");
        await settle();
        expect(second.tree().open).toBe(false);
        expect(world2.chatCalls.at(-1)).toBe("leave lyra");
        second.dispose();
    });

    test("新开成了就打开它，没成把原因写在名单里；改名改的是会话的标题，没成同样写出来", async () => {
        const world = setup();
        const {tree, handle, did} = world.chatTrees();
        handle({type: "tree.toggle", open: true});
        handle({type: "chat.create"});
        expect(tree().creating).toBe(true);
        await settle();
        expect([tree().creating, did]).toEqual([false, [`open ${MAIN}.c2`]]);
        world.creation.answer = {ok: false, code: "too-many-chats", message: "聊天已经满了"};
        handle({type: "chat.create"});
        await settle();
        expect([tree().problem, did.length]).toEqual(["聊天已经满了", 1]);
        handle({type: "chat.rename", sessionId: SIDE, title: "第三卷"});
        await settle();
        expect(world.calls).toEqual([["setTitle", {sessionId: SIDE, commandId: "c1", title: "第三卷"}]]);
        expect(tree().problem).toBeNull();
        world.refuse("session-not-found");
        handle({type: "chat.rename", sessionId: SIDE, title: "第四卷"});
        await settle();
        expect(tree().problem).toContain("session-not-found");
    });

    test("删除：没成把原因交回确认框、不动聊天区；成了才说删掉了哪一场；途中已经没了算成", async () => {
        const world = setup();
        const {handle, did} = world.chatTrees();
        const remove = async (): Promise<string | null> => {
            const answered = Promise.withResolvers<string | null>();
            handle({type: "chat.remove", sessionId: SIDE, settled: answered.resolve});
            return answered.promise;
        };
        world.removal.answer = {ok: false, code: "storage-failed", message: "没有保存成功"};
        expect([await remove(), did]).toEqual(["没有保存成功", []]);
        world.removal.answer = {ok: true};
        expect(await remove()).toBeNull();
        await settle();
        expect(did).toEqual([`removed ${SIDE}`]);
        expect(await remove()).toBeNull();
        expect(world.chatCalls.filter((call) => call.startsWith("remove"))).toEqual(["remove c1", "remove c1"]);
    });

    test("C1：人设与记忆统一迁入面板头“记忆与文件”，名单树底部不再返回 files 行", async () => {
        const world = setup();
        const {tree, handle} = world.chatTrees();
        handle({type: "tree.toggle", open: true});
        await settle();
        expect(tree().files).toBeNull();
        expect(world.watchers.size).toBe(0);
    });

    test("B3：搜索期间命中 Bot 名保留全量聊天与原展开态；仅靠聊天命中自动展开，点箭头仍可临时收起与再展开，清空搜索后复原", async () => {
        const world = setup({
            items: [
                chat("main"),
                chat("c1", {title: "星璃伏笔考据"}),
                chat("c2", {title: "第二卷大纲"}),
            ],
        });
        const {tree, handle, setSearchQuery} = world.chatTrees();
        await settle();
        // 初始收着：搜索“星璃”同时命中 Bot 名与一条聊天，必须保留全量 3 条聊天且维持原收起态（不截断、不丢聊天）
        setSearchQuery("星璃");
        await settle();
        expect(tree().open).toBe(false);
        expect(tree().chats.map((item) => item.title)).toEqual(["主聊天", "星璃伏笔考据", "第二卷大纲"]);
        // 搜索期间点箭头展开，清空搜索后自动复原收起态，不污染持久化展开态
        handle({type: "tree.toggle", open: true});
        expect(tree().open).toBe(true);
        setSearchQuery("");
        expect(tree().open).toBe(false);

        // 搜索仅命中副聊天标题“大纲”：自动展开仅显示匹配项，但点箭头可临时收起、再点再展开
        setSearchQuery("大纲");
        await settle();
        expect(tree().open).toBe(true);
        expect(tree().chats.map((item) => item.title)).toEqual(["第二卷大纲"]);
        handle({type: "tree.toggle", open: false});
        expect(tree().open).toBe(false);
        handle({type: "tree.toggle", open: true});
        expect(tree().open).toBe(true);
        setSearchQuery("");
        expect(tree().open).toBe(false);
    });

    test("两份名单同时开着：一份在搜时，另一份照自己的样子；搜索中点的收起只算在那一份里、清掉就复原，平时的展开两份一起变", async () => {
        const world = setup({items: [chat("main"), chat("c1", {title: "第二卷大纲"})]});
        const {tree, handle, setSearchQuery} = world.chatTrees();
        await settle();
        handle({type: "tree.toggle", open: true}, "bot-sessions");
        expect([tree().open, tree("bot-sessions").open]).toEqual([true, true]);
        setSearchQuery("大纲", "bot-sessions");
        await settle();
        handle({type: "tree.toggle", open: false}, "bot-sessions");
        expect(tree("bot-sessions").open).toBe(false);
        expect(tree("bot-sessions").chats.map((item) => item.title)).toEqual(["第二卷大纲"]);
        expect(tree().open).toBe(true);
        expect(tree().chats.map((item) => item.title)).toEqual(["主聊天", "第二卷大纲"]);
        setSearchQuery("", "bot-sessions");
        expect(tree("bot-sessions").open).toBe(true);
    });

    test("只看一位：她收着也读到名下的聊天；不改记住的展开，另一份名单照旧，离开就放开", async () => {
        const world = setup({items: [chat("main"), chat("c1", {title: "第二卷大纲"})]});
        const {tree, setFocus} = world.chatTrees();
        await settle();
        setFocus(KEY, "sessions");
        await settle();
        expect(tree("sessions").chats.map((item) => item.title)).toEqual(["主聊天", "第二卷大纲"]);
        expect([tree("sessions").open, tree().open]).toEqual([true, false]);
        setFocus(null, "sessions");
        expect(tree("sessions").open).toBe(false);
    });

    test("看一件活、停一件带着是哪一场派的", () => {
        const {handle, did} = setup().chatTrees();
        handle({type: "work.show", sessionId: SIDE, id: "w"});
        handle({type: "work.stop", sessionId: SIDE, id: "w"});
        expect(did).toEqual([`work ${SIDE} w`, `stop ${SIDE} w`]);
    });
});

describe("委托单", () => {
    test("合起全部聊天的活、等你的在最前、写明哪一场派的；没打开时只借有动静的几场，也数得出等你的几件", async () => {
        const world = setup({items: [chat("main"), chat("c1", {title: "第二卷大纲", activity: "waiting"}), chat("c2")]});
        const delegates = world.delegates();
        expect(world.borrowed).toEqual([MAIN, SIDE]);
        world.push(MAIN, [item("查旧俗", MAIN)]);
        world.push(SIDE, [waiting("改人名", SIDE, "p1")]);
        expect([delegates.waiting.value, delegates.shown.value]).toEqual([1, false]);
        delegates.show();
        await settle();
        expect(world.borrowed).toEqual([MAIN, SIDE, `${MAIN}.c2`]);
        world.push(`${MAIN}.c2`, []);
        expect(delegates.view.value?.state).toEqual({kind: "ready"});
        expect(delegates.view.value?.works.map((work) => [work.title, work.state, work.chat.title])).toEqual([["改人名", "wait", "第二卷大纲"], ["查旧俗", "done", "主聊天"]]);
    });

    test("确认卡：答复发给事项所在的会话（更深的后代也一样）；被拒时原因写在这一件上；停掉把整枝在跑的都停", async () => {
        const world = setup();
        const delegates = world.delegates();
        world.push(MAIN, [item("对时间线", MAIN, {state: "running", runId: "live", runs: []}), waiting("孙", "对时间线", "p9")]);
        world.push(SIDE, []);
        delegates.showWork("对时间线");
        await settle();
        const detail = () => delegates.view.value!.detail!;
        expect(detail().asks.map((ask) => [ask.kind, ask.id, ask.source?.sessionId])).toEqual([["approval", "p9", "孙"]]);
        delegates.handle({type: "input.submit", batchKey: "p9", sessionId: "孙", resolutions: {kind: "approval", decision: "deny", note: "先别动"}} as never);
        await settle();
        expect(world.calls).toEqual([["resolve", {sessionId: "孙", commandId: "c1", id: "p9", decision: "deny", note: "先别动"}]]);
        world.refuse("disconnected");
        delegates.handle({type: "input.submit", batchKey: "p9", sessionId: "孙", resolutions: {kind: "approval", decision: "allow"}} as never);
        await settle();
        expect(detail().problem).toContain("disconnected");
        world.refuse(null);
        expect(detail().actions.stop).toBe(true);
        delegates.handle({type: "work.stop", id: "对时间线"});
        await settle();
        expect(world.calls.filter(([name]) => name === "abort").map(([, input]) => [input.sessionId, input.runId])).toEqual([["对时间线", "live"], ["孙", "live-孙"]]);
        expect(detail().problem).toBeNull();
    });

    test("换聊天、换 bot 都收起；去那场聊天先收起再换；普通会话没有委托单", async () => {
        const world = setup();
        const delegates = world.delegates();
        world.push(SIDE, [item("查旧俗", SIDE)]);
        delegates.showWork("查旧俗");
        expect([delegates.shown.value, delegates.view.value?.detail?.id]).toEqual([true, "查旧俗"]);
        delegates.handle({type: "delegates.openChat", sessionId: SIDE});
        expect([delegates.shown.value, world.openedChats]).toEqual([false, [SIDE]]);
        // 已经开着的那一场不再开一次。
        delegates.show();
        delegates.handle({type: "delegates.openChat", sessionId: MAIN});
        expect([delegates.shown.value, world.openedChats]).toEqual([false, [SIDE]]);
        delegates.show();
        world.sessionId.value = SIDE;
        expect(delegates.shown.value).toBe(false);
        delegates.show();
        world.owner.value = {plugin: "nbook.bots", id: "vega"};
        expect(delegates.shown.value).toBe(false);
        world.owner.value = null;
        expect(delegates.view.value).toBeNull();
        delegates.show();
        expect(delegates.shown.value).toBe(false);
    });

    test("一场的树读不到：写出来并能重读，读到的照列；看着的一件在树读到之前不算没了", async () => {
        const world = setup();
        const delegates = world.delegates();
        world.push(MAIN, null);
        world.push(SIDE, null);
        delegates.showWork("查旧俗");
        await settle();
        expect([delegates.view.value?.state.kind, delegates.view.value?.detail]).toEqual(["loading", null]);
        world.push(MAIN, [item("查旧俗", MAIN)]);
        world.push(SIDE, null, true);
        await settle();
        expect([delegates.view.value?.state.kind, delegates.view.value?.detail?.id]).toEqual(["failed", "查旧俗"]);
        delegates.handle({type: "delegates.retry"});
        expect(world.chatCalls.slice(-2)).toEqual(["reload lyra", `tree ${SIDE}`]);
        world.push(MAIN, []);
        world.push(SIDE, []);
        await settle();
        expect(delegates.view.value?.detail).toBeNull();
        world.push(MAIN, [item("查旧俗", MAIN)]);
        await settle();
        expect(delegates.view.value?.detail).toBeNull();
    });

    test("归属插件没有几场聊天时，只有开着的这一场", () => {
        const world = setup({chatty: false});
        const delegates = world.delegates();
        world.push(MAIN, [item("查旧俗", MAIN)]);
        expect(delegates.view.value?.works.map((work) => [work.title, work.chat.title])).toEqual([["查旧俗", "主聊天"]]);
    });

    test("委托单详情提供“在会话里看”入口并回传所属聊天的根与活 id", () => {
        const world = setup();
        const viewed: [string, string][] = [];
        const delegates = world.delegates((root, workId) => void viewed.push([root, workId]));
        world.push(SIDE, [item("查旧俗", SIDE)]);
        delegates.showWork("查旧俗");
        expect(delegates.view.value?.detail?.actions.viewInSessions).toBe(true);
        delegates.handle({type: "work.viewInSessions", id: "查旧俗"});
        expect(viewed).toEqual([[SIDE, "查旧俗"]]);
    });

    test("F7：从聊天（托盘/批活条/左侧树）直达详情时，按返回直接回聊天；从委托单清单进详情时，按返回回清单", () => {
        const world = setup();
        const delegates = world.delegates();
        world.push(MAIN, [item("查旧俗", MAIN)]);
        // 从聊天直达详情：返回应直接收起委托单、回到聊天。
        expect(delegates.shown.value).toBe(false);
        delegates.showWork("查旧俗");
        expect([delegates.shown.value, delegates.view.value?.detail?.id]).toEqual([true, "查旧俗"]);
        delegates.handle({type: "work.show", id: null});
        expect(delegates.shown.value).toBe(false);

        // 从委托单清单进入详情：返回应留在委托单清单。
        delegates.show();
        delegates.handle({type: "work.show", id: "查旧俗"});
        expect([delegates.shown.value, delegates.view.value?.detail?.id]).toEqual([true, "查旧俗"]);
        delegates.handle({type: "work.show", id: null});
        expect([delegates.shown.value, delegates.view.value?.detail]).toEqual([true, null]);
    });

    test("F12：详情追问（在做时 steer、空闲时不带 settlePending）、再试与接着做（resume{keep} / start）和打开会话", async () => {
        const activity = shallowRef<readonly {readonly id: string; readonly state: "running" | "waiting" | "held"; readonly root: string}[]>([]);
        const world = setup();
        const delegates = createDelegates({
            host: {sessionId: world.sessionId, owner: world.owner as never, act: (action) => void world.selected.push(action)},
            providerOf: () => world.provider,
            trees: world.fakeTrees,
            remote: world.remote,
            views: world.views,
            activity: () => activity.value,
            profiles: () => [],
            card: undefined,
            translate: (value) => port.t(value),
            rememberRules: async () => ({ok: true}) as never,
            t,
            now: () => 10_000,
            newId: world.newId,
            openChat: (id) => void world.openedChats.push(id),
            report: () => undefined,
        });
        world.push(MAIN, [item("查旧俗", MAIN, {state: "running", runId: "ra", runs: []})]);
        delegates.showWork("查旧俗");
        await settle();
        delegates.handle({type: "work.followUp", text: "顺便查立冬"});
        await settle();
        expect(world.calls.find(([name]) => name === "send")?.[1]).toMatchObject({sessionId: "查旧俗", input: {text: "顺便查立冬"}, mode: "steer"});

        // 空闲时追问开一轮，不带 mode 与 settlePending。
        world.push(MAIN, [item("查旧俗", MAIN, {state: "idle", runs: [{runId: "ra", reason: "completed", endedAt: 2}]})]);
        delegates.handle({type: "work.followUp", text: "再看一遍"});
        await settle();
        const lastSend = world.calls.filter(([name]) => name === "send").at(-1)?.[1];
        expect(lastSend).not.toHaveProperty("mode");
        expect(lastSend).not.toHaveProperty("settlePending");

        // 失败无留话 -> start；停止且有留话（held） -> resume{keep}；打开会话 -> session.select。
        world.push(MAIN, [item("查旧俗", MAIN, {state: "idle", runs: [{runId: "ra", reason: "error", endedAt: 3}]})]);
        expect(delegates.view.value?.detail?.actions.again).toBe("retry");
        delegates.handle({type: "work.again", id: "查旧俗"});
        await settle();
        expect(world.calls.find(([name]) => name === "start")?.[1]).toMatchObject({sessionId: "查旧俗"});

        world.push(MAIN, [item("查旧俗", MAIN, {state: "idle", runs: [{runId: "ra", reason: "aborted", endedAt: 4}]})]);
        activity.value = [{id: "查旧俗", state: "held", root: MAIN}];
        expect(delegates.view.value?.detail?.actions.again).toBe("continue");
        delegates.handle({type: "work.again", id: "查旧俗"});
        await settle();
        expect(world.calls.find(([name]) => name === "resume")?.[1]).toMatchObject({sessionId: "查旧俗", mode: "keep"});

        delegates.handle({type: "work.openSession", id: "查旧俗"});
        expect(world.selected).toContainEqual({type: "session.select", sessionId: "查旧俗"});
    });
});
