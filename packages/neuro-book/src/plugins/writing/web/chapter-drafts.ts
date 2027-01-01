/**
 * 稿纸与细纲页看的“这一章的稿”（docs/specs/writing/pipeline.md 输出 13 到 21）：把工作流的运行、服务端记下的决定与磁盘上的正文合成一份
 * `ChapterDraft`，交给 `nbook.inline-ai` 的登记处。
 *
 * 正在写的字与各稿只在运行里，收没收下只在服务端的记录里，这里不另存；窗口自己只记三样：看着第几版、刚点下去还没开始的那一次，与上一次
 * 点的动作为什么没成。按章记，稿纸与细纲页两处用的是同一份。
 */

import {computed, effect, onScopeDispose, shallowReactive, shallowRef, watch} from "@vue/reactivity";
import type {ComputedRef, Ref, ShallowRef} from "@vue/reactivity";

import type {TextRef} from "@notnotype/nb-ui/text";

import type {FilesService} from "nbook/plugins/files/shared/contracts";
import type {ChapterDraft, ChapterDraftAsking, ChapterDraftFailure, ChapterDraftOptions, ChapterDraftSource, ChapterDraftState, ChapterDraftVersion, ChapterProse} from "nbook/plugins/inline-ai/shared/contracts";
import type {FlowRunSummary, WorkflowRunHandle, WorkflowRunsUi} from "nbook/plugins/workflow/shared/contracts";

import type {ChapterVersionSummary, SettledDraft} from "../shared/contracts";
import {draftMarkdown, splitChapter} from "../shared/landing";
import {bestOf, chapterOfRun, chapterTarget, isStuck, isWriting, tierOf, waitingRuns} from "./chapters";
import type {ChapterTarget} from "./chapters";
import {runFailure, say} from "./failures";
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
    /** 点下去、运行还没出现在清单里；`run` 是服务端交回的号。 */
    readonly starting: ShallowRef<{readonly request: string; readonly run: string | null} | null>;
    /** 上一次点的动作没成：对着哪次运行点的（一次都没有时为 null），为什么；没开始成的带着原来的请求，再试时用。 */
    readonly refused: ShallowRef<{readonly run: string | null; readonly failure: ChapterDraftFailure; readonly retry: StartRequest | null} | null>;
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
    readonly now: () => number;
    readonly report: (message: string) => void;
}

export interface ChapterDrafts extends ChapterDraftSource {
    /** 这一章的稿纸此刻开着；响应式。 */
    onPaper(chapterId: string): boolean;
    /** 此刻有一处底栏正露着这一章，对上了几条、为什么没对成都由它说。 */
    onDock(chapterId: string): boolean;
}

const newDesk = (): Desk => ({picked: shallowRef(null), starting: shallowRef(null), refused: shallowRef(null), busy: shallowRef(false), undecided: shallowRef(null), written: shallowRef(null), reading: false, stale: false});

/** 服务端的清单换成界面用的说法。 */
const versionOf = (item: ChapterVersionSummary): ChapterDraftVersion => ({
    run: item.runId, version: item.version, opening: item.opening, words: item.wordCount, createdAt: item.createdAt,
    origin: item.origin.kind === "beats" ? {kind: "beats"} : {kind: item.origin.kind, version: item.origin.version},
    request: item.instruction, requestWithheld: item.instructionWithheld, cut: item.cut, polished: item.polished, unchecked: item.unchecked,
    used: item.used, active: item.active, edited: item.editedInChapter, swaps: item.swapsVersion,
});

export function createChapterDrafts({session, runsUi, files, matches, now, report}: ChapterDraftsOptions): ChapterDrafts {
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
        const waiting = computed(() => (chapterId.value === null || session.decisions.value === null ? [] : waitingRuns(runsUi.runs.value, session.decisions.value, chapterId.value, now())));
        /** 最新的一次一个字也没写成。前面还有稿的，接着看前面那一稿，只说这一次为什么没成；再试一次也是照这一次的来。 */
        const missed = computed(() => {
            const last = waiting.value.at(-1) ?? null;
            return last !== null && waiting.value.length > 1 && !isWriting(last) && bestOf(last) === null ? last : null;
        });
        const versions = computed(() => waiting.value.filter((run) => run !== missed.value));
        const current = computed(() => versions.value.find((run) => run.run === desk.value?.picked.value) ?? versions.value.at(-1) ?? null);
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

        /** 这一章上一次收下的稿停在哪几个字上；不是半截的为 null。 */
        const tail = computed(() => (session.decisions.value ?? []).filter((item) => item.chapterId === chapterId.value && item.snapshotId !== null).reduce<SettledDraft | null>((last, item) => (last === null || item.at >= last.at ? item : last), null)?.tail ?? null);

        interface Shown {readonly chapter: string | null; readonly state: ChapterDraftState | null}
        const blank = {phase: "writing", text: "", cut: false, unchecked: false, replaces: false, joinsAfter: null, version: 1, versions: 1, busy: false, requestWithheld: false, failure: null} as const;
        /** 要读的还没读到时照旧，不先收掉再出现；换了章不算。 */
        const shown = computed<Shown>((before) => {
            const chapter = chapterId.value;
            const now = desk.value;
            const say = (state: ChapterDraftState | null): Shown => ({chapter, state});
            const hold = (): Shown => (before?.chapter === chapter ? before! : say(null));
            if (chapter === null || now === null) return say(null);
            const pending = now.starting.value;
            if (pending !== null) return say({...blank, id: "starting", request: pending.request});
            const run = current.value;
            const refused = now.refused.value;
            if (run === null) return say(refused === null || refused.run !== null ? null : {...blank, id: "starting", phase: "ready", request: refused.retry?.instruction ?? "", busy: now.busy.value, failure: refused.failure});
            const input = inputs.value.get(run.run);
            const best = bestOf(run);
            const draft = best === null ? undefined : texts.value.get(best.snapshotId);
            if (input === undefined) return hold();
            const live = isWriting(run);
            const typed = best === null && !live ? "" : [...handle.value?.run === run.run ? handle.value.live.value.values() : []].at(0)?.text ?? "";
            // 初稿一写完，活的那份后面接的是审校的回复；读到成稿之前照旧画刚才的。
            if (best !== null && draft === undefined) return hold();
            const raw = draft?.text ?? typed;
            const replaces = input.placement === "replace";
            const at = versions.value.indexOf(run);
            const missedInput = missed.value === null ? undefined : inputs.value.get(missed.value.run);
            // 发起失败或运行中失败（如没额度）时保留那句交代，供作者修改或直接再试。
            const requestText = refused?.run === run.run && refused.retry !== null
                ? (refused.retry.instruction ?? "")
                : missedInput !== undefined
                    ? missedInput.instruction
                    : input.instruction;
            return say({
                id: run.run,
                phase: live ? (best === null ? "writing" : "reviewing") : "ready",
                text: draftMarkdown(raw),
                cut: draft?.cut === true,
                // 审修中途停下、断开的也没审完；直写的本来就不审。
                unchecked: !live && best !== null && draft?.cut !== true && (best.status === "needs_review" || (tierOf(run.flow) !== "fast" && run.state !== "completed")),
                replaces,
                // 同服务端收下时一样认：上一次收下的停在半截，正文还停在它末尾那几个字上。
                joinsAfter: !replaces && input.joined && !/^\s*\n/u.test(raw) ? tail.value : null,
                request: requestText,
                requestWithheld: refused?.run !== run.run && (missedInput ?? input).withheld,
                version: at + 1,
                versions: versions.value.length,
                busy: now.busy.value || handle.value?.stopping.value === true,
                failure: refused?.run === run.run ? refused.failure : missed.value !== null ? runFailure(missed.value, false) : runFailure(run, best !== null),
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
        const launch = async (at: Desk, chapter: ChapterTarget, request: StartRequest): Promise<void> => {
            at.refused.value = null;
            at.undecided.value = null;
            const before = current.value?.run ?? null;
            at.starting.value = {request: request.instruction ?? "", run: null};
            // 停着没做完的那次占着这一章：另写一版就是不要它了。
            const stuck = runsUi.runs.value.find((run) => chapterOfRun(run) === chapter.chapterId && isStuck(run));
            const started = await session.start(chapter, {...request, ...(stuck === undefined ? {} : {supersede: stuck.run})});
            if (started.ok) {
                at.picked.value = null;
                at.starting.value = runsUi.runs.value.some((run) => run.run === started.run) ? null : {request: request.instruction ?? "", run: started.run};
                return;
            }
            at.starting.value = null;
            at.refused.value = {run: before, failure: started.failure, retry: request};
        };
        const chapterInput = (run: FlowRunSummary | null): RunInput | null => (run === null ? null : inputs.value.get(run.run) ?? null);
        const reject = (): Promise<void> => during(async (at, chapter) => {
            const run = current.value;
            at.refused.value = null;
            at.undecided.value = null;
            if (run === null) return;
            if (isWriting(run)) await handle.value?.stop();
            const failure = await session.reject(run.run, chapter.chapterId);
            if (failure !== null) at.refused.value = {run: run.run, failure, retry: null};
        });

        const listedOf = (run: string): ChapterVersionSummary | null => desk.value?.written.value?.find((item) => item.runId === run) ?? null;
        /** 这次运行交出的是哪一稿；清单还没读到时照运行上的。 */
        const snapshotOf = (run: string): string | null => {
            const summary = runsUi.runs.value.find((item) => item.run === run);
            const best = summary === undefined ? null : bestOf(summary);
            return best?.snapshotId ?? listedOf(run)?.snapshotId ?? null;
        };
        const use = async (run: string, given: Pick<AcceptInput, "mode" | "confirmed"> = {}): Promise<string | null> => {
            let active: string | null = null;
            await during(async (at) => {
                at.undecided.value = null;
                at.refused.value = null;
                const snapshotId = snapshotOf(run);
                const found = snapshotId === null ? null : await load(run, snapshotId);
                if (snapshotId === null || found === null) {
                    at.refused.value = {run, failure: say("other"), retry: null};
                    return;
                }
                const {input, text} = found;
                const mode = given.mode ?? (listedOf(run)?.swapsVersion != null ? "switch" : "adopt");
                const accepted = await session.accept({run, snapshotId, text, chapter: input.chapter, placement: input.placement, joined: input.joined, ...given, mode});
                if (accepted.ok) {
                    active = accepted.active.run;
                    matches.expect(input.chapter.chapterId);
                } else if (accepted.undecided !== null) at.undecided.value = {run, about: accepted.undecided};
                else at.refused.value = {run, failure: accepted.failure, retry: null};
            });
            return active;
        };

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
                if (current.value !== null) return;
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
                const run = current.value;
                if (run === null || !isWriting(run)) return;
                await handle.value?.stop();
            },
            step: (by) => {
                const at = versions.value.indexOf(current.value!) + by;
                if (desk.value === null || versions.value[at] === undefined) return;
                desk.value.picked.value = versions.value[at].run;
                desk.value.undecided.value = null;
            },
            again: (instruction) => during(async (at, chapter) => {
                const run = instruction === "" ? missed.value ?? current.value : current.value;
                const input = chapterInput(run);
                const retry = at.refused.value?.retry ?? null;
                if (retry !== null && (run === null || instruction === "")) return launch(at, chapter, instruction === "" ? retry : {...retry, instruction});
                if (run === null || input === null) return;
                const best = bestOf(run);
                const revises = instruction === "" ? input.revises : best === null ? null : {run: run.run, snapshotId: best.snapshotId};
                const asked = instruction === "" ? input.instruction : instruction;
                await launch(at, chapter, {
                    targetWords: input.targetWords ?? DEFAULT_WORDS,
                    preset: tierOf(run.flow) === "fast" ? "fast_single" : "quality_review",
                    placement: input.placement,
                    ...(input.outline === null ? {} : {outline: input.outline}),
                    ...(asked === "" ? {} : {instruction: asked}),
                    ...(revises === null ? {} : {revises}),
                });
            }),
            versions: computed(() => desk.value?.written.value?.map(versionOf) ?? null),
            read: async (run) => {
                const snapshotId = snapshotOf(run);
                const found = snapshotId === null ? null : await load(run, snapshotId);
                return found === null ? null : draftMarkdown(found.text);
            },
            use: (run) => use(run),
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
