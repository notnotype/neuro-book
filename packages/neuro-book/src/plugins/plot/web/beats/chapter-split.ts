/**
 * 窗口里每章的拆分（docs/specs/plot/split.md 输出 1、2、8 到 11）：点了以后开始哪一次运行、写到第几条、拆好了写进世界、拆完说什么。
 *
 * 运行归 `nbook.workflow`，这里从它的清单认出是哪一章的，不另存一份运行状态；换章、关面板不影响，刷新以后从清单接上。跟着窗口的剧情
 * 客户端走，不跟组件：叠着的与单独摆着的粗纲是同一份，面板关着时拆好了也照样写。
 *
 * 谁来写：开拆的那个窗口；它不在了（刷新、关掉），别的窗口等到作者打开这一章、又过了 `TAKE_OVER_MS` 还没人写才写。两个窗口真撞上时，
 * 写入照最新的世界重算，后到的那个发现原话都有节拍了，什么都不写。写成了才去收掉那次运行，所以写到一半关掉不会丢。
 *
 * 纸翻到哪一面：开拆翻到节拍，看着一条条冒出来；停下翻回原来那一面。中间作者自己翻过的，照他翻的。冒出来的只是模型写着的字
 * （`SplitState` 的 `lines`），没写进世界以前不算节拍。
 */

import {effectScope, shallowReactive, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {FlowRunSummary, WorkflowRunHandle, WorkflowRunsUi} from "nbook/plugins/workflow/shared/contracts";

import type {ChapterPatch} from "../../core/author/chapter-changes";
import {chapterTellingsView} from "../../core/beats/read";
import {alignDraft, draftBeats} from "../../core/split/align";
import {answerLines} from "../../core/split/answer";
import {readDraft} from "../../core/split/clauses";
import {composeDropPatch, composeKeepBeats, composeRemoveBeats, composeSplit, goneBeats, withoutKey} from "../../core/split/compose";
import type {DropPatchResult, SplitReport} from "../../core/split/compose";
import {chapterOfSplit} from "../../shared/split";
import type {SplitResult} from "../../shared/split";
import type {PlotAuthorClient} from "../author";
import type {CheatSession} from "./chapter-cheat-session";
import type {ChapterDrafts} from "./chapter-draft-store";
import type {CheatPane} from "./chapter-pane";
import {changesNothing} from "./item-patch";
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
    /** 粗纲那句改了、节拍已经挪到别的章，没跟着改的有几条。 */
    readonly elsewhere: number;
    /** 拆的时候作者又改了、所以没写的有几条。 */
    readonly stale: number;
    /** 有几条会改设定；`settings` 读到以前先按写进去的数。 */
    readonly touching: number;
    readonly settings: readonly {readonly beat: string; readonly patch: ChapterPatch}[] | null;
}

/** 模型写出来、还没写进节拍的几条。 */
export interface SplitLines {
    /** 开头缺了一截（刷新以后才接上）时前面还有几条不知道。 */
    readonly lines: readonly string[];
    readonly headless: boolean;
}
export type SplitState =
    | {readonly kind: "idle"}
    | ({readonly kind: "running"; /** 从什么时候开始拆的。 */ readonly since: number} & SplitLines)
    | ({readonly kind: "writing"} & SplitLines)
    /** 只回了一半，等作者定用不用。 */
    | ({readonly kind: "half"; readonly count: number} & SplitLines)
    /** 拆好了没写进去；`reason` 是界面语言的一句。 */
    | ({readonly kind: "unwritten"; readonly reason: string} & SplitLines)
    /** `folded` 是作者把“还没接模型”那块说明收起了。 */
    | {readonly kind: "failed"; readonly code: string; readonly folded?: boolean}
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
    /** 这一章拆过，还剩着拆出来的节拍。 */
    readonly before: boolean;
    /** 拆过，拆出来的又全删掉、移出了：不点“再拆一遍”不会再有。 */
    readonly emptied: boolean;
}

export interface ChapterSplits {
    readonly state: (chapter: string) => SplitState;
    readonly plan: (chapter: string, line: string) => SplitPlan;
    /** 粗纲里不再提的节拍，等作者说留不留；没在问时是空的。只在拆完以后问：正在拆的，多半只是改了说法。 */
    readonly gone: (chapter: string, line: string) => SplitPlan["gone"];
    /** 开始拆。只剩粗纲里去掉的几句时不问模型，直接问作者；`again` 是连上次没拆出东西的几段一起再拆。 */
    start(chapter: string, line: string, again?: boolean): Promise<void>;
    stop(chapter: string): Promise<void>;
    /** 只回了一半的：就用这几条。 */
    useHalf(chapter: string): void;
    /** 没写进去的再写一次，不再问模型。 */
    retryWrite(chapter: string): void;
    /** 说完了，或作者接着写了：收起那一句。还没接模型的那块说明只是收起，不当没发生过。 */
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
    /** 一章在这个窗口里的名字；说不出时为 null。 */
    readonly nameOf: (chapter: string) => string | null;
    readonly client: Pick<PlotAuthorClient, "split" | "call">;
    readonly flows: Pick<WorkflowRunsUi, "runs" | "track">;
    readonly drafts: Pick<ChapterDrafts, "slot" | "open" | "flush" | "edit">;
    readonly session?: Pick<CheatSession, "pane">;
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
const NO_LINES: SplitLines = {lines: [], headless: false};
/** 没有能用的模型：要先去接上，重试没有用。 */
const NO_MODEL = new Set(["unconfigured", "role-unbound", "no-model", "unknown-model"]);
export const isNoModel = (code: string): boolean => NO_MODEL.has(code);
const isEnded = (run: FlowRunSummary): boolean => run.state !== "running" && run.state !== "waiting";

export function createChapterSplits(options: ChapterSplitsOptions): ChapterSplits {
    const {project, client, flows, drafts, session, store, report} = options;
    const clock = options.clock ?? systemClock;
    const states = shallowReactive(new Map<string, SplitState>());
    /** 要问作者“粗纲里去掉的几句，节拍留不留”的章。 */
    const asking = shallowReactive(new Set<string>());
    /** 开拆时停在哪一页：停下时换回去。 */
    const cameFrom = new Map<string, CheatPane>();
    /** 每章正跟着的那次运行。 */
    const following = shallowRef<ReadonlyMap<string, {readonly run: string; readonly handle: WorkflowRunHandle}>>(new Map());
    /** 这个窗口开始的运行。 */
    const mine = new Set<string>();
    /** 停下、写完、作者不要了的运行：清单晚一步到也不再理。 */
    const closed = new Set<string>();
    /** `closed` 里没拆成、还能接着做的。 */
    const failed = new Set<string>();
    const startedAt = new Map<string, number>();
    /** 每章操作序号：防止在途停下或晚到的开拆回执盖掉之后已经发起的新一次拆分。 */
    const generation = new Map<string, number>();
    /** 每章还在途的停下收尾（含在途开拆被停下后的收尾）：下一次开拆必须等它们都落停再发 `start`。 */
    const pendingStops = new Map<string, Set<Promise<void>>>();
    /** 点了开始、运行号还没回来时的这次尝试。 */
    const starting = new Map<string, {readonly gen: number; stopped: boolean; readonly done: Promise<void>}>();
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
    /** 此刻看得到的几条：换到下一步时接着留在眼前。 */
    const linesOf = (chapter: string): SplitLines => {
        const now = states.get(chapter);
        return now !== undefined && "lines" in now ? {lines: now.lines, headless: now.headless} : NO_LINES;
    };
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

    const nextGen = (chapter: string): number => {
        const next = (generation.get(chapter) ?? 0) + 1;
        generation.set(chapter, next);
        return next;
    };
    const trackStop = (chapter: string, task: Promise<void>): Promise<void> => {
        let bucket = pendingStops.get(chapter);
        if (bucket === undefined) {
            bucket = new Set();
            pendingStops.set(chapter, bucket);
        }
        const wrapped = task.finally(() => {
            bucket.delete(wrapped);
            if (bucket.size === 0) pendingStops.delete(chapter);
        });
        bucket.add(wrapped);
        return wrapped;
    };
    const waitPendingStops = async (chapter: string): Promise<void> => {
        while (true) {
            const bucket = pendingStops.get(chapter);
            if (bucket === undefined || bucket.size === 0) return;
            await Promise.all([...bucket]);
        }
    };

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
            if (chapter === null) continue;
            // 没拆成的，作者在运行页上点了接着做：又当它在拆。
            if (failed.has(run.run) && !isEnded(run)) {
                failed.delete(run.run);
                closed.delete(run.run);
            }
            if (closed.has(run.run)) continue;
            const known = following.value.get(chapter)?.run === run.run || mine.has(run.run);
            if (run.state === "running") {
                follow(chapter, run.run);
                if (states.get(chapter)?.kind !== "running") set(chapter, {kind: "running", since: run.createdAt, ...NO_LINES});
            } else if (run.state === "waiting") {
                if (!known) follow(chapter, run.run);
                void take(chapter, run.run);
            } else if (known && isEnded(run)) {
                // 以前留下的失败不翻出来：只说这个窗口看着它拆的那些。
                closed.add(run.run);
                if (run.state === "failed" || run.state === "interrupted") failed.add(run.run);
                follow(chapter, null);
                if (writing.has(run.run)) continue;
                // 在任务清单里停的：与这里的“停下”做一样的收尾，不留一条能接着跑的，也记进在途停下免得马上再拆撞车。
                if (run.state === "paused") {
                    void trackStop(chapter, call(() => client.split!("stop", {project, run: run.run})).then(() => undefined));
                    goBack(chapter);
                }
                set(chapter, run.state === "failed" ? {kind: "failed", code: run.error ?? ""} : run.state === "completed" || run.state === "abandoned" ? IDLE : run.state === "paused" ? {kind: "stopped"} : {kind: "failed", code: "interrupted"});
            }
        }
    }

    /** 停下了：当前正看着这一章、且作者没自己换页的话，回到开拆时那一页。 */
    function goBack(chapter: string): void {
        const from = cameFrom.get(chapter);
        cameFrom.delete(chapter);
        if (from !== undefined && showing(chapter) && session?.pane.value === "beats") session.pane.value = from;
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
            set(chapter, {kind: "unwritten", reason: options.text("offline"), ...linesOf(chapter)});
            return;
        }
        if (found.value === null) return;
        results.set(run, found.value);
        const lines = {lines: found.value.beats.map((beat) => beat.text), headless: false};
        if (found.value.half) set(chapter, {kind: "half", count: found.value.beats.length, ...lines});
        else await write(chapter, run);
    }

    async function write(chapter: string, run: string): Promise<void> {
        const result = results.get(run);
        if (result === undefined || writing.has(run)) return;
        const reason = options.blocked();
        const lines: SplitLines = {lines: result.beats.map((beat) => beat.text), headless: false};
        if (reason !== null) {
            set(chapter, {kind: "unwritten", reason, ...lines});
            return;
        }
        writing.add(run);
        set(chapter, {kind: "writing", ...lines});
        try {
            // 照此刻的粗纲写：拆的时候作者又改过的几句对不上，自然不写。
            if (drafts.slot(chapter)?.phase !== "ready") await drafts.open(chapter);
            if (drafts.slot(chapter)?.phase !== "ready") {
                set(chapter, {kind: "unwritten", reason: options.text("offline"), ...lines});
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
                        const composed = composeSplit(ctx, {...result, text: text(), without});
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
                set(chapter, {kind: "unwritten", reason: outcome.reason, ...lines});
                return;
            }
            closed.add(run);
            results.delete(run);
            follow(chapter, null);
            finish(run);
            const written = said as SplitReport | null;
            if (written === null) return;
            remember(chapter, [...result.passed, ...written.passed]);
            // 新的几条都认过是谁了，剩下的才是粗纲真的不再提的。之后作者边改边删的，等他再点更新。
            if (planOf(chapter, result.line).gone.length > 0) asking.add(chapter);
            else asking.delete(chapter);
            cameFrom.delete(chapter);
            const real = (id: string): string => ids[id] ?? id;
            // 说会改设定时照写进去的数：两条都改同一个人的钱，也是两条。
            const touching = [...written.added, ...written.changed].filter(({nth}) => result.beats[nth]!.patches.length > 0);
            const done: SplitDone = {revision, line: result.line, added: written.added.map(({id}) => real(id)), changed: written.changed.map(({id}) => real(id)), untouched: written.untouched.length, elsewhere: written.elsewhere.length, stale: written.stale, touching: touching.length, settings: null};
            if (revision !== null) {
                dropped.set(revision, without);
                nths.set(revision, new Map([...written.added, ...written.changed].map(({id, nth}) => [real(id), nth])));
            }
            set(chapter, {kind: "done", done});
            if (touching.length > 0) void readSettings(chapter, done);
        } finally {
            writing.delete(run);
        }
    }
    /** 一次拆分写成的每一条是结果里的第几条：单独去掉一处时要告诉重做别再写它。 */
    const nths = new Map<string, ReadonlyMap<string, number>>();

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
        const settings = read.value.items.filter((item) => beats.has(item.change)).flatMap((item) => item.patches.filter((patch) => !changesNothing(patch)).map((patch) => ({beat: item.change, patch})));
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
                const now = states.get(chapter);
                if (now?.kind !== "running") continue;
                const lines = answerLines(text).beats.map((line) => String(line.text).replace(/\s+/gu, " ").trim());
                // 每来一截字就读一遍全文；没多出一条时不换状态，画面不跟着抖。
                if (lines.length !== now.lines.length || headless !== now.headless) set(chapter, {...now, lines, headless});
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
        if (pending === 0 && !again && now !== "half") {
            // 只删了几句：不用问模型，当场问节拍留不留。
            if (gone.length > 0) asking.add(chapter);
            if (now !== "idle") set(chapter, IDLE);
            return;
        }
        asking.delete(chapter);
        const gen = nextGen(chapter);
        let finishStart!: () => void;
        const done = new Promise<void>((resolve) => (finishStart = resolve));
        const asked = {gen, stopped: false, done};
        starting.set(chapter, asked);
        startedAt.set(chapter, clock.now());
        const old = following.value.get(chapter)?.run;
        set(chapter, {kind: "running", since: clock.now(), ...NO_LINES});
        try {
            // 只回了一半的那份不要了，重新拆。
            if (old !== undefined) {
                closed.add(old);
                results.delete(old);
                follow(chapter, null);
                await trackStop(chapter, call(() => client.split!("stop", {project, run: old})).then(() => undefined));
            }
            // 等这一章还在途的停下收尾落停后再发 start，免得服务端还没放弃旧运行就把它交回来。
            await waitPendingStops(chapter);
            if (disposed || asked.stopped) return;
            await drafts.flush(chapter);
            if (disposed || asked.stopped) return;
            const draft = drafts.slot(chapter)?.draft;
            if (draft === undefined || draft.text.trim() === "") {
                if (generation.get(chapter) === gen) set(chapter, IDLE);
                return;
            }
            const name = options.nameOf(chapter);
            const started = await call(() => client.split!("start", {project, requestId: crypto.randomUUID(), window: options.window, ...(name === null ? {} : {name: name.slice(0, 200)}), chapter, line, text: draft.text, passed: [...(draft.passed ?? [])], again}));
            if (disposed) return;
            if (!started.ok) {
                if (!asked.stopped && generation.get(chapter) === gen) set(chapter, {kind: "failed", code: started.code});
                return;
            }
            const {run} = started.value;
            mine.add(run);
            if (asked.stopped) {
                // 停下时已切回状态与页签，这里只把服务端刚建出的运行收掉，不覆盖之后可能已发起的新拆分。
                closed.add(run);
                results.delete(run);
                await call(() => client.split!("stop", {project, run}));
            } else if (generation.get(chapter) === gen) {
                closed.delete(run);
                follow(chapter, run);
                // 真开始了、且当前正看着这一章才换到节拍页：没接模型时停在粗纲，换到别的章时不抢新章当前页。
                if (session !== undefined && showing(chapter)) {
                    const view = viewOf(line);
                    const from: CheatPane = session.pane.value ?? (view !== null && chapterTellingsView(view, chapter).length > 0 ? "beats" : "draft");
                    // 没拆成以后在节拍页点的重试：停下时还是回最初那一页。
                    if (from === "draft" || !cameFrom.has(chapter)) cameFrom.set(chapter, from);
                    if (session.pane.value !== "beats") session.pane.value = "beats";
                }
            }
        } finally {
            if (starting.get(chapter) === asked) starting.delete(chapter);
            finishStart();
            // 运行可能在运行号回来以前就已经失败、拆好：清单那时还认不出是这个窗口的。
            sync();
        }
    }

    async function end(chapter: string, run: string): Promise<void> {
        const gen = nextGen(chapter);
        closed.add(run);
        results.delete(run);
        follow(chapter, null);
        set(chapter, {kind: "stopped"});
        goBack(chapter);
        await trackStop(chapter, call(() => client.split!("stop", {project, run})).then((stopped) => {
            if (stopped.ok || disposed) return;
            // 没停下来就解除忽略；若没有更新的拆分接手，照实接着显示它还在拆。
            closed.delete(run);
            if (generation.get(chapter) === gen) sync();
        }));
    }

    const viewOf = (line: string) => {
        void store.dataRevision.value;
        return store.canonView(line);
    };

    function planOf(chapter: string, line: string): SplitPlan {
        const view = viewOf(line);
        const draft = drafts.slot(chapter)?.draft;
        if (view === null || draft === undefined) return {pending: 0, passed: 0, gone: [], before: false, emptied: false};
        const beats = draftBeats(view, chapter);
        const aligned = alignDraft(readDraft(draft.text), beats, draft.passed ?? []);
        const before = beats.some((beat) => beat.state !== "dropped");
        return {pending: aligned.pending.length, passed: aligned.passed.length, gone: goneBeats(view, chapter, draft.text).map(({change}) => ({id: change.id, text: change.text})), before, emptied: !before && beats.length > 0};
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
                nextGen(chapter);
                asked.stopped = true;
                starting.delete(chapter);
                // 让随后紧跟着的再次开拆等这次在途 start 把刚建的 run 也停掉再起新一次。
                trackStop(chapter, asked.done);
                set(chapter, {kind: "stopped"});
                goBack(chapter);
            }
        },
        useHalf: (chapter) => {
            const run = following.value.get(chapter)?.run;
            if (run !== undefined) void write(chapter, run);
        },
        retryWrite,
        dismiss: (chapter) => {
            const now = states.get(chapter);
            if (now?.kind === "failed" && isNoModel(now.code)) set(chapter, {...now, folded: true});
            else if (now?.kind === "failed" || now?.kind === "stopped" || now?.kind === "done") set(chapter, IDLE);
        },
        drop: async (chapter, beat, patch) => {
            const state = states.get(chapter);
            if (state?.kind !== "done" || state.done.revision === null) return null;
            const {done} = state;
            let gone: readonly string[] = [];
            const outcome = await store.runWorldWrite({label: options.text("drop"), origin: "chapter-cheat", line: done.line, foldInto: done.revision!, compose: (ctx) => {
                const composed: DropPatchResult = composeDropPatch(ctx, {chapter, beat, patch: {op: patch.op, at: {entry: patch.entry, path: patch.path}}});
                gone = composed.dropped ?? [];
                return composed;
            }});
            if (!outcome.ok) return outcome.reason;
            const nth = nths.get(done.revision!)?.get(beat);
            if (nth !== undefined) for (const setting of gone) dropped.get(done.revision!)?.add(withoutKey(nth, setting));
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
