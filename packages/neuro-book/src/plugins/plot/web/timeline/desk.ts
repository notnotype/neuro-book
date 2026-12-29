/**
 * 时间轴一页的数据与动作（docs/specs/plot/timeline-worldlines-ui.md）：几个部件共用同一份读取、同一份选中与同一条撤销栈，都从这里拿。
 * 在页面的 `setup` 里建一次；写入一律经共用的拍商店，换线改的是窗口在看的线。
 */

import {computed, nextTick, ref, shallowRef, watch} from "vue";
import type {ComputedRef, Ref} from "vue";

import {compileCalendar} from "@notnotype/nb-time";
import type {CompiledCalendar, Statement} from "@notnotype/nb-time";
import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {PreviewWhen, TimePendingItem} from "@notnotype/nb-canon/schema";

import type {CanonFailure} from "nbook/plugins/canon/shared/contracts";
import type {CalendarDraftSlot, CanonReads} from "nbook/plugins/canon/shared/reads";

import {ENTRY_TYPES} from "../../shared/declarations";
import {composeCreateFork, composeReorderBeat, composeUpdateFork, previewForkUntold} from "../../core/beats/beats";
import type {CreateForkCommand, UpdateForkCommand} from "../../core/beats/beats";
import type {BeatWriteContext} from "../../core/beats/types";
import type {PlotAuthorClient} from "../author";
import type {WorldBeatsSnapshot, WorldEntrySummary, WorldLineSummary} from "../beats/canon-bridge";
import {parseBinderChapterId} from "../beats/chapter-address";
import {timeKeyOf} from "../beats/shared-store";
import type {PlotBeatsSharedStore, WorldWriteOutcome} from "../beats/shared-store";
import {buildBeatIndex, compareBeatAt} from "../beats/story-beat-model";
import {parseTimeInput} from "../beats/story-beat-time-input";
import type {TimelinePageState, TimelineScale, TimelineSide} from "../pages";
import type {PlotText} from "../text";
import {fetchTimeline, lineExists, linesToRead, problemKey, timelineModel} from "./read";
import type {LooseBeat, TimelineBeat, TimelineModel, TimelineRead} from "./read";
import {createTimeText} from "./time-text";
import type {Naming, TimeText} from "./time-text";
import {applyWhen, composeEditWhen} from "./when-edit";
import type {WhenEdit} from "./when-edit";

/** 同一版世界、同一份历法、同一条线的一份画面：几样东西对得上才换，换之前接着画旧的（输出 39）。 */
export interface TimelineFrame {
    readonly line: string;
    readonly snapshot: WorldBeatsSnapshot;
    readonly compiled: CompiledCalendar;
    readonly words: TimeText;
    readonly read: TimelineRead;
    readonly model: TimelineModel;
}

export interface TimelineDeskInput {
    readonly reads: CanonReads;
    readonly client: PlotAuthorClient;
    readonly store: PlotBeatsSharedStore;
    readonly state: TimelinePageState;
    readonly text: PlotText;
    /** 开着的正文的地址。 */
    readonly activeDocument?: Readonly<Ref<string>> | undefined;
    readonly readonlyReason: ComputedRef<string | null>;
    /** 没存的历法草稿放在哪里；不给时跟着页面一起丢。 */
    readonly calendar?: CalendarDraftSlot | undefined;
    /** 在因果景枢纽里是否处于前台；退居后台时释放外部读取句柄，并推迟全书版面重排与跟随滚动。 */
    readonly active?: ComputedRef<boolean> | undefined;
}

/**
 * 正在写哪一拍的时间：`from` 是要改的那一条，没有是加一条。世界一变快照就重读、说法都成了新对象，认它要比内容（`sameStatement`）；
 * `at` 是打开时排第几，那一条被别处改掉以后编辑框留在原来的位置。
 */
export interface WhenDraft {
    readonly beat: string;
    readonly from: Statement | null;
    readonly at?: number;
}
export interface LedgerDraft extends WhenDraft {
    readonly from: Statement;
    readonly at: number;
}

/** 分叉窗口预设草稿（供测试与 Lab 场景直接打开带初值的建分叉形态；正式入口不传）。 */
export interface ForkCreateSeed {
    readonly name?: string;
    readonly type?: WorldLineSummary["type"];
    readonly who?: string;
    readonly back?: Statement extends never ? never : WorldLineSummary["back"];
    readonly carry?: readonly string[];
    readonly copied?: readonly string[];
}

/** 分叉窗口：建（从哪一拍）或改（哪条线）。 */
export type ForkTarget =
    | {readonly kind: "create"; readonly cut: string | null; readonly trigger: string | null; readonly seed?: ForkCreateSeed}
    | {readonly kind: "edit"; readonly line: string; readonly focus?: "back"};

export type TimelineDesk = ReturnType<typeof useTimelineDesk>;

export function useTimelineDesk(input: TimelineDeskInput) {
    const {reads, client, store, state, text} = input;
    const active = input.active ?? computed(() => true);
    const snapshot = store.snapshot;
    const lines = computed<readonly WorldLineSummary[]>(() => snapshot.value?.lines ?? []);
    const line = computed(() => {
        const asked = reads.line.value || MAIN_LINE;
        return snapshot.value === null || lineExists(lines.value, asked) ? asked : MAIN_LINE;
    });

    const source = reads.useExternal<{readonly lines: readonly string[]; readonly who: readonly string[]; readonly time: string}, TimelineRead>(
        "timeline",
        () => (!active.value || snapshot.value === null ? null : {lines: linesToRead(lines.value, line.value), who: [...state.people].sort(), time: timeKeyOf(snapshot.value)}),
        (asked) => fetchTimeline(client, asked),
    );
    const wordsFor = (from: WorldBeatsSnapshot, compiled: CompiledCalendar): TimeText => {
        const texts = new Map(from.changes.map((change) => [change.id, change.text] as const));
        return createTimeText({compiled, dayOne: from.dayOne, fuzzy: from.fuzzy, t: text, beat: (id) => texts.get(id) ?? null, person: (id) => from.entryById.get(id)?.name ?? null});
    };
    const frame = computed<TimelineFrame | null>((previous) => {
        if (!active.value) return previous ?? null;
        const [now, read] = [snapshot.value, source.value?.data];
        if (now === null) return null;
        if (read === undefined || read.version !== now.version || read.time !== timeKeyOf(now) || read.lines[line.value] === undefined) return previous ?? null;
        const model = timelineModel({store, snapshot: now, read, line: line.value});
        if (model === null) return previous ?? null;
        const compiled = previous != null && timeKeyOf(previous.snapshot) === timeKeyOf(now) ? previous.compiled : compileCalendar(now.calendar);
        return {line: line.value, snapshot: now, compiled, words: wordsFor(now, compiled), read, model};
    });
    const failure = computed<CanonFailure | null>(() => store.error.value ?? source.value?.error ?? null);
    const rereading = computed(() => frame.value !== null && (store.loading.value || source.value?.stale === true || frame.value.line !== line.value));
    const retry = (): void => {
        void store.retry();
        void reads.retry();
    };

    /* ---------- 线 ---------- */
    const summaryOf = (id: string): WorldLineSummary | null => lines.value.find((item) => item.id === id) ?? null;
    const lineName = (id: string): string => (id === MAIN_LINE ? text("time.line.main") : (summaryOf(id)?.name ?? text("time.line.gone")));
    const chaptersOfLine = (id: string): readonly {readonly id: string; readonly index: number}[] => (snapshot.value?.chapters ?? []).filter((chapter) => (chapter.lines.length === 0 ? id === MAIN_LINE : chapter.lines.some((segment) => segment.line === id)));
    // 线被删了或不可建：回到主线并说一声
    watch([() => reads.line.value, lines], ([asked]) => {
        if (asked === "" || snapshot.value === null || lineExists(lines.value, asked)) return;
        reads.setLine(MAIN_LINE);
        store.showNotice(text("time.line.vanished"), {tone: "warn"});
    });
    const setLine = (id: string): void => {
        if (id !== line.value) reads.setLine(id);
    };
    /** 换线以后选中的拍不在新线里：选离它最近的共同的拍（输出 37）。 */
    watch(() => frame.value?.line, (now, before) => {
        const current = frame.value;
        const chosen = selected.value;
        if (current === null || now === undefined || before === undefined || now === before || chosen === null || current.model.byId.has(chosen)) return;
        const order = current.snapshot.changes.filter((change) => change.at !== undefined).sort((a, b) => (a.at! < b.at! ? -1 : 1)).map((change) => change.id);
        const at = order.indexOf(chosen);
        const near = order.slice(0, Math.max(0, at)).reverse().find((id) => current.model.byId.has(id)) ?? current.model.sequence[0] ?? null;
        select(near);
        store.showNotice(text("time.line.beatElsewhere", {line: lineName(now)}), {tone: "info"});
    });

    /** 开着的那一章讲的是别的线（输出 38）。 */
    const openChapter = computed(() => {
        const id = parseBinderChapterId(input.activeDocument?.value);
        const chapter = id === null ? undefined : snapshot.value?.chapters.find((item) => item.id === id);
        if (chapter === undefined) return null;
        const own = chapter.lines.length === 0 ? [MAIN_LINE] : [...new Set(chapter.lines.map((segment) => segment.line))];
        return own.includes(line.value) ? null : {id: chapter.id, index: chapter.index, line: own.at(-1)!};
    });
    async function setChapterLine(chapterId: string, to: string): Promise<void> {
        const result = await store.runBinderWrite({label: text("time.line.chapterMoved", {line: lineName(to)}), origin: "timeline", chapterId, run: (writer) => writer.beats("setChapterLine", {chapterId, line: to})});
        if (!result.ok) store.showNotice(result.reason, {tone: "warn"});
    }
    async function createChapter(on: string): Promise<void> {
        const result = await store.runBinderWrite({label: text("time.line.chapterMade", {line: lineName(on)}), origin: "timeline", run: (writer) => writer.beats("createChapter", {title: lineName(on), line: on})});
        if (!result.ok) store.showNotice(result.reason, {tone: "warn"});
    }

    /* ---------- 选中与走动 ---------- */
    const selected = computed<string | null>((previous) => (active.value ? store.selection.value.beatId : (previous ?? null)));
    const beat = computed<TimelineBeat | LooseBeat | null>(() => (selected.value === null ? null : (frame.value?.model.byId.get(selected.value) ?? null)));
    /** 请画布把这一刻放进视野；`token` 变了就是又请了一次。 */
    const focus = shallowRef<{readonly beat: string; readonly token: number} | null>(null);
    let token = 0;
    const reveal = (id: string): void => {
        focus.value = {beat: id, token: ++token};
    };
    function select(id: string | null, options: {readonly reveal?: boolean; readonly side?: boolean} = {}): void {
        if (id === null) {
            store.clearSelection("timeline");
            return;
        }
        store.select(id, "timeline");
        if (options.side !== false) state.side = "beat";
        if (options.reveal === true) reveal(id);
    }
    const step = (by: 1 | -1): string | null => {
        const placed = frame.value?.model.placed ?? [];
        if (placed.length === 0) return null;
        const at = placed.findIndex((item) => item.id === selected.value);
        const next = placed[at < 0 ? (by === 1 ? 0 : placed.length - 1) : Math.min(placed.length - 1, Math.max(0, at + by))]!;
        select(next.id, {reveal: true});
        return next.id;
    };
    // 别的标签选中了一拍：跟着放进视野，不改刻度（输出 18）；退居后台时先记下，切回时间轴再滚一次
    let pendingReveal: string | null = null;
    watch(() => store.selection.value, (next) => {
        if (next.beatId === null || next.from === "timeline") {
            pendingReveal = null;
            return;
        }
        if (active.value) reveal(next.beatId);
        else pendingReveal = next.beatId;
    });
    watch(
        [active, frame],
        ([now, current]) => {
            if (!now || pendingReveal === null || current === null || snapshot.value === null) return;
            if (current.snapshot.version !== snapshot.value.version || timeKeyOf(current.snapshot) !== timeKeyOf(snapshot.value) || current.line !== line.value) return;
            const id = pendingReveal;
            pendingReveal = null;
            reveal(id);
        },
        {flush: "post"},
    );

    /* ---------- 问题 ---------- */
    const problems = computed(() => frame.value?.model.problems.items ?? []);
    const openProblem = shallowRef<TimePendingItem | null>(null);
    /** 对账页里正在改的那一句。 */
    const ledgerDraft = shallowRef<LedgerDraft | null>(null);
    const liveProblem = computed(() => {
        const key = openProblem.value === null ? null : problemKey(openProblem.value);
        return key === null ? null : (problems.value.find((item) => problemKey(item) === key) ?? null);
    });
    /** 那一项被别处解开、而作者正在这里改一句时，对账页留着：收起来会把打了一半的字一起丢掉。 */
    const problem = computed(() => liveProblem.value ?? (ledgerDraft.value === null ? null : openProblem.value));
    const settled = computed(() => problem.value !== null && liveProblem.value === null);
    const showProblem = (item: TimePendingItem | null): void => {
        if (item === null || openProblem.value === null || problemKey(item) !== problemKey(openProblem.value)) ledgerDraft.value = null;
        openProblem.value = item;
        if (item !== null) state.side = "problems";
    };
    // 修好以后那一项不在了：对账页自己收起；还在的换成新读到的那一份
    watch([liveProblem, ledgerDraft], ([now, draft]) => {
        if (now !== null) openProblem.value = now;
        else if (draft === null) openProblem.value = null;
    });

    /* ---------- 写 ---------- */
    const writing = shallowRef<WhenDraft | null>(null);
    const fork = shallowRef<ForkTarget | null>(null);
    /** 上次没存的历法草稿还在：一回来就接着改。 */
    const calendarOpen = ref(input.calendar?.draft != null);
    const blocked = input.readonlyReason;

    async function write(label: string, on: string | null, compose: Parameters<PlotBeatsSharedStore["runWorldWrite"]>[0]["compose"]): Promise<WorldWriteOutcome> {
        const before = new Set(problems.value.map(problemKey));
        const outcome = await store.runWorldWrite({label, origin: "timeline", line: line.value, shapeSafe: false, detail: {worldId: line.value, ...(on === null ? {} : {selectedId: on})}, compose});
        if (!outcome.ok) {
            store.showNotice(outcome.reason, {tone: "warn"});
            return outcome;
        }
        if (outcome.noop === true) return outcome;
        // 回执写问题多了几条、少了几条（输出 10）：等画面换到写完以后的那一版再数
        const wrote = snapshot.value?.version ?? 0;
        const stop = watch(frame, (now) => {
            if (now === null || now.snapshot.version < wrote) return;
            void nextTick(() => stop());
            const after = now.model.problems.items.map(problemKey);
            const [more, fewer] = [after.filter((key) => !before.has(key)).length, [...before].filter((key) => !after.includes(key)).length];
            if (more > 0 || fewer > 0) store.showNotice(more === 0 ? text("time.receipt.fewer", {count: fewer}) : fewer === 0 ? text("time.receipt.more", {count: more}) : text("time.receipt.both", {more, fewer}), {tone: more > 0 ? "warn" : "info"});
        }, {immediate: true});
        return outcome;
    }
    const editWhen = (id: string, edits: readonly WhenEdit[]): Promise<WorldWriteOutcome> => write(text("time.write.label", {beat: frame.value?.words.beatName(id, 10) ?? ""}), id, (ctx) => composeEditWhen(ctx, id, edits));
    const reorder = (id: string, side: "before" | "after", other: string): Promise<WorldWriteOutcome> => write(text("time.write.reorder", {beat: frame.value?.words.beatName(id, 10) ?? ""}), id, (ctx) => composeReorderBeat(ctx, id, {kind: side, beatId: other}));

    const whenOf = (id: string): readonly Statement[] => (snapshot.value?.changes.find((change) => change.id === id)?.when ?? []) as readonly Statement[];
    /** 改了以后会怎样；`null` 是没读到（断线、别的预览先回来）。 */
    async function previewWhen(id: string, edits: readonly WhenEdit[]): Promise<PreviewWhen | null> {
        const when = applyWhen(whenOf(id), edits);
        if (when === null) return null;
        const result = await client.canonRead("previewWhen", {change: id, when: [...when] as never, line: line.value, mode: "planned"});
        return result.ok ? result.value : null;
    }

    /* ---------- 一句中文读成说法 ---------- */
    const index = computed(() => {
        const beats = store.beatState(line.value);
        return beats === null ? null : buildBeatIndex(beats);
    });
    const people = computed<readonly WorldEntrySummary[]>(() => (snapshot.value?.entries ?? []).filter((entry) => entry.kind === ENTRY_TYPES.person || entry.kind === "人物"));
    /** 没写对谁的“三天后”参照哪一拍：最晚的前因，没有前因时是先后里的前一拍。 */
    function referenceFor(id: string): string | null {
        const now = index.value;
        const change = snapshot.value?.changes.find((item) => item.id === id);
        const causes = (change?.causedBy ?? []).flatMap((cause) => now?.beatById.get(cause.change) ?? []).filter((item) => item.at !== null).sort(compareBeatAt);
        if (causes.length > 0) return causes.at(-1)!.id;
        const order = frame.value?.model.sequence ?? [];
        return order[order.indexOf(id) - 1] ?? null;
    }
    function readWhen(id: string, written: string): readonly Statement[] {
        const now = index.value;
        const change = snapshot.value?.changes.find((item) => item.id === id);
        if (now === null || change === undefined) return [];
        const visible = new Set(frame.value?.model.sequence ?? []);
        return parseTimeInput(written, {
            idx: now,
            selfId: id,
            beats: now.state.beats.filter((item) => visible.has(item.id)),
            defaultRef: referenceFor(id),
            people: [...new Set((change.cast ?? []).flatMap((member) => member.who ?? []))],
            peopleNamed: (name) => people.value.filter((entry) => entry.name === name || entry.aliases.includes(name)).map((entry) => entry.id),
        }).map((candidate) => candidate.statement);
    }

    /* ---------- 分叉 ---------- */
    const contextFor = (parent: string): BeatWriteContext | null => {
        const view = store.canonView(parent);
        const now = snapshot.value;
        return view === null || now === null ? null : {view, chapters: now.chapters.map((chapter) => chapter.id), by: {kind: "author"}, baseVersion: now.version};
    };
    /** 切口之后父线上还没讲的拍；参数不合规则时给原因。 */
    async function untoldFor(command: Omit<CreateForkCommand, "copyBeatIds">): Promise<{readonly ok: true; readonly untold: readonly string[]} | {readonly ok: false; readonly failure: unknown}> {
        const ctx = contextFor(command.parent ?? MAIN_LINE);
        if (ctx === null) return {ok: false, failure: null};
        const result = await previewForkUntold(ctx, command, store.createPreviewer());
        return result.ok ? {ok: true, untold: result.untold} : {ok: false, failure: result};
    }
    async function createFork(command: CreateForkCommand): Promise<WorldWriteOutcome> {
        const outcome = await store.runWorldWrite({label: text("time.fork.made", {name: command.name}), origin: "timeline", line: command.parent ?? MAIN_LINE, shapeSafe: false, detail: {worldId: command.parent ?? MAIN_LINE, selectedId: command.cut}, compose: (ctx) => composeCreateFork(ctx, command)});
        const made = outcome.ok ? outcome.ids["tmp:line"] : undefined;
        if (made !== undefined) setLine(made);
        return outcome;
    }
    const updateFork = (parent: string, command: UpdateForkCommand): Promise<WorldWriteOutcome> => store.runWorldWrite({label: text("time.fork.changed", {name: command.name ?? ""}), origin: "timeline", line: parent, shapeSafe: false, detail: {worldId: parent}, compose: (ctx) => composeUpdateFork(ctx, command)});

    /* ---------- 刻度 ---------- */
    /** 历法里有的级：没有纪年不列纪，最小单位是日的没有钟点。 */
    const scales = computed<readonly TimelineScale[]>(() => {
        const calendar = frame.value?.snapshot.calendar;
        return [...((calendar?.eras ?? []).length > 0 ? ["era" as const] : []), "year", "month", "day", ...(calendar === undefined || calendar.unit === "day" ? [] : ["hour" as const])];
    });
    const scale = computed<TimelineScale>(() => (scales.value.includes(state.scale) ? state.scale : "day"));
    const naming = computed<Naming>(() => (frame.value?.snapshot.dayOne === undefined ? "date" : state.naming));
    const zoom = (by: 1 | -1): void => {
        const at = scales.value.indexOf(scale.value) + by;
        if (at >= 0 && at < scales.value.length) setScale(scales.value[at]!);
    };
    /** 视野中心的那一刻：换刻度时留在视野里（输出 1）。画布滚动时写。 */
    const center = shallowRef<number | null>(null);
    function setScale(next: TimelineScale, at?: number): void {
        const now = frame.value;
        if (at !== undefined) center.value = at;
        const chosen = beat.value;
        if (next === "hour" && now !== null) {
            const tick = at ?? (chosen !== null && "lo" in chosen && Number.isFinite(chosen.lo) ? chosen.lo : center.value);
            state.day = tick === null ? null : now.words.serialOf(tick);
        }
        if (scale.value === "hour" && next !== "hour" && at === undefined && state.day !== null && now !== null) center.value = state.day * now.compiled.ticksPerDay;
        state.scale = next;
    }
    const openDay = (serial: number): void => {
        state.day = serial;
        state.scale = "hour";
    };
    const showSide = (side: TimelineSide): void => {
        state.side = side;
        state.sideOpen = true;
    };

    return {
        input, active, text, store, reads, state, snapshot, frame, failure, rereading, retry, blocked,
        line, lines, lineName, summaryOf, chaptersOfLine, setLine, openChapter, setChapterLine, createChapter,
        selected, beat, select, step, focus, reveal,
        problems, problem, settled, ledgerDraft, showProblem,
        writing, fork, calendarOpen, editWhen, reorder, previewWhen, readWhen, whenOf, people, referenceFor,
        untoldFor, createFork, updateFork,
        scales, scale, naming, zoom, setScale, center, openDay, showSide,
    };
}
