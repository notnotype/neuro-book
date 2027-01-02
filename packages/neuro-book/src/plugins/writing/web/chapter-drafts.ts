/**
 * 稿纸与细纲页看的“这一章的稿”（docs/specs/writing/pipeline.md 输出 13 到 21）：把工作流的运行、服务端记下的决定与磁盘上的正文合成一份
 * `ChapterDraft`，交给 `nbook.inline-ai` 的登记处。
 *
 * 正在写的字与各稿只在运行里，收没收下只在服务端的记录里，这里不另存；窗口自己只记几样：看着哪一版、刚点下去还没开始的那一次、刚用了哪一版，
 * 与上一次点的动作为什么没成。按章记，稿纸与右栏几处用的是同一份。
 */

import {computed, effect, onScopeDispose, shallowReactive, shallowRef, watch} from "@vue/reactivity";
import type {ComputedRef, Ref, ShallowRef} from "@vue/reactivity";

import type {TextRef} from "@notnotype/nb-ui/text";

import type {FilesService} from "nbook/plugins/files/shared/contracts";
import type {HistoryRevert} from "nbook/plugins/history/shared/contracts";
import type {ChapterDraft, ChapterDraftApplied, ChapterDraftAsking, ChapterDraftCover, ChapterDraftFailure, ChapterDraftOptions, ChapterDraftSource, ChapterDraftState, ChapterDraftUsed, ChapterDraftVersion, ChapterProse} from "nbook/plugins/inline-ai/shared/contracts";
import type {FlowRunSummary, WorkflowRunHandle, WorkflowRunsUi} from "nbook/plugins/workflow/shared/contracts";

import type {ChapterVersionSummary, SettledDraft} from "../shared/contracts";
import {draftMarkdown, splitChapter} from "../shared/landing";
import {bestOf, chapterOfRun, chapterTarget, isStuck, isWriting, tierOf, waitingRuns} from "./chapters";
import type {ChapterTarget} from "./chapters";
import {reasonText, runFailure, say} from "./failures";
import type {ChapterMatches} from "./matches";
import {readDraftText, readRunInput} from "./session";
import type {AcceptInput, RunInput, StartRequest, Undecided, WritingSession} from "./session";

/** 没定过目标字数时写这么多；接着写时至少再写这么多，剩一两百字开不了头。 */
const DEFAULT_WORDS = 3000;
const LEAST_WORDS = 800;
const MOST_WORDS = 50_000;
/** 读不到一稿时隔这么久再试，最多试几次。 */
const REREAD_MS = 1500;
const REREADS = 4;

/** 一章在这个窗口里临时记的几样。 */
interface Desk {
    readonly picked: ShallowRef<string | null>;
    /** 点下去、运行还没出现在清单里；`run` 是服务端交回的号，`covers` 是它要换的那一段。 */
    readonly starting: ShallowRef<{readonly request: string; readonly run: string | null; readonly covers: ChapterDraftCover | null} | null>;
    /** 上一次点的动作为什么没成；没开始成的带着原来的请求，再试时用。 */
    readonly refused: ShallowRef<{readonly failure: ChapterDraftFailure; readonly retry: StartRequest | null} | null>;
    /** 作者看过原因、不用再说的那几次没写成的运行。 */
    readonly dismissed: ShallowRef<ReadonlySet<string>>;
    readonly using: ShallowRef<string | null>;
    /** 刚用了哪一版；`listed` 是那时的清单，清单更新以前就按它在用算。 */
    readonly applied: ShallowRef<{readonly run: string; readonly version: number; readonly group: string | null; readonly listed: readonly ChapterVersionSummary[] | null; readonly undoing: boolean; readonly failure: TextRef | null} | null>;
    readonly busy: ShallowRef<boolean>;
    /** 用哪一版之前要作者拿主意。 */
    readonly undecided: ShallowRef<{readonly run: string; readonly about: Undecided} | null>;
    /** 这一章写成过的各版；还没读到为 null。 */
    readonly written: ShallowRef<readonly ChapterVersionSummary[] | null>;
    /** 正在读清单；`stale`：读的这会儿又变了，读完再读一遍。 */
    reading: boolean;
    stale: boolean;
}

export interface ChapterDraftsOptions {
    readonly session: Pick<WritingSession, "decisions" | "start" | "accept" | "reject" | "listVersions">;
    readonly runsUi: Pick<WorkflowRunsUi, "runs" | "track" | "open">;
    readonly files: Pick<FilesService, "read" | "watch">;
    readonly matches: ChapterMatches;
    /** 账本的撤回；没装历史插件、还没登记进来时为 null。 */
    readonly history: () => HistoryRevert | null;
    readonly now: () => number;
    readonly report: (message: string) => void;
}

export interface ChapterDrafts extends ChapterDraftSource {
    /** 这一章的稿纸此刻开着；响应式。 */
    onPaper(chapterId: string): boolean;
    /** 此刻有一处底栏正露着这一章，对上了几条、为什么没对成都由它说。 */
    onDock(chapterId: string): boolean;
}

const newDesk = (): Desk => ({picked: shallowRef(null), starting: shallowRef(null), refused: shallowRef(null), dismissed: shallowRef(new Set()), using: shallowRef(null), applied: shallowRef(null), busy: shallowRef(false), undecided: shallowRef(null), written: shallowRef(null), reading: false, stale: false});

/** 服务端的清单换成界面用的说法。 */
const versionOf = (item: ChapterVersionSummary): ChapterDraftVersion => ({
    run: item.runId, version: item.version, opening: item.opening, words: item.wordCount, createdAt: item.createdAt,
    origin: item.origin.kind === "beats" ? {kind: "beats"} : {kind: item.origin.kind, version: item.origin.version},
    request: item.instruction, requestWithheld: item.instructionWithheld, cut: item.cut, polished: item.polished, unchecked: item.unchecked,
    used: item.used, active: item.active, edited: item.editedInChapter, lands: item.lands === null ? null : item.lands === "swap" ? {kind: "swap", version: item.swapsVersion} : {kind: item.lands},
});

export function createChapterDrafts({session, runsUi, files, matches, history, now, report}: ChapterDraftsOptions): ChapterDrafts {
    const desks = new Map<string, Desk>();
    const deskOf = (chapterId: string): Desk => {
        const found = desks.get(chapterId) ?? newDesk();
        desks.set(chapterId, found);
        return found;
    };
    /** 运行启动时的输入与写好的稿都不会变，读到了整个窗口共用。 */
    const inputs = shallowRef<ReadonlyMap<string, RunInput>>(new Map());
    const texts = shallowRef<ReadonlyMap<string, {readonly text: string; readonly cut: boolean}>>(new Map());
    const papers = shallowReactive(new Map<string, number>());
    const docks = new Set<{readonly chapter: Readonly<Ref<string | null>>; readonly speaks: () => boolean}>();

    /** 跟着此刻看的那次运行：正在写的字，与它的输入、写好的稿。 */
    function follow(current: ComputedRef<FlowRunSummary | null>): Readonly<Ref<WorkflowRunHandle | null>> {
        const handle = shallowRef<WorkflowRunHandle | null>(null);
        let ended = false;
        const reading = new Set<string>();
        const read = (key: string, attempt: () => Promise<boolean>, tries = 0): void => {
            if (tries === 0 && reading.has(key)) return;
            reading.add(key);
            void attempt().then((done) => {
                if (done || ended || tries >= REREADS) reading.delete(key);
                else setTimeout(() => read(key, attempt, tries + 1), REREAD_MS);
            });
        };
        const stop = watch(() => current.value?.run ?? null, (run, _before, onCleanup) => {
            if (run === null) {
                handle.value = null;
                return;
            }
            const tracked = runsUi.track(run);
            handle.value = tracked;
            onCleanup(() => tracked.release());
            if (!inputs.value.has(run)) read(run, async () => {
                const input = await readRunInput(tracked);
                if (input !== null) inputs.value = new Map(inputs.value).set(run, input);
                return input !== null;
            });
        }, {immediate: true});
        const stopTexts = watch(() => (current.value === null ? null : bestOf(current.value)?.snapshotId ?? null), (snapshotId) => {
            const tracked = handle.value;
            if (snapshotId === null || tracked === null || texts.value.has(snapshotId)) return;
            read(snapshotId, async () => {
                const draft = await readDraftText(tracked, snapshotId);
                if (typeof draft === "string") report(`writing: reading ${snapshotId} failed: ${draft}`);
                else texts.value = new Map(texts.value).set(snapshotId, draft);
                return typeof draft !== "string";
            });
        }, {immediate: true});
        onScopeDispose(() => {
            ended = true;
            stop();
            stopTexts();
        });
        return handle;
    }

    /** 磁盘上的正文，文件变了就重读。编辑器里还没存的字不算：存下来以后这里跟着变。 */
    function proseOf(target: ComputedRef<ChapterTarget | null>): Readonly<Ref<(ChapterProse & {readonly words: number; readonly body: string}) | null>> {
        const body = shallowRef<{readonly address: string; readonly text: string} | null>(null);
        let reads = 0;
        const read = async (): Promise<void> => {
            const mine = ++reads;
            const address = target.value?.address ?? null;
            if (address === null) return;
            const found = await files.read(address);
            if (mine !== reads) return;
            if (found.ok) body.value = {address, text: splitChapter(found.value.text).body};
            else if (found.code === "not-found") body.value = {address, text: ""};
            else report(`writing: reading ${address} failed: ${found.code}`);
        };
        const stop = watch(() => target.value?.address, () => void read(), {immediate: true});
        const unwatch = files.watch({kind: "local", scheme: "project"}, (message) => {
            const path = target.value?.path;
            if (message.kind === "resync" || (message.kind === "batch" && message.events.some((event) => event.path === path || (event.type === "renamed" && event.from === path)))) void read();
        });
        onScopeDispose(() => {
            reads += 1;
            stop();
            unwatch();
        });
        return computed(() => {
            const {value} = body;
            if (value === null || target.value?.address !== value.address) return null;
            return {empty: value.text.trim() === "", words: [...value.text.replace(/\s+/gu, "")].length, body: value.text};
        });
    }

    /** 重读这一章的清单；稿纸与右栏两处同时来要，只读一遍。读不到的留着上一次的。 */
    async function refresh(chapter: ChapterTarget): Promise<void> {
        const desk = deskOf(chapter.chapterId);
        desk.stale = true;
        if (desk.reading) return;
        desk.reading = true;
        while (desk.stale) {
            desk.stale = false;
            const listed = await session.listVersions(chapter.chapterId, chapter.path);
            if (listed !== null) desk.written.value = listed;
        }
        desk.reading = false;
    }

    /** 某次运行的输入与它交出的那一稿：不在眼前的旧版也读得到。 */
    async function load(run: string, snapshotId: string): Promise<{readonly input: RunInput; readonly text: string} | null> {
        const tracked = runsUi.track(run);
        try {
            const input = inputs.value.get(run) ?? await readRunInput(tracked);
            const draft = texts.value.get(snapshotId) ?? await readDraftText(tracked, snapshotId);
            if (typeof draft === "string") report(`writing: reading ${snapshotId} failed: ${draft}`);
            if (input === null || typeof draft === "string") return null;
            inputs.value = new Map(inputs.value).set(run, input);
            texts.value = new Map(texts.value).set(snapshotId, draft);
            return {input, text: draft.text};
        } finally {
            tracked.release();
        }
    }

    function open(address: Readonly<Ref<string | null>>, options: ChapterDraftOptions = {}): ChapterDraft {
        const target = computed(() => chapterTarget(address.value));
        const chapterId = computed(() => target.value?.chapterId ?? null);
        const desk = computed(() => (chapterId.value === null ? null : deskOf(chapterId.value)));
        const mine = computed(() => (chapterId.value === null ? [] : runsUi.runs.value.filter((run) => chapterOfRun(run) === chapterId.value)));
        const waiting = computed(() => (chapterId.value === null || session.decisions.value === null ? [] : waitingRuns(runsUi.runs.value, session.decisions.value, chapterId.value, now())));
        const live = computed(() => waiting.value.findLast(isWriting) ?? null);
        /** 最新的一次一个字也没写成：接着看前面的那一版，只说这一次为什么没成；再试一次也是照这一次的来。 */
        const missed = computed(() => {
            const last = waiting.value.at(-1) ?? null;
            return last !== null && !isWriting(last) && bestOf(last) === null && desk.value?.dismissed.value.has(last.run) !== true ? last : null;
        });
        /** 写好了还没定的，早的在前。 */
        const undecided = computed(() => waiting.value.filter((run) => !isWriting(run) && bestOf(run) !== null));
        /** 正文里此刻是哪一版；前半段与接着写的后半段各有一版时是后写的那一版。 */
        const activeRun = computed((): string | null => {
            const now = desk.value;
            const applied = now?.applied.value ?? null;
            if (applied !== null && applied.listed === now?.written.value) return applied.run;
            return now?.written.value?.findLast((item) => item.active)?.runId ?? null;
        });
        const listedOf = (run: string): ChapterVersionSummary | null => desk.value?.written.value?.find((item) => item.runId === run) ?? null;
        const isActive = (run: string): boolean => run === activeRun.value || listedOf(run)?.active === true;
        const runOf = (run: string | null | undefined): FlowRunSummary | null => mine.value.find((item) => item.run === run) ?? null;
        const current = computed(() => live.value ?? runOf(desk.value?.picked.value) ?? undecided.value.at(-1) ?? runOf(activeRun.value));
        const handle = follow(current);
        follow(missed);
        const prose = proseOf(target);

        // 运行一出现在清单里，“刚点下去”就到头了；它写完很久、从清单里清掉以后不能又冒出来。
        const stopStarting = watch(() => {
            const run = desk.value?.starting.value?.run ?? null;
            return run !== null && runsUi.runs.value.some((item) => item.run === run);
        }, (arrived) => {
            if (arrived && desk.value !== null) desk.value.starting.value = null;
        }, {immediate: true});
        onScopeDispose(stopStarting);
        // 清单跟着这一章的运行、作者的决定与正文变；编辑器里没存的字在读的那一刻算进去。
        onScopeDispose(watch(() => [
            target.value?.address,
            runsUi.runs.value.filter((run) => chapterOfRun(run) === chapterId.value).map((run) => `${run.run} ${run.state} ${String(run.snapshots.length)}`).join(),
            session.decisions.value,
            prose.value?.body,
        ], () => {
            if (target.value !== null) void refresh(target.value);
        }, {immediate: true}));
        if (options.paper === true) {
            const count = (id: string, by: 1 | -1): void => void papers.set(id, (papers.get(id) ?? 0) + by);
            onScopeDispose(watch(chapterId, (id, _before, onCleanup) => {
                if (id === null) return;
                count(id, 1);
                onCleanup(() => count(id, -1));
            }, {immediate: true}));
        }
        if (options.dock !== undefined) {
            const dock = {chapter: chapterId, speaks: options.dock};
            docks.add(dock);
            onScopeDispose(() => void docks.delete(dock));
        }

        /** 这一章最近收下的半截稿停在哪几个字上；没有半截的为 null。正文还停不停在那里，画的时候再看。 */
        const tail = computed(() => (session.decisions.value ?? []).filter((item) => item.chapterId === chapterId.value && item.snapshotId !== null && (item.tail ?? "") !== "").reduce<SettledDraft | null>((last, item) => (last === null || item.at >= last.at ? item : last), null)?.tail ?? null);

        const nextVersion = computed(() => Math.max(0, ...(desk.value?.written.value ?? []).map((item) => item.version)) + 1);
        const segmentOf = (item: ChapterVersionSummary | null | undefined): ChapterDraftCover | null => (item?.active === true && item.inProse !== null ? {kind: "part", ...item.inProse} : null);
        /** 用某一版会换掉正文里哪一段：清单上写明了的照它；还在写的没进清单，按它是哪一批、照着哪一版改的认，同服务端收下时一样。 */
        const coverOf = (run: string, input: Pick<RunInput, "batch" | "revises" | "placement">): ChapterDraftCover | null => {
            const written = desk.value?.written.value ?? [];
            const swaps = listedOf(run)?.swapsVersion ?? null;
            const inPlace = written.find((item) => item.active && (swaps !== null ? item.version === swaps : (input.batch !== null && item.batchId === input.batch) || item.runId === input.revises?.run));
            if (inPlace !== undefined) return segmentOf(inPlace);
            return input.placement === "replace" && prose.value?.empty === false ? {kind: "whole"} : null;
        };

        interface Shown {readonly chapter: string | null; readonly state: ChapterDraftState | null}
        const blank = {phase: "writing", text: "", cut: false, unchecked: false, covers: null, joinsAfter: null, busy: false, requestWithheld: false, failure: null} as const;
        /** 要读的还没读到时照旧，不先收掉再出现；换了章不算。 */
        const shown = computed<Shown>((before) => {
            const chapter = chapterId.value;
            const now = desk.value;
            const say = (state: ChapterDraftState | null): Shown => ({chapter, state});
            const hold = (): Shown => (before?.chapter === chapter ? before! : say(null));
            if (chapter === null || now === null) return say(null);
            const pending = now.starting.value;
            if (pending !== null) return say({...blank, id: "starting", request: pending.request, version: nextVersion.value, covers: pending.covers});
            const run = current.value;
            const refused = now.refused.value;
            const missedInput = missed.value === null ? undefined : inputs.value.get(missed.value.run);
            // 没写成的那句交代留着：能照原话再试，也能改了再试。
            const failure = refused?.failure ?? (missed.value === null ? null : runFailure(missed.value, false));
            const asked = refused?.retry != null ? {request: refused.retry.instruction ?? "", requestWithheld: false} : missedInput === undefined ? null : {request: missedInput.instruction, requestWithheld: missedInput.withheld};
            if (run === null || (!isWriting(run) && isActive(run.run))) {
                return say(failure === null ? null : {...blank, id: missed.value?.run ?? "starting", phase: "ready", request: "", ...asked, version: nextVersion.value, busy: now.busy.value, failure});
            }
            const input = inputs.value.get(run.run);
            const best = bestOf(run);
            const draft = best === null ? undefined : texts.value.get(best.snapshotId);
            if (input === undefined) return hold();
            const writing = isWriting(run);
            const typed = best === null && !writing ? "" : [...handle.value?.run === run.run ? handle.value.live.value.values() : []].at(0)?.text ?? "";
            // 初稿一写完，活的那份后面接的是审校的回复；读到成稿之前照旧画刚才的。
            if (best !== null && draft === undefined) return hold();
            const raw = draft?.text ?? typed;
            const covers = coverOf(run.run, input);
            return say({
                id: run.run,
                phase: writing ? (best === null ? "writing" : "reviewing") : "ready",
                text: draftMarkdown(raw),
                cut: draft?.cut === true,
                // 审修中途停下、断开的也没审完；直写的本来就不审。
                unchecked: !writing && best !== null && draft?.cut !== true && (best.status === "needs_review" || (tierOf(run.flow) !== "fast" && run.state !== "completed")),
                covers,
                // 同服务端收下时一样认：上一次收下的停在半截，正文还停在它末尾那几个字上。
                joinsAfter: covers === null && input.joined && !/^\s*\n/u.test(raw) ? tail.value : null,
                request: input.instruction,
                requestWithheld: input.withheld,
                ...(failure === null ? {} : asked),
                version: listedOf(run.run)?.version ?? nextVersion.value,
                busy: now.busy.value || handle.value?.stopping.value === true,
                failure: failure ?? runFailure(run, best !== null),
            });
        });

        /** 一次只做一件；`run` 是对着哪次运行点的。 */
        const during = async (work: (at: Desk, chapter: ChapterTarget) => Promise<void>): Promise<void> => {
            const [at, chapter] = [desk.value, target.value];
            if (at === null || chapter === null || at.busy.value) return;
            at.busy.value = true;
            try {
                await work(at, chapter);
            } finally {
                at.busy.value = false;
            }
        };
        const launch = async (at: Desk, chapter: ChapterTarget, request: StartRequest, covers: ChapterDraftCover | null = null): Promise<void> => {
            at.refused.value = null;
            at.undecided.value = null;
            at.applied.value = null;
            // 上一次没写成的，这一次顶上了：这一次也没开始成时只说这一次的。
            if (missed.value !== null) at.dismissed.value = new Set(at.dismissed.value).add(missed.value.run);
            at.starting.value = {request: request.instruction ?? "", run: null, covers};
            // 停着没做完的那次占着这一章：另写一版就是不要它了。
            const stuck = mine.value.find(isStuck);
            const started = await session.start(chapter, {...request, ...(stuck === undefined ? {} : {supersede: stuck.run})});
            if (started.ok) {
                at.picked.value = null;
                at.starting.value = runsUi.runs.value.some((run) => run.run === started.run) ? null : {request: request.instruction ?? "", run: started.run, covers};
                return;
            }
            at.starting.value = null;
            at.refused.value = {failure: started.failure, retry: request};
        };
        /** 一次运行启动时的输入；没跟着看的旧版现读。 */
        const inputOf = async (run: string): Promise<RunInput | null> => {
            const known = inputs.value.get(run);
            if (known !== undefined) return known;
            const tracked = runsUi.track(run);
            try {
                const input = await readRunInput(tracked);
                if (input !== null) inputs.value = new Map(inputs.value).set(run, input);
                return input;
            } finally {
                tracked.release();
            }
        };
        const reject = (): Promise<void> => during(async (at, chapter) => {
            const run = live.value ?? undecided.value.at(-1) ?? missed.value;
            at.refused.value = null;
            at.undecided.value = null;
            at.picked.value = null;
            if (run === null) return;
            if (isWriting(run)) await handle.value?.stop();
            const failure = await session.reject(run.run, chapter.chapterId);
            if (failure !== null) at.refused.value = {failure, retry: null};
        });

        /** 这次运行交出的是哪一稿；清单还没读到时照运行上的。 */
        const snapshotOf = (run: string): string | null => {
            const summary = runsUi.runs.value.find((item) => item.run === run);
            const best = summary === undefined ? null : bestOf(summary);
            return best?.snapshotId ?? listedOf(run)?.snapshotId ?? null;
        };
        const use = async (run: string, given: Pick<AcceptInput, "mode" | "confirmed"> = {}): Promise<ChapterDraftUsed> => {
            let used: ChapterDraftUsed = {status: "busy"};
            await during(async (at, {chapterId: chapter}) => {
                at.undecided.value = null;
                at.refused.value = null;
                at.using.value = run;
                const refuse = (failure: ChapterDraftFailure): void => {
                    at.refused.value = {failure, retry: null};
                    used = {status: "failed", failure};
                };
                try {
                    const snapshotId = snapshotOf(run);
                    const found = snapshotId === null ? null : await load(run, snapshotId);
                    if (snapshotId === null || found === null) return refuse(say("other"));
                    const {input, text} = found;
                    const mode = given.mode ?? (listedOf(run)?.lands === "swap" ? "switch" : "adopt");
                    const accepted = await session.accept({run, snapshotId, text, chapter: input.chapter, placement: input.placement, joined: input.joined, ...given, mode});
                    if (accepted.ok) {
                        used = {status: "used", run: accepted.active.run};
                        // 不再翻看：在用的就是它，撤回以后稿纸上也照着正文来。
                        at.picked.value = null;
                        at.applied.value = {run: accepted.active.run, version: listedOf(run)?.version ?? nextVersion.value, group: accepted.group, listed: at.written.value, undoing: false, failure: null};
                        matches.expect(chapter);
                    } else if (accepted.undecided !== null) {
                        at.undecided.value = {run, about: accepted.undecided};
                        used = {status: "asking"};
                    } else refuse(accepted.failure);
                } finally {
                    at.using.value = null;
                }
            });
            return used;
        };

        /** 经账本撤回：只退这一次写进去的，别处后来写的字留着；同一处又改过的整个不动。 */
        const undoUse = (group: string): Promise<void> => during(async (at, chapter) => {
            const applied = at.applied.value;
            const ledger = history();
            if (applied === null || ledger === null) return;
            at.applied.value = {...applied, undoing: true, failure: null};
            const outcome = await ledger.revert({groups: [group]});
            if (outcome.status === "reverted" || outcome.status === "nothing") {
                at.applied.value = null;
                return refresh(chapter);
            }
            const conflict = outcome.status === "blocked" && outcome.files.some((file) => file.result === "conflict");
            if (outcome.status === "failed") report(`writing: undoing ${applied.run} failed: ${outcome.code}`);
            at.applied.value = {...applied, undoing: false, failure: reasonText(outcome.status === "documents-blocked" ? "blocked" : conflict ? "rewritten" : "not-undone")};
        });

        return {
            state: computed(() => shown.value.state),
            prose,
            matching: (beats) => {
                const text = prose.value;
                const decisions = session.decisions.value;
                if (chapterId.value === null) return null;
                if (text === null || decisions === null) return {phase: "reading", failure: null};
                const accepted = decisions.filter((item) => item.chapterId === chapterId.value && item.snapshotId !== null).map((item) => item.at);
                return matches.of(chapterId.value, {body: text.body, beats, acceptedAt: accepted.length === 0 ? null : Math.max(...accepted)});
            },
            matched: computed(() => (chapterId.value === null || prose.value === null ? null : matches.matched(chapterId.value, prose.value.body))),
            match: async () => {
                if (target.value !== null) await matches.start(target.value);
            },
            start: ({targetWords, review, instruction}) => during(async (at, chapter) => {
                // 已经有一次在写、在等作者定：先定它，不多开一次。
                if (live.value !== null || undecided.value.length > 0) return;
                const whole = targetWords ?? DEFAULT_WORDS;
                const written = prose.value?.words ?? 0;
                const left = written === 0 ? whole : Math.max(LEAST_WORDS, whole - written);
                const asked = instruction === undefined || instruction.trim() === "" ? undefined : instruction.trim();
                await launch(at, chapter, {
                    targetWords: Math.min(MOST_WORDS, Math.max(100, left)),
                    preset: review ? "quality_review" : "fast_single",
                    placement: "append",
                    ...(asked === undefined ? {} : {instruction: asked}),
                });
            }),
            stop: async () => {
                if (live.value === null) return;
                await handle.value?.stop();
            },
            again: (instruction) => during(async (at, chapter) => {
                const retry = at.refused.value?.retry ?? null;
                if (retry !== null && instruction === "") return launch(at, chapter, retry);
                // 一版都没看着（都说了不要）时，照最新的那一版再写。
                const run = (instruction === "" ? missed.value : null) ?? current.value ?? runOf(at.written.value?.at(-1)?.runId) ?? missed.value;
                const input = run === null ? null : await inputOf(run.run);
                if (run === null || input === null) {
                    if (retry !== null) await launch(at, chapter, {...retry, instruction});
                    return;
                }
                const best = bestOf(run);
                const revises = instruction === "" ? input.revises : best === null ? null : {run: run.run, snapshotId: best.snapshotId};
                const asked = instruction === "" ? input.instruction : instruction;
                const active = activeRun.value === run.run || isActive(run.run) ? segmentOf(listedOf(run.run)) : coverOf(run.run, input);
                await launch(at, chapter, {
                    targetWords: input.targetWords ?? DEFAULT_WORDS,
                    preset: tierOf(run.flow) === "fast" ? "fast_single" : "quality_review",
                    placement: input.placement,
                    // 不说是哪一版的另一种写法，写手会当正文里那一版是前文，接着往下写。
                    ...(revises === null ? {alternativeOf: {run: run.run}} : {revises}),
                    ...(input.outline === null ? {} : {outline: input.outline}),
                    ...(asked === "" ? {} : {instruction: asked}),
                }, active);
            }),
            versions: computed(() => {
                const written = desk.value?.written.value ?? null;
                const applied = desk.value?.applied.value ?? null;
                if (written === null || applied === null || applied.listed !== written) return written?.map(versionOf) ?? null;
                // 刚用成、清单还没读回来：在用的已经是它，它换掉的那一版不在用了。不然翻回“正在用的”会翻到刚换下去的那一版。
                const used = written.find((item) => item.runId === applied.run);
                return written.map((item) => {
                    const version = versionOf(item);
                    if (item.runId === applied.run) return {...version, used: true, active: true, edited: false, lands: null};
                    return item.active && (used?.lands === "whole" || item.version === used?.swapsVersion) ? {...version, active: false, edited: false} : version;
                });
            }),
            touched: () => {
                if (target.value !== null && desk.value?.written.value?.some((item) => item.active) === true) void refresh(target.value);
            },
            read: async (run) => {
                const snapshotId = snapshotOf(run);
                const found = snapshotId === null ? null : await load(run, snapshotId);
                return found === null ? null : draftMarkdown(found.text);
            },
            viewing: computed(() => (live.value !== null || desk.value?.starting.value != null ? null : current.value?.run ?? null)),
            view: (run) => {
                const at = desk.value;
                if (at === null || live.value !== null || at.starting.value !== null || at.busy.value) return;
                at.picked.value = run;
                at.undecided.value = null;
                // 换着看的时候，上一个动作为什么没成就过去了；没写成的那一次还留着，原话还能再试。
                if (at.refused.value?.retry === null) at.refused.value = null;
            },
            undecided: computed(() => undecided.value.length > 0),
            use: (run) => use(run),
            using: computed(() => desk.value?.using.value ?? null),
            applied: computed((): ChapterDraftApplied | null => {
                const applied = desk.value?.applied.value ?? null;
                // 作者在编辑器里自己撤回了、删掉了：没什么可撤的了。
                if (applied === null || (applied.listed !== desk.value?.written.value && !isActive(applied.run))) return null;
                const {run, version, group, undoing, failure} = applied;
                return {run, version, undoing, failure, undo: group === null || history() === null ? null : () => undoUse(group)};
            }),
            asking: computed<ChapterDraftAsking | null>(() => {
                const asked = desk.value?.undecided.value ?? null;
                if (asked === null) return null;
                if (asked.about.kind === "missing") return {kind: "missing", run: asked.run};
                const {removed, authored, whole} = asked.about.span;
                return {kind: "edited", run: asked.run, removed, authored, whole};
            }),
            answer: async (go) => {
                const asked = desk.value?.undecided.value ?? null;
                if (desk.value === null || asked === null) return null;
                desk.value.undecided.value = null;
                if (!go) return null;
                return use(asked.run, asked.about.kind === "missing" ? {mode: "append"} : {confirmed: asked.about.span.fingerprint});
            },
            reject,
            dismiss: () => during(async (at, chapter) => {
                const run = missed.value;
                at.refused.value = null;
                if (run === null) return;
                at.dismissed.value = new Set(at.dismissed.value).add(run.run);
                // 记进作品里，刷新以后也不再说；但记下的是“这以前写的都不等了”，还有写好没定的就只在这个窗口里收起。
                if (undecided.value.length === 0) await session.reject(run.run, chapter.chapterId);
            }),
            details: () => {
                if (current.value !== null) void runsUi.open(current.value.run);
            },
        };
    }

    return {open, onPaper: (chapterId) => (papers.get(chapterId) ?? 0) > 0, onDock: (chapterId) => [...docks].some((dock) => dock.chapter.value === chapterId && dock.speaks())};
}

/**
 * 一章写完、没写成时告诉作者；他正看着这一章的稿纸时不用。只说在这个窗口里看着它在写的那几次：重开窗口不翻旧账。说过以后他自己回到了这一章，
 * 或在别处收下、退回了，那句话就过时了，交 `moot` 收走。
 */
export function followFinished(options: {
    readonly runs: Readonly<Ref<readonly FlowRunSummary[]>>;
    readonly onPaper: (chapterId: string) => boolean;
    readonly finished: (run: FlowRunSummary, failure: TextRef | null) => void;
    readonly moot: (run: string) => void;
}): () => void {
    let writing = new Set<string>();
    /** 说过、还没过时的几次。 */
    const told = shallowReactive(new Set<string>());
    const settled = (run: FlowRunSummary): boolean => run.state === "abandoned" || run.selectedSnapshotId !== null;
    const stopTelling = watch(() => options.runs.value, (runs: readonly FlowRunSummary[]) => {
        for (const run of runs) {
            const chapter = chapterOfRun(run);
            // 作者自己停下、收下（选定）、退回的不用说。
            if (chapter === null || !writing.has(run.run) || isWriting(run) || run.state === "paused" || settled(run) || options.onPaper(chapter)) continue;
            told.add(run.run);
            options.finished(run, runFailure(run, bestOf(run) !== null)?.text ?? null);
        }
        writing = new Set(runs.filter((run) => chapterOfRun(run) !== null && isWriting(run)).map((run) => run.run));
    }, {immediate: true});
    const clearing = effect(() => {
        for (const run of options.runs.value) {
            const chapter = chapterOfRun(run);
            if (!told.has(run.run) || chapter === null || !(settled(run) || options.onPaper(chapter))) continue;
            told.delete(run.run);
            options.moot(run.run);
        }
    });
    return () => {
        stopTelling();
        clearing.effect.stop();
    };
}
