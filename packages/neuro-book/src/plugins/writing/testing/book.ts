/**
 * 记账的测试场地：真实的工作流宿主与状态库、真实的世界内核与剧情插件的计算，磁盘上的章节放在内存里。世界读到新正文比磁盘慢一拍，和真的
 * 文件监听一样。模型照脚本回话。关掉再开一份接在同一个状态根与同一个世界上，等于应用重启。只由测试用。
 */

import {createHash} from "node:crypto";
import {join} from "node:path";

import type {StoryChange, StoryChangeDraft, WriteRequest} from "@notnotype/nb-canon/schema";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry} from "@notnotype/nb-runtime/plugins";

import type {CanonFailure, CanonResult} from "nbook/plugins/canon/shared/contracts";
import {writtenBeatIdSet} from "nbook/plugins/plot/core/beats/read";
import {composeFollow, composeRecord, markedChapters} from "nbook/plugins/plot/core/record/compose";
import {recordPrompt} from "nbook/plugins/plot/core/record/material";
import {chapter as inChapter, end, PlotWorld} from "nbook/plugins/plot/testing/world";
import type {ChangeOptions} from "nbook/plugins/plot/testing/world";
import {workflowHostKey} from "nbook/plugins/workflow/shared/contracts";
import type {FlowRunSummary, WorkflowHost} from "nbook/plugins/workflow/shared/contracts";
import type {ScriptedModel} from "nbook/plugins/workflow/testing/model";
import {workflowWorld} from "nbook/plugins/workflow/testing/world";

import {ChapterRecorder} from "../backend/recorder";
import type {RecordWorld} from "../backend/record-world";
import type {DraftCommittedReceipt} from "../shared/contracts";
import {landDraft, splitChapter} from "../shared/landing";
import type {ChapterMatch} from "../shared/match";
import {RECORD_KEY} from "../shared/match";

export const PROJECT = "P";
/** 世界读到新正文要这么久。 */
const LAG_MS = 50;
const digest = (text: string): string => createHash("sha256").update(text).digest("hex");
const pathOf = (chapter: string): string => `manuscripts.binder/${chapter.padStart(5, "0")}-章.md`;

/** 作品本身：磁盘、世界与作者的动作；应用重启不影响它。 */
export class Book {
    readonly plot: PlotWorld;
    readonly clock = new ManualClock();
    readonly receipts: DraftCommittedReceipt[] = [];
    readonly drafts = new Map<string, string>();
    /** 下一次写入前插一脚。 */
    beforePublish: (() => void) | null = null;
    /** 不为 null 时世界拒绝写入。 */
    refuse: string | null = null;
    /** 下一次写入回这个失败。 */
    refuseOnce: CanonFailure | null = null;
    /** 写进去了、调用方没收到结果：正好断电。 */
    dieAfterPublish = false;
    readonly #disk = new Map<string, string>();
    readonly #watchers = new Set<(chapter: string | null) => void>();
    #sequence = 0;

    constructor(readonly chapters: readonly string[]) {
        this.plot = new PlotWorld(chapters);
        for (const chapter of chapters) this.write(chapter, "");
        this.clock.advance(LAG_MS);
    }

    /** 存盘。 */
    write(chapter: string, body: string): void {
        const text = `---\ntitle: 第 ${chapter} 章\n---\n\n${body}`;
        this.#disk.set(chapter, text);
        this.clock.schedule(() => {
            if (this.#disk.get(chapter) !== text) return;
            this.plot.texts.set(chapter, text);
            for (const watcher of this.#watchers) watcher(chapter);
        }, LAG_MS);
    }
    body(chapter: string): string {
        return splitChapter(this.#disk.get(chapter)!).body;
    }
    /** 服务端把一稿写进正文、记下来。交回回执，还没告诉记账。 */
    land(chapter: string, draft: string, cut = false): DraftCommittedReceipt {
        const id = String(++this.#sequence);
        this.write(chapter, landDraft(this.body(chapter), draft, {placement: "append", join: "paragraph"}));
        this.drafts.set(`write-${id}`, draft);
        const receipt: DraftCommittedReceipt = {
            commitId: `commit-${id}`, project: PROJECT, runId: `write-${id}`, chapterId: chapter, chapterPath: pathOf(chapter), snapshotId: `write-${id}:v0`,
            savedBytesHash: digest(this.#disk.get(chapter)!), historyGroupId: null, committedAt: new Date(this.clock.now()).toISOString(), placement: "append", cut, beats: [],
        };
        this.receipts.push(receipt);
        return receipt;
    }

    beat(chapter: string, text: string, order: number, options: ChangeOptions = {}): string {
        return this.plot.change(inChapter(chapter, order), {kind: "plan", text, told: [{source: "outline", chapter, anchor: "手记", order}], ...options});
    }
    change(id: string): StoryChange {
        return this.plot.world.data.changes.get(id)!;
    }
    /** 作者自己改一条节拍。 */
    edit(id: string, patch: Partial<StoryChangeDraft>): void {
        this.plot.publish([{ref: {kind: "change", id}, after: {...structuredClone(this.change(id)), ...patch} as StoryChangeDraft}]);
    }
    written(): readonly string[] {
        return [...writtenBeatIdSet(this.plot.view())].sort();
    }
    fieldAt(chapter: string, entry: string): unknown {
        return (this.plot.view().entry(entry, end(chapter), "actual") as unknown as {namespaces: {character: {fields: {状态: {value: unknown}}}}}).namespaces.character.fields.状态.value;
    }
    get revisions(): number {
        return this.plot.world.version;
    }

    /** 剧情插件与世界服务那一边。 */
    remote(): RecordWorld {
        const {plot} = this;
        const on = <T>(chapter: string, text: string | null, use: () => T): CanonResult<T> => (text !== null && digest(plot.texts.get(chapter)!) !== text ? {ok: false, failure: {code: "stale-text"}} : {ok: true, value: structuredClone(use())});
        const settle = (result: ReturnType<PlotWorld["world"]["publish"] | PlotWorld["world"]["revert"]>): CanonResult<{revision: string}> => {
            if (!result.ok) return {ok: false, failure: result.failure};
            plot.world = result.world;
            return {ok: true, value: {revision: result.revision.id}};
        };
        return {
            prompt: async (_project, {chapter, text}) => on(chapter, text, () => recordPrompt(plot.view(), chapter)),
            compose: async (_project, {text, ...input}) => on(input.chapter, text, () => composeRecord(plot.view(), input)),
            marked: async () => ({ok: true, value: markedChapters(plot.view()).map((item) => ({...item, text: digest(plot.texts.get(item.chapter)!)}))}),
            follow: async (_project, {text, ...input}) => on(input.chapter, text, () => composeFollow(plot.view(), input)),
            publish: async (_project, request: WriteRequest) => {
                const before = this.beforePublish;
                this.beforePublish = null;
                before?.();
                const once = this.refuseOnce;
                this.refuseOnce = null;
                if (once !== null) return {ok: false, failure: once};
                if (this.refuse !== null) return {ok: false, failure: {code: this.refuse}};
                const done = settle(plot.world.publish(request, "t"));
                if (done.ok && this.dieAfterPublish) throw new Error("the process is gone");
                return done;
            },
            outcome: async (_project, requestId) => ({ok: true, value: plot.world.requested(requestId)?.id ?? null}),
            revert: async (_project, {revision, withDependents, requestId}) => {
                const done = settle(plot.world.revert(revision, withDependents, {requestId, by: {kind: "author"}}, "t"));
                return done.ok ? {ok: true, value: null} : done;
            },
            taskOf: async (_project, id) => {
                const by = plot.world.revisions.find((item) => item.id === id)?.by;
                return {ok: true, value: by?.kind === "task" ? by.name : null};
            },
            watchText: (_project, listener) => {
                this.#watchers.add(listener);
                listener(null);
                return () => this.#watchers.delete(listener);
            },
        };
    }
    read(address: string): string | null {
        const chapter = this.chapters.find((item) => address.endsWith(`/${pathOf(item)}`));
        return chapter === undefined ? null : this.#disk.get(chapter)!;
    }
}

/** 开着这部作品的应用。 */
export interface App {
    readonly recorder: ChapterRecorder;
    readonly workflow: WorkflowHost;
    readonly model: ScriptedModel;
    readonly matches: ChapterMatch[];
    readonly reports: string[];
    /** 收下一稿，等它对完。 */
    accept(chapter: string, draft: string, cut?: boolean): Promise<FlowRunSummary>;
    match(chapter: string): Promise<FlowRunSummary>;
    runs(chapter: string): Promise<readonly FlowRunSummary[]>;
    /** 等到这件事发生；每等一轮时钟走一小步。 */
    until(done: () => boolean | Promise<boolean>, step?: number): Promise<void>;
    /** 正文停下来、该跟的都跟完。 */
    quiet(): Promise<void>;
    close(): Promise<void>;
}

const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

export async function openApp(book: Book, root: string): Promise<App> {
    const {clock} = book;
    const host = await workflowWorld(join(root, "world"), {clock});
    let taken: WorkflowHost | null = null;
    const scope = host.settings.hub.root.createChild("nbook.writing");
    const registered = host.settings.hub.plugins.register({
        id: "nbook.writing",
        entries: [defineEntry({id: "server", location: "server", dependencies: [{key: workflowHostKey}], activate: (context) => {
            taken = context.services.require(workflowHostKey);
            return {};
        }})],
    }, {scope});
    const activated = await host.settings.hub.plugins.activate({plugin: "nbook.writing", entry: "server"});
    if (registered.status !== "accepted" || activated.status !== "activated" || taken === null) throw new Error("the workflow host is not available");
    const workflow = taken as WorkflowHost;
    const reports: string[] = [];
    const matches: ChapterMatch[] = [];
    const recorder = new ChapterRecorder({
        workflow, models: host.model.service.port(), clock, world: book.remote(), storePath: join(root, "matches.sqlite"),
        files: {list: async () => ({ok: true, value: {entries: book.chapters.map((chapter) => ({name: pathOf(chapter).split("/").at(-1)!, kind: "file"}))}}), read: async (address: string) => {
            const text = book.read(address);
            return text === null ? {ok: false, code: "not-found", detail: address} : {ok: true, value: {bytes: new TextEncoder().encode(text), baseline: {hash: digest(text)}}};
        }} as unknown as ConstructorParameters<typeof ChapterRecorder>[0]["files"],
        draftText: async (_project, run) => book.drafts.get(run) ?? "",
        accepted: async () => book.receipts,
        report: (message) => void reports.push(message),
    });
    recorder.onMatched((_project, match) => void matches.push(match));

    const until: App["until"] = async (done, step = LAG_MS) => {
        for (let round = 0; round < 4_000; round += 1) {
            if (await done()) return;
            clock.advance(step);
            await turn();
        }
        throw new Error(`waited too long; ${reports.join("; ")}`);
    };
    const runs: App["runs"] = async (chapter) => {
        const listed = await workflow.list(PROJECT);
        if (!listed.ok) throw new Error(listed.code);
        return listed.value.filter((run) => run.concurrencyKey === RECORD_KEY + chapter).sort((a, b) => a.createdAt - b.createdAt);
    };
    const finished = async (run: string): Promise<FlowRunSummary> => {
        let last: FlowRunSummary | null = null;
        await until(async () => {
            const found = await workflow.get(run);
            last = found.ok ? found.value.summary : null;
            return last !== null && last.state !== "running";
        });
        return last!;
    };
    return {
        recorder, workflow, model: host.model, matches, reports, until, runs,
        accept: async (chapter, draft, cut) => {
            await recorder.acceptedDraft(book.land(chapter, draft, cut));
            return finished((await runs(chapter)).at(-1)!.run);
        },
        match: async (chapter) => {
            const started = await recorder.match({project: PROJECT, requestId: `manual-${String(clock.now())}`, chapterId: chapter, chapterPath: pathOf(chapter)});
            if (!started.ok) throw new Error(started.code);
            return finished(started.run);
        },
        quiet: async () => {
            for (let round = 0; round < 12; round += 1) {
                clock.advance(1_000);
                for (let step = 0; step < 6; step += 1) await turn();
            }
        },
        close: async () => {
            recorder.dispose();
            await scope.close();
            await host.close();
        },
    };
}
