/**
 * 一个窗口里的写作（docs/specs/writing/pipeline.md 的“窗口里的写作”）：开始写一章、看候选稿、采用、再精修一轮。
 *
 * 采用只走服务端的受控写入：先让编辑器把这份文件没保存的字存好，再按磁盘上此刻的哈希整章换掉，换之前的留在版本历史里。开写时记下正文的
 * 哈希；采用时对不上（写稿期间改过，或窗口重载过、已经不知道开写时是什么样）就先问一次，不悄悄盖掉作者的字。
 */

import {computed, shallowRef} from "@vue/reactivity";
import type {ComputedRef, ShallowRef} from "@vue/reactivity";

import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import type {TextRef} from "@notnotype/nb-ui/text";

import type {DocumentCoordinator} from "nbook/plugins/editor/shared/contracts";
import type {FilesService} from "nbook/plugins/files/shared/contracts";
import type {FlowRunSummary, JsonValue, WorkflowRunHandle, WorkflowRunsUi} from "nbook/plugins/workflow/shared/contracts";
import {markdownBodyOffset} from "nbook/shared/prose-spans";

import type {ContractOverrides, KeepSpan, ReviewVerdict, writingPipelineContract, WritingPresetId} from "../shared/contracts";
import {writingText} from "../shared/text";
import {chapterTarget, latestRun, needsNotice, usable} from "./chapters";
import type {ChapterTarget} from "./chapters";

/** 开写时的正文：没有文件是 `absent`。 */
type BaselineHash = string;

export interface DraftText {
    readonly text: string;
    /** 这一稿审校时留住的原句。 */
    readonly keeps: readonly string[];
}

/** 一次运行的候选稿：此刻看哪一稿、读到的文字、采用到哪一步。产物与动作两块共用一份。 */
export interface DraftSession {
    readonly handle: WorkflowRunHandle;
    /** 此刻看的一稿；没选过时是最新能用的一稿。 */
    readonly shown: ComputedRef<FlowRunSummary["snapshots"][number] | null>;
    readonly first: ComputedRef<FlowRunSummary["snapshots"][number] | null>;
    show(snapshotId: string): void;
    read(snapshotId: string): Promise<DraftText | null>;
    readonly busy: ShallowRef<"adopt" | "refine" | null>;
    /** 正文在写稿期间改过，等作者决定要不要换掉。 */
    readonly confirming: ShallowRef<boolean>;
    readonly failure: ShallowRef<TextRef | null>;
    /** 选定了一稿、还没写进正文：再点一次采用接着写。 */
    readonly unsettled: ComputedRef<boolean>;
    adopt(options?: {readonly replace?: boolean}): Promise<void>;
    refine(): Promise<void>;
}

export interface StartInput {
    readonly outline: string;
    readonly preset: WritingPresetId;
    readonly targetWords: number;
}

export interface WritingSession {
    /** 打开着的“写这一章”窗口。 */
    readonly dialog: ShallowRef<{readonly target: ChapterTarget; readonly name: string} | null>;
    /** 稿面上缘此刻要出现的运行；没有为 null。 */
    notice(address: string | null): FlowRunSummary | null;
    dismiss(run: string): void;
    /** 写好以后打开运行视图；没写成时交回给作者看的原因。 */
    start(target: ChapterTarget, input: StartInput): Promise<TextRef | null>;
    /** 入口：正在写的那一章直接看进度，否则打开窗口。 */
    enter(address: string, name: string): void;
    readonly runs: Pick<WorkflowRunsUi, "track" | "open">;
    draft(handle: WorkflowRunHandle): DraftSession;
}

export interface WritingSessionOptions {
    readonly project: string;
    readonly remote: RemoteClient<typeof writingPipelineContract>;
    readonly runsUi: WorkflowRunsUi;
    readonly documents: DocumentCoordinator | null;
    readonly files: Pick<FilesService, "read">;
    readonly newId: () => string;
    readonly now: () => number;
    readonly adopted: (label: string) => void;
    readonly report: (message: string) => void;
}

const KNOWN_ERRORS = ["role-unbound", "no-model", "no-credentials", "context-insufficient", "invalid-style-slots", "hard-gate-failed", "baseline-changed", "already-active"] as const;
type KnownError = (typeof KNOWN_ERRORS)[number];
const errorText = (code: string): TextRef => writingText((KNOWN_ERRORS as readonly string[]).includes(code) ? `errors.${code as KnownError}` : "errors.other");

const record = (value: unknown): Readonly<Record<string, unknown>> | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Readonly<Record<string, unknown>> : null);

/** 快照的元数据是写作管线自己存的，界面仍逐项核对：旧版本存的可能没有这一项。 */
function keepsOf(metadata: JsonValue): readonly string[] {
    const verdict = record(record(metadata)?.["verdict"]) as Partial<ReviewVerdict> | null;
    const spans = Array.isArray(verdict?.keepSpans) ? verdict.keepSpans as readonly Partial<KeepSpan>[] : [];
    return spans.flatMap((span) => (span.quoteVerified === true && typeof span.quote === "string" ? [span.quote] : []));
}

export function createWritingSession(options: WritingSessionOptions): WritingSession {
    const {project, remote, runsUi, documents, report} = options;
    const dialog = shallowRef<{readonly target: ChapterTarget; readonly name: string} | null>(null);
    const dismissed = shallowRef<ReadonlySet<string>>(new Set());
    /** 选定了但还没写进正文的运行：清单里它已经“采用过”，胶囊仍要留着，不然没有地方重试。 */
    const unsettled = shallowRef<ReadonlySet<string>>(new Set());
    const baselines = new Map<string, BaselineHash>();
    const drafts = new Map<string, DraftSession>();

    async function baselineOf(address: string): Promise<{readonly hash: BaselineHash; readonly empty: boolean} | null> {
        const open = documents?.snapshots?.([address])[0];
        if (open !== undefined && open.baselineHash !== null) return {hash: open.baselineHash, empty: open.text.slice(markdownBodyOffset(open.text)).trim() === ""};
        const found = await options.files.read(address);
        if (found.ok) return {hash: found.value.baseline.hash, empty: found.value.text.slice(markdownBodyOffset(found.value.text)).trim() === ""};
        if (found.code === "not-found") return {hash: "absent", empty: true};
        report(`writing: reading ${address} failed: ${found.code}`);
        return null;
    }

    /** 等编辑器把这份文件没保存的字存好；存不了（有冲突、输入没裁决）为假。 */
    async function settle(address: string): Promise<boolean> {
        const saved = await documents?.save([address]) ?? [];
        return saved.every((item) => item.ok);
    }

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

        /** 这次运行写的是哪一章，按它启动时的输入。 */
        const target = async (): Promise<{readonly chapter: ChapterTarget; readonly input: Readonly<Record<string, unknown>>} | null> => {
            const found = await handle.input();
            const input = found.ok ? record(found.value) : null;
            const path = input?.["chapterPath"];
            const chapterId = input?.["chapterId"];
            if (input === null || typeof path !== "string" || typeof chapterId !== "string") return null;
            return {input, chapter: {address: `project://${path}`, chapterId, path}};
        };

        const adoptShown = async (replace: boolean): Promise<TextRef | null> => {
            const snapshot = shown.value;
            const place = await target();
            if (snapshot === null || place === null) return errorText("other");
            const {chapter} = place;
            if (!await settle(chapter.address)) return writingText("errors.documents-blocked");
            const baseline = await baselineOf(chapter.address);
            if (baseline === null) return errorText("other");
            if (!replace && !baseline.empty && baselines.get(handle.run) !== baseline.hash) {
                confirming.value = true;
                return null;
            }
            const selected = await handle.select(snapshot.snapshotId);
            if (!selected.ok) {
                report(`writing: select failed: ${selected.code}`);
                return errorText(selected.code);
            }
            unsettled.value = new Set([...unsettled.value, handle.run]);
            const committed = await remote.commitDraft({
                mode: "server_file_commit",
                project,
                runId: handle.run,
                chapterId: chapter.chapterId,
                chapterPath: chapter.path,
                snapshotId: snapshot.snapshotId,
                expectedBaselineHash: baseline.hash,
            });
            if (!committed.ok) {
                report(`writing: commit failed: ${committed.code}`);
                return errorText(committed.code);
            }
            unsettled.value = new Set([...unsettled.value].filter((run) => run !== handle.run));
            baselines.set(handle.run, committed.value.savedBytesHash);
            options.adopted(snapshot.label);
            return null;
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
            unsettled: computed(() => unsettled.value.has(handle.run)),
            show: (snapshotId) => {
                picked.value = snapshotId;
                failure.value = null;
            },
            read: (snapshotId) => {
                let found = texts.get(snapshotId);
                if (found === undefined) {
                    // 候选按内容存、不会变，读到了就留着；没读到的下次再读。
                    found = handle.text(snapshotId).then((page) => {
                        if (page.ok) return {text: page.value.text, keeps: keepsOf(page.value.metadata)};
                        report(`writing: reading ${snapshotId} failed: ${page.code}`);
                        texts.delete(snapshotId);
                        return null;
                    });
                    texts.set(snapshotId, found);
                }
                return found;
            },
            adopt: (given = {}) => {
                confirming.value = false;
                return during("adopt", () => adoptShown(given.replace === true));
            },
            refine: () => during("refine", async () => {
                const snapshot = shown.value;
                const place = await target();
                if (snapshot === null || place === null) return errorText("other");
                const {chapter, input} = place;
                const baseline = baselines.get(handle.run);
                const words = input["targetWords"];
                const reviewer = input["explicitReviewerRole"];
                const locked = input["lockedParagraphTexts"];
                const started = await remote.refineFromSnapshot({
                    project,
                    requestId: options.newId(),
                    sourceRunId: handle.run,
                    snapshotId: snapshot.snapshotId,
                    chapterId: chapter.chapterId,
                    chapterPath: chapter.path,
                    outline: typeof input["outline"] === "string" ? input["outline"] : "",
                    ...(typeof words === "number" ? {targetWords: words} : {}),
                    maxRounds: 1,
                    ...(record(input["contractOverrides"]) === null ? {} : {contractOverrides: input["contractOverrides"] as ContractOverrides}),
                    ...(typeof reviewer === "string" ? {explicitReviewerRole: reviewer} : {}),
                    ...(Array.isArray(locked) ? {lockedParagraphTexts: locked.filter((item): item is string => typeof item === "string")} : {}),
                });
                if (!started.ok) {
                    report(`writing: refine failed: ${started.code}`);
                    return errorText(started.code);
                }
                if (baseline !== undefined) baselines.set(started.value.run, baseline);
                await runsUi.open(started.value.run);
                return null;
            }),
        };
    }

    return {
        dialog,
        runs: runsUi,
        notice: (address) => {
            const target = chapterTarget(address);
            const run = target === null ? null : latestRun(runsUi.runs.value, target.chapterId);
            if (run === null) return null;
            return unsettled.value.has(run.run) || needsNotice(run, dismissed.value, options.now()) ? run : null;
        },
        dismiss: (run) => {
            dismissed.value = new Set([...dismissed.value, run]);
        },
        enter: (address, name) => {
            const target = chapterTarget(address);
            if (target === null) return;
            const run = latestRun(runsUi.runs.value, target.chapterId);
            if (run !== null && (run.state === "running" || run.state === "waiting")) void runsUi.open(run.run);
            // 已经开着这一章的窗口时不动它：窗口不挡页面，入口还点得到，换一份会清掉写到一半的大纲。
            else if (dialog.value?.target.address !== target.address) dialog.value = {target, name};
        },
        start: async (target, input) => {
            if (!await settle(target.address)) return writingText("errors.documents-blocked");
            const baseline = await baselineOf(target.address);
            const started = await remote.start({project, requestId: options.newId(), chapterId: target.chapterId, chapterPath: target.path, outline: input.outline, targetWords: input.targetWords, preset: input.preset});
            if (!started.ok) {
                report(`writing: start failed: ${started.code}`);
                return errorText(started.code);
            }
            if (baseline !== null) baselines.set(started.value.run, baseline.hash);
            dialog.value = null;
            return null;
        },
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
