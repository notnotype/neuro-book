/**
 * 窗口里每章的拆分（docs/specs/plot/split.md 输出 1、2、8 到 11）：点了以后开始哪一次运行、写到第几条、拆好了写进世界、拆完说什么。
 *
 * 运行归 `nbook.workflow`，这里从它的清单认出是哪一章的，不另存一份运行状态；换章、关面板不影响，刷新以后从清单接上。跟着窗口的剧情
 * 客户端走，不跟组件：叠着的与单独摆着的粗纲是同一份，面板关着时拆好了也照样写。
 *
 * 谁来写：开拆的那个窗口；它不在了（刷新、关掉），别的窗口等到作者打开这一章、又过了 `TAKE_OVER_MS` 还没人写才写。两个窗口真撞上时，
 * 写入照最新的世界重算，后到的那个发现原话都有节拍了，什么都不写。写成了才去收掉那次运行，所以写到一半关掉不会丢。
 */

import {effectScope, shallowReactive, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {FlowRunSummary, WorkflowRunHandle, WorkflowRunsUi} from "nbook/plugins/workflow/shared/contracts";

import type {ChapterPatch} from "../../core/author/chapter-changes";
import {alignDraft, draftBeats} from "../../core/split/align";
import {answerLines} from "../../core/split/answer";
import {readDraft} from "../../core/split/clauses";
import {composeDropPatch, composeKeepBeats, composeRemoveBeats, composeSplit, goneBeats, patchKey} from "../../core/split/compose";
import type {SplitReport} from "../../core/split/compose";
import {chapterOfSplit} from "../../shared/split";
import type {SplitResult} from "../../shared/split";
import type {PlotAuthorClient} from "../author";
import type {ChapterDrafts} from "./chapter-draft-store";
import type {PlotBeatsSharedStore} from "./shared-store";

/** 刚点下去这么久以内不收“停下”：双击的第二下落在换上来的按钮上。 */
export const STOP_GUARD_MS = 700;
/** 开拆的窗口拆好以后这么久还没写，别的窗口就接手。 */
export const TAKE_OVER_MS = 2_000;
/** 别处同时在写时重算再写，至多试这么多次。 */
const WRITE_ATTEMPTS = 4;
const FINISH_RETRY_MS = 2_000;

/** 拆完告诉作者的：多了、改了哪几条，与其中改了设定的几处。 */
export interface SplitDone {
    readonly revision: string | null;
    readonly line: string;
    readonly added: readonly string[];
    readonly changed: readonly string[];
    /** 作者自己动过、没跟着改的有几条。 */
    readonly untouched: number;
    /** 有几条会改设定；`settings` 读到以前先按写进去的数。 */
    readonly touching: number;
    readonly settings: readonly {readonly beat: string; readonly patch: ChapterPatch}[] | null;
}

export type SplitState =
    | {readonly kind: "idle"}
    | {readonly kind: "running"; /** 开头缺了一截时数不准，为 null。 */ readonly count: number | null; readonly latest: string}
    | {readonly kind: "writing"}
    /** 只回了一半，等作者定用不用。 */
    | {readonly kind: "half"; readonly count: number}
    /** 拆好了没写进去；`reason` 是界面语言的一句。 */
    | {readonly kind: "unwritten"; readonly reason: string}
    | {readonly kind: "failed"; readonly code: string}
    | {readonly kind: "stopped"}
    | {readonly kind: "done"; readonly done: SplitDone};

/** 粗纲与节拍此刻对得怎样。 */
export interface SplitPlan {
    /** 还没拆的有几段。 */
    readonly pending: number;
    /** 上次看过、没拆出东西的有几段。 */
    readonly passed: number;
    /** 粗纲里没有了原话的节拍。 */
    readonly gone: readonly {readonly id: string; readonly text: string}[];
    /** 这一章拆过。 */
    readonly before: boolean;
}

export interface ChapterSplits {
    readonly state: (chapter: string) => SplitState;
    readonly plan: (chapter: string, line: string) => SplitPlan;
    /** 粗纲里去掉的话的节拍，等作者说留不留；没在问时是空的。 */
    readonly gone: (chapter: string, line: string) => SplitPlan["gone"];
    /** 开始拆。只剩粗纲里去掉的几句时不问模型，直接问作者；`again` 是连上次没拆出东西的几段一起再拆。 */
    start(chapter: string, line: string, again?: boolean): Promise<void>;
    stop(chapter: string): Promise<void>;
    /** 只回了一半的：就用这几条。 */
    useHalf(chapter: string): void;
    /** 没写进去的再写一次，不再问模型。 */
    retryWrite(chapter: string): void;
    /** 说完了，或作者接着写了：收起那一句。 */
    dismiss(chapter: string): void;
    /** 去掉一处设定变化，与那次拆分合成一步撤回。返回没去成的原因。 */
    drop(chapter: string, beat: string, patch: ChapterPatch): Promise<string | null>;
    /** 粗纲里去掉的话的节拍：留着，或移出本章。返回没写成的原因。 */
    settle(chapter: string, line: string, choice: "keep" | "remove"): Promise<string | null>;
    /** 正开着的是哪一章：不是自己开拆的，只替开着的这一章写。返回撤下它的函数。 */
    show(chapter: Readonly<Ref<string | null>>): () => void;
    dispose(): void;
}

export interface ChapterSplitsOptions {
    readonly project: string;
    readonly window: string;
    readonly client: Pick<PlotAuthorClient, "split" | "call">;
    readonly flows: Pick<WorkflowRunsUi, "runs" | "track">;
    readonly drafts: Pick<ChapterDrafts, "slot" | "open" | "flush" | "edit" | "turn">;
    readonly store: Pick<PlotBeatsSharedStore, "runWorldWrite" | "canonView" | "dataRevision" | "past" | "onHistory">;
    /** 此刻不能写的原因；能写为 null。 */
    readonly blocked: () => string | null;
    readonly text: (key: "write" | "drop" | "keep" | "remove" | "offline") => string;
    readonly report: (message: string) => void;
    readonly clock?: RuntimeClock;
}

const splits = new WeakMap<PlotAuthorClient, ChapterSplits>();
/** 这个窗口的那一份，由插件入口建好交上；没有工作流的窗口为 null，粗纲照旧只管写。 */
export const chapterSplitsOf = (client: PlotAuthorClient): ChapterSplits | null => splits.get(client) ?? null;
export function provideChapterSplits(client: PlotAuthorClient, made: ChapterSplits): void {
    splits.set(client, made);
}

const IDLE: SplitState = {kind: "idle"};
const isEnded = (run: FlowRunSummary): boolean => run.state !== "running" && run.state !== "waiting";

export function createChapterSplits(options: ChapterSplitsOptions): ChapterSplits {
    const {project, client, flows, drafts, store, report} = options;
    const clock = options.clock ?? systemClock;
    const states = shallowReactive(new Map<string, SplitState>());
    /** 要问作者“粗纲里去掉的几句，节拍留不留”的章。 */
    const asking = shallowReactive(new Set<string>());
    /** 开拆时的粗纲：拆完还是它，才把纸翻到节拍。 */
    const sentText = new Map<string, string>();
    /** 每章正跟着的那次运行。 */
    const following = shallowRef<ReadonlyMap<string, {readonly run: string; readonly handle: WorkflowRunHandle}>>(new Map());
    /** 这个窗口开始的运行。 */
    const mine = new Set<string>();
    /** 停下、写完、作者不要了的运行：清单晚一步到也不再理。 */
    const closed = new Set<string>();
    const startedAt = new Map<string, number>();
    /** 点了开始、运行号还没回来时又点了停下。 */
    const starting = new Map<string, {stopped: boolean}>();
    const results = new Map<string, SplitResult>();
    /** 作者去掉的几处：撤回以后重做时照样不写。 */
    const dropped = new Map<string, Set<string>>();
    const writing = new Set<string>();
    /** 不是自己开拆的，等着看那边写不写的运行；等的时候那边写完了，照样当它结束。 */
    const yielding = new Set<string>();
    const shown = new Set<Readonly<Ref<string | null>>>();
    const timers = new Set<() => void>();
    const scope = effectScope(true);
    let disposed = false;

    const set = (chapter: string, state: SplitState): void => void states.set(chapter, state);
    const later = (ms: number, work: () => void): void => {
        const cancel = clock.schedule(() => {
            timers.delete(cancel);
            if (!disposed) work();
        }, ms);
        timers.add(cancel);
    };
    async function call<T>(work: () => Promise<{readonly ok: true; readonly value: T} | {readonly ok: false; readonly failure: {readonly code: string}}>): Promise<{readonly ok: true; readonly value: T} | {readonly ok: false; readonly code: string}> {
        try {
            const result = await work();
            return result.ok ? result : {ok: false, code: result.failure.code};
        } catch (error) {
            report(`plot: split call failed: ${String(error)}`);
            return {ok: false, code: "offline"};
        }
    }

    function follow(chapter: string, run: string | null): void {
        const now = following.value.get(chapter);
        if (now?.run === run) return;
        now?.handle.release();
        const next = new Map(following.value);
        if (run === null) next.delete(chapter);
        else next.set(chapter, {run, handle: flows.track(run)});
        following.value = next;
    }

    /** 清单变了：每章认出它的那一次。 */
    function sync(): void {
        if (disposed) return;
        for (const run of flows.runs.value) {
            const chapter = chapterOfSplit(run);
            if (chapter === null || closed.has(run.run)) continue;
            const known = following.value.get(chapter)?.run === run.run || mine.has(run.run);
            if (run.state === "running") {
                follow(chapter, run.run);
                if (states.get(chapter)?.kind !== "running") set(chapter, {kind: "running", count: 0, latest: ""});
            } else if (run.state === "waiting") {
                if (!known) follow(chapter, run.run);
                void take(chapter, run.run);
            } else if (known && isEnded(run)) {
                // 以前留下的失败不翻出来：只说这个窗口看着它拆的那些。
                closed.add(run.run);
                follow(chapter, null);
                if (writing.has(run.run)) continue;
                set(chapter, run.state === "failed" ? {kind: "failed", code: run.error ?? ""} : run.state === "completed" || run.state === "abandoned" ? IDLE : run.state === "paused" ? {kind: "stopped"} : {kind: "failed", code: "interrupted"});
            }
        }
    }

    const showing = (chapter: string): boolean => [...shown].some((ref) => ref.value === chapter);
    /** 拆好了，等着写。 */
    async function take(chapter: string, run: string): Promise<void> {
        if (writing.has(run) || yielding.has(run) || results.has(run)) return;
        if (!mine.has(run)) {
            if (!showing(chapter)) return;
            // 开拆的那个窗口多半还在，先让它写。
            yielding.add(run);
            await new Promise<void>((resolve) => later(TAKE_OVER_MS, resolve));
            yielding.delete(run);
            if (flows.runs.value.find((item) => item.run === run)?.state !== "waiting") return;
        }
        writing.add(run);
        const found = await call(() => client.split!("result", {project, run}));
        writing.delete(run);
        if (disposed || closed.has(run)) return;
        if (!found.ok) {
            set(chapter, {kind: "unwritten", reason: options.text("offline")});
            return;
        }
        if (found.value === null) return;
        results.set(run, found.value);
        if (found.value.half) set(chapter, {kind: "half", count: found.value.beats.length});
        else await write(chapter, run);
    }

    async function write(chapter: string, run: string): Promise<void> {
        const result = results.get(run);
        if (result === undefined || writing.has(run)) return;
        const reason = options.blocked();
        if (reason !== null) {
            set(chapter, {kind: "unwritten", reason});
            return;
        }
        writing.add(run);
        set(chapter, {kind: "writing"});
        try {
            // 照此刻的粗纲写：拆的时候作者又改过的几句对不上，自然不写。
            if (drafts.slot(chapter)?.phase !== "ready") await drafts.open(chapter);
            if (drafts.slot(chapter)?.phase !== "ready") {
                set(chapter, {kind: "unwritten", reason: options.text("offline")});
                return;
            }
            const text = (): string => drafts.slot(chapter)?.draft.text ?? "";
            const without = new Set<string>();
            let said: SplitReport | null = null;
            let ids: Readonly<Record<string, string>> = {};
            let revision: string | null = null;
            for (let attempt = 1; ; attempt += 1) {
                const outcome = await store.runWorldWrite({
                    label: options.text("write"),
                    origin: "chapter-cheat",
                    line: result.line,
                    compose: (ctx) => {
                        const composed = composeSplit(ctx, {chapter, text: text(), beats: result.beats, without});
                        if (composed.ok) said = composed.report ?? null;
                        return composed;
                    },
                });
                if (outcome.ok) {
                    ids = outcome.ids;
                    revision = outcome.revisionId ?? null;
                    break;
                }
                if (outcome.code === "version-conflict" && attempt < WRITE_ATTEMPTS) continue;
                set(chapter, {kind: "unwritten", reason: outcome.reason});
                return;
            }
            closed.add(run);
            results.delete(run);
            follow(chapter, null);
            finish(run);
            const written = said as SplitReport | null;
            if (written === null) return;
            remember(chapter, [...result.passed, ...written.passed]);
            // 只在拆的那一刻问：之后作者边改边删的，等他再点更新。
            if (planOf(chapter, result.line).gone.length > 0) asking.add(chapter);
            else asking.delete(chapter);
            if (sentText.get(run) === text() && drafts.slot(chapter)?.leaf !== "items") drafts.turn(chapter, "items");
            sentText.delete(run);
            const real = (id: string): string => ids[id] ?? id;
            // 说会改设定时照写进去的数：两条都改同一个人的钱，也是两条。
            const touching = [...written.added, ...written.changed].filter(({nth}) => result.beats[nth]!.patches.length > 0);
            const done: SplitDone = {revision, line: result.line, added: written.added.map(({id}) => real(id)), changed: written.changed.map(({id}) => real(id)), untouched: written.untouched.length, touching: touching.length, settings: null};
            if (revision !== null) {
                dropped.set(revision, without);
                nths.set(revision, new Map([...written.added, ...written.changed].map(({id, nth}) => [real(id), {nth, patches: result.beats[nth]!.patches}])));
            }
            set(chapter, {kind: "done", done});
            if (touching.length > 0) void readSettings(chapter, done);
        } finally {
            writing.delete(run);
        }
    }
    /** 一次拆分写成的每一条是结果里的第几条：单独去掉一处时要告诉重做别再写它。 */
    const nths = new Map<string, ReadonlyMap<string, {readonly nth: number; readonly patches: SplitResult["beats"][number]["patches"]}>>();

    /** 写进去了才收掉那次运行；收不掉就过一会儿再来，它留着不碍事。 */
    function finish(run: string): void {
        void call(() => client.split!("finish", {project, run})).then((result) => {
            if (!result.ok && !disposed) later(FINISH_RETRY_MS, () => finish(run));
        });
    }

    /** 没拆出东西的几段记进粗纲那一份里：下次不再送去拆。 */
    function remember(chapter: string, passed: readonly string[]): void {
        const slot = drafts.slot(chapter);
        if (slot === null || slot.phase !== "ready") return;
        const draft = readDraft(slot.draft.text);
        const still = new Set(draft.clauses.map((_clause, index) => draft.plain(index)));
        const next = [...new Set([...(slot.draft.passed ?? []), ...passed])].filter((words) => still.has(words));
        if (JSON.stringify(next) !== JSON.stringify(slot.draft.passed ?? [])) drafts.edit(chapter, {passed: next});
    }

    async function readSettings(chapter: string, done: SplitDone): Promise<void> {
        const read = await call(() => client.call("chapterChanges", {chapter, line: done.line}));
        const now = states.get(chapter);
        if (!read.ok || now?.kind !== "done" || now.done.revision !== done.revision) return;
        const beats = new Set([...done.added, ...done.changed]);
        const settings = read.value.items.filter((item) => beats.has(item.change)).flatMap((item) => item.patches.map((patch) => ({beat: item.change, patch})));
        set(chapter, {kind: "done", done: {...now.done, settings, touching: new Set(settings.map((item) => item.beat)).size}});
    }

    scope.run(() => {
        watch(flows.runs, sync, {immediate: true});
        // 正在写的那一步边写边数。
        watch(() => [...following.value].map(([chapter, {handle}]) => {
            const live = [...handle.live.value.values()].at(-1);
            return {chapter, text: live?.text ?? "", headless: live?.headless ?? false};
        }), (all) => {
            for (const {chapter, text, headless} of all) {
                if (states.get(chapter)?.kind !== "running") continue;
                const {beats} = answerLines(text);
                const latest = beats.at(-1)?.text;
                set(chapter, {kind: "running", count: headless ? null : beats.length, latest: typeof latest === "string" ? latest : ""});
            }
        });
        watch(() => options.blocked(), (reason, before) => {
            if (reason !== null || before === null) return;
            for (const [chapter, state] of states) if (state.kind === "unwritten") retryWrite(chapter);
        });
        // 那次拆分撤回了、又做了别的一步：那句话说的已经不是最近一步。
        watch(store.past, (past) => {
            const top = past.at(-1);
            for (const [chapter, state] of states) if (state.kind === "done" && state.done.revision !== null && !(top?.kind === "world" && top.revisionId === state.done.revision)) set(chapter, IDLE);
        });
    });

    function retryWrite(chapter: string): void {
        const run = following.value.get(chapter)?.run;
        if (run === undefined) return;
        if (results.has(run)) void write(chapter, run);
        else void take(chapter, run);
    }

    async function begin(chapter: string, line: string, again = false): Promise<void> {
        const now = states.get(chapter)?.kind ?? "idle";
        if (now === "running" || now === "writing" || starting.has(chapter)) return;
        const {pending, gone} = planOf(chapter, line);
        if (gone.length > 0) asking.add(chapter);
        if (pending === 0 && !again && now !== "half") {
            if (now !== "idle") set(chapter, IDLE);
            return;
        }
        const asked = {stopped: false};
        starting.set(chapter, asked);
        startedAt.set(chapter, clock.now());
        const old = following.value.get(chapter)?.run;
        set(chapter, {kind: "running", count: 0, latest: ""});
        // 纸没指定哪一面时，有了节拍就自己翻过去：开拆时定在粗纲，翻不翻由写完那一刻看粗纲有没有改过。
        if (drafts.slot(chapter)?.leaf === null) drafts.turn(chapter, "draft");
        try {
            // 只回了一半的那份不要了，重新拆。
            if (old !== undefined) {
                closed.add(old);
                results.delete(old);
                follow(chapter, null);
                await call(() => client.split!("stop", {project, run: old}));
            }
            await drafts.flush(chapter);
            const draft = drafts.slot(chapter)?.draft;
            if (draft === undefined || draft.text.trim() === "") {
                set(chapter, IDLE);
                return;
            }
            const started = await call(() => client.split!("start", {project, requestId: crypto.randomUUID(), window: options.window, chapter, line, text: draft.text, passed: [...(draft.passed ?? [])]}));
            if (disposed) return;
            if (!started.ok) {
                if (!asked.stopped) set(chapter, {kind: "failed", code: started.code});
                return;
            }
            const {run} = started.value;
            mine.add(run);
            sentText.set(run, draft.text);
            if (asked.stopped) await end(chapter, run);
            else follow(chapter, run);
        } finally {
            starting.delete(chapter);
            // 运行可能在运行号回来以前就已经失败、拆好：清单那时还认不出是这个窗口的。
            sync();
        }
    }

    async function end(chapter: string, run: string): Promise<void> {
        closed.add(run);
        results.delete(run);
        follow(chapter, null);
        set(chapter, {kind: "stopped"});
        const stopped = await call(() => client.split!("stop", {project, run}));
        if (stopped.ok || disposed) return;
        // 没停下来就照实接着显示它还在拆。
        closed.delete(run);
        sync();
    }

    const viewOf = (line: string) => {
        void store.dataRevision.value;
        return store.canonView(line);
    };

    function planOf(chapter: string, line: string): SplitPlan {
        const view = viewOf(line);
        const draft = drafts.slot(chapter)?.draft;
        if (view === null || draft === undefined) return {pending: 0, passed: 0, gone: [], before: false};
        const beats = draftBeats(view, chapter);
        const aligned = alignDraft(readDraft(draft.text), beats, draft.passed ?? []);
        return {pending: aligned.pending.length, passed: aligned.passed.length, gone: goneBeats(view, chapter, draft.text).map(({change}) => ({id: change.id, text: change.text})), before: beats.length > 0};
    }

    return {
        state: (chapter) => states.get(chapter) ?? IDLE,
        plan: planOf,
        gone: (chapter, line) => (asking.has(chapter) ? planOf(chapter, line).gone : []),
        start: begin,
        stop: async (chapter) => {
            if (clock.now() - (startedAt.get(chapter) ?? Number.NEGATIVE_INFINITY) < STOP_GUARD_MS) return;
            const run = following.value.get(chapter)?.run;
            const asked = starting.get(chapter);
            if (run !== undefined) await end(chapter, run);
            else if (asked !== undefined) {
                asked.stopped = true;
                set(chapter, {kind: "stopped"});
            }
        },
        useHalf: (chapter) => {
            const run = following.value.get(chapter)?.run;
            if (run !== undefined) void write(chapter, run);
        },
        retryWrite,
        dismiss: (chapter) => {
            const kind = states.get(chapter)?.kind;
            if (kind === "failed" || kind === "stopped" || kind === "done") set(chapter, IDLE);
        },
        drop: async (chapter, beat, patch) => {
            const state = states.get(chapter);
            if (state?.kind !== "done" || state.done.revision === null) return null;
            const {done} = state;
            const outcome = await store.runWorldWrite({label: options.text("drop"), origin: "chapter-cheat", line: done.line, foldInto: done.revision!, compose: (ctx) => composeDropPatch(ctx, {beat, patch: {op: patch.op, at: {entry: patch.entry, path: patch.path}}})});
            if (!outcome.ok) return outcome.reason;
            const origin = nths.get(done.revision!)?.get(beat);
            const at = origin?.patches.findIndex((item) => item.op === patch.op && item.at.entry === patch.entry && item.at.path === patch.path) ?? -1;
            if (origin !== undefined && at >= 0) dropped.get(done.revision!)?.add(patchKey(origin.nth, at));
            const settings = (done.settings ?? []).filter((item) => !(item.beat === beat && item.patch === patch));
            const next = {...done, settings, touching: new Set(settings.map((item) => item.beat)).size};
            set(chapter, {kind: "done", done: next});
            void readSettings(chapter, next);
            return null;
        },
        settle: async (chapter, line, choice) => {
            const view = viewOf(line);
            const beats = view === null ? [] : goneBeats(view, chapter, drafts.slot(chapter)?.draft.text ?? "").map(({change}) => change.id);
            if (beats.length === 0) return null;
            const outcome = await store.runWorldWrite({label: options.text(choice), origin: "chapter-cheat", line, compose: (ctx) => (choice === "keep" ? composeKeepBeats(ctx, beats) : composeRemoveBeats(ctx, {chapter, beats}))});
            if (outcome.ok) asking.delete(chapter);
            return outcome.ok ? null : outcome.reason;
        },
        show: (chapter) => {
            shown.add(chapter);
            const stop = scope.run(() => watch(chapter, sync, {immediate: true}))!;
            return () => {
                stop();
                shown.delete(chapter);
            };
        },
        dispose: () => {
            disposed = true;
            scope.stop();
            for (const cancel of timers) cancel();
            timers.clear();
            for (const {handle} of following.value.values()) handle.release();
        },
    };
}
