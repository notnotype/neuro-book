/**
 * 一个窗口的扮演状态（docs/specs/roleplay/trial.md）：左栏、舞台、右侧岛与弹窗共用这一份。服务端是真相，这里只存取回来的样子与界面
 * 自己的选择；服务端说变了就重取，先发的取回来晚了就丢掉。
 */

import {computed, ref, shallowRef} from "vue";
import type {ComputedRef, Ref, ShallowRef} from "vue";

import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import {roleplayContract} from "../shared/contracts";
import {CARD_TEXT_BYTES} from "../shared/contracts";
import type {Candidate, CardCleaned, CardDetail, CardDraft, GameView, ImportPreview, Library, PickView, Player, RuleTrial, StageNode} from "../shared/contracts";
import type {CustomRule} from "../shared/rules";
import type {Book, BookOutcome} from "./book";
import type {HarvestPlan} from "./draft";
import type {CardFile, ReadCardFile} from "./http";

export type RoleplayRemote = RemoteClient<typeof roleplayContract>;

export type ImportState =
    | {readonly step: "choose"; readonly error: string}
    | {readonly step: "reading"; readonly name: string}
    | {readonly step: "review"; readonly preview: ImportPreview; readonly busy: boolean; readonly error: string};
export interface StartState {
    readonly detail: CardDetail;
    readonly count: number;
    readonly busy: boolean;
    readonly error: string;
}
export interface EditingState {
    /** 正在改的卡；新建时是 null。 */
    readonly card: string | null;
    readonly draft: CardDraft;
    readonly busy: boolean;
    readonly error: string;
}
export interface HarvestState {
    readonly picks: readonly PickView[];
    readonly name: string;
    /** `null`：还没找过。 */
    readonly candidates: readonly Candidate[] | null;
    readonly extracting: boolean;
    readonly busy: boolean;
    readonly error: string;
    /** 写进作品没有全成时的说明，已是文字；其它失败用 `error` 的码。 */
    readonly message: string;
    /** 已经写进作品的部分：另一部分失败后再确认，不重复写。 */
    readonly chapterDone: boolean;
    readonly loreDone: boolean;
}

export interface RoleplayStorePorts {
    readonly remote: RoleplayRemote;
    readonly readFile: ReadCardFile;
    /** 窗口没有打开作品时是 null。 */
    readonly book: Book | null;
    /** 做不成时告诉用户：码由界面翻成文字。 */
    readonly failed: (code: string) => void;
    readonly report: (message: string) => void;
    readonly newId: () => string;
}

/** 失败的两种来源：合同里的码，与内核给的连接失败。 */
const reasonOf = (failure: {readonly code: string; readonly detail?: unknown}): string => {
    const inner = (failure.detail as {readonly code?: unknown} | null | undefined)?.code;
    return (failure.code === "model-unavailable" || failure.code === "round-failed") && typeof inner === "string" ? inner : failure.code;
};

export interface RoleplayStore {
    readonly library: ShallowRef<Library | null>;
    readonly libraryError: Ref<string>;
    readonly page: Ref<"shelf" | "stage">;
    readonly game: ShallowRef<GameView | null>;
    /** 舞台上的段：取来的靠后一截，加上用户翻出来的更早的。 */
    readonly nodes: ComputedRef<readonly StageNode[]>;
    readonly earlier: ComputedRef<number>;
    readonly streaming: Ref<string>;
    readonly importing: ShallowRef<ImportState | null>;
    readonly starting: ShallowRef<StartState | null>;
    /** 开着的新建或编辑角色卡。 */
    readonly editing: ShallowRef<EditingState | null>;
    readonly harvest: ShallowRef<HarvestState | null>;
    readonly book: Book | null;
    start(signal: AbortSignal): Promise<void>;
    reload(): Promise<void>;
    showShelf(): void;
    openGame(id: string): Promise<void>;
    showEarlier(): Promise<void>;
    /** 发出一次改动；失败时告诉用户，交回成没成。 */
    act(work: (remote: RoleplayRemote, game: string) => Promise<{readonly ok: boolean}>): Promise<boolean>;
    /** 拿样文试一条规则；连不上时是 null，不打断正在写的规则。 */
    tryRule(rule: Pick<CustomRule, "pattern" | "replace" | "ignoreCase">, sample: string): Promise<RuleTrial | null>;
    /** 卡片界面的调用与拦截报告：被挡下是平常的回答，连不上也只告诉卡片，不弹提示。 */
    readonly cards: {
        call(input: Parameters<RoleplayRemote["cardCall"]>[0]): ReturnType<RoleplayRemote["cardCall"]>;
        report(input: Parameters<RoleplayRemote["cardReport"]>[0]): ReturnType<RoleplayRemote["cardReport"]>;
    };
    openCreate(): void;
    openEdit(card: string): Promise<void>;
    closeEdit(): void;
    /** 存下正在写的卡；新建成功时交回它的编号，失败时窗口还开着。 */
    confirmEdit(draft: CardDraft): Promise<string | null>;
    /** 这张卡导入时去掉了什么；没读到是 null。 */
    cardCleaned(card: string): Promise<CardCleaned | null>;
    deleteCard(card: string): Promise<boolean>;
    deleteGame(game: string): Promise<boolean>;
    renameGame(game: string, name: string): Promise<boolean>;
    openImport(): void;
    closeImport(): void;
    readCard(file: CardFile): Promise<void>;
    confirmImport(): Promise<string | null>;
    openStart(card: string): Promise<void>;
    closeStart(): void;
    confirmStart(input: {readonly opening: number | null; readonly name: string; readonly player: Player}): Promise<void>;
    openHarvest(): Promise<void>;
    closeHarvest(): void;
    extract(nodes: readonly string[]): Promise<void>;
    confirmHarvest(plan: HarvestPlan): Promise<BookOutcome | null>;
}

export function createRoleplayStore(ports: RoleplayStorePorts): RoleplayStore {
    const {remote} = ports;
    const library = shallowRef<Library | null>(null);
    const libraryError = ref("");
    const page = ref<"shelf" | "stage">("shelf");
    const game = shallowRef<GameView | null>(null);
    const older = shallowRef<{readonly head: string; readonly nodes: readonly StageNode[]; readonly earlier: number} | null>(null);
    const streaming = ref("");
    const importing = shallowRef<ImportState | null>(null);
    const starting = shallowRef<StartState | null>(null);
    const editing = shallowRef<EditingState | null>(null);
    const harvest = shallowRef<HarvestState | null>(null);
    let wanted: string | null = null;
    let libraryTurn = 0;
    let gameTurn = 0;
    let reading: AbortController | null = null;
    let releaseStream: (() => void) | null = null;
    let life: AbortSignal | null = null;

    const run = async <T extends {readonly ok: boolean}>(work: Promise<T>): Promise<T> => {
        const result = await work;
        if (!result.ok) ports.failed(reasonOf(result as unknown as {code: string}));
        return result;
    };

    const loadLibrary = async (): Promise<void> => {
        const turn = (libraryTurn += 1);
        const result = await remote.library({});
        if (turn !== libraryTurn) return;
        if (result.ok) {
            library.value = result.value;
            libraryError.value = "";
        } else libraryError.value = result.code;
    };

    /** 翻出来的更早的几段接在取来的第一段前面；走向换了就接不上，丢掉。 */
    const attached = computed(() => (older.value !== null && game.value?.nodes[0]?.id === older.value.head ? older.value : null));

    const loadGame = async (id: string): Promise<boolean> => {
        const turn = (gameTurn += 1);
        const result = await remote.game({game: id});
        if (turn !== gameTurn || wanted !== id) return false;
        if (!result.ok) {
            if (result.code === "not-found") {
                wanted = null;
                game.value = null;
                page.value = "shelf";
            } else ports.failed(reasonOf(result));
            return false;
        }
        const before = game.value?.id === id ? game.value : null;
        const first = before?.nodes[0];
        const moved = first === undefined ? -1 : result.value.nodes.findIndex((node) => node.id === first.id);
        // 新的一截往后挪了：原来开头的几段挪进更早的里，不从眼前消失。
        if (before !== null && moved < 0 && result.value.nodes.length > 0) {
            const at = before.nodes.findIndex((node) => node.id === result.value.nodes[0]!.id);
            older.value = at <= 0 ? null : {head: result.value.nodes[0]!.id, nodes: [...(attached.value?.nodes ?? []), ...before.nodes.slice(0, at)], earlier: attached.value?.earlier ?? before.earlier};
        }
        streaming.value = result.value.run === null ? "" : result.value.run.text.length > streaming.value.length ? result.value.run.text : streaming.value;
        game.value = result.value;
        return true;
    };

    const follow = async (id: string): Promise<void> => {
        releaseStream?.();
        releaseStream = null;
        const subscription = await remote.events.streaming.subscribe({game: id}, ({text}) => {
            if (wanted === id && game.value?.run !== null) streaming.value = text;
        }, {onResync: () => void loadGame(id)});
        if (!subscription.ok) {
            ports.report(`subscribing to the reply failed: ${subscription.code}`);
            return;
        }
        if (wanted !== id || life?.aborted === true) subscription.value.release();
        else releaseStream = () => subscription.value.release();
    };

    const openGame = async (id: string): Promise<void> => {
        if (wanted !== id) {
            wanted = id;
            older.value = null;
            streaming.value = "";
            void follow(id);
        }
        if (await loadGame(id)) page.value = "stage";
    };

    const store: RoleplayStore = {
        library, libraryError, page, game, streaming, importing, starting, editing, harvest,
        book: ports.book,
        nodes: computed(() => [...(attached.value?.nodes ?? []), ...(game.value?.nodes ?? [])]),
        earlier: computed(() => attached.value?.earlier ?? game.value?.earlier ?? 0),
        async start(signal) {
            life = signal;
            signal.addEventListener("abort", () => {
                releaseStream?.();
                reading?.abort();
            }, {once: true});
            const all = (): void => {
                void loadLibrary();
                if (wanted !== null) void loadGame(wanted);
            };
            const subscription = await remote.events.changed.subscribe({}, (message) => {
                void loadLibrary();
                if (message.game !== null && message.game === wanted) void loadGame(message.game);
            }, {onResync: all});
            if (!subscription.ok) ports.report(`subscribing to roleplay changes failed: ${subscription.code}`);
            else if (signal.aborted) subscription.value.release();
            else signal.addEventListener("abort", () => subscription.value.release(), {once: true});
            await loadLibrary();
            // 回到上次演到的那一局；没有局时停在卡架。
            const latest = library.value?.games[0];
            if (latest !== undefined && wanted === null) await openGame(latest.id);
        },
        reload: loadLibrary,
        showShelf() {
            page.value = "shelf";
        },
        openGame,
        async showEarlier() {
            const current = game.value;
            const first = store.nodes.value[0];
            if (current === null || first === undefined) return;
            const result = await run(remote.game({game: current.id, before: first.id}));
            if (!result.ok || game.value?.id !== current.id || store.nodes.value[0]?.id !== first.id) return;
            older.value = {head: game.value.nodes[0]!.id, nodes: [...result.value.nodes, ...(attached.value?.nodes ?? [])], earlier: result.value.earlier};
        },
        async act(work) {
            const id = game.value?.id;
            return id === undefined ? false : (await run(work(remote, id))).ok;
        },
        async tryRule(rule, sample) {
            const result = await remote.tryRule({...rule, sample});
            return result.ok ? result.value : null;
        },
        cards: {
            // 请模型写的那一项服务端自己限时一分钟，这里等得比它久一点。
            call: (input) => remote.cardCall(input, {timeout: 90_000}),
            report: (input) => remote.cardReport(input),
        },
        openCreate() {
            editing.value = {card: null, draft: {name: "", creator: "", tags: [], description: "", personality: "", scenario: "", examples: "", openings: [], entries: []}, busy: false, error: ""};
        },
        async openEdit(card) {
            const result = await run(remote.cardText({card}));
            if (result.ok) editing.value = {card, draft: result.value, busy: false, error: ""};
        },
        closeEdit() {
            editing.value = null;
        },
        async confirmEdit(draft): Promise<string | null> {
            const state = editing.value;
            if (state === null || state.busy) return null;
            if (new TextEncoder().encode(JSON.stringify(draft)).length > CARD_TEXT_BYTES) {
                editing.value = {...state, error: "limit-exceeded"};
                return null;
            }
            const saving: EditingState = {...state, busy: true, error: ""};
            editing.value = saving;
            const {card} = state;
            const result = card === null ? await remote.createCard({draft}) : await remote.updateCard({card, draft});
            if (editing.value !== saving) return null;
            if (!result.ok) {
                editing.value = {...state, error: reasonOf(result)};
                return null;
            }
            editing.value = null;
            await loadLibrary();
            return card === null ? (result.value as {readonly card: string}).card : null;
        },
        async cardCleaned(card) {
            const result = await remote.cardCleaned({card});
            return result.ok ? result.value : null;
        },
        async deleteCard(card) {
            return (await run(remote.deleteCard({card}))).ok;
        },
        async deleteGame(id) {
            return (await run(remote.deleteGame({game: id}))).ok;
        },
        async renameGame(id, name) {
            return (await run(remote.renameGame({game: id, name}))).ok;
        },
        openImport() {
            importing.value = {step: "choose", error: ""};
        },
        closeImport() {
            reading?.abort();
            const state = importing.value;
            if (state?.step === "review") void remote.discardImport({token: state.preview.token});
            importing.value = null;
        },
        async readCard(file) {
            store.closeImport();
            const controller = new AbortController();
            reading = controller;
            importing.value = {step: "reading", name: file.name};
            const answer = await ports.readFile(file, controller.signal);
            if (controller.signal.aborted) {
                if (answer.ok) void remote.discardImport({token: answer.preview.token});
                return;
            }
            importing.value = answer.ok ? {step: "review", preview: answer.preview, busy: false, error: ""} : {step: "choose", error: answer.code};
        },
        async confirmImport() {
            const state = importing.value;
            if (state?.step !== "review" || state.busy) return null;
            importing.value = {...state, busy: true, error: ""};
            const result = await remote.confirmImport({token: state.preview.token});
            if (!result.ok) {
                importing.value = result.code === "import-expired" ? {step: "choose", error: result.code} : {...state, busy: false, error: reasonOf(result)};
                return null;
            }
            importing.value = null;
            await loadLibrary();
            page.value = "shelf";
            return result.value.card;
        },
        async openStart(card) {
            const result = await run(remote.card({card}));
            if (!result.ok) return;
            starting.value = {detail: result.value, count: library.value?.games.filter((item) => item.cardId === card).length ?? 0, busy: false, error: ""};
        },
        closeStart() {
            starting.value = null;
        },
        async confirmStart(input) {
            const state = starting.value;
            if (state === null || state.busy) return;
            starting.value = {...state, busy: true, error: ""};
            const result = await remote.start({card: state.detail.card.id, ...input});
            if (!result.ok) {
                starting.value = {...state, busy: false, error: reasonOf(result)};
                return;
            }
            starting.value = null;
            await openGame(result.value.game);
        },
        async openHarvest() {
            const current = game.value;
            if (current === null) {
                harvest.value = {picks: [], name: "", candidates: null, extracting: false, busy: false, error: "", message: "", chapterDone: false, loreDone: false};
                return;
            }
            const result = await run(remote.picks({game: current.id}));
            if (result.ok) harvest.value = {picks: result.value, name: current.card.name, candidates: null, extracting: false, busy: false, error: "", message: "", chapterDone: false, loreDone: false};
        },
        closeHarvest() {
            harvest.value = null;
        },
        async extract(nodes) {
            const state = harvest.value;
            const id = game.value?.id;
            if (state === null || id === undefined || state.extracting) return;
            const asking: HarvestState = {...state, extracting: true, error: "", message: ""};
            harvest.value = asking;
            const result = await remote.extract({game: id, nodes: [...nodes]}, {timeout: 180_000});
            // 关了又开的是另一次整理，不收这一次的候选。
            if (harvest.value !== asking) return;
            harvest.value = result.ok ? {...asking, extracting: false, candidates: result.value} : {...asking, extracting: false, error: reasonOf(result)};
        },
        async confirmHarvest(plan) {
            const state = harvest.value;
            if (state === null || state.busy || ports.book === null) return null;
            harvest.value = {...state, busy: true, error: "", message: ""};
            const outcome = await ports.book.write({chapter: state.chapterDone ? null : plan.chapter, entries: state.loreDone ? [] : plan.entries}, ports.newId());
            const failed = outcome.chapter?.ok === false || outcome.lore?.ok === false;
            const chapter = outcome.chapter;
            // 章已经建了而正文没写进去的也算建过：再确认不能再建一章。
            harvest.value = failed ? {...state, busy: false, chapterDone: state.chapterDone || (chapter !== null && (chapter.ok || "file" in chapter)), loreDone: state.loreDone || outcome.lore?.ok === true} : null;
            // 写成了的来源清掉采摘，免得下次再写一遍。
            if (!failed && game.value !== null) await remote.clearPicks({game: game.value.id});
            return outcome;
        },
    };
    return store;
}
