/**
 * 一个窗口里的写作（docs/specs/writing/pipeline.md 的“窗口里的写作”）：开始写、收下、退回，以及运行图里看候选稿。稿纸与细纲页用的那一份在
 * `chapter-drafts.ts`，两边收下走的是这里同一个 `accept`。
 *
 * 正文只由服务端写：收下之前先让编辑器把没保存的字存好，再请服务端把这一稿写进去。接在后面的稿不动前面的字，不用先问；换掉整章的稿，
 * 正文在写稿期间改过（或窗口重载过、已经不知道开写时是什么样）就先问一次，不悄悄盖掉作者的字。章改了名、挪了卷，按章号找到它此刻的文件；
 * 哪里都没有、又说不清开写时本来就没有，按删掉处理，不在旧路径上凭空建一份。
 *
 * 服务端写文件到编辑器重新读入之间，作者可能还在打字：写之前先告诉编辑器要接上哪一截，它把两边都留下。
 *
 * 收没收下只认服务端的记录，刷新、另开窗口看到的是同一个答案；运行上的“已选定”只说明锁定了哪一稿。
 */

import {computed, shallowRef} from "@vue/reactivity";
import type {ComputedRef, ShallowRef} from "@vue/reactivity";

import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import type {TextRef} from "@notnotype/nb-ui/text";

import type {DocumentCoordinator} from "nbook/plugins/editor/shared/contracts";
import type {FilesService} from "nbook/plugins/files/shared/contracts";
import type {ChapterDraftFailure} from "nbook/plugins/inline-ai/shared/contracts";
import type {FlowRunSummary, JsonValue, WorkflowRunHandle, WorkflowRunsUi} from "nbook/plugins/workflow/shared/contracts";

import type {ChapterVersionSummary, ContractOverrides, DraftPlacement, KeepSpan, ReviewVerdict, SettledDraft, StartWritingInput, writingPipelineContract} from "../shared/contracts";
import {appendedDraft, draftTail, splitChapter} from "../shared/landing";
import {chapterTarget, usable} from "./chapters";
import type {ChapterTarget} from "./chapters";
import {failureOf, reasonText, say} from "./failures";

/** 收下以后编辑器最晚这么久读到新正文；打着字的，停下来才交给它。 */
const REREAD_MS = 15_000;

/** 开写时的正文：没有文件是 `absent`。 */
type BaselineHash = string;

export interface DraftText {
    readonly text: string;
    /** 停在半截。 */
    readonly cut: boolean;
    /** 这一稿审校时留住的原句。 */
    readonly keeps: readonly string[];
}

/** 一次运行启动时交给写作流程的几样。 */
export interface RunInput {
    readonly chapter: ChapterTarget;
    readonly placement: DraftPlacement;
    readonly joined: boolean;
    readonly instruction: string;
    readonly targetWords: number | null;
    /** 启动的人自己给的细纲；照作品的细纲写时为 null。 */
    readonly outline: string | null;
    readonly revises: {readonly run: string; readonly snapshotId: string} | null;
    readonly raw: Readonly<Record<string, unknown>>;
}

export type StartRequest = Omit<StartWritingInput, "project" | "requestId" | "chapterId" | "chapterPath">;
export type Started = {readonly ok: true; readonly run: string} | {readonly ok: false; readonly failure: ChapterDraftFailure};
export type Accepted = {readonly ok: true} | {readonly ok: false; readonly failure: ChapterDraftFailure | "confirm"};
export type Switched =
    | {readonly ok: true}
    | {readonly ok: false; readonly failure: "edited"; readonly baselineHash: string}
    | {readonly ok: false; readonly failure: ChapterDraftFailure};

/** 一次运行的候选稿：此刻看哪一稿、读到的文字、收下到哪一步。运行图里的产物与动作两块共用一份。 */
export interface DraftSession {
    readonly handle: WorkflowRunHandle;
    /** 此刻看的一稿；没选过时是最新能用的一稿。 */
    readonly shown: ComputedRef<FlowRunSummary["snapshots"][number] | null>;
    readonly first: ComputedRef<FlowRunSummary["snapshots"][number] | null>;
    show(snapshotId: string): void;
    read(snapshotId: string): Promise<DraftText | null>;
    readonly busy: ShallowRef<"adopt" | "refine" | null>;
    /** 收下会盖掉作者的字，等作者决定要不要换掉。 */
    readonly confirming: ShallowRef<boolean>;
    readonly failure: ShallowRef<TextRef | null>;
    /** 写进正文了没有；记录还没读到时为 null。选定了却没写进去的是 false：再点一次接着写。 */
    readonly settled: ComputedRef<boolean | null>;
    adopt(options?: {readonly replace?: boolean}): Promise<void>;
    refine(): Promise<void>;
}

export interface WritingSession {
    /** 作者对各次运行的决定，以服务端的记录为准；还没读到为 null，读不到按没有记录算。 */
    readonly decisions: ComputedRef<readonly SettledDraft[] | null>;
    start(target: ChapterTarget, request: StartRequest): Promise<Started>;
    /** 收下一稿：先存好作者没保存的字，再请服务端写进正文。换掉整章又没确认过时交回 `confirm`，什么也没写。 */
    accept(input: {readonly run: string; readonly snapshotId: string; readonly text: string; readonly chapter: ChapterTarget; readonly placement: DraftPlacement; readonly joined: boolean; readonly replace: boolean}): Promise<Accepted>;
    /** 列出这一章的全部版本（含用过的与此刻正在正文里的那一版）。 */
    listVersions(chapterId: string, chapterPath?: string): Promise<readonly ChapterVersionSummary[] | null>;
    /** 原位换成另一版：先存好未保存的字并核对基线；上一版在正文内被手改过且未确认时返回 `{ok: false, failure: "edited", baselineHash}`。 */
    switchVersion(input: {readonly run: string; readonly snapshotId: string; readonly chapter: ChapterTarget; readonly replaceEdited?: boolean; readonly expectedBaselineHash?: string}): Promise<Switched>;
    /** 这一章此刻的文件：改过名、挪过卷的按章号找；写的时候有、现在哪里都没有了（删了）为 null。 */
    whereIs(run: string, chapter: ChapterTarget): Promise<ChapterTarget | null>;
    /** 这一章等着决定的稿都不要了。 */
    reject(run: string, chapterId: string): Promise<ChapterDraftFailure | null>;
    draft(handle: WorkflowRunHandle): DraftSession;
}

export interface WritingSessionOptions {
    readonly project: string;
    readonly remote: RemoteClient<typeof writingPipelineContract>;
    readonly runsUi: WorkflowRunsUi;
    readonly documents: DocumentCoordinator | null;
    readonly files: Pick<FilesService, "read">;
    /** 按章号找这一章此刻的资源地址；没有为 null。 */
    readonly locate: (chapterId: string) => Promise<string | null>;
    readonly newId: () => string;
    /** 章名，同标签上写的；不认得时为 null。 */
    readonly nameOf: (address: string) => string | null;
    readonly adopted: (label: string) => void;
    readonly report: (message: string) => void;
    readonly signal: AbortSignal;
}

const record = (value: unknown): Readonly<Record<string, unknown>> | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Readonly<Record<string, unknown>> : null);

/** 快照的元数据是写作管线自己存的，界面仍逐项核对：旧版本存的可能没有这一项。 */
function keepsOf(metadata: JsonValue): readonly string[] {
    const verdict = record(record(metadata)?.["verdict"]) as Partial<ReviewVerdict> | null;
    const spans = Array.isArray(verdict?.keepSpans) ? verdict.keepSpans as readonly Partial<KeepSpan>[] : [];
    return spans.flatMap((span) => (span.quoteVerified === true && typeof span.quote === "string" ? [span.quote] : []));
}

/** 这次运行写的是哪一章、怎么放；认不出（不是写作的运行）为 null。 */
export async function readRunInput(handle: Pick<WorkflowRunHandle, "input">): Promise<RunInput | null> {
    const found = await handle.input();
    const raw = found.ok ? record(found.value) : null;
    const path = raw?.["chapterPath"];
    const chapterId = raw?.["chapterId"];
    if (raw === null || typeof path !== "string" || typeof chapterId !== "string") return null;
    const words = raw["targetWords"];
    const revises = record(raw["revises"]);
    const text = (key: string): string | null => (typeof raw[key] === "string" ? raw[key] : null);
    return {
        chapter: chapterTarget(`project://${path}`) ?? {address: `project://${path}`, chapterId, path},
        // 早先的运行没有这一项：那时只会换掉整章。
        placement: raw["placement"] === "append" ? "append" : "replace",
        joined: raw["join"] === "sentence",
        instruction: text("instruction") ?? "",
        targetWords: typeof words === "number" ? words : null,
        outline: text("outline"),
        revises: typeof revises?.["run"] === "string" && typeof revises["snapshotId"] === "string" ? {run: revises["run"], snapshotId: revises["snapshotId"]} : null,
        raw,
    };
}

export async function readDraftText(handle: Pick<WorkflowRunHandle, "text">, snapshotId: string): Promise<DraftText | string> {
    const page = await handle.text(snapshotId);
    if (!page.ok) return page.code;
    return {text: page.value.text, cut: record(record(page.value.metadata)?.["snapshot"])?.["cut"] === true, keeps: keepsOf(page.value.metadata)};
}

export function createWritingSession(options: WritingSessionOptions): WritingSession {
    const {project, remote, runsUi, documents, report} = options;
    const settled = shallowRef<readonly SettledDraft[] | null>(null);
    const unreadable = shallowRef(false);
    const decisions = computed(() => settled.value ?? (unreadable.value ? [] : null));
    /** 在这个窗口里开写的运行，那时正文的哈希。 */
    const baselines = new Map<string, BaselineHash>();
    const drafts = new Map<string, DraftSession>();

    /** 推送是整份记录；自己刚做的决定先补上，不等推送。 */
    const decided = (one: SettledDraft): void => {
        settled.value = [...(settled.value ?? []).filter((item) => item.run !== one.run), one];
    };
    async function followDecisions(): Promise<void> {
        const missed = (code: string): void => {
            unreadable.value = settled.value === null;
            report(`writing: reading settled drafts failed: ${code}`);
        };
        const take = (list: readonly SettledDraft[]): void => void (settled.value = list);
        const subscription = await remote.events.settled.subscribe({project}, take, {
            onResync: () => void remote.listSettled({project}).then((listed) => (listed.ok ? take(listed.value) : missed(listed.code))),
            onEnd: (reason) => {
                if (!options.signal.aborted) missed(reason);
            },
        });
        if (!subscription.ok) missed(subscription.code);
        else if (options.signal.aborted) subscription.value.release();
        else options.signal.addEventListener("abort", () => subscription.value.release(), {once: true});
    }
    if (project !== "") void followDecisions();

    /** 磁盘上此刻的正文。编辑器里那份不算：文件被改名、删掉时它可能还开着旧的。调用前先 `settle`。 */
    async function baselineOf(address: string): Promise<{readonly hash: BaselineHash; readonly empty: boolean} | null> {
        const found = await options.files.read(address);
        if (found.ok) return {hash: found.value.baseline.hash, empty: splitChapter(found.value.text).body.trim() === ""};
        if (found.code === "not-found") return {hash: "absent", empty: true};
        report(`writing: reading ${address} failed: ${found.code}`);
        return null;
    }

    /** 等编辑器把这份文件没保存的字存好；存不了（有冲突、输入没裁决）为假。 */
    async function settle(address: string): Promise<boolean> {
        const saved = await documents?.save([address]) ?? [];
        return saved.every((item) => item.ok);
    }
    /** 文件不在了，而开写时它在，或已经说不清（窗口重载过）。 */
    const moved = (run: string, hash: BaselineHash): boolean => hash === "absent" && baselines.get(run) !== "absent";
    const refuse = (reason: Parameters<typeof reasonText>[0]): {readonly ok: false; readonly failure: ChapterDraftFailure} => ({ok: false, failure: say(reason)});

    const named = (address: string): {readonly chapterName?: string} => {
        const name = options.nameOf(address);
        return name === null ? {} : {chapterName: name};
    };

    const placeOf = async (chapter: ChapterTarget): Promise<ChapterTarget> => {
        // 活页夹以外的章按路径认，挪走了就是另一份。
        if (chapter.chapterId === chapter.path) return chapter;
        const found = await options.files.read(chapter.address);
        if (found.ok || found.code !== "not-found") return chapter;
        const here = chapterTarget(await options.locate(chapter.chapterId));
        return here?.chapterId === chapter.chapterId ? here : chapter;
    };

    const whereIs: WritingSession["whereIs"] = async (run, chapter) => {
        const here = await placeOf(chapter);
        const baseline = await baselineOf(here.address);
        return baseline !== null && moved(run, baseline.hash) ? null : here;
    };

    const start: WritingSession["start"] = async (target, request) => {
        if (!await settle(target.address)) return refuse("blocked");
        const baseline = await baselineOf(target.address);
        const started = await remote.start({...request, project, requestId: options.newId(), chapterId: target.chapterId, chapterPath: target.path, ...named(target.address)});
        if (!started.ok) {
            report(`writing: start failed: ${started.code}`);
            return {ok: false, failure: failureOf(started.code)};
        }
        if (baseline !== null) baselines.set(started.value.run, baseline.hash);
        return {ok: true, run: started.value.run};
    };

    const accept: WritingSession["accept"] = async ({run, snapshotId, text, chapter: written, placement, joined, replace}) => {
        const chapter = await placeOf(written);
        if (!await settle(chapter.address)) return refuse("blocked");
        const baseline = await baselineOf(chapter.address);
        if (baseline === null) return refuse("other");
        if (moved(run, baseline.hash)) return refuse("moved");
        if (placement === "replace" && !replace && !baseline.empty && baselines.get(run) !== baseline.hash) return {ok: false, failure: "confirm"};
        const landed = placement === "append" ? documents?.appending?.(chapter.address, appendedDraft(text, joined ? "sentence" : "paragraph")) : undefined;
        const committed = await remote.commitDraft({
            project, runId: run, chapterId: chapter.chapterId, chapterPath: chapter.path, snapshotId,
            // 接在后面的不钉住前面的字：这一会儿别处又写了几句，照样接得上。
            ...(placement === "replace" || baseline.hash === "absent" ? {expectedBaselineHash: baseline.hash} : {}),
        });
        if (!committed.ok) {
            landed?.();
            report(`writing: commit failed: ${committed.code}`);
            return {ok: false, failure: failureOf(committed.code)};
        }
        if (landed !== undefined) setTimeout(landed, REREAD_MS);
        const {cut, savedBytesHash} = committed.value;
        baselines.set(run, savedBytesHash);
        if (settled.value?.some((item) => item.run === run && item.snapshotId === snapshotId) !== true) decided({run, chapterId: chapter.chapterId, snapshotId, at: Date.parse(committed.value.committedAt), cut, ...(cut ? {tail: draftTail(text)} : {})});
        return {ok: true};
    };

    const listVersions: WritingSession["listVersions"] = async (chapterId, chapterPath) => {
        const listed = await remote.listVersions({project, chapterId, ...(chapterPath === undefined ? {} : {chapterPath})});
        if (!listed.ok) {
            report(`writing: listing versions failed: ${listed.code}`);
            return null;
        }
        return listed.value;
    };

    const switchVersion: WritingSession["switchVersion"] = async ({run, snapshotId, chapter: written, replaceEdited, expectedBaselineHash}) => {
        const chapter = await placeOf(written);
        if (!await settle(chapter.address)) return refuse("blocked");
        const baseline = await baselineOf(chapter.address);
        if (baseline === null) return refuse("other");
        if (moved(run, baseline.hash)) return refuse("moved");
        const expected = expectedBaselineHash ?? baseline.hash;
        const committed = await remote.commitDraft({
            project,
            runId: run,
            chapterId: chapter.chapterId,
            chapterPath: chapter.path,
            snapshotId,
            mode: "switch",
            expectedBaselineHash: expected,
            ...(replaceEdited === true ? {replaceEdited: true} : {}),
        });
        if (!committed.ok) {
            if (committed.code === "draft-edited") return {ok: false, failure: "edited", baselineHash: baseline.hash};
            report(`writing: switch version failed: ${committed.code}`);
            return {ok: false, failure: failureOf(committed.code)};
        }
        const {cut, savedBytesHash} = committed.value;
        baselines.set(run, savedBytesHash);
        decided({run, chapterId: chapter.chapterId, snapshotId, at: Date.parse(committed.value.committedAt), cut});
        return {ok: true};
    };

    const reject: WritingSession["reject"] = async (run, chapterId) => {
        const dismissed = await remote.dismissDraft({project, runId: run, chapterId});
        if (!dismissed.ok) {
            report(`writing: dismiss failed: ${dismissed.code}`);
            return failureOf(dismissed.code);
        }
        decided(dismissed.value);
        return null;
    };

    function createDraft(handle: WorkflowRunHandle): DraftSession {
        const picked = shallowRef<string | null>(null);
        const busy = shallowRef<"adopt" | "refine" | null>(null);
        const confirming = shallowRef(false);
        const failure = shallowRef<TextRef | null>(null);
        const texts = new Map<string, Promise<DraftText | null>>();
        const snapshots = computed(() => handle.summary.value?.snapshots ?? []);
        const shown = computed(() => snapshots.value.find((item) => item.snapshotId === (picked.value ?? handle.summary.value?.selectedSnapshotId))
            ?? snapshots.value.findLast(usable) ?? snapshots.value.at(-1) ?? null);
        const first = computed(() => snapshots.value.find((item) => item.parentSnapshotId === null) ?? null);

        const read = (snapshotId: string): Promise<DraftText | null> => {
            let found = texts.get(snapshotId);
            if (found === undefined) {
                // 候选按内容存、不会变，读到了就留着；没读到的下次再读。
                found = readDraftText(handle, snapshotId).then((draft) => {
                    if (typeof draft !== "string") return draft;
                    report(`writing: reading ${snapshotId} failed: ${draft}`);
                    texts.delete(snapshotId);
                    return null;
                });
                texts.set(snapshotId, found);
            }
            return found;
        };

        const during = async (kind: "adopt" | "refine", work: () => Promise<TextRef | null>): Promise<void> => {
            if (busy.value !== null) return;
            busy.value = kind;
            failure.value = null;
            try {
                failure.value = await work();
            } finally {
                busy.value = null;
            }
        };

        return {
            handle,
            shown,
            first,
            busy,
            confirming,
            failure,
            settled: computed(() => {
                const run = handle.summary.value;
                if (run === null || decisions.value === null) return null;
                const found = decisions.value.find((item) => item.run === run.run)?.snapshotId ?? null;
                return found !== null && (run.selectedSnapshotId === null || run.selectedSnapshotId === found);
            }),
            show: (snapshotId) => {
                picked.value = snapshotId;
                failure.value = null;
            },
            read,
            adopt: (given = {}) => {
                confirming.value = false;
                return during("adopt", async () => {
                    const snapshot = shown.value;
                    const input = await readRunInput(handle);
                    if (snapshot === null || input === null) return reasonText("other");
                    const found = await read(snapshot.snapshotId);
                    if (found === null) return reasonText("other");
                    const done = await accept({run: handle.run, snapshotId: snapshot.snapshotId, text: found.text, chapter: input.chapter, placement: input.placement, joined: input.joined, replace: given.replace === true});
                    if (done.ok) options.adopted(snapshot.label);
                    else if (done.failure === "confirm") confirming.value = true;
                    else return done.failure.text;
                    return null;
                });
            },
            refine: () => during("refine", async () => {
                const snapshot = shown.value;
                const input = await readRunInput(handle);
                if (snapshot === null || input === null) return reasonText("other");
                const {raw} = input;
                const chapter = await placeOf(input.chapter);
                // 这一章已经没有文件了，就别再花一次钱。
                const current = await baselineOf(chapter.address);
                if (current !== null && moved(handle.run, current.hash)) return reasonText("moved");
                const reviewer = raw["explicitReviewerRole"];
                const locked = raw["lockedParagraphTexts"];
                const started = await remote.refineFromSnapshot({
                    project,
                    requestId: options.newId(),
                    sourceRunId: handle.run,
                    snapshotId: snapshot.snapshotId,
                    chapterId: chapter.chapterId,
                    chapterPath: chapter.path,
                    ...named(chapter.address),
                    ...(input.outline === null ? {} : {outline: input.outline}),
                    ...(input.targetWords === null ? {} : {targetWords: input.targetWords}),
                    maxRounds: 1,
                    ...(record(raw["contractOverrides"]) === null ? {} : {contractOverrides: raw["contractOverrides"] as ContractOverrides}),
                    ...(typeof reviewer === "string" ? {explicitReviewerRole: reviewer} : {}),
                    ...(Array.isArray(locked) ? {lockedParagraphTexts: locked.filter((item): item is string => typeof item === "string")} : {}),
                });
                if (!started.ok) {
                    report(`writing: refine failed: ${started.code}`);
                    return failureOf(started.code).text;
                }
                const baseline = baselines.get(handle.run);
                if (baseline !== undefined) baselines.set(started.value.run, baseline);
                await runsUi.open(started.value.run);
                return null;
            }),
        };
    }

    return {
        decisions,
        start,
        accept,
        listVersions,
        switchVersion,
        whereIs,
        reject,
        draft: (handle) => {
            let draft = drafts.get(handle.run);
            if (draft === undefined || draft.handle.summary !== handle.summary) {
                draft = createDraft(handle);
                drafts.set(handle.run, draft);
            }
            return draft;
        },
    };
}
