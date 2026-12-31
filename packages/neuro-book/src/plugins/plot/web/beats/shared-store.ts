/**
 * 因果网图与章节编排共用的窗口级状态、选中、串行写入队列、真修订撤销栈与编辑一拍调度（docs/specs/plot/beat-editor.md）。
 *
 * - 一个工作台窗口绑定一本书共用这一份实例（在 `plot/web/plugin.ts` 中创建，分别传入因果网图 `t59` 与章节编排 `t60`）；
 * - 刷新、关窗或换绑项目时清空撤销栈与选中，关掉单个标签不清空（时序与寿命）；
 * - 所有世界写入经 `plot/core/beats/` 组合后由 `CanonReads.write("publish", ...)` 发布，撤销经 `CanonReads.write("revert", ...)` 真实还原；
 * - 画布摆放（`plot.beats` 输出 22）经 `nbook.plot/beats` 私有存储持久化，同样进这一个撤销栈，不进世界日志；
 * - 只改字或只改讲述的写入标记 `shapeSafe: true`，复用因果网上一版的 ELK 排版不重排。
 */

import {computed, effectScope, shallowRef, watch} from "vue";
import type {ComputedRef, ShallowRef} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {CanonReadView, WriteRequest} from "@notnotype/nb-canon/schema";
import type {Text} from "@notnotype/nb-ui/text";

import {calendarAnswerOf} from "nbook/plugins/canon/shared/contracts";
import type {CanonFailure, CanonResult} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import {beatPairKey} from "../../core/beats/read";
import {composeClearChapterTellings} from "../../core/beats/tellings";
import type {BeatComposeOk, BeatComposeResult, BeatPreviewer, BeatReceipt, BeatWriteContext} from "../../core/beats/types";
import type {BinderFileUndo, BinderMutationResult, CanvasPlacementData} from "../../shared/beats";
import type {PlotAuthorClient} from "../author";
import {
    createBrowserCanonReadView,
    fetchWorldBeatsSnapshot,
    formatBeatFailure,
    projectToBeatState,
    type WorldBeatsSnapshot,
} from "./canon-bridge";
import type {BeatState} from "./story-beat-model";
import {beatLocale, bt} from "./beat-text";

export type BeatSurfaceOrigin = "causal-net" | "chapter-arrange" | "chapter-cheat" | "chapter-outline" | "timeline";

export const ORIGIN_LABEL: Readonly<Record<BeatSurfaceOrigin, string>> = {
    get "causal-net"() { return bt("causalNet"); },
    get "chapter-arrange"() { return bt("chapterArrange"); },
    get "chapter-cheat"() { return bt("chapterPlot"); },
    get "chapter-outline"() { return bt("chapterList"); },
    get timeline() { return bt("timeline"); },
};

/** 共用选中（plot.beat-editor 术语与输出 1、9）。 */
export interface SharedBeatSelection {
    readonly beatId: string | null;
    readonly tellingId: string | null;
    readonly from: string;
    readonly token: number;
}

/** 状态行通知（plot.beat-editor 输出 10）。 */
export interface StatusNotice {
    readonly id: number;
    readonly text: string;
    readonly tone: "info" | "warn";
    readonly action?: {readonly label: string; readonly run: () => void};
}

/** 撤销栈里一步的记录（最多 100 步；plot.beat-editor 输出 4）。 */
export type UndoStep =
    | {
        readonly kind: "world";
        readonly label: string;
        readonly origin: BeatSurfaceOrigin;
        readonly shapeSafe: boolean;
        /** 写在哪条线上：重做时在这条线的视图上重新组合。 */
        readonly line: string;
        readonly revisionId: string;
        readonly detail?: unknown;
        /** 重做：在当前最新版本上重放同一编辑意图。 */
        readonly replay: (ctx: BeatWriteContext, preview: BeatPreviewer) => Promise<BeatComposeResult> | BeatComposeResult;
        /** 写完后是否需要顺带清理摆放（如删拍、合/散场）。 */
        readonly pruneAfter?: {readonly removeBeatIds?: readonly string[]; readonly removeSceneIds?: readonly string[]};
        /** 合进这一步的几次修订：撤销时连着它们一起还原。 */
        readonly folded?: readonly string[];
    }
    | {
        readonly kind: "placement";
        readonly label: string;
        readonly origin: BeatSurfaceOrigin;
        readonly before: CanvasPlacementData;
        readonly after: CanvasPlacementData;
        readonly detail?: unknown;
    }
    | {
        readonly kind: "binder";
        readonly label: string;
        readonly origin: BeatSurfaceOrigin;
        readonly worldRevisionId?: string;
        /** 删章等成对写中世界侧先写、活页夹后写；撤销时按相反顺序先恢活页夹再还原世界。 */
        readonly worldFirst?: boolean;
        readonly worldReplay?: (ctx: BeatWriteContext, preview: BeatPreviewer) => Promise<BeatComposeResult> | BeatComposeResult;
        readonly binder?: {
            readonly beforeXml: string | null;
            readonly afterXml: string;
            readonly fileUndo?: BinderFileUndo;
            readonly fileRedo?: BinderFileUndo;
        };
        readonly detail?: unknown;
    };

export type HistoryEventListener = (kind: "undo" | "redo", step: UndoStep, callerOrigin: BeatSurfaceOrigin) => void;

export interface WorldWriteRequest {
    readonly label: string;
    readonly origin: BeatSurfaceOrigin;
    readonly line: string;
    readonly shapeSafe?: boolean;
    readonly detail?: unknown;
    readonly compose: (ctx: BeatWriteContext, preview: BeatPreviewer) => Promise<BeatComposeResult> | BeatComposeResult;
    /**
     * 合进栈顶那一步，不另占一步（拆完单独去掉一处设定变化）：给那一步的修订号，它已经不在栈顶时照常另记一步。重做只重放那一步，
     * 所以调用方要让它的 `compose` 也不再写去掉的那处。
     */
    readonly foldInto?: string;
    /** 写入成功后额外清理已删拍/场的摆放（输出 5、9、22）。 */
    readonly prunePlacement?: (ok: BeatComposeOk, ids: Readonly<Record<string, string>>) => {readonly removeBeatIds?: readonly string[]; readonly removeSceneIds?: readonly string[]} | null;
}

export type WorldWriteOutcome =
    | {readonly ok: true; readonly noop?: true; readonly revisionId?: string; readonly ids: Readonly<Record<string, string>>; readonly receipt: BeatReceipt; readonly createdId?: string}
    | {readonly ok: false; readonly reason: string; readonly code: string; readonly failure: unknown};

export interface PlacementWriteRequest {
    readonly label: string;
    readonly origin: BeatSurfaceOrigin;
    readonly detail?: unknown;
    readonly mutate: (current: CanvasPlacementData) => CanvasPlacementData;
}

export interface BinderWriteRequest {
    readonly label: string;
    readonly origin: BeatSurfaceOrigin;
    readonly chapterId?: string;
    readonly chapterIds?: readonly string[];
    readonly detail?: unknown;
    readonly run: (client: PlotAuthorClient) => Promise<CanonResult<BinderMutationResult>>;
}

export type BinderWriteOutcome =
    | {readonly ok: true; readonly chapterId?: string; readonly chapterIds?: readonly string[]; readonly volumeId?: string; readonly noop?: boolean}
    | {readonly ok: false; readonly code: string; readonly reason: string; readonly partial?: boolean};

export interface EditWindowState {
    readonly open: boolean;
    readonly owner: BeatSurfaceOrigin | null;
    readonly focusField: "text" | "time" | null;
    readonly token: number;
}

export interface PlotBeatsSharedStore {
    /** 当前已加载的世界快照。 */
    readonly snapshot: Readonly<ShallowRef<WorldBeatsSnapshot | null>>;
    readonly loading: Readonly<ShallowRef<boolean>>;
    readonly error: Readonly<ShallowRef<CanonFailure | null>>;
    readonly busy: ComputedRef<boolean>;
    readonly connection: CanonReads["connection"];
    readonly writeBlocked: ComputedRef<Text | null>;
    /** 每次有结构变化的快照加载/写入后递增（只改字、只改讲述的 shapeSafe 写入不递增，避免因果网无谓重排）。 */
    readonly shapeVersion: Readonly<ShallowRef<number>>;
    /** 任意快照变更都递增（用于响应式刷新视图投影）。 */
    readonly dataRevision: Readonly<ShallowRef<number>>;
    /** 共用选中。 */
    readonly selection: Readonly<ShallowRef<SharedBeatSelection>>;
    /** 撤销与重做栈（只读视图，最多 100 步）。 */
    readonly past: Readonly<ShallowRef<readonly UndoStep[]>>;
    readonly future: Readonly<ShallowRef<readonly UndoStep[]>>;
    /** 状态行当前提示。 */
    readonly notice: Readonly<ShallowRef<StatusNotice | null>>;
    /** 章卷成对写或撤销有一边失败时的可关闭顶部横幅（plot.chapter-arrange 输出 20）。 */
    readonly pairBanner: Readonly<ShallowRef<string | null>>;
    /** 正在执行成对写/改章操作的章 id 集合（列头显示“正在改”并暂停该章拖动与改名）。 */
    readonly pendingChapterOps: Readonly<ShallowRef<ReadonlySet<string>>>;
    /** 共用编辑一拍窗口的停靠归属与焦点目标。 */
    readonly editWindow: Readonly<ShallowRef<EditWindowState>>;
    /** 章节编排标签是否正打开（供编辑一拍“讲述”一栏决定章是否可点跳转；由 t60 登记）。 */
    readonly arrangeOpen: Readonly<ShallowRef<boolean>>;
    /** 命令 `nbook.plot.open-causal-net({beat})` 传入的待跳拍。 */
    readonly pendingBeatJump: Readonly<ShallowRef<{readonly beatId: string; readonly token: number} | null>>;
    /** 命令 `nbook.plot.open-arrange({chapter})` 传入的待跳章。 */
    readonly pendingChapterJump: Readonly<ShallowRef<{readonly chapterId: string; readonly token: number} | null>>;
    /** 会话内“不再提示合成一场”的拍对。 */
    readonly dismissedJoinPairs: Readonly<ShallowRef<readonly (readonly [string, string])[]>>;

    /** 确保已拉取最新快照；已加载且版本最新时复用。 */
    ensureLoaded(force?: boolean): Promise<CanonResult<WorldBeatsSnapshot>>;
    /** 强制重试加载（读取失败点“重试”时用）。 */
    retry(): Promise<void>;
    /** 取得指定世界线的浏览器 `CanonReadView`（供 `core/beats/` 函数调用）。 */
    canonView(line?: string): CanonReadView | null;
    /** 取得指定世界线投影出的 `BeatState`（含后端手摆与会话内忽略合成拍对）。 */
    beatState(line?: string): BeatState | null;
    /** 创建传给 `core/beats/` 异步组合函数的 `BeatPreviewer`（走 `canonRead("preview")`）。 */
    createPreviewer(): BeatPreviewer;

    /** 更新共用选中。 */
    select(beatId: string | null, from: string, tellingId?: string | null, force?: boolean): void;
    /** 清空共用选中并关掉编辑一拍窗口（Esc、点空白、选整场/整卡/整章）。 */
    clearSelection(from: string): void;

    /** 打开编辑一拍窗口并归属到指定标签（若另一标签开着则移过来）。 */
    openBeatEditor(owner: BeatSurfaceOrigin, beatId: string, focusField?: "text" | "time"): void;
    closeBeatEditor(): void;

    /** 排队执行一次世界写入（经 `core/beats/` 组合 + `reads.write("publish")`），成功入撤销栈。 */
    runWorldWrite(req: WorldWriteRequest): Promise<WorldWriteOutcome>;
    /** 排队执行一次画布摆放持久化写入（`nbook.plot/beats`），成功入撤销栈。 */
    runPlacementWrite(req: PlacementWriteRequest): Promise<{readonly ok: true} | {readonly ok: false; readonly reason: string}>;
    /** 排队执行一次活页夹章卷写入（新建/改名/调序章卷、删空卷），成功入撤销栈。 */
    runBinderWrite(req: BinderWriteRequest): Promise<BinderWriteOutcome>;
    /** 排队执行成对删章（先检正文与生效正文讲述 -> 先删世界里该章细纲/失联讲述 -> 再删活页夹；撤销按相反顺序补偿）。 */
    deleteChapterPaired(chapterId: string, origin: BeatSurfaceOrigin, detail?: unknown): Promise<BinderWriteOutcome>;
    /** 撤销一步（真实还原世界修订或写回旧摆放/活页夹；`has-dependents` 等被拒时拿下栈顶并给带操作提示）。 */
    undo(callerOrigin: BeatSurfaceOrigin): Promise<boolean>;
    /** 重做一步。 */
    redo(callerOrigin: BeatSurfaceOrigin): Promise<boolean>;
    onHistory(listener: HistoryEventListener): () => void;

    /** 发一条状态行提示（普通提示自动淡出，带 action 的留到点击或下一次操作）。 */
    showNotice(text: string, options?: {readonly tone?: "info" | "warn"; readonly action?: {readonly label: string; readonly run: () => void}}): void;
    clearNotice(id?: number): void;
    clearPairBanner(): void;
    /** 登记打开修订详情页的回调（撤销遇到 `has-dependents` 时“看那次修订”用）。 */
    setOpenRevisionHandler(handler: ((revisionId: string) => void) | null): void;
    /** 记录一对不再提示合成一场的拍对。 */
    dismissJoinPair(a: string, b: string): void;
    /** 外部命令要求因果网跳到某一拍。 */
    requestBeatJump(beatId: string): void;
    consumeBeatJump(token: number): void;
    /** 外部命令要求章节编排滚到某一章。 */
    requestChapterJump(chapterId: string): void;
    consumeChapterJump(token: number): void;
    /** 供 t60 章节编排登记/注销激活态。 */
    setArrangeOpen(open: boolean): void;
    /** 释放 watcher 与定时器。 */
    dispose(): void;
}

const MAX_UNDO_STEPS = 100;

/** 历法、第 1 天与词表的内容：两份快照里它们相同，算出的时间就相同。 */
export const timeKeyOf = (value: Pick<WorldBeatsSnapshot, "calendar" | "dayOne" | "fuzzy">): string => JSON.stringify([value.calendar, value.dayOne ?? null, value.fuzzy]);

export function createPlotBeatsSharedStore(
    reads: CanonReads,
    client: PlotAuthorClient,
    options: {readonly openRevision?: (revisionId: string) => void} = {},
): PlotBeatsSharedStore {
    const snapshot = shallowRef<WorldBeatsSnapshot | null>(null);
    const loading = shallowRef(false);
    const error = shallowRef<CanonFailure | null>(null);
    const pendingWrites = shallowRef(0);
    const shapeVersion = shallowRef(1);
    const dataRevision = shallowRef(0);
    const selection = shallowRef<SharedBeatSelection>({beatId: null, tellingId: null, from: "", token: 0});
    const past = shallowRef<readonly UndoStep[]>([]);
    const future = shallowRef<readonly UndoStep[]>([]);
    const notice = shallowRef<StatusNotice | null>(null);
    const pairBanner = shallowRef<string | null>(null);
    const pendingChapterOps = shallowRef<ReadonlySet<string>>(new Set());
    const editWindow = shallowRef<EditWindowState>({open: false, owner: null, focusField: null, token: 0});
    const arrangeOpen = shallowRef(false);
    const pendingBeatJump = shallowRef<{readonly beatId: string; readonly token: number} | null>(null);
    const pendingChapterJump = shallowRef<{readonly chapterId: string; readonly token: number} | null>(null);
    const dismissedJoinPairs = shallowRef<readonly (readonly [string, string])[]>([]);

    const historyListeners = new Set<HistoryEventListener>();
    let openRevisionHandler: ((revisionId: string) => void) | null = options.openRevision ?? null;
    let queueTail: Promise<unknown> = Promise.resolve();
    let inflightLoad: Promise<CanonResult<WorldBeatsSnapshot>> | null = null;
    let nextNoticeId = 0;
    let stickyNotice: StatusNotice | null = null;
    let noticeTimer: ReturnType<typeof setTimeout> | null = null;
    /** 若下一次版本刷新的触发源是本窗口标记了 `shapeSafe` 的写入，跳过 `shapeVersion` 递增。 */
    let skipShapeBumpForVersion: number | null = null;

    function clearNoticeTimer() {
        if (noticeTimer !== null) {
            clearTimeout(noticeTimer);
            noticeTimer = null;
        }
    }

    function showNotice(
        text: string,
        opts: {readonly tone?: "info" | "warn"; readonly action?: {readonly label: string; readonly run: () => void}} = {},
    ): void {
        clearNoticeTimer();
        const item: StatusNotice = {
            id: ++nextNoticeId,
            text,
            tone: opts.tone ?? "info",
            ...(opts.action === undefined ? {} : {action: opts.action}),
        };
        notice.value = item;
        if (item.action) {
            stickyNotice = item;
        } else {
            // 新消息几秒后淡出；若有带操作的旧提示，淡出后回来（plot.beat-editor 输出 10）
            const currentId = item.id;
            noticeTimer = setTimeout(() => {
                if (notice.value?.id !== currentId) return;
                notice.value = stickyNotice;
            }, 3400);
        }
    }

    function clearNotice(id?: number): void {
        if (id !== undefined && notice.value?.id !== id) return;
        clearNoticeTimer();
        stickyNotice = null;
        notice.value = null;
    }

    function dropStickyOnNextUserAction() {
        stickyNotice = null;
        if (notice.value?.action) notice.value = null;
    }

    function resetAllForProjectChange() {
        snapshot.value = null;
        error.value = null;
        past.value = [];
        future.value = [];
        selection.value = {beatId: null, tellingId: null, from: "reset", token: selection.value.token + 1};
        editWindow.value = {open: false, owner: null, focusField: null, token: editWindow.value.token + 1};
        dismissedJoinPairs.value = [];
        pairBanner.value = null;
        pendingChapterOps.value = new Set();
        clearNotice();
    }

    function markChaptersPending(ids: readonly (string | undefined)[], active: boolean) {
        const valid = ids.filter((id): id is string => Boolean(id));
        if (valid.length === 0) return;
        const next = new Set(pendingChapterOps.value);
        for (const id of valid) {
            if (active) next.add(id);
            else next.delete(id);
        }
        pendingChapterOps.value = next;
    }

    function markChapterPending(chapterId: string | undefined, active: boolean) {
        markChaptersPending([chapterId], active);
    }

    function reconcileSelectionAfterSnapshot(next: WorldBeatsSnapshot) {
        const curBeat = selection.value.beatId;
        if (curBeat === null) return;
        const view = createBrowserCanonReadView(next, MAIN_LINE);
        const stillLive = next.changes.some((c) => c.id === curBeat && c.status !== "undone");
        const isDiscarded = stillLive && !view.changes({discarded: false}).some((c) => c.id === curBeat);
        if (!stillLive || isDiscarded) {
            selection.value = {beatId: null, tellingId: null, from: "reconcile", token: selection.value.token + 1};
            if (editWindow.value.open) {
                editWindow.value = {open: false, owner: null, focusField: null, token: editWindow.value.token + 1};
            }
        }
    }

    async function ensureLoaded(force = false): Promise<CanonResult<WorldBeatsSnapshot>> {
        if (reads.connection.value === "no-project") {
            return {ok: false, failure: {code: "no-project"}};
        }
        const knownVersion = reads.version.value;
        if (!force && snapshot.value !== null && (knownVersion === null || snapshot.value.version === knownVersion)) {
            return {ok: true, value: snapshot.value};
        }
        if (inflightLoad !== null && !force) return inflightLoad;

        loading.value = snapshot.value === null;
        let currentRun: Promise<CanonResult<WorldBeatsSnapshot>> | null = null;
        const run = (async (): Promise<CanonResult<WorldBeatsSnapshot>> => {
            try {
                const res = await fetchWorldBeatsSnapshot(client);
                if (!res.ok) {
                    error.value = res.failure;
                    return res;
                }
                const prevVersion = snapshot.value?.version ?? null;
                const timeChanged = snapshot.value !== null && timeKeyOf(snapshot.value) !== timeKeyOf(res.value);
                snapshot.value = res.value;
                error.value = null;
                dataRevision.value += 1;
                if (prevVersion !== res.value.version) {
                    if (skipShapeBumpForVersion !== null && skipShapeBumpForVersion === res.value.version) {
                        skipShapeBumpForVersion = null;
                    } else {
                        shapeVersion.value += 1;
                    }
                } else if (timeChanged) {
                    // 改历法不产生修订、版本不变，但每一拍算出的时间都可能变
                    shapeVersion.value += 1;
                }
                reconcileSelectionAfterSnapshot(res.value);
                return res;
            } catch (err) {
                const failure: CanonFailure = {code: "external-failed", detail: err instanceof Error ? err.message : String(err)};
                error.value = failure;
                return {ok: false, failure};
            } finally {
                loading.value = false;
                if (inflightLoad === currentRun) inflightLoad = null;
            }
        })();
        currentRun = run;
        inflightLoad = run;
        return run;
    }

    async function retry(): Promise<void> {
        await reads.retry();
        await ensureLoaded(true);
    }

    // 监听窗口世界版本与连接状态：世界更新自动重读，解绑项目清空状态
    const stopVersionWatch = watch(
        () => reads.version.value,
        (nextVersion, prevVersion) => {
            if (nextVersion === null) return;
            if (snapshot.value === null) return;
            if (nextVersion !== snapshot.value.version || nextVersion !== prevVersion) {
                void ensureLoaded(true);
            }
        },
    );
    // 章名、卷名、默认方案名在读进来时按界面语言写成字：换语言后重读一次
    const stopLocaleWatch = watch(beatLocale, () => {
        if (snapshot.value !== null) void ensureLoaded(true);
    });
    // 历法、第 1 天与词表是作品设置，改了不产生修订、版本不变：另读一份，内容与快照里的不同就重读
    const calendarScope = effectScope(true);
    calendarScope.run(() => {
        const calendar = reads.useRead("time", () => (snapshot.value === null ? null : {query: {kind: "calendar"}}));
        watch(
            () => {
                const read = calendar.value;
                const answer = read === null || read.stale || read.data === undefined ? null : calendarAnswerOf(read.data.answer);
                return answer === null ? null : timeKeyOf({calendar: answer.calendar, ...(answer.dayOne === undefined ? {} : {dayOne: answer.dayOne}), fuzzy: {words: answer.words, approx: answer.approx}});
            },
            (key) => {
                if (key !== null && snapshot.value !== null && key !== timeKeyOf(snapshot.value)) void ensureLoaded(true);
            },
        );
    });
    const stopConnWatch = watch(
        () => reads.connection.value,
        (conn, prev) => {
            if (conn === "no-project") {
                resetAllForProjectChange();
            } else if (conn === "online" && prev !== "online" && snapshot.value !== null) {
                void ensureLoaded(true);
            }
        },
    );

    function enqueue<T>(work: () => Promise<T>): Promise<T> {
        pendingWrites.value += 1;
        const job = queueTail.then(async () => {
            try {
                return await work();
            } finally {
                pendingWrites.value = Math.max(0, pendingWrites.value - 1);
            }
        });
        queueTail = job.then(() => undefined, () => undefined);
        return job;
    }

    function createPreviewer(): BeatPreviewer {
        return async (request: WriteRequest) => client.canonRead("preview", {request});
    }

    function canonView(line = MAIN_LINE): CanonReadView | null {
        if (snapshot.value === null) return null;
        return createBrowserCanonReadView(snapshot.value, line);
    }

    function beatState(line = MAIN_LINE): BeatState | null {
        if (snapshot.value === null) return null;
        return projectToBeatState(snapshot.value, line, dismissedJoinPairs.value);
    }

    function pushUndo(step: UndoStep) {
        past.value = [...past.value.slice(-(MAX_UNDO_STEPS - 1)), step];
        future.value = [];
    }

    function notifyHistory(kind: "undo" | "redo", step: UndoStep, callerOrigin: BeatSurfaceOrigin) {
        for (const listener of [...historyListeners]) listener(kind, step, callerOrigin);
    }

    async function runWorldWrite(req: WorldWriteRequest): Promise<WorldWriteOutcome> {
        dropStickyOnNextUserAction();
        return enqueue(async (): Promise<WorldWriteOutcome> => {
            const loaded = await ensureLoaded();
            if (!loaded.ok) {
                return {ok: false, code: loaded.failure.code, reason: formatBeatFailure(loaded.failure, snapshot.value), failure: loaded.failure};
            }
            const cur = loaded.value;
            const view = createBrowserCanonReadView(cur, req.line);
            const ctx: BeatWriteContext = {
                view,
                chapters: cur.chapters.map((c) => c.id),
                by: {kind: "author"},
                baseVersion: cur.version,
            };
            const composed = await req.compose(ctx, createPreviewer());
            if (!composed.ok) {
                return {ok: false, code: composed.code, reason: formatBeatFailure(composed, cur), failure: composed};
            }
            if (composed.receipt.noop || composed.puts.length === 0) {
                return {ok: true, noop: true, ids: {}, receipt: composed.receipt};
            }
            const request: WriteRequest = {
                requestId: `plot-beats-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                title: req.label,
                baseVersion: cur.version,
                puts: composed.puts,
                ...(composed.adjust === undefined ? {} : {adjust: composed.adjust}),
            };
            const published = await reads.write("publish", {request});
            if (!published.ok) {
                // 版本冲突或调整不匹配时重拉快照，让界面拿到最新版本
                if (published.failure.code === "version-conflict" || published.failure.code === "adjust-mismatch") {
                    await ensureLoaded(true);
                }
                return {ok: false, code: published.failure.code, reason: formatBeatFailure(published.failure, snapshot.value), failure: published.failure};
            }

            if (req.shapeSafe === true) {
                skipShapeBumpForVersion = published.value.version;
            }

            // 若操作删了拍或合/散了场，同步清理后端摆放
            const prune = req.prunePlacement?.(composed, published.value.ids) ?? null;
            if (prune && ((prune.removeBeatIds?.length ?? 0) > 0 || (prune.removeSceneIds?.length ?? 0) > 0)) {
                await client.beats("prunePlacement", {
                    ...(prune.removeBeatIds ? {removeBeatIds: [...prune.removeBeatIds]} : {}),
                    ...(prune.removeSceneIds ? {removeSceneIds: [...prune.removeSceneIds]} : {}),
                });
            }

            await ensureLoaded(true);

            const top = past.value.at(-1);
            if (req.foldInto !== undefined && top?.kind === "world" && top.revisionId === req.foldInto) {
                past.value = [...past.value.slice(0, -1), {...top, folded: [...(top.folded ?? []), published.value.revision]}];
                return {ok: true, revisionId: published.value.revision, ids: published.value.ids, receipt: composed.receipt};
            }
            pushUndo({
                kind: "world",
                label: req.label,
                origin: req.origin,
                shapeSafe: req.shapeSafe === true,
                line: req.line,
                revisionId: published.value.revision,
                detail: req.detail,
                replay: req.compose,
                ...(prune ? {pruneAfter: prune} : {}),
            });

            return {
                ok: true,
                revisionId: published.value.revision,
                ids: published.value.ids,
                receipt: composed.receipt,
                ...(composed.createdId === undefined ? {} : {createdId: composed.createdId}),
            };
        });
    }

    async function runPlacementWrite(req: PlacementWriteRequest): Promise<{readonly ok: true} | {readonly ok: false; readonly reason: string}> {
        dropStickyOnNextUserAction();
        return enqueue(async () => {
            const loaded = await ensureLoaded();
            if (!loaded.ok) {
                return {ok: false, reason: formatBeatFailure(loaded.failure, snapshot.value)};
            }
            const before = loaded.value.placement;
            const next = req.mutate(before);
            const saved = await client.beats("savePlacement", {placement: next});
            if (!saved.ok) {
                return {ok: false, reason: formatBeatFailure(saved.failure, snapshot.value)};
            }
            if (snapshot.value !== null) {
                snapshot.value = {...snapshot.value, placement: saved.value.placement};
                dataRevision.value += 1;
                shapeVersion.value += 1;
            }
            pushUndo({
                kind: "placement",
                label: req.label,
                origin: req.origin,
                before,
                after: saved.value.placement,
                detail: req.detail,
            });
            return {ok: true};
        });
    }

    async function runBinderWrite(req: BinderWriteRequest): Promise<BinderWriteOutcome> {
        dropStickyOnNextUserAction();
        const pendingIds = req.chapterIds ?? (req.chapterId === undefined ? [] : [req.chapterId]);
        markChaptersPending(pendingIds, true);
        return enqueue(async (): Promise<BinderWriteOutcome> => {
            try {
                const res = await req.run(client);
                if (!res.ok) {
                    return {ok: false, code: res.failure.code, reason: formatBeatFailure(res.failure, snapshot.value)};
                }
                if (res.value.noop === true) {
                    return {
                        ok: true,
                        noop: true,
                        ...(res.value.chapterId === undefined ? {} : {chapterId: res.value.chapterId}),
                        ...(res.value.chapterIds === undefined ? {} : {chapterIds: res.value.chapterIds}),
                        ...(res.value.volumeId === undefined ? {} : {volumeId: res.value.volumeId}),
                    };
                }
                const prevVersion = snapshot.value?.version ?? null;
                if (prevVersion !== null) skipShapeBumpForVersion = prevVersion + 1;
                await ensureLoaded(true);
                if (skipShapeBumpForVersion !== null && snapshot.value?.version !== skipShapeBumpForVersion) {
                    skipShapeBumpForVersion = null;
                }
                const autoDetail = req.detail !== undefined
                    ? req.detail
                    : res.value.chapterIds !== undefined
                        ? {chapters: res.value.chapterIds}
                        : res.value.chapterId !== undefined
                            ? {chapter: res.value.chapterId}
                            : undefined;
                pushUndo({
                    kind: "binder",
                    label: req.label,
                    origin: req.origin,
                    binder: {
                        beforeXml: res.value.beforeXml,
                        afterXml: res.value.afterXml,
                        ...(res.value.fileUndo === undefined ? {} : {fileUndo: res.value.fileUndo}),
                        ...(res.value.fileRedo === undefined ? {} : {fileRedo: res.value.fileRedo}),
                    },
                    ...(autoDetail === undefined ? {} : {detail: autoDetail}),
                });
                return {
                    ok: true,
                    ...(res.value.chapterId === undefined ? {} : {chapterId: res.value.chapterId}),
                    ...(res.value.chapterIds === undefined ? {} : {chapterIds: res.value.chapterIds}),
                    ...(res.value.volumeId === undefined ? {} : {volumeId: res.value.volumeId}),
                };
            } finally {
                markChaptersPending(pendingIds, false);
            }
        });
    }

    async function deleteChapterPaired(chapterId: string, origin: BeatSurfaceOrigin, detail?: unknown): Promise<BinderWriteOutcome> {
        dropStickyOnNextUserAction();
        markChapterPending(chapterId, true);
        return enqueue(async (): Promise<BinderWriteOutcome> => {
            try {
                // 0. 预检：活页夹侧确认该章存在、无正文且无生效正文讲述（plot.beats 输出 17）
                const check = await client.beats("checkChapterDeletable", {chapterId});
                if (!check.ok) {
                    return {ok: false, code: check.failure.code, reason: formatBeatFailure(check.failure, snapshot.value)};
                }

                // 1. 世界侧优先：在一次修订里去掉这一章上的细纲讲述与失联正文讲述
                const loaded = await ensureLoaded();
                if (!loaded.ok) {
                    return {ok: false, code: loaded.failure.code, reason: formatBeatFailure(loaded.failure, snapshot.value)};
                }
                const cur = loaded.value;
                const replay = (ctx: BeatWriteContext) => composeClearChapterTellings(ctx, chapterId);
                const composed = replay({
                    view: createBrowserCanonReadView(cur, MAIN_LINE),
                    chapters: cur.chapters.map((c) => c.id),
                    by: {kind: "author"},
                    baseVersion: cur.version,
                });
                if (!composed.ok) {
                    return {ok: false, code: composed.code, reason: formatBeatFailure(composed, cur)};
                }

                let worldRevisionId: string | undefined;
                if (!composed.receipt.noop && composed.puts.length > 0) {
                    const published = await reads.write("publish", {
                        request: {
                            requestId: `plot-del-ch-${crypto.randomUUID()}`,
                            by: {kind: "author"},
                            what: "edit",
                            title: bt("deleteChapterClearTellings"),
                            baseVersion: cur.version,
                            puts: composed.puts,
                        },
                    });
                    if (!published.ok) {
                        if (published.failure.code === "version-conflict") await ensureLoaded(true);
                        return {ok: false, code: published.failure.code, reason: formatBeatFailure(published.failure, snapshot.value)};
                    }
                    worldRevisionId = published.value.revision;
                    skipShapeBumpForVersion = published.value.version;
                }

                // 2. 活页夹侧删除章与空白文件
                const deleted = await client.beats("deleteChapter", {chapterId});
                if (!deleted.ok) {
                    const reason = formatBeatFailure(deleted.failure, snapshot.value);
                    await ensureLoaded(true);
                    if (worldRevisionId !== undefined) {
                        // plot.beats 输出 17 与失败表：不自动重试，只记已成功的世界那一边进撤销栈并提示横幅
                        pushUndo({
                            kind: "binder",
                            label: bt("deleteChapterClearTellings"),
                            origin,
                            worldRevisionId,
                            worldFirst: true,
                            worldReplay: replay,
                            detail,
                        });
                        pairBanner.value = bt("thisChaptersTellingsWereRemoved", {reason});
                        return {ok: false, code: deleted.failure.code, reason, partial: true};
                    }
                    return {ok: false, code: deleted.failure.code, reason};
                }

                const prevVer = snapshot.value?.version ?? null;
                if (prevVer !== null) skipShapeBumpForVersion = prevVer + (worldRevisionId ? 2 : 1);
                await ensureLoaded(true);
                pushUndo({
                    kind: "binder",
                    label: bt("deleteChapter"),
                    origin,
                    ...(worldRevisionId === undefined ? {} : {worldRevisionId, worldFirst: true, worldReplay: replay}),
                    binder: {
                        beforeXml: deleted.value.beforeXml,
                        afterXml: deleted.value.afterXml,
                        ...(deleted.value.fileUndo === undefined ? {} : {fileUndo: deleted.value.fileUndo}),
                        ...(deleted.value.fileRedo === undefined ? {} : {fileRedo: deleted.value.fileRedo}),
                    },
                    detail,
                });
                return {ok: true, chapterId};
            } finally {
                markChapterPending(chapterId, false);
            }
        });
    }

    async function formatBlockedUndoNotice(step: UndoStep, failure: CanonFailure): Promise<StatusNotice> {
        const dependents = (failure as {readonly dependents?: readonly string[]}).dependents;
        const blockedBy = (failure as {readonly blockedBy?: string}).blockedBy;
        const blockerId = (Array.isArray(dependents) && dependents.length > 0 ? dependents[0] : undefined) ?? (typeof blockedBy === "string" ? blockedBy : undefined);
        let blockerDesc = "";
        if (blockerId) {
            const rev = await client.canonRead("revision", {id: blockerId});
            if (rev.ok && rev.value.revision) {
                const r = rev.value.revision;
                const who = r.by.kind === "agent" ? "Agent" : r.by.kind === "author" ? bt("author") : r.by.kind;
                blockerDesc = bt("blockedByFrom", {who, title: r.title});
            } else {
                blockerDesc = bt("blockedByRevision", {blockerId});
            }
        }
        const reason = blockerDesc || formatBeatFailure(failure, snapshot.value);
        return {
            id: ++nextNoticeId,
            text: bt("couldntUndo", {label: step.label, reason}),
            tone: "warn",
            ...(blockerId && openRevisionHandler ? {action: {label: bt("seeThatRevision"), run: () => openRevisionHandler?.(blockerId)}} : {}),
        };
    }

    async function undo(callerOrigin: BeatSurfaceOrigin): Promise<boolean> {
        return enqueue(async () => {
            const step = past.value.at(-1);
            if (!step) return false;
            past.value = past.value.slice(0, -1);

            if (step.kind === "placement") {
                const saved = await client.beats("savePlacement", {placement: step.before});
                if (!saved.ok) {
                    showNotice(bt("couldntUndo", {label: step.label, reason: formatBeatFailure(saved.failure, snapshot.value)}), {tone: "warn"});
                    return false;
                }
                if (snapshot.value !== null) {
                    snapshot.value = {...snapshot.value, placement: saved.value.placement};
                    dataRevision.value += 1;
                    shapeVersion.value += 1;
                }
                future.value = [step, ...future.value];
                notifyHistory("undo", step, callerOrigin);
                const prefix = step.origin === callerOrigin ? bt("undone") : bt("undo", {value: ORIGIN_LABEL[step.origin]});
                showNotice(bt("text2", {code: prefix, detail: step.label}));
                return true;
            }

            if (step.kind === "binder") {
                // plot.beats 输出 17：撤销按与写入相反的顺序补偿（先恢活页夹，再还原世界修订）；一边失败时停下并写清状态
                if (step.binder !== undefined) {
                    const restored = await client.beats("restoreBinder", {
                        xml: step.binder.beforeXml,
                        ...(step.binder.fileUndo === undefined ? {} : {fileOp: step.binder.fileUndo}),
                    });
                    if (!restored.ok) {
                        const reason = formatBeatFailure(restored.failure, snapshot.value);
                        pairBanner.value = step.worldRevisionId
                            ? bt("whileUndoingTheBinderCouldntGo", {label: step.label, reason})
                            : bt("whileUndoingTheBinderCouldntGo2", {label: step.label, reason});
                        showNotice(bt("couldntUndo", {label: step.label, reason}), {tone: "warn"});
                        return false;
                    }
                }
                if (step.worldRevisionId !== undefined) {
                    const reverted = await reads.write("revert", {
                        revision: step.worldRevisionId,
                        withDependents: false,
                        requestId: `plot-undo-pair-${crypto.randomUUID()}`,
                        by: {kind: "author"},
                        title: bt("undone2", {label: step.label}),
                    });
                    if (!reverted.ok) {
                        await ensureLoaded(true);
                        const blockedNotice = await formatBlockedUndoNotice(step, reverted.failure);
                        if (step.binder !== undefined) {
                            pairBanner.value = bt("whileUndoingTheChapterCameBack", {label: step.label, formatBeatFailure: formatBeatFailure(reverted.failure, snapshot.value)});
                        }
                        showNotice(blockedNotice.text, {tone: "warn", ...(blockedNotice.action ? {action: blockedNotice.action} : {})});
                        return false;
                    }
                    skipShapeBumpForVersion = reverted.value.version;
                }
                await ensureLoaded(true);
                future.value = [step, ...future.value];
                notifyHistory("undo", step, callerOrigin);
                const prefix = step.origin === callerOrigin ? bt("undone") : bt("undo", {value: ORIGIN_LABEL[step.origin]});
                showNotice(bt("text2", {code: prefix, detail: step.label}));
                return true;
            }

            const revert = (withDependents: boolean) => reads.write("revert", {
                revision: step.revisionId,
                withDependents,
                requestId: `plot-undo-${crypto.randomUUID()}`,
                by: {kind: "author"},
                title: bt("undone2", {label: step.label}),
            });
            let reverted = await revert(false);
            // 接着它改的只有合进这一步的几次，才连着一起还原；有别处写的就照常拒绝，不把别人的也收回去。
            const dependents = reverted.ok || step.folded === undefined ? undefined : (reverted.failure as {readonly dependents?: readonly string[]}).dependents;
            if (dependents !== undefined && dependents.length > 0 && dependents.every((id) => step.folded!.includes(id))) reverted = await revert(true);
            if (!reverted.ok) {
                // plot.beat-editor 输出 4：还原被拒时从撤销栈顶拿下、不进重做栈，给带操作的状态行提示
                const blockedNotice = await formatBlockedUndoNotice(step, reverted.failure);
                showNotice(blockedNotice.text, {tone: "warn", ...(blockedNotice.action ? {action: blockedNotice.action} : {})});
                return false;
            }
            if (step.shapeSafe) skipShapeBumpForVersion = reverted.value.version;
            await ensureLoaded(true);
            future.value = [step, ...future.value];
            notifyHistory("undo", step, callerOrigin);
            const prefix = step.origin === callerOrigin ? bt("undone") : bt("undo", {value: ORIGIN_LABEL[step.origin]});
            showNotice(bt("text2", {code: prefix, detail: step.label}));
            return true;
        });
    }

    async function redo(callerOrigin: BeatSurfaceOrigin): Promise<boolean> {
        return enqueue(async () => {
            const step = future.value[0];
            if (!step) return false;
            future.value = future.value.slice(1);

            if (step.kind === "placement") {
                const saved = await client.beats("savePlacement", {placement: step.after});
                if (!saved.ok) {
                    showNotice(bt("couldntRedo", {label: step.label, formatBeatFailure: formatBeatFailure(saved.failure, snapshot.value)}), {tone: "warn"});
                    return false;
                }
                if (snapshot.value !== null) {
                    snapshot.value = {...snapshot.value, placement: saved.value.placement};
                    dataRevision.value += 1;
                    shapeVersion.value += 1;
                }
                past.value = [...past.value.slice(-(MAX_UNDO_STEPS - 1)), step];
                notifyHistory("redo", step, callerOrigin);
                showNotice(bt("redone", {label: step.label}));
                return true;
            }

            if (step.kind === "binder") {
                let nextWorldRevisionId = step.worldRevisionId;
                if (step.worldFirst && step.worldReplay !== undefined) {
                    const loaded = await ensureLoaded();
                    if (!loaded.ok) {
                        showNotice(bt("couldntRedo", {label: step.label, formatBeatFailure: formatBeatFailure(loaded.failure, snapshot.value)}), {tone: "warn"});
                        return false;
                    }
                    const composed = await step.worldReplay({
                        view: createBrowserCanonReadView(loaded.value, MAIN_LINE),
                        chapters: loaded.value.chapters.map((c) => c.id),
                        by: {kind: "author"},
                        baseVersion: loaded.value.version,
                    }, createPreviewer());
                    if (!composed.ok) {
                        showNotice(bt("couldntRedo", {label: step.label, formatBeatFailure: formatBeatFailure(composed, loaded.value)}), {tone: "warn"});
                        return false;
                    }
                    if (!composed.receipt.noop && composed.puts.length > 0) {
                        const published = await reads.write("publish", {
                            request: {
                                requestId: `plot-redo-pair-${crypto.randomUUID()}`,
                                by: {kind: "author"},
                                what: "edit",
                                title: step.label,
                                baseVersion: loaded.value.version,
                                puts: composed.puts,
                            },
                        });
                        if (!published.ok) {
                            showNotice(bt("couldntRedo", {label: step.label, formatBeatFailure: formatBeatFailure(published.failure, snapshot.value)}), {tone: "warn"});
                            return false;
                        }
                        nextWorldRevisionId = published.value.revision;
                        skipShapeBumpForVersion = published.value.version;
                    }
                }
                if (step.binder !== undefined) {
                    const redone = await client.beats("restoreBinder", {
                        xml: step.binder.afterXml,
                        ...(step.binder.fileRedo === undefined ? {} : {fileOp: step.binder.fileRedo}),
                    });
                    if (!redone.ok) {
                        const reason = formatBeatFailure(redone.failure, snapshot.value);
                        if (step.worldFirst && nextWorldRevisionId) {
                            pairBanner.value = bt("whileRedoingTheTellingsWereRemoved", {label: step.label, reason});
                            past.value = [...past.value.slice(-(MAX_UNDO_STEPS - 1)), {...step, worldRevisionId: nextWorldRevisionId, binder: undefined}];
                        }
                        await ensureLoaded(true);
                        showNotice(bt("couldntRedo", {label: step.label, formatBeatFailure: reason}), {tone: "warn"});
                        return false;
                    }
                }
                await ensureLoaded(true);
                const nextStep: UndoStep = {...step, ...(nextWorldRevisionId === undefined ? {} : {worldRevisionId: nextWorldRevisionId})};
                past.value = [...past.value.slice(-(MAX_UNDO_STEPS - 1)), nextStep];
                notifyHistory("redo", nextStep, callerOrigin);
                showNotice(bt("redone", {label: step.label}));
                return true;
            }

            const loaded = await ensureLoaded();
            if (!loaded.ok) {
                showNotice(bt("couldntRedo", {label: step.label, formatBeatFailure: formatBeatFailure(loaded.failure, snapshot.value)}), {tone: "warn"});
                return false;
            }
            const line = step.line;
            const view = createBrowserCanonReadView(loaded.value, line);
            const composed = await step.replay({view, chapters: loaded.value.chapters.map((c) => c.id), by: {kind: "author"}, baseVersion: loaded.value.version}, createPreviewer());
            if (!composed.ok) {
                showNotice(bt("couldntRedo", {label: step.label, formatBeatFailure: formatBeatFailure(composed, loaded.value)}), {tone: "warn"});
                return false;
            }
            if (composed.puts.length === 0) return true;
            const published = await reads.write("publish", {
                request: {
                    requestId: `plot-redo-${crypto.randomUUID()}`,
                    by: {kind: "author"},
                    what: "edit",
                    title: step.label,
                    baseVersion: loaded.value.version,
                    puts: composed.puts,
                    ...(composed.adjust === undefined ? {} : {adjust: composed.adjust}),
                },
            });
            if (!published.ok) {
                showNotice(bt("couldntRedo", {label: step.label, formatBeatFailure: formatBeatFailure(published.failure, snapshot.value)}), {tone: "warn"});
                return false;
            }
            if (step.shapeSafe) skipShapeBumpForVersion = published.value.version;
            await ensureLoaded(true);
            const {folded: _folded, ...rest} = step;
            const nextStep: UndoStep = {...rest, revisionId: published.value.revision};
            past.value = [...past.value.slice(-(MAX_UNDO_STEPS - 1)), nextStep];
            notifyHistory("redo", nextStep, callerOrigin);
            showNotice(bt("redone", {label: step.label}));
            return true;
        });
    }

    function select(beatId: string | null, from: string, tellingId: string | null = null, force = false): void {
        const cur = selection.value;
        if (!force && cur.beatId === beatId && (tellingId === null || cur.tellingId === tellingId)) return;
        selection.value = {beatId, tellingId: beatId ? tellingId : null, from, token: cur.token + 1};
        if (beatId === null && editWindow.value.open) {
            editWindow.value = {open: false, owner: null, focusField: null, token: editWindow.value.token + 1};
        }
    }

    function clearSelection(from: string): void {
        select(null, from, null, false);
    }

    function openBeatEditor(owner: BeatSurfaceOrigin, beatId: string, focusField: "text" | "time" = "text"): void {
        select(beatId, owner);
        editWindow.value = {open: true, owner, focusField, token: editWindow.value.token + 1};
    }

    function closeBeatEditor(): void {
        if (!editWindow.value.open) return;
        editWindow.value = {open: false, owner: null, focusField: null, token: editWindow.value.token + 1};
    }

    function dismissJoinPair(a: string, b: string): void {
        const key = beatPairKey(a, b);
        if (dismissedJoinPairs.value.some(([x, y]) => beatPairKey(x, y) === key)) return;
        dismissedJoinPairs.value = [...dismissedJoinPairs.value, [a, b]];
        dataRevision.value += 1;
    }

    return {
        snapshot,
        loading,
        error,
        busy: computed(() => pendingWrites.value > 0),
        connection: reads.connection,
        writeBlocked: reads.writeBlocked,
        shapeVersion,
        dataRevision,
        selection,
        past,
        future,
        notice,
        pairBanner,
        pendingChapterOps,
        editWindow,
        arrangeOpen,
        pendingBeatJump,
        pendingChapterJump,
        dismissedJoinPairs,
        ensureLoaded,
        retry,
        canonView,
        beatState,
        createPreviewer,
        select,
        clearSelection,
        openBeatEditor,
        closeBeatEditor,
        runWorldWrite,
        runPlacementWrite,
        runBinderWrite,
        deleteChapterPaired,
        undo,
        redo,
        onHistory: (listener) => {
            historyListeners.add(listener);
            return () => historyListeners.delete(listener);
        },
        showNotice,
        clearNotice,
        clearPairBanner: () => {
            pairBanner.value = null;
        },
        setOpenRevisionHandler: (handler) => {
            openRevisionHandler = handler;
        },
        dismissJoinPair,
        requestBeatJump: (beatId) => {
            pendingBeatJump.value = {beatId, token: (pendingBeatJump.value?.token ?? 0) + 1};
        },
        consumeBeatJump: (token) => {
            if (pendingBeatJump.value?.token === token) pendingBeatJump.value = null;
        },
        requestChapterJump: (chapterId) => {
            pendingChapterJump.value = {chapterId, token: (pendingChapterJump.value?.token ?? 0) + 1};
        },
        consumeChapterJump: (token) => {
            if (pendingChapterJump.value?.token === token) pendingChapterJump.value = null;
        },
        setArrangeOpen: (open) => {
            arrangeOpen.value = open;
        },
        dispose: () => {
            stopVersionWatch();
            stopConnWatch();
            stopLocaleWatch();
            calendarScope.stop();
            clearNoticeTimer();
            historyListeners.clear();
        },
    };
}
