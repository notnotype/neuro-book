/**
 * 收下一稿以后，把这一章的节拍对上正文（docs/specs/writing/record.md）：开流程、问一次模型、照回话写进世界、撤回，以及正文再改时节拍跟着走。
 *
 * 所有写入按作品排队，一次一件：对上正文与跟随正文写的是同一批节拍。每次写入都照写的那一刻重算，正文或世界在等模型的那几秒里变了也不会写错。
 */

import {createHash, randomUUID} from "node:crypto";

import type {ModelPort} from "@notnotype/nb-harness/kernel/contracts";
import type {WriteRequest} from "@notnotype/nb-canon/schema";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {BINDER_DIR} from "nbook/plugins/canon/shared/contracts";
import type {CanonFailure, CanonResult} from "nbook/plugins/canon/shared/contracts";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import {FOLLOW_TASK, RECORD_TASK} from "nbook/plugins/plot/shared/contracts";
import type {Known, RecordComposed, RecordFollowed, RecordPrompt, RecordRefs, Yield} from "nbook/plugins/plot/shared/contracts";
import {FlowError} from "nbook/plugins/workflow/shared/contracts";
import type {FlowDefinition, FlowOutcome, FlowRunSummary, JsonValue, StepContext, WorkflowHost} from "nbook/plugins/workflow/shared/contracts";

import type {DraftCommittedReceipt} from "../shared/contracts";
import {draftMarkdown, splitChapter} from "../shared/landing";
import {RECORD_FAILURES, RECORD_FLOW_ID, RECORD_KEY, sentenceKeys} from "../shared/match";
import type {ChapterMatch, MatchResult} from "../shared/match";
import {chapterFile} from "./chapter-file";
import {MatchStore, withText} from "./match-store";
import type {StoredMatch} from "./match-store";
import type {RecordWorld} from "./record-world";

const ROLE = "plot";
/** 一次请求加宿主的两次重发。 */
const MAX_CALLS = 3;
/** 文件刚写完，世界要过一会儿才读到：隔这么久再问，最多等这么多次；还不一致就照世界读到的来。 */
const STALE_MS = 100;
const STALE_TRIES = 50;
/** 一次写入最多重来这么多次：世界在这期间变了，或又有一处变化套不上。 */
const LAND_TRIES = 40;
/** 跟到的与合成时读到的不是同一份正文时重来这么多次；还不一样就照后读到的写，早先记着的等下次再跟。 */
const SETTLE_TRIES = 5;
/** 正文停下这么久才跟：打字、剪切再粘贴时不一下一下地改节拍。 */
export const QUIET_MS = 4_000;
/** 跟的时候世界正被占着、连不上：隔这么久再试几次。 */
const FOLLOW_AGAIN_MS = 15_000;
const FOLLOW_TRIES = 4;
/** 收下以后服务端正好断了、没来得及开始的，这么久以内重新打开作品时补上。 */
const CATCH_UP_MS = 24 * 60 * 60 * 1000;

interface RecordInput {
    readonly chapter: string;
    readonly path: string;
    /** 因为收下了哪一稿；作者自己点的为 null。 */
    readonly draft: {readonly run: string; readonly snapshotId: string} | null;
    readonly cut: boolean;
}
interface Prepared {
    /** 没有要问的为 null。 */
    readonly prompt: RecordPrompt | null;
    readonly seen: string[];
}
interface RecordWrite extends RecordInput {
    readonly seen: readonly string[];
    readonly refs: RecordRefs;
    readonly reply: string | null;
}
type UndoOutcome = {readonly ok: true} | {readonly ok: false; readonly code: "unknown-run" | "write-failed"; readonly detail: string} | {readonly ok: false; readonly code: "has-dependents"; readonly revision: string};

export interface RecorderOptions {
    readonly workflow: WorkflowHost;
    readonly models: ModelPort | null;
    readonly files: Pick<WorkspaceFiles, "read" | "list"> | null;
    readonly world: RecordWorld;
    readonly clock: RuntimeClock;
    readonly storePath: string | null;
    /** 收下的一稿在正文里读起来是什么，接在半句后面的连那半句；读不到为空串。 */
    readonly draftText: (project: string, run: string, snapshotId: string) => Promise<string>;
    /** 一部作品收下过的稿，早的在前。 */
    readonly accepted: (project: string) => Promise<readonly DraftCommittedReceipt[]>;
    readonly report: (message: string) => void;
}

interface ChapterText {
    readonly text: string;
    readonly body: string;
    /** 全文的 SHA-256；文件不在时为 null。 */
    readonly digest: string | null;
}
const NO_TEXT: ChapterText = {text: "", body: "", digest: null};
const digestOf = (text: string): string => createHash("sha256").update(text).digest("hex");

/** 合同里的值都是可序列化的 JSON；只是类型上没有索引签名。 */
const json = (value: unknown): JsonValue => value as JsonValue;
/** 活页夹里的章才有节拍：章号是数字，别处的文件用路径作 id。 */
export const inBinder = (chapterId: string): boolean => /^\d+$/u.test(chapterId);
const ended = (run: FlowRunSummary): boolean => run.state === "completed" || run.state === "abandoned";
const running = (run: FlowRunSummary): boolean => run.state === "running" || run.state === "waiting";

function valueOf<T>(result: CanonResult<T>): T {
    if (result.ok) return result.value;
    throw new FlowError(RECORD_FAILURES.world, result.failure.code);
}

/** 世界说哪条变更的哪一处不行；说不出是哪条时为 null。 */
function blamed(failure: CanonFailure, request: WriteRequest): Yield | null {
    const problems = Array.isArray(failure.problems) ? failure.problems as readonly {readonly ref?: {readonly kind: string; readonly id: string}; readonly path?: string}[] : [];
    for (const {ref, path} of problems) {
        if (ref?.kind !== "change" || !request.puts.some((put) => put.ref.kind === "change" && put.ref.id === ref.id)) continue;
        const patch = /^patches\[(\d+)\]/u.exec(path ?? "")?.[1];
        return {change: ref.id, patch: patch === undefined ? null : Number(patch)};
    }
    return null;
}

export class ChapterRecorder {
    readonly #store: MatchStore;
    readonly #writing = new Map<string, Promise<unknown>>();
    readonly #starting = new Map<string, Promise<unknown>>();
    readonly #due = new Map<string, () => void>();
    readonly #open = new Map<string, {windows: number; readonly stop: () => void}>();
    readonly #listeners = new Set<(project: string, match: ChapterMatch) => void>();
    readonly #unregister: () => void;
    #disposed = false;

    constructor(private readonly options: RecorderOptions) {
        this.#store = new MatchStore(options.storePath);
        this.#unregister = options.workflow.register(this.#flow());
    }

    dispose(): void {
        this.#disposed = true;
        this.#unregister();
        for (const cancel of this.#due.values()) cancel();
        for (const {stop} of this.#open.values()) stop();
        this.#due.clear();
        this.#open.clear();
        this.#listeners.clear();
        this.#store.close();
    }

    onMatched(listener: (project: string, match: ChapterMatch) => void): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    latest(project: string, chapter: string): ChapterMatch | null {
        const found = this.#store.of(project, chapter).at(-1);
        return found === undefined ? null : shown(found);
    }

    result(run: string): MatchResult | null {
        const found = this.#store.get(run);
        if (found?.landed !== true) return null;
        return {matched: new Set(found.matched.map((item) => item.change)).size, missing: found.missing, stuck: [...found.stuck], cut: found.cut, revision: found.revision, undone: found.undone};
    }

    /**
     * 收下了一稿：这一章还在对的那次对的是旧的正文，不要了，重开一次。写完文件就断电的，重新打开时会照原来的收下编号再来一遍：先试着开始，
     * 同一次收下已经对过、正在对的交回原来那次，不另开、也不打断它。
     */
    async acceptedDraft(receipt: DraftCommittedReceipt): Promise<void> {
        if (!inBinder(receipt.chapterId)) return;
        const started = await this.#oneByOne(this.#starting, `${receipt.project}\n${receipt.chapterId}`, async () => {
            const first = await this.#startFor(receipt);
            if (first.ok || first.code !== "already-active") return first;
            await this.#clear(receipt.project, receipt.chapterId, () => true);
            return this.#startFor(receipt);
        });
        if (!started.ok) this.options.report(`writing: matching chapter ${receipt.chapterId} did not start: ${started.code}`);
    }

    /** 作者点了“对上正文”。 */
    async match(input: {readonly project: string; readonly requestId: string; readonly chapterId: string; readonly chapterPath: string; readonly chapterName?: string}): Promise<{readonly ok: true; readonly run: string} | {readonly ok: false; readonly code: "no-model" | "role-unbound" | "unknown-model" | "no-credentials" | "not-a-chapter" | "store-unavailable"; readonly detail: string; readonly role?: string}> {
        const {project, chapterId: chapter} = input;
        if (!inBinder(chapter)) return {ok: false, code: "not-a-chapter", detail: chapter};
        const model = this.options.models?.resolve({settings: {model: null, effort: null, approvalMode: "ask", readOnly: true}, purpose: "background", profile: RECORD_FLOW_ID, role: ROLE}) ?? {ok: false as const, code: "no-model"};
        if (!model.ok) {
            const code = model.code === "role-unbound" || model.code === "unknown-model" || model.code === "no-credentials" ? model.code : "no-model";
            return {ok: false, code, detail: model.code, role: "role" in model && model.role !== undefined ? model.role : ROLE};
        }
        const started = await this.#oneByOne(this.#starting, `${project}\n${chapter}`, async () => {
            await this.#clear(project, chapter, (run) => !running(run));
            return this.#start(project, input.requestId, {chapter, path: input.chapterPath, draft: null, cut: false}, input.chapterName);
        });
        if (started.ok) return {ok: true, run: started.value.run};
        return started.code === "already-active" && started.run !== undefined ? {ok: true, run: started.run} : {ok: false, code: "store-unavailable", detail: `${started.code}: ${started.detail}`};
    }

    /** 撤回一次。之后只有自动跟着正文改的，一起退；作者或别人在它之后又改过那几条，不替他决定。 */
    undo(run: string): Promise<UndoOutcome> {
        const found = this.#store.get(run);
        if (found?.landed !== true) return Promise.resolve({ok: false, code: "unknown-run", detail: run});
        const {project, chapter, revision} = found;
        if (revision === null || found.undone) return Promise.resolve({ok: true});
        return this.#oneByOne<UndoOutcome>(this.#writing, project, async () => {
            const {world} = this.options;
            const revert = (withDependents: boolean) => world.revert(project, {revision, withDependents, requestId: `nbook-record-undo:${run}`});
            // 退掉的是此刻正文里的写法：对上以后作者改过的字也算在内。只算不写。
            const now = await this.#followed(project, chapter, `nbook-record-undo-look:${run}`, []);
            let gone: readonly string[] = [];
            let done = await revert(false);
            if (!done.ok && done.failure.code === "has-dependents") {
                gone = done.failure.dependents as readonly string[];
                for (const later of gone) {
                    const task = await world.taskOf(project, later);
                    if (!task.ok || (task.value !== RECORD_TASK && task.value !== FOLLOW_TASK)) return {ok: false, code: "has-dependents", revision};
                }
                done = await revert(true);
            }
            if (!done.ok) return {ok: false, code: "write-failed", detail: done.failure.code};
            const undone = this.#store.byRevision(project, chapter, [revision, ...gone]);
            this.#refuse(project, chapter, now.ok ? now.value.known : null, new Set(undone.flatMap((match) => match.matched.map((item) => item.change))));
            for (const match of undone) {
                this.#store.save({...match, undone: true});
                this.#tell({...match, undone: true});
            }
            // 一起退掉的那几次跟随里也有别的节拍，也可能在别的章：照此刻的正文再跟一遍。
            if (gone.length > 0) {
                this.#touch(project, chapter, 0);
                this.#touch(project, null, 0);
            }
            return {ok: true};
        });
    }

    /** 这几条节拍记着的那几句是作者退掉的，不自动再记。 */
    #refuse(project: string, chapter: string, known: readonly Known[] | null, changes: ReadonlySet<string>): void {
        const trail = this.#store.trail(project, chapter);
        this.#store.saveTrail(project, chapter, {...trail, known: (known ?? trail.known).map((item) => (changes.has(item.change) ? {...item, refused: true} : item))});
    }

    /** 有窗口开着这部作品：正文变了节拍跟着走。返回关上的函数。 */
    open(project: string): () => void {
        const known = this.#open.get(project);
        if (known === undefined) {
            this.#open.set(project, {windows: 1, stop: this.options.world.watchText(project, (chapter) => this.#touch(project, chapter))});
            void this.#catchUp(project).catch((error: unknown) => this.options.report(`writing: catching up matches failed: ${String(error)}`));
        } else known.windows += 1;
        let closed = false;
        return () => {
            const now = this.#open.get(project);
            if (closed || now === undefined) return;
            closed = true;
            now.windows -= 1;
            if (now.windows > 0) return;
            this.#open.delete(project);
            now.stop();
        };
    }

    async #catchUp(project: string): Promise<void> {
        const last = new Map((await this.options.accepted(project)).map((receipt) => [receipt.chapterId, receipt]));
        for (const receipt of last.values()) {
            const at = Date.parse(receipt.committedAt);
            if (!inBinder(receipt.chapterId) || this.options.clock.now() - at > CATCH_UP_MS || (this.latest(project, receipt.chapterId)?.at ?? -Infinity) >= at) continue;
            // 同一稿早就开始过的（停了、断了、没对成）交回原来那次，不会自己又跑起来。
            await this.#startFor(receipt);
        }
    }

    async #startFor({project, commitId, chapterId, chapterPath, runId, snapshotId, cut}: DraftCommittedReceipt): Promise<FlowOutcome<FlowRunSummary>> {
        const wrote = await this.options.workflow.get(runId);
        return this.#start(project, `record:${commitId}`, {chapter: chapterId, path: chapterPath, draft: {run: runId, snapshotId}, cut}, wrote.ok ? wrote.value.summary.note : undefined);
    }

    #start(project: string, requestId: string, input: RecordInput, note: string | undefined): Promise<FlowOutcome<FlowRunSummary>> {
        return this.options.workflow.start({flow: RECORD_FLOW_ID, project, requestId, concurrencyKey: RECORD_KEY + input.chapter, input: json(input), note: note ?? `第 ${input.chapter} 章`});
    }

    /** 放弃这一章没到头的几次。正在写进世界的先让它写完。 */
    async #clear(project: string, chapter: string, which: (run: FlowRunSummary) => boolean): Promise<void> {
        const listed = await this.options.workflow.list(project);
        if (!listed.ok) return;
        for (const run of listed.value) {
            if (run.concurrencyKey === RECORD_KEY + chapter && !ended(run) && which(run)) await this.options.workflow.abandon(run.run);
        }
    }

    /* ---------- 流程 ---------- */

    #flow(): FlowDefinition {
        return {
            id: RECORD_FLOW_ID,
            version: 1,
            title: {"zh-CN": "把节拍对上正文", "en-US": "Match beats to the text"},
            // 对上了就在节拍里，不在清单里再留一行。
            hideSucceeded: true,
            defaultDurability: "durable",
            defaultMaxCalls: MAX_CALLS,
            phases: {
                read: {"zh-CN": "读正文和节拍", "en-US": "Reading the text and the beats"},
                match: {"zh-CN": "正在对", "en-US": "Matching"},
                write: {"zh-CN": "记进节拍", "en-US": "Updating the beats"},
            },
            asks: {},
            steps: {
                read: {kind: "read", label: "读正文和节拍", redactPreview: true, run: (input, context) => context.withBook(async (project) => json(await this.#read(project, input as unknown as RecordInput)))},
                match: {
                    kind: "model",
                    label: "对上正文",
                    run: async (input, context) => {
                        const {system, user, maxTokens} = input as unknown as RecordPrompt;
                        const reply = await context.generate({role: ROLE, system, user, maxTokens, stream: {channel: "main"}, returnOnLength: true});
                        return reply.text;
                    },
                },
                write: {kind: "write", label: "记进节拍", run: (input, context) => context.withBook(async (project) => {
                    await this.#record(project, context, input as unknown as RecordWrite);
                    return null;
                })},
            },
            run: async (flow, input) => {
                flow.phase("read");
                const {prompt, seen} = await flow.step<Prepared>("read", input);
                flow.phase("match");
                const reply = prompt === null ? null : await flow.step<string>("match", json(prompt));
                flow.phase("write");
                await flow.step("write", json({...(input as object), seen, refs: prompt?.refs ?? [], reply}));
                return null;
            },
        };
    }

    async #read(project: string, {chapter, path}: RecordInput): Promise<Prepared> {
        const ask = async (): Promise<RecordPrompt | null> => valueOf(await this.#onText(project, chapter, path, ({digest}) => this.options.world.prompt(project, {chapter, text: digest})));
        this.#store.saveTrail(project, chapter, {...this.#store.trail(project, chapter), path});
        // 问一遍是等世界读到刚写进去的正文。再让早先对上的跟上它：改过几个字的换成新的原句，整章换掉的退回没写到、跟着一起问。
        await ask();
        await this.#follow(project, chapter);
        const {body} = await this.#chapterText(project, chapter, path);
        return {prompt: await ask(), seen: sentenceKeys(body)};
    }

    #record(project: string, context: StepContext, {chapter, path, draft, cut, seen, refs, reply}: RecordWrite): Promise<void> {
        const {run} = context;
        const requestId = `nbook-record:${run}`;
        const {world, clock} = this.options;
        return this.#oneByOne(this.#writing, project, async () => {
            const started = this.#store.get(run);
            if (started !== null) {
                // 上次走到写进世界那一步断了：写成了就补上，不写第二遍。
                const revision = started.landed ? started.revision : valueOf(await world.outcome(project, requestId));
                if (started.landed || revision !== null) return this.#keep({...started, revision, landed: true});
            }
            const fresh = draft === null ? null : draftMarkdown(await this.options.draftText(project, draft.run, draft.snapshotId));
            let match: StoredMatch | null = null;
            let known: readonly Known[] = [];
            const revision = await this.#land(project, context.signal, async (yields) => {
                const composed = await this.#composed(project, {chapter, path, requestId, refs, reply: reply ?? "", draft: fresh, yields});
                if (!composed.ok) return composed;
                const {readable, request, matched, stuck, missing, written} = composed.value;
                if (reply !== null && !readable) throw new FlowError(RECORD_FAILURES.unreadable, "no line of the reply could be read");
                match = {run, project, chapter, at: clock.now(), seen: [...seen], beats: [...written], undone: false, matched, missing, stuck: stuck.map((beat) => beat.text), cut, revision: null, landed: false};
                known = composed.value.known;
                if (request !== null) this.#store.save(match);
                return {ok: true, value: request};
            });
            if (match === null) return;
            this.#store.saveTrail(project, chapter, {...this.#store.trail(project, chapter), known});
            this.#keep({...match as StoredMatch, revision, landed: true});
        });
    }

    /** 先让早先记着的跟到此刻的正文，再照同一份正文合成新的：等模型回话的时候作者又改过。 */
    async #composed(project: string, {path, ...input}: Omit<Parameters<RecordWorld["compose"]>[1], "text" | "known"> & {readonly path: string}): Promise<CanonResult<RecordComposed>> {
        const {chapter} = input;
        for (let tries = 1; ; tries += 1) {
            await this.#followNow(project, chapter);
            const {past, known} = this.#store.trail(project, chapter);
            let read: string | null = null;
            const composed = await this.#onText(project, chapter, path, ({digest, text}) => {
                read = digest === null ? null : text;
                return this.options.world.compose(project, {...input, text: digest, known});
            });
            if (!composed.ok || read === null || read === past.at(-1)?.text || tries >= SETTLE_TRIES) return composed;
        }
    }

    #keep(match: StoredMatch): void {
        this.#store.save(match);
        this.#tell(match);
    }

    #tell(match: StoredMatch): void {
        for (const listener of this.#listeners) listener(match.project, shown(match));
    }

    /* ---------- 跟着正文走 ---------- */

    /** 正文刚变：等它停下来。一直在变就一直等。 */
    #touch(project: string, chapter: string | null, wait = QUIET_MS, tries = 0): void {
        if (this.#disposed) return;
        const key = `${project}\n${chapter ?? ""}`;
        this.#due.get(key)?.();
        this.#due.set(key, this.options.clock.schedule(() => {
            this.#due.delete(key);
            void this.#follow(project, chapter).catch((error: unknown) => {
                this.options.report(`writing: following the text of ${chapter ?? "every chapter"} failed: ${error instanceof FlowError ? `${error.code}: ${error.detail}` : String(error)}`);
                if (tries < FOLLOW_TRIES && !this.#due.has(key)) this.#touch(project, chapter, FOLLOW_AGAIN_MS, tries + 1);
            });
        }, wait));
    }

    async #follow(project: string, chapter: string | null): Promise<void> {
        if (chapter !== null) return this.#oneByOne(this.#writing, project, () => this.#followNow(project, chapter));
        // 说不出是哪一章变了：和上次跟到的不一样的、记着的原句对不上的，一章一章来。
        const due = new Set(this.#store.refusedChapters(project));
        for (const {chapter: marked, text, loose} of valueOf(await this.options.world.marked(project))) {
            const last = this.#store.trail(project, marked).past.at(-1);
            if (loose || last === undefined || digestOf(last.text) !== text) due.add(marked);
        }
        for (const one of due) await this.#follow(project, one);
    }

    /** 已经排到队了才调。 */
    async #followNow(project: string, chapter: string): Promise<void> {
        const requestId = `nbook-record-follow:${randomUUID()}`;
        let known: readonly Known[] | null = null;
        await this.#land(project, null, async (yields) => {
            const followed = await this.#followed(project, chapter, requestId, yields);
            if (!followed.ok) return followed;
            const {request, text} = followed.value;
            known = followed.value.known;
            // 先记下照的是哪一份再写世界：写成了、正好断电，重来时新的原句在它里面找得到。
            if (text !== null) this.#store.saveTrail(project, chapter, withText(this.#store.trail(project, chapter), text, this.options.clock.now(), request !== null));
            return {ok: true, value: request};
        });
        if (known !== null) this.#store.saveTrail(project, chapter, {...this.#store.trail(project, chapter), known});
    }

    /** 照此刻的正文算这一章记着的都在哪，只算不写；`text` 是照的哪一份，说不准时为 null。 */
    #followed(project: string, chapter: string, requestId: string, yields: readonly Yield[]): Promise<CanonResult<RecordFollowed & {readonly text: string | null}>> {
        const {past, known, path} = this.#store.trail(project, chapter);
        return this.#onText(project, chapter, path ?? `${BINDER_DIR}/${chapter}-.md`, async ({digest, text}) => {
            const result = await this.options.world.follow(project, {chapter, text: digest, requestId, past, known, now: this.options.clock.now(), yields});
            // 这一章删掉了：没有要跟的，记着的留着。
            if (!result.ok) return result.failure.code === "chapter-not-found" ? {ok: true, value: {request: null, known, text: null}} : result;
            return {ok: true, value: {...result.value, text: digest === null ? null : text}};
        });
    }

    /* ---------- 写进世界 ---------- */

    /** 写成为止：世界变了就重算；有一处套不上，让那一处先不生效再写。没有要写的交回 null。 */
    async #land(project: string, signal: AbortSignal | null, compose: (yields: readonly Yield[]) => Promise<CanonResult<WriteRequest | null>>): Promise<string | null> {
        const yields: Yield[] = [];
        for (let attempt = 0; attempt < LAND_TRIES; attempt += 1) {
            const request = valueOf(await compose(yields));
            if (request === null) return null;
            signal?.throwIfAborted();
            const published = await this.options.world.publish(project, request);
            if (published.ok) return published.value.revision;
            const {failure} = published;
            if (failure.code === "version-conflict") continue;
            // 算完到写进去之间正文又变了：等世界读齐再算。
            if (failure.code === "validation-failed" && JSON.stringify(failure.problems).includes("\"quote-not-found\"")) {
                await this.#wait();
                continue;
            }
            if (failure.code !== "validation-failed") throw new FlowError(RECORD_FAILURES.world, failure.code);
            const given = (change: string, patch: number | null): boolean => patch === null && yields.some((item) => item.change === change && item.patch === null);
            const one = blamed(failure, request);
            // 说的不是这次写的哪一条（写进去以后，别的变更套不上了）：分不清是谁引起的，这次写的都先待定。
            const more = one !== null && !given(one.change, one.patch) ? [one] : request.puts.filter((put) => !given(put.ref.id, null)).map((put): Yield => ({change: put.ref.id, patch: null}));
            if (more.length === 0) throw new FlowError(RECORD_FAILURES.refused, JSON.stringify(failure.problems).slice(0, 500));
            yields.push(...more);
        }
        throw new FlowError(RECORD_FAILURES.refused, "the world kept changing");
    }

    /** 章认章号：开始以后改了名、挪了卷，读它此刻的文件。 */
    async #chapterText(project: string, chapter: string, known: string): Promise<ChapterText> {
        const {files} = this.options;
        const path = files === null ? null : await chapterFile(files, project, chapter, [known]);
        const found = path === null ? null : await files!.read(`projects://${project}/${path}`);
        if (found?.ok !== true) return NO_TEXT;
        const text = new TextDecoder("utf-8", {ignoreBOM: true}).decode(found.value.bytes);
        return {text, body: splitChapter(text).body, digest: digestOf(text)};
    }

    /** 对着磁盘上此刻的正文算：世界还没读到时等一等。 */
    async #onText<T>(project: string, chapter: string, path: string, ask: (read: ChapterText) => Promise<CanonResult<T>>): Promise<CanonResult<T>> {
        for (let attempt = 0; attempt < STALE_TRIES; attempt += 1) {
            const answer = await ask(await this.#chapterText(project, chapter, path));
            // 刚新建的章，世界连它的文件都还没看见。
            if (answer.ok || (answer.failure.code !== "stale-text" && answer.failure.code !== "chapter-not-found")) return answer;
            await this.#wait();
        }
        return ask(NO_TEXT);
    }

    #wait(): Promise<void> {
        return new Promise((resolve) => void this.options.clock.schedule(resolve, STALE_MS));
    }

    #oneByOne<T>(queue: Map<string, Promise<unknown>>, key: string, work: () => Promise<T>): Promise<T> {
        const mine = (queue.get(key) ?? Promise.resolve()).then(work);
        const settled = mine.then(() => undefined, () => undefined).then(() => {
            if (queue.get(key) === settled) queue.delete(key);
        });
        queue.set(key, settled);
        return mine;
    }
}

const shown = ({run, chapter, at, seen, beats, undone}: StoredMatch): ChapterMatch => ({run, chapter, at, seen, beats, undone});
