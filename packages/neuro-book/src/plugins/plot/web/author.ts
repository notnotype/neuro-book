/**
 * 浏览器里调 `nbook.plot/author`（docs/specs/plot/author-ui.md 的“输入与前置条件”）：远程的结果换成 canon 读取层收的形状
 * （`CanonResult`），剧情的失败码从 `detail.code` 取出来放到 `failure.code`（读取层与界面按它判断，例如 `cursor-stale`）。
 * 各方法的结果类型在这里，取自 `core/author/` 的类型。
 */

import type {DelegatedRemoteAccess} from "@notnotype/nb-runtime/plugins";

import {canonWorldContract, fromRemote} from "nbook/plugins/canon/shared/contracts";
import type {CanonInput, CanonOutputs, CanonResult, RemoteRaw} from "nbook/plugins/canon/shared/contracts";

import type {BeforeWriting} from "../core/before-writing";
import type {BriefResult, WithheldBeat, WithheldNote} from "../core/brief";
import type {ChapterChange} from "../core/author/chapter-changes";
import type {ChapterNotes} from "../core/author/chapter-notes";
import type {AuthorDecisionCounts, AuthorDecisionItem} from "../core/author/decisions";
import type {AuthorExperienceItem} from "../core/author/experience";
import type {AuthorAttitude, AuthorGoal, AuthorHolder} from "../core/author/goals";
import type {AuthorKnowing, AuthorName, PointRelated} from "../core/author/knowing";
import type {AuthorLedgerRow, LedgerSegment} from "../core/author/ledger";
import type {SecretRow, SecretSegment} from "../core/author/secrets";
import type {ChapterOutline} from "../core/outline";
import {plotAuthorContract} from "../shared/author";
import type {PlotAuthorInput, PlotAuthorMethod} from "../shared/author";
import {plotBeatsContract} from "../shared/beats";
import type {PlotBeatsInput, PlotBeatsMethod, PlotBeatsOutput} from "../shared/beats";
import {plotChapterDraftContract} from "../shared/chapter-draft";
import type {ChapterDraftInput, ChapterDraftMethod, ChapterDraftOutput} from "../shared/chapter-draft";
import {plotChecksContract} from "../shared/checks";
import type {PlotChecksInput, PlotChecksMethod, PlotChecksOutputs} from "../shared/checks";
import {plotWorldContract} from "../shared/contracts";
import {plotSplitContract} from "../shared/split";
import type {SplitCallInput, SplitCallOutput, SplitMethod} from "../shared/split";
import type {PlotInput} from "../shared/contracts";
import {plotInstructionsContract} from "../shared/instructions";
import type {InstructionSnapshot} from "../shared/instructions";

/** 每个结果都带的：读取输入、实际读的线、名字表。 */
export interface AuthorStamp {
    readonly version: number;
    readonly inputDigest: string;
    readonly line: string;
    readonly names: Readonly<Record<string, AuthorName>>;
}

/** 分页的结果：这一页的项与下一页的游标（没有是最后一页）。 */
export interface AuthorPage<Item> extends AuthorStamp {
    readonly items: readonly Item[];
    readonly cursor?: string;
}

export interface AuthorOutputs {
    readonly person: AuthorStamp & {readonly person: string; readonly secrets: readonly AuthorKnowing[]; readonly others: readonly AuthorKnowing[]; readonly goals: readonly AuthorGoal[]; readonly attitudes: readonly AuthorAttitude[]};
    readonly point: AuthorStamp & {
        readonly point: string;
        readonly secrecy: string;
        readonly people: readonly (AuthorKnowing & {readonly person: string})[];
        readonly peopleTotal: number;
        readonly rest: {readonly count: number; readonly unaware: boolean};
        readonly reader: {readonly degree: "knows" | "suspects" | "unaware"; readonly suspects: {readonly chapter: string | null; readonly paragraph: number | null; readonly excerpt: string} | null; readonly knows: {readonly chapter: string | null; readonly paragraph: number | null; readonly excerpt: string} | null};
        readonly related: PointRelated;
        /** “和它有关的”各列表截之前的条数（每个列表至多列 50 条）。 */
        readonly relatedTotals: Readonly<Record<keyof PointRelated, number>>;
    };
    readonly secrets: AuthorPage<SecretRow & {readonly plansMore: number}> & {readonly counts: Readonly<Record<SecretSegment, number>>; readonly candidates: readonly string[]; readonly main: readonly string[]; readonly people: readonly string[]};
    readonly goals: AuthorPage<AuthorHolder>;
    readonly ledger: AuthorPage<AuthorLedgerRow> & {readonly counts: Readonly<Record<LedgerSegment, number>>};
    readonly decisions: AuthorPage<AuthorDecisionItem> & {readonly counts: AuthorDecisionCounts};
    readonly chapterNotes: AuthorStamp & ChapterNotes;
    readonly chapterChanges: AuthorStamp & {readonly items: readonly ChapterChange[]};
    /** `withheld`：这一章的注释里，此刻拼简报会扣下哪几条、因为什么。`withheldBeats`：哪几拍的原话不进细纲段、写到了谁。 */
    readonly chapterOutline: AuthorStamp & ChapterOutline & {readonly withheld: readonly WithheldNote[]; readonly withheldBeats: readonly WithheldBeat[]};
    readonly experience: AuthorPage<AuthorExperienceItem> & {readonly uncast: number};
}

/** 仅允许只读的 canon 远程方法（所有写入一律经 `CanonReads.write` 走窗口协调层）。 */
export type CanonReadOnlyMethod =
    | "object"
    | "entry"
    | "entries"
    | "findEntries"
    | "status"
    | "preview"
    | "changes"
    | "tellings"
    | "records"
    | "decisions"
    | "lines"
    | "chapters"
    | "time"
    | "revision"
    | "timeline"
    | "previewWhen"
    | "timeRepairs"
    | "previewTime"
    | "components";

export type BeforeWritingOutput = BeforeWriting & {
    readonly version: number;
    readonly inputDigest: string;
};

export type BriefOutput = BriefResult & {readonly version: number};

export interface PlotAuthorClient {
    call<M extends PlotAuthorMethod>(method: M, input: PlotAuthorInput<M>): Promise<CanonResult<AuthorOutputs[M]>>;
    canonRead<M extends CanonReadOnlyMethod>(method: M, input: CanonInput<M>): Promise<CanonResult<CanonOutputs[M]>>;
    beats<M extends PlotBeatsMethod>(method: M, input: PlotBeatsInput<M>): Promise<CanonResult<PlotBeatsOutput<M>>>;
    /** 开写前提醒（到期决策、目标前提变化、地址守卫）；经 `nbook.plot/world` 读取。 */
    beforeWriting?(chapter: string): Promise<CanonResult<BeforeWritingOutput>>;
    /** 写前简报（docs/specs/plot/brief.md）：程序拼的，不调模型。 */
    brief?(input: PlotInput<"brief">): Promise<CanonResult<BriefOutput>>;
    /** 一章的草稿、作用与目标字数（docs/specs/plot/author-ui.md 输出 36）。 */
    draft?<M extends ChapterDraftMethod>(method: M, input: ChapterDraftInput<M>): Promise<CanonResult<ChapterDraftOutput<M>>>;
    /** 一章的写作指示：整份读、整份换，`base` 是读到的数据版本。 */
    readonly instructions?: {
        get(chapter: string): Promise<CanonResult<{readonly snapshot: InstructionSnapshot | null; readonly dataVersion: string}>>;
        put(chapter: string, snapshot: InstructionSnapshot | null, base: string): Promise<CanonResult<{readonly dataVersion: string}>>;
    };
    /** 把粗纲拆成节拍（docs/specs/plot/split.md）：对服务端那次运行的几个动作。 */
    split?<M extends SplitMethod>(method: M, input: SplitCallInput<M>): Promise<CanonResult<SplitCallOutput<M>>>;
    /** 章节体检（docs/specs/plot/checks.md）。`run` 跑完才返回，要几分钟；窗口断开它也照跑，回来以后读 `status` 与 `record`。 */
    check?<M extends PlotChecksMethod>(method: M, input: PlotChecksInput<M>): Promise<CanonResult<PlotChecksOutputs[M]>>;
}

type Raw = {readonly ok: true; readonly value: unknown} | {readonly ok: false; readonly code: string; readonly detail?: unknown};

/** 剧情的业务失败把码放在 `detail.code` 里，读取层与界面按 `failure.code` 判断。 */
function resultOf<T>(raw: Raw): CanonResult<T> {
    if (raw.ok) return {ok: true, value: raw.value as T};
    const inner = (raw.detail as {readonly code?: unknown} | undefined)?.code;
    return {ok: false, failure: {code: typeof inner === "string" ? inner : raw.code, ...(raw.detail === undefined ? {} : {detail: raw.detail})}};
}

/** `access` 每次调用时取：调用方身份要等门面签发完才能用。 */
export function createPlotAuthorClient(access: () => DelegatedRemoteAccess): PlotAuthorClient {
    return {
        call: async (method, input) => {
            const invoke = access().use(plotAuthorContract)[method] as (input: unknown) => Promise<Raw>;
            return resultOf(await invoke(input));
        },
        canonRead: async (method, input) => {
            const invoke = access().use(canonWorldContract)[method] as (input: unknown) => Promise<RemoteRaw>;
            const raw = await invoke(input);
            return fromRemote<CanonOutputs[typeof method]>(raw);
        },
        beats: async (method, input) => {
            const invoke = access().use(plotBeatsContract)[method] as (input: unknown) => Promise<Raw>;
            return resultOf(await invoke(input));
        },
        beforeWriting: async (chapter) => resultOf(await access().use(plotWorldContract).beforeWriting({chapter}) as Raw),
        brief: async (input) => resultOf(await access().use(plotWorldContract).brief(input) as Raw),
        draft: async (method, input) => {
            const invoke = access().use(plotChapterDraftContract)[method] as (input: unknown) => Promise<Raw>;
            return resultOf(await invoke(input));
        },
        instructions: {
            get: async (chapter) => resultOf(await access().use(plotInstructionsContract).get({chapter}) as Raw),
            put: async (chapter, snapshot, base) => resultOf(await access().use(plotInstructionsContract).put({chapter, snapshot, base}) as Raw),
        },
        split: async (method, input) => {
            const invoke = access().use(plotSplitContract)[method] as (input: unknown) => Promise<Raw>;
            const raw = await invoke(input);
            // “没有可用的模型”是哪一种都去同一个地方配：码不换成里面那个。
            return !raw.ok && raw.code === "unconfigured" ? {ok: false, failure: {code: raw.code, detail: raw.detail}} : resultOf(raw);
        },
        check: async (method, input) => {
            const invoke = access().use(plotChecksContract)[method] as (input: unknown) => Promise<Raw>;
            return resultOf(await invoke(input));
        },
    };
}
