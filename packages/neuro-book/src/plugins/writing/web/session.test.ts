/** 窗口里的写作（docs/specs/writing/pipeline.md 的“窗口里的写作”）：开始、采用、再精修一轮，以及胶囊什么时候出现。远程与编辑器是替身，记下收到什么。 */

import {describe, expect, it} from "bun:test";
import {shallowRef} from "@vue/reactivity";

import type {FlowRunSummary, WorkflowRunHandle} from "nbook/plugins/workflow/shared/contracts";

import {writingText} from "../shared/text";
import {chapterTarget, DRAFT_NOTICE_MS, WRITING_FLOWS} from "./chapters";
import {createWritingSession} from "./session";
import type {WritingSessionOptions} from "./session";

const ADDRESS = "project://manuscripts.binder/012-渡口.md";
const NOW = 1_800_000_000_000;

function summary(patch: Partial<FlowRunSummary> = {}): FlowRunSummary {
    return {
        run: "r1", flow: WRITING_FLOWS.quality, title: null, version: 1, project: "P", concurrencyKey: "writing:chapter:12", durability: "durable", revision: 1, origin: null, state: "completed", ask: null, phase: null, error: null,
        spend: {calls: 1, input: 0, cached: 0, output: 0, cost: 0, incomplete: false}, limits: {calls: 32, cost: null},
        snapshots: ["v0", "v1"].map((label, round) => ({snapshotId: label, parentSnapshotId: round === 0 ? null : "v0", round, label, contentHash: label, byteSize: 1, gatePassed: true, status: "ready" as const, createdAt: ""})),
        selectedSnapshotId: null, earlyStopped: false, unsettledWrite: false, createdAt: NOW - 1_000, updatedAt: NOW, endedAt: NOW, ...patch,
    };
}

interface SceneOptions {
    readonly run?: Partial<FlowRunSummary>;
    /** 磁盘上的正文，缺省是空文件；没有文件为 null。 */
    readonly disk?: string | null;
    readonly saveFails?: boolean;
    /** 依次用掉的提交结果；用完都成功。 */
    readonly commits?: string[];
    readonly startFails?: string;
    /** 服务端的提交记录：运行与写进去的那一稿。 */
    readonly written?: ReadonlyArray<{readonly run: string; readonly snapshotId: string}>;
    /** 提交记录的订阅：缺省立刻交一份；`silent` 一直没到，`refused` 连不上。 */
    readonly records?: "silent" | "refused";
    /** 开始写的请求等它放行。 */
    readonly startGate?: Promise<void>;
}

function scene(options: SceneOptions = {}) {
    const log: string[] = [];
    const disk = {text: options.disk === undefined ? "" : options.disk, version: 1};
    const run = shallowRef<FlowRunSummary | null>(summary(options.run));
    const commits = [...(options.commits ?? [])];
    let pushWritten: (drafts: ReadonlyArray<{readonly run: string; readonly snapshotId: string}>) => void = () => undefined;
    const handle = {
        project: "P", run: "r1", summary: run,
        input: async () => ({ok: true, value: {chapterId: "12", chapterPath: "manuscripts.binder/012-渡口.md", outline: "渡河", targetWords: 2000}}),
        text: async (id: string) => ({ok: true, value: {text: `正文 ${id}`, metadata: {verdict: {keepSpans: [{quote: "留", quoteVerified: true}, {quote: "没核过", quoteVerified: false}, {odd: 1}]}}}}),
        select: async (id: string) => {
            log.push(`select ${id}`);
            run.value = {...run.value!, selectedSnapshotId: id};
            return {ok: true, value: {}};
        },
    } as unknown as WorkflowRunHandle;
    const session = createWritingSession({
        project: "P",
        remote: {
            start: async (input: {readonly preset: string; readonly targetWords: number}) => {
                log.push(`start ${input.preset} ${String(input.targetWords)}`);
                await options.startGate;
                return options.startFails === undefined ? {ok: true, value: {run: "r1"}} : {ok: false, code: options.startFails, detail: ""};
            },
            refineFromSnapshot: async (input: {readonly snapshotId: string; readonly outline: string}) => {
                log.push(`refine ${input.snapshotId} ${input.outline}`);
                return {ok: true, value: {run: "r2"}};
            },
            commitDraft: async (input: {readonly snapshotId: string; readonly expectedBaselineHash: string}) => {
                log.push(`commit ${input.snapshotId} over ${input.expectedBaselineHash}`);
                const failure = commits.shift();
                return failure === undefined ? {ok: true, value: {savedBytesHash: "saved"}} : {ok: false, code: failure, detail: ""};
            },
            events: {committed: {subscribe: async (_filter: unknown, sink: typeof pushWritten) => {
                if (options.records === "refused") return {ok: false, code: "store-unavailable"};
                pushWritten = sink;
                if (options.records === undefined) sink(options.written ?? []);
                return {ok: true, value: {release: () => undefined}};
            }}},
        } as unknown as WritingSessionOptions["remote"],
        runsUi: {runs: {get value() {
            return run.value === null ? [] : [run.value];
        }}, track: () => handle, open: async (id: string) => void log.push(`open ${id}`), contribute: () => () => undefined} as unknown as WritingSessionOptions["runsUi"],
        documents: {save: async () => [{ok: options.saveFails !== true}]} as unknown as WritingSessionOptions["documents"],
        files: {read: async () => (disk.text === null ? {ok: false, code: "not-found"} : {ok: true, value: {text: disk.text, baseline: {hash: `disk-${String(disk.version)}`}}})} as unknown as WritingSessionOptions["files"],
        newId: () => "id", now: () => NOW, adopted: (label) => log.push(`adopted ${label}`), report: () => undefined, signal: new AbortController().signal,
    });
    const edit = (text: string): void => {
        disk.text = text;
        disk.version += 1;
    };
    const remove = (): void => {
        disk.text = null;
    };
    return {session, draft: session.draft(handle), log, run, edit, remove, pushWritten: (drafts: Parameters<typeof pushWritten>[0]) => pushWritten(drafts)};
}

describe("采用", () => {
    it("空的章直接写：先选定再写正文，写完后不能再采用别的稿", async () => {
        const {draft, log} = scene({disk: "---\ntitle: 渡口\n---\n\n"});
        await draft.adopt();
        expect(log).toEqual(["select v1", "commit v1 over disk-1", "adopted v1"]);
        expect(draft.failure.value).toBeNull();
        expect(draft.settled.value).toBe(true);
    });

    it("开写以后正文没动过：不多问；动过：先问，点了确认才换", async () => {
        const {session, draft, log, edit} = scene({disk: "旧稿。"});
        await session.start(chapterTarget(ADDRESS)!, {outline: "渡河", preset: "quality_review", targetWords: 2000});
        edit("旧稿，作者又写了一段。");
        await draft.adopt();
        expect(draft.confirming.value).toBe(true);
        expect(log).toEqual(["start quality_review 2000"]);
        await draft.adopt({replace: true});
        expect(draft.confirming.value).toBe(false);
        expect(log.slice(1)).toEqual(["select v1", "commit v1 over disk-2", "adopted v1"]);

        const calm = scene({disk: "旧稿。"});
        await calm.session.start(chapterTarget(ADDRESS)!, {outline: "渡河", preset: "fast_single", targetWords: 2000});
        await calm.draft.adopt();
        expect(calm.log.slice(1)).toEqual(["select v1", "commit v1 over disk-1", "adopted v1"]);
    });

    it("不知道开写时正文是什么样（窗口重载过），正文又不是空的：先问", async () => {
        const {draft, log} = scene({disk: "旧稿。"});
        await draft.adopt();
        expect(draft.confirming.value).toBe(true);
        expect(log).toEqual([]);
    });

    it("正文还有存不下去的改动：什么也不动，写明原因", async () => {
        const {draft, log} = scene({disk: "", saveFails: true});
        await draft.adopt();
        expect(log).toEqual([]);
        expect(draft.failure.value).toEqual(writingText("errors.documents-blocked"));
    });

    it("选定了却没写成：胶囊留着，再点一次接着写同一稿", async () => {
        const {session, draft, log} = scene({commits: ["baseline-changed"]});
        await draft.adopt();
        expect(draft.failure.value).toEqual(writingText("errors.baseline-changed"));
        expect(draft.settled.value).toBe(false);
        expect(session.notice(ADDRESS)?.run).toBe("r1");
        await draft.adopt();
        expect(log).toEqual(["select v1", "commit v1 over disk-1", "select v1", "commit v1 over disk-1", "adopted v1"]);
        expect(session.notice(ADDRESS)).toBeNull();
    });

    it("选定了却没写进正文，窗口重载或另开一个：胶囊还在，再点一次接着写同一稿；写进去以后两处都收起", async () => {
        const {session, draft, log, pushWritten} = scene({run: {selectedSnapshotId: "v1"}});
        await Promise.resolve();
        expect(draft.settled.value).toBe(false);
        expect(session.notice(ADDRESS)?.run).toBe("r1");
        await draft.adopt();
        expect(log).toEqual(["select v1", "commit v1 over disk-1", "adopted v1"]);
        expect(session.notice(ADDRESS)).toBeNull();

        // 另一个窗口写进去的：这里从推送得知。
        const other = scene({run: {selectedSnapshotId: "v1"}});
        await Promise.resolve();
        expect(other.session.notice(ADDRESS)?.run).toBe("r1");
        other.pushWritten([{run: "r1", snapshotId: "v1"}]);
        expect(other.session.notice(ADDRESS)).toBeNull();
        expect(other.draft.settled.value).toBe(true);
        pushWritten([{run: "r1", snapshotId: "v1"}]);
        expect(draft.settled.value).toBe(true);
    });

    it("提交记录没读到之前不下结论；读不到时留着重试，不冒充已采用", async () => {
        const waiting = scene({run: {selectedSnapshotId: "v1"}, records: "silent"});
        await Promise.resolve();
        expect(waiting.draft.settled.value).toBeNull();
        expect(waiting.session.notice(ADDRESS)).toBeNull();
        const refused = scene({run: {selectedSnapshotId: "v1"}, records: "refused"});
        await Promise.resolve();
        await Promise.resolve();
        expect(refused.draft.settled.value).toBe(false);
    });

    it("开写以后这一章改名或删掉了：采用与再精修都拒绝并写明原因，不选定、不在旧路径上新建文件", async () => {
        const {session, draft, log, remove} = scene({disk: "旧稿。"});
        await session.start(chapterTarget(ADDRESS)!, {outline: "渡河", preset: "quality_review", targetWords: 2000});
        remove();
        await draft.adopt();
        expect(draft.failure.value).toEqual(writingText("errors.chapter-moved"));
        await draft.adopt({replace: true});
        expect(draft.failure.value).toEqual(writingText("errors.chapter-moved"));
        await draft.refine();
        expect(draft.failure.value).toEqual(writingText("errors.chapter-moved"));
        expect(log).toEqual(["start quality_review 2000"]);

        // 窗口重载过：说不清开写时有没有这个文件，同样不建。
        const reloaded = scene({disk: null});
        await reloaded.draft.adopt();
        expect(reloaded.draft.failure.value).toEqual(writingText("errors.chapter-moved"));
        expect(reloaded.log).toEqual([]);
    });

    it("开写时这一章本来就还没有文件：采用时新建", async () => {
        const {session, draft, log} = scene({disk: null});
        await session.start(chapterTarget(ADDRESS)!, {outline: "渡河", preset: "fast_single", targetWords: 2000});
        await draft.adopt();
        expect(log.slice(1)).toEqual(["select v1", "commit v1 over absent", "adopted v1"]);
    });
});

describe("看哪一稿", () => {
    it("缺省看最新能用的一稿，最后一稿被回退时看它前面那稿", () => {
        const {draft, run} = scene();
        expect(draft.shown.value?.label).toBe("v1");
        const [first, second] = run.value!.snapshots;
        run.value = {...run.value!, snapshots: [first!, {...second!, status: "rolled_back", gatePassed: false}]};
        expect(draft.shown.value?.label).toBe("v0");
    });

    it("再精修一轮从看着的那一稿起、带着原来的大纲，并打开新的运行；留住的原句只认核过的", async () => {
        const {draft, log} = scene();
        draft.show("v0");
        await draft.refine();
        expect(log).toEqual(["refine v0 渡河", "open r2"]);
        expect((await draft.read("v0"))?.keeps).toEqual(["留"]);
    });
});

describe("胶囊与入口", () => {
    it("在写、写好没采用时出现；收起、采用过、放了一天、别的章都不出现", async () => {
        const adopted = scene({run: {selectedSnapshotId: "v1"}, written: [{run: "r1", snapshotId: "v1"}]});
        await Promise.resolve();
        expect(scene().session.notice(ADDRESS)?.run).toBe("r1");
        expect(scene({run: {state: "running", snapshots: []}}).session.notice(ADDRESS)?.run).toBe("r1");
        expect(adopted.session.notice(ADDRESS)).toBeNull();
        expect(scene({run: {endedAt: NOW - DRAFT_NOTICE_MS - 1}}).session.notice(ADDRESS)).toBeNull();
        expect(scene({run: {state: "paused", snapshots: []}}).session.notice(ADDRESS)).toBeNull();
        expect(scene().session.notice("project://manuscripts.binder/013-上船.md")).toBeNull();
        const {session} = scene();
        session.dismiss("r1");
        expect(session.notice(ADDRESS)).toBeNull();
    });

    it("正在写的章点“写这一章”直接看进度，别的时候开窗口；没能开始时窗口留着并写明原因", async () => {
        const live = scene({run: {state: "running"}});
        live.session.enter(ADDRESS, "渡口");
        expect(live.log).toEqual(["open r1"]);
        expect(live.session.dialog.value).toBeNull();

        const refused = scene({startFails: "no-model"});
        refused.session.enter(ADDRESS, "渡口");
        const target = refused.session.dialog.value!.target;
        expect(await refused.session.start(target, {outline: "渡河", preset: "fast_single", targetWords: 3000})).toEqual(writingText("errors.no-model"));
        expect(refused.session.dialog.value).not.toBeNull();
    });

    it("等一章开始时给别的章开了窗口：开始成了不关别人的窗口", async () => {
        let release = (): void => undefined;
        const {session} = scene({startGate: new Promise((resolve) => {
            release = resolve;
        })});
        session.enter(ADDRESS, "渡口");
        const starting = session.start(session.dialog.value!.target, {outline: "渡河", preset: "fast_single", targetWords: 2000});
        const other = "project://manuscripts.binder/013-上船.md";
        session.enter(other, "上船");
        release();
        expect(await starting).toBeNull();
        expect(session.dialog.value?.target.address).toBe(other);
    });

    it("活页夹里的章按章号认，别处的按路径；不是作品里的 Markdown 不能写", () => {
        expect(chapterTarget("project://manuscripts.binder/01-卷/012-渡口.md")?.chapterId).toBe("12");
        expect(chapterTarget("project://notes/想法.md")).toEqual({address: "project://notes/想法.md", chapterId: "notes/想法.md", path: "notes/想法.md"});
        for (const other of [null, "user://a.md", "project://cover.png"]) expect(chapterTarget(other)).toBeNull();
    });
});
