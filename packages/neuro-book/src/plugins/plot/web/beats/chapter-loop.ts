/**
 * 一章的写前简报与章节体检（docs/specs/plot/author-ui.md 的“写前简报与章节体检”）：由 `ChapterCheatView.vue` 调用；简报画在细纲下面，体检从“更多”里展开。
 *
 * - 简报由程序拼，点开才拼；开着的时候剧情又改过、或者细纲与字数又动过，只标出“不是最新的”，不自己重拼，免得作者正在读的东西换掉。
 * - 体检在项目进程里跑，几分钟，不随窗口走：这里读它的状态与记录。这个窗口开的，等 `run` 返回；别处（写作助手、另一个窗口、刷新之前）
 *   开的，隔一会儿看一次有没有跑完。
 */

import {computed, onScopeDispose, reactive, ref, shallowReactive, watch} from "vue";
import type {ComputedRef, Ref} from "vue";

import type {CanonFailure} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import {ADDRESS_FOOTER, NONE, NOTE_PREFIX, PEOPLE_HEADER, PEOPLE_HEADER_NO_POV, SCENE_MISSING} from "../../core/brief/fixed";
import type {BriefHint, BriefItem, BriefSection} from "../../core/brief/types";
import type {CheckFinding, CheckUsage, PlotChecksOutputs} from "../../shared/checks";
import {CHECK_DIAGNOSTIC_IDS, DECISION_DIAGNOSTIC_IDS, FS_DIAGNOSTIC_IDS} from "../../shared/declarations";
import type {BriefOutput, PlotAuthorClient} from "../author";

/** 条目、变更、决策的名字；作品快照里没有时是 null。 */
export type NameOf = (ref: {readonly kind: string; readonly id: string}) => string | null;

export const DEFAULT_TARGET_WORDS = 3000;
/** 别处开的体检多久看一次。 */
const POLL_MS = 2000;

// ── 写前简报 ──

/** 作者写之前要看的几段，按写手拿到的先后。通则、自陈的格式这些是给写手的，全文里有，这里不列。 */
export const BRIEF_BLOCKS = ["notes", "secrets", "people", "scene", "address", "foreshadow", "decisions", "reader", "previous"] as const;
export type BriefBlockKey = (typeof BRIEF_BLOCKS)[number];

/** 简报里给作者看的一段；`part` 是一章分段讲几条线时的哪一份。 */
export interface BriefBlock {
    readonly key: BriefBlockKey;
    readonly part: string | null;
    /** `name` 是这一项说的是谁、哪件事；没有名字的项只有 `text`。 */
    readonly items: ReadonlyArray<{readonly name: string | null; readonly text: string}>;
}

const WITHHELD_NOTE = "nbook.plot.brief.noteWithheld";
const WITHHELD_BEAT = "nbook.plot.brief.beatWithheld";
/** 没给写手的注释与拍另列（`BriefView.withheld`、`withheldBeats`）：要在它们旁边说，不是一句“要留意的”。 */
type NoteCode = Exclude<BriefHint["code"], typeof WITHHELD_NOTE | typeof WITHHELD_BEAT>;

export interface BriefNote {
    readonly code: NoteCode;
    readonly names: readonly string[];
}

export interface BriefView {
    readonly text: string;
    readonly blocks: readonly BriefBlock[];
    readonly notes: readonly BriefNote[];
    /** 没写进这份简报的细纲注释（记录 id）；为什么见 `chapterOutline` 的 `withheld`。 */
    readonly withheld: readonly string[];
    /** 原话没写进这份简报细纲段的拍（变更 id）。 */
    readonly withheldBeats: readonly string[];
    readonly omitted: readonly string[];
}

/** 细纲段里只挑作者的注释：节拍的原话就在旁边的细纲上，不再列一遍。 */
function blockItems(key: BriefBlockKey, section: BriefSection): readonly BriefItem[] {
    if (key === "notes") return section.key !== "outline" ? [] : section.items.flatMap((item) => (item.text.startsWith(NOTE_PREFIX) ? [{...item, text: item.text.slice(NOTE_PREFIX.length)}] : []));
    // 正文里段与段之间的空行在这一小块里太占地方。
    if (key === "previous" && section.key === key) return section.items.map((item) => ({...item, text: item.text.replace(/\n{2,}/gu, "\n")}));
    return section.key === key ? section.items : [];
}

/** 段里写给写手的说明，不是这一章的事；“没写场景条件”已经在要留意的里。 */
const FOR_WRITER: readonly string[] = [PEOPLE_HEADER, PEOPLE_HEADER_NO_POV, ADDRESS_FOOTER, SCENE_MISSING, NONE];

function blockItem(item: BriefItem): BriefBlock["items"][number] {
    const [first, ...rest] = item.text.split("\n");
    return first === item.label ? {name: first, text: rest.join("\n")} : {name: null, text: item.text};
}

export function briefView(brief: BriefOutput, nameOf: NameOf): BriefView {
    const parts = [{label: null, sections: brief.common}, ...brief.parts];
    const blocks = BRIEF_BLOCKS.flatMap((key) => parts.flatMap((part) => part.sections.map((section): BriefBlock => ({
        key,
        part: part.label,
        items: blockItems(key, section).filter((item) => !FOR_WRITER.includes(item.text)).map(blockItem),
    })))).filter((block) => block.items.length > 0);
    const withheld = (code: BriefHint["code"]): readonly string[] => brief.hints.flatMap((hint) => (hint.code === code ? (hint.objects ?? []).map((ref) => ref.id) : []));
    return {
        text: brief.text,
        blocks,
        notes: brief.hints.flatMap((hint) => (hint.code === WITHHELD_NOTE || hint.code === WITHHELD_BEAT ? [] : [{code: hint.code, names: (hint.objects ?? []).map((ref) => nameOf(ref) ?? ref.id)}])),
        withheld: withheld(WITHHELD_NOTE),
        withheldBeats: withheld(WITHHELD_BEAT),
        omitted: brief.record.omitted,
    };
}

export interface ChapterBriefState {
    /** 这个窗口能不能拼简报（没有接上剧情服务的地方没有）。 */
    readonly available: boolean;
    readonly outline: ComputedRef<string>;
    readonly targetWords: ComputedRef<number>;
    readonly view: ComputedRef<BriefView | null>;
    /** 拼好以后剧情改过，或细纲、字数又动过。 */
    readonly outdated: ComputedRef<boolean>;
    readonly busy: ComputedRef<boolean>;
    readonly failure: ComputedRef<CanonFailure | null>;
    setOutline(value: string): void;
    setTargetWords(value: number): void;
    generate(): Promise<void>;
}

interface BriefDraft {
    /** 作者自己改过的细纲；没改过、或改回了原样时没有。 */
    outline?: string | undefined;
    /** 在简报里单独改过的字数；没改过时跟着这一章定的。 */
    targetWords?: number;
    result?: {readonly view: BriefView; readonly version: number; readonly outline: string | undefined; readonly targetWords: number};
    failure: CanonFailure | null;
    busy: boolean;
}

/**
 * 每章的草稿，跟着窗口的剧情客户端走，不跟组件：“本章剧情”会收起、会同时开在右岛与对照页里，两处要是同一份。
 */
const draftsOf = new WeakMap<PlotAuthorClient, Map<string, BriefDraft>>();

/** 在组件的 `setup` 里调用。每章各记各的：换走再换回来，拼过的与改过的细纲都还在。 */
export function useChapterBrief(options: {
    readonly reads: CanonReads;
    readonly client: PlotAuthorClient;
    readonly chapterId: Readonly<Ref<string | null>>;
    /** 作者没动过细纲时框里显示的；简报用的是服务端从节拍算出来的那份，带作者的注释。 */
    readonly derivedOutline: Readonly<Ref<string>>;
    readonly nameOf: NameOf;
    /** 作者给这一章定的目标字数；没定时按 {@link DEFAULT_TARGET_WORDS}。 */
    readonly plannedWords?: Readonly<Ref<number | null>>;
}): ChapterBriefState {
    const {reads, client, chapterId, derivedOutline, nameOf} = options;
    const kept = draftsOf.get(client) ?? reactive(new Map<string, BriefDraft>());
    draftsOf.set(client, kept);
    const drafts = kept;
    const draftOf = (id: string): BriefDraft => {
        if (!drafts.has(id)) drafts.set(id, {failure: null, busy: false});
        return drafts.get(id)!;
    };
    const current = computed(() => (chapterId.value === null ? undefined : drafts.get(chapterId.value)));
    const outline = computed(() => current.value?.outline ?? derivedOutline.value);
    const targetWords = computed(() => current.value?.targetWords ?? options.plannedWords?.value ?? DEFAULT_TARGET_WORDS);

    async function generate(): Promise<void> {
        const id = chapterId.value;
        if (id === null || client.brief === undefined) return;
        const draft = draftOf(id);
        if (draft.busy) return;
        draft.busy = true;
        // 作者没改过细纲就不传：由服务端现算，注释也只有那样才给得到写手。
        const input = {outline: draft.outline, targetWords: targetWords.value};
        try {
            const read = await client.brief({chapter: id, targetWords: input.targetWords, ...(input.outline === undefined ? {} : {outline: input.outline})});
            draft.failure = read.ok ? null : read.failure;
            if (read.ok) draft.result = {view: briefView(read.value, nameOf), version: read.value.version, ...input};
        } catch (error) {
            draft.failure = {code: "external-failed", detail: error instanceof Error ? error.message : String(error)};
        } finally {
            draft.busy = false;
        }
    }

    return {
        available: client.brief !== undefined,
        outline,
        targetWords,
        view: computed(() => current.value?.result?.view ?? null),
        outdated: computed(() => {
            const result = current.value?.result;
            return result !== undefined && ((reads.version.value ?? result.version) > result.version || result.outline !== current.value?.outline || result.targetWords !== targetWords.value);
        }),
        busy: computed(() => current.value?.busy ?? false),
        failure: computed(() => current.value?.failure ?? null),
        setOutline: (value) => {
            // 改回框里原来那几行就是没改过：否则一直按作者另写的发，注释带不上。
            if (chapterId.value !== null) draftOf(chapterId.value).outline = value === derivedOutline.value ? undefined : value;
        },
        setTargetWords: (value) => {
            if (chapterId.value !== null) draftOf(chapterId.value).targetWords = value;
        },
        generate,
    };
}

// ── 章节体检 ──

/** 发现分成作者认得的几类；一类里是同一种事，不论它出自哪个诊断。 */
export const CHECK_GROUPS = ["slip", "earlyReveal", "violated", "newFact", "fork", "object"] as const;
export type CheckGroup = (typeof CHECK_GROUPS)[number];

const GROUP_OF: Readonly<Record<string, CheckGroup>> = {
    [CHECK_DIAGNOSTIC_IDS.possibleSlip]: "slip",
    [CHECK_DIAGNOSTIC_IDS.earlyReveal]: "earlyReveal",
    [CHECK_DIAGNOSTIC_IDS.instructionViolated]: "violated",
    [DECISION_DIAGNOSTIC_IDS.constraintViolated]: "violated",
    [DECISION_DIAGNOSTIC_IDS.decidedInText]: "violated",
    [CHECK_DIAGNOSTIC_IDS.unrecordedKnowing]: "newFact",
    [CHECK_DIAGNOSTIC_IDS.unreportedInvention]: "newFact",
    [CHECK_DIAGNOSTIC_IDS.forkSuspected]: "fork",
    [FS_DIAGNOSTIC_IDS.objectTouchedInText]: "object",
};
export const checkGroupOf = (diagnostic: string): CheckGroup | null => GROUP_OF[diagnostic] ?? null;

export interface CheckReport {
    readonly findings: readonly CheckFinding[];
    /** `calls` 是这次实际调模型的次数，沿用的答案不算。 */
    readonly usage: {readonly calls: number; readonly total: CheckUsage};
}

type Read = PlotChecksOutputs["status"] & {readonly status: PlotChecksOutputs["record"]["status"]; readonly report: CheckReport | null};

export type CheckPhase = "loading" | "unread" | "running" | "none" | "stale" | "valid";

export interface ChapterCheckState {
    readonly available: boolean;
    readonly phase: ComputedRef<CheckPhase>;
    readonly report: ComputedRef<CheckReport | null>;
    /** 最近一次没跑成、或记录读不出来；作者自己取消的不算。 */
    readonly failure: ComputedRef<CanonFailure | null>;
    readonly cancelling: ComputedRef<boolean>;
    run(): Promise<void>;
    cancel(): Promise<void>;
}

/** 过期的记录不当结论用，只说它过期了。 */
const reportOf = ({status, record, findings}: PlotChecksOutputs["record"]): CheckReport | null => status !== "valid" || record === null ? null : {
    findings,
    usage: {calls: record.usage.narrow + record.usage.fixed + record.usage.trial + record.usage.judge, total: record.usage.total},
};

/** 在组件的 `setup` 里调用。正文或剧情一变，读取层就重读，过期的记录随之换成“要重跑”。 */
export function useChapterCheck(options: {readonly reads: CanonReads; readonly client: PlotAuthorClient; readonly chapterId: Readonly<Ref<string | null>>}): ChapterCheckState {
    const {reads, client, chapterId} = options;
    const available = client.check !== undefined;
    /** 加一就再读一次；读到的结果带着它，看得出是不是要的那一次。 */
    const round = ref(0);
    const state = reads.useExternal(
        "chapterCheck",
        () => (available && chapterId.value !== null ? {chapter: chapterId.value, round: round.value} : null),
        async ({chapter, round: asked}) => {
            const [status, record] = await Promise.all([client.check!("status", {chapter}), client.check!("record", {chapter})]);
            if (!status.ok) return status;
            if (!record.ok) return record;
            const value: Read = {...status.value, status: record.value.status, report: reportOf(record.value)};
            return {ok: true, value: {...value, chapter, asked}};
        },
    );
    /** 换了章、还没读到时是空的：读取层在新的读到之前接着显示旧的，这里不拿上一章的当这一章的。 */
    const data = computed(() => (state.value?.data?.chapter === chapterId.value ? state.value?.data ?? null : null));
    const readFailure = computed(() => state.value?.error ?? null);

    /** 这个窗口开的：`run` 还没返回是 null，返回以后记下要等哪一次读取，读到才算完，中间不闪回旧结果。 */
    const mine = shallowReactive(new Map<string, number | null>());
    /** `run` 没能到项目进程（断开、正忙）时服务端没有记录，只有这里知道。 */
    const refused = shallowReactive(new Map<string, CanonFailure>());
    const cancelling = shallowReactive(new Set<string>());
    watch([data, readFailure], ([read, failed]) => {
        const id = chapterId.value;
        const waiting = id === null ? undefined : mine.get(id);
        if (id !== null && typeof waiting === "number" && (failed !== null || (read !== null && read.asked >= waiting))) mine.delete(id);
        // 连接断过、`run` 没等到结果，检查却还在跑：不算没跑成。
        if (id !== null && read?.running === true) refused.delete(id);
        if (id !== null && read?.running === false && !mine.has(id)) cancelling.delete(id);
    });

    const running = computed(() => chapterId.value !== null && (mine.has(chapterId.value) || data.value?.running === true));
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stopPolling = (): void => {
        if (timer !== null) clearTimeout(timer);
        timer = null;
    };
    watch(() => [data.value, reads.connection.value] as const, ([read, connection]) => {
        stopPolling();
        if (read?.running === true && !mine.has(read.chapter) && connection === "online") timer = setTimeout(() => (round.value += 1), POLL_MS);
    }, {immediate: true});
    onScopeDispose(stopPolling);

    const failure = computed<CanonFailure | null>(() => {
        const id = chapterId.value;
        if (id === null) return null;
        const last = data.value?.lastFailure ?? null;
        const found = refused.get(id) ?? (last === null ? null : {code: last.code, detail: last}) ?? (data.value === null ? readFailure.value : null);
        return found === null || found.code === "plot-check-cancelled" ? null : found;
    });

    return {
        available,
        phase: computed(() => {
            if (running.value) return "running";
            if (data.value === null) return readFailure.value === null ? "loading" : "unread";
            return data.value.status;
        }),
        report: computed(() => data.value?.report ?? null),
        failure,
        cancelling: computed(() => chapterId.value !== null && cancelling.has(chapterId.value)),
        run: async () => {
            const id = chapterId.value;
            if (id === null || !available || running.value) return;
            mine.set(id, null);
            refused.delete(id);
            let answer: {readonly ok: boolean; readonly failure?: CanonFailure};
            try {
                answer = await client.check!("run", {chapter: id});
            } catch (error) {
                answer = {ok: false, failure: {code: "external-failed", detail: error instanceof Error ? error.message : String(error)}};
            }
            // 正忙：别处已经在跑这一章，接着看它的状态就行。检查自己的失败码（`plot-check-*`、没有正文）服务端都记着。
            const code = answer.failure?.code ?? "";
            if (!answer.ok && !code.startsWith("plot-check-") && code !== "chapter-empty") refused.set(id, answer.failure!);
            round.value += 1;
            // 这时看着的已经是别的章：这一章下次打开会重读，不用等。
            if (chapterId.value === id) mine.set(id, round.value);
            else mine.delete(id);
        },
        cancel: async () => {
            const id = chapterId.value;
            if (id === null || !running.value) return;
            cancelling.add(id);
            const answer = await client.check!("cancel", {chapter: id}).catch(() => ({ok: false}));
            if (!answer.ok) cancelling.delete(id);
        },
    };
}

// ── 两件事合起来 ──

/** 还没处理的发现：标成按决策处理过的、只是提示的不算。 */
export const pendingFindings = (report: CheckReport | null): readonly CheckFinding[] => (report?.findings ?? []).filter((item) => item.handledBy === undefined && item.level === "pending");

/** 收在“更多”里的体检有什么要作者看的；`count` 是待处理的发现有几项。简报不算：每次点开都是照现在拼的。 */
export type LoopNotice = {readonly kind: "checkStale" | "checkFailed"} | {readonly kind: "checkPending"; readonly count: number};

export interface ChapterLoopState {
    readonly brief: ChapterBriefState;
    readonly check: ChapterCheckState;
    /** 没体检过不算：那是还没到要做的时候。 */
    readonly notices: ComputedRef<readonly LoopNotice[]>;
}

/** 在组件的 `setup` 里调用：“本章剧情”拿着它，收着的时候也看得出要不要点开。 */
export function useChapterLoop(options: Parameters<typeof useChapterBrief>[0]): ChapterLoopState {
    const brief = useChapterBrief(options);
    const check = useChapterCheck(options);
    const notices = computed((): readonly LoopNotice[] => {
        const found: LoopNotice[] = [];
        const count = pendingFindings(check.report.value).length;
        if (check.phase.value === "stale") found.push({kind: "checkStale"});
        else if (check.phase.value === "valid" && count > 0) found.push({kind: "checkPending", count});
        else if (check.phase.value !== "running" && check.phase.value !== "unread" && check.failure.value !== null) found.push({kind: "checkFailed"});
        return found;
    });
    return {brief, check, notices};
}
