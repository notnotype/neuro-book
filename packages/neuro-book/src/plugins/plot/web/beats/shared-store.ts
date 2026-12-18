/**
 * 因果网图与章节编排共用的窗口级状态、选中、串行写入队列、真修订撤销栈与编辑一拍调度（docs/specs/plot/beat-editor.md）。
 *
 * - 一个工作台窗口绑定一本书共用这一份实例（在 `plot/web/plugin.ts` 中创建，分别传入因果网图 `t59` 与章节编排 `t60`）；
 * - 刷新、关窗或换绑项目时清空撤销栈与选中，关掉单个标签不清空（时序与寿命）；
 * - 所有世界写入经 `plot/core/beats/` 组合后由 `CanonReads.write("publish", ...)` 发布，撤销经 `CanonReads.write("revert", ...)` 真实还原；
 * - 画布摆放（`plot.beats` 输出 22）经 `nbook.plot/beats` 私有存储持久化，同样进这一个撤销栈，不进世界日志；
 * - 只改字或只改讲述的写入标记 `shapeSafe: true`，复用因果网上一版的 ELK 排版不重排。
 */

import {computed, shallowRef, watch} from "vue";
import type {ComputedRef, ShallowRef} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {CanonReadView, WriteRequest} from "@notnotype/nb-canon/schema";
import type {Text} from "@notnotype/nb-ui/text";

import type {CanonFailure, CanonResult} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import {beatPairKey} from "../../core/beats/read";
import type {BeatComposeOk, BeatComposeResult, BeatPreviewer, BeatReceipt, BeatWriteContext} from "../../core/beats/types";
import type {CanvasPlacementData} from "../../shared/beats";
import type {PlotAuthorClient} from "../author";
import {
    createBrowserCanonReadView,
    fetchWorldBeatsSnapshot,
    formatBeatFailure,
    projectToBeatState,
    type WorldBeatsSnapshot,
} from "./canon-bridge";
import type {BeatState} from "./story-beat-model";

export type BeatSurfaceOrigin = "causal-net" | "chapter-arrange";

export const ORIGIN_LABEL: Readonly<Record<BeatSurfaceOrigin, string>> = {
    "causal-net": "因果网",
    "chapter-arrange": "章节编排",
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
        readonly revisionId: string;
        readonly detail?: unknown;
        /** 重做：在当前最新版本上重放同一编辑意图。 */
        readonly replay: (ctx: BeatWriteContext, preview: BeatPreviewer) => Promise<BeatComposeResult> | BeatComposeResult;
        /** 写完后是否需要顺带清理摆放（如删拍、合/散场）。 */
        readonly pruneAfter?: {readonly removeBeatIds?: readonly string[]; readonly removeSceneIds?: readonly string[]};
    }
    | {
        readonly kind: "placement";
        readonly label: string;
        readonly origin: BeatSurfaceOrigin;
        readonly before: CanvasPlacementData;
        readonly after: CanvasPlacementData;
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
    /** 共用编辑一拍窗口的停靠归属与焦点目标。 */
    readonly editWindow: Readonly<ShallowRef<EditWindowState>>;
    /** 章节编排标签是否正打开（供编辑一拍“讲述”一栏决定章是否可点跳转；由 t60 登记）。 */
    readonly arrangeOpen: Readonly<ShallowRef<boolean>>;
    /** 命令 `nbook.plot.open-causal-net({beat})` 传入的待跳拍。 */
    readonly pendingBeatJump: Readonly<ShallowRef<{readonly beatId: string; readonly token: number} | null>>;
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
    /** 撤销一步（真实还原世界修订或写回旧摆放；`has-dependents` 等被拒时拿下栈顶并给带操作提示）。 */
    undo(callerOrigin: BeatSurfaceOrigin): Promise<boolean>;
    /** 重做一步。 */
    redo(callerOrigin: BeatSurfaceOrigin): Promise<boolean>;
    onHistory(listener: HistoryEventListener): () => void;

    /** 发一条状态行提示（普通提示自动淡出，带 action 的留到点击或下一次操作）。 */
    showNotice(text: string, options?: {readonly tone?: "info" | "warn"; readonly action?: {readonly label: string; readonly run: () => void}}): void;
    clearNotice(id?: number): void;
    /** 登记打开修订详情页的回调（撤销遇到 `has-dependents` 时“看那次修订”用）。 */
    setOpenRevisionHandler(handler: ((revisionId: string) => void) | null): void;
    /** 记录一对不再提示合成一场的拍对。 */
    dismissJoinPair(a: string, b: string): void;
    /** 外部命令要求因果网跳到某一拍。 */
    requestBeatJump(beatId: string): void;
    consumeBeatJump(token: number): void;
    /** 供 t60 章节编排登记/注销激活态。 */
    setArrangeOpen(open: boolean): void;
    /** 释放 watcher 与定时器。 */
    dispose(): void;
}

const MAX_UNDO_STEPS = 100;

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
    const editWindow = shallowRef<EditWindowState>({open: false, owner: null, focusField: null, token: 0});
    const arrangeOpen = shallowRef(false);
    const pendingBeatJump = shallowRef<{readonly beatId: string; readonly token: number} | null>(null);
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
        clearNotice();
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
                snapshot.value = res.value;
                error.value = null;
                dataRevision.value += 1;
                if (prevVersion !== res.value.version) {
                    if (skipShapeBumpForVersion !== null && skipShapeBumpForVersion === res.value.version) {
                        skipShapeBumpForVersion = null;
                    } else {
                        shapeVersion.value += 1;
                    }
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

            pushUndo({
                kind: "world",
                label: req.label,
                origin: req.origin,
                shapeSafe: req.shapeSafe === true,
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

    async function formatBlockedUndoNotice(step: UndoStep, failure: CanonFailure): Promise<StatusNotice> {
        const dependents = (failure as {readonly dependents?: readonly string[]}).dependents;
        const blockedBy = (failure as {readonly blockedBy?: string}).blockedBy;
        const blockerId = (Array.isArray(dependents) && dependents.length > 0 ? dependents[0] : undefined) ?? (typeof blockedBy === "string" ? blockedBy : undefined);
        let blockerDesc = "";
        if (blockerId) {
            const rev = await client.canonRead("revision", {id: blockerId});
            if (rev.ok && rev.value.revision) {
                const r = rev.value.revision;
                const who = r.by.kind === "agent" ? "Agent" : r.by.kind === "author" ? "作者" : r.by.kind;
                blockerDesc = `被 ${who} 的「${r.title}」挡住`;
            } else {
                blockerDesc = `被修订 ${blockerId} 挡住`;
            }
        }
        const reason = blockerDesc || formatBeatFailure(failure, snapshot.value);
        return {
            id: ++nextNoticeId,
            text: `无法撤销「${step.label}」：${reason}`,
            tone: "warn",
            ...(blockerId && openRevisionHandler ? {action: {label: "看那次修订", run: () => openRevisionHandler?.(blockerId)}} : {}),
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
                    showNotice(`无法撤销「${step.label}」：${formatBeatFailure(saved.failure, snapshot.value)}`, {tone: "warn"});
                    return false;
                }
                if (snapshot.value !== null) {
                    snapshot.value = {...snapshot.value, placement: saved.value.placement};
                    dataRevision.value += 1;
                    shapeVersion.value += 1;
                }
                future.value = [step, ...future.value];
                notifyHistory("undo", step, callerOrigin);
                const prefix = step.origin === callerOrigin ? "已撤销" : `撤销（${ORIGIN_LABEL[step.origin]}）`;
                showNotice(`${prefix}：${step.label}`);
                return true;
            }

            const reverted = await reads.write("revert", {
                revision: step.revisionId,
                withDependents: false,
                requestId: `plot-undo-${crypto.randomUUID()}`,
                by: {kind: "author"},
                title: `撤销：${step.label}`,
            });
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
            const prefix = step.origin === callerOrigin ? "已撤销" : `撤销（${ORIGIN_LABEL[step.origin]}）`;
            showNotice(`${prefix}：${step.label}`);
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
                    showNotice(`无法重做「${step.label}」：${formatBeatFailure(saved.failure, snapshot.value)}`, {tone: "warn"});
                    return false;
                }
                if (snapshot.value !== null) {
                    snapshot.value = {...snapshot.value, placement: saved.value.placement};
                    dataRevision.value += 1;
                    shapeVersion.value += 1;
                }
                past.value = [...past.value.slice(-(MAX_UNDO_STEPS - 1)), step];
                notifyHistory("redo", step, callerOrigin);
                showNotice(`已重做：${step.label}`);
                return true;
            }

            const loaded = await ensureLoaded();
            if (!loaded.ok) {
                showNotice(`无法重做「${step.label}」：${formatBeatFailure(loaded.failure, snapshot.value)}`, {tone: "warn"});
                return false;
            }
            const line = (step.detail as {readonly worldId?: string} | undefined)?.worldId ?? MAIN_LINE;
            const view = createBrowserCanonReadView(loaded.value, line);
            const composed = await step.replay({view, chapters: loaded.value.chapters.map((c) => c.id), by: {kind: "author"}, baseVersion: loaded.value.version}, createPreviewer());
            if (!composed.ok) {
                showNotice(`无法重做「${step.label}」：${formatBeatFailure(composed, loaded.value)}`, {tone: "warn"});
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
                showNotice(`无法重做「${step.label}」：${formatBeatFailure(published.failure, snapshot.value)}`, {tone: "warn"});
                return false;
            }
            if (step.shapeSafe) skipShapeBumpForVersion = published.value.version;
            await ensureLoaded(true);
            const nextStep: UndoStep = {...step, revisionId: published.value.revision};
            past.value = [...past.value.slice(-(MAX_UNDO_STEPS - 1)), nextStep];
            notifyHistory("redo", nextStep, callerOrigin);
            showNotice(`已重做：${step.label}`);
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
        editWindow,
        arrangeOpen,
        pendingBeatJump,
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
        undo,
        redo,
        onHistory: (listener) => {
            historyListeners.add(listener);
            return () => historyListeners.delete(listener);
        },
        showNotice,
        clearNotice,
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
        setArrangeOpen: (open) => {
            arrangeOpen.value = open;
        },
        dispose: () => {
            stopVersionWatch();
            stopConnWatch();
            clearNoticeTimer();
            historyListeners.clear();
        },
    };
}
