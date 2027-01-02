/**
 * 窗口里的写作（docs/specs/writing/pipeline.md 的“窗口里的写作”）：稿纸与细纲页看到的“这一章的稿”，和运行图里的收下是同一件事。服务端是替身，
 * 只做合同里写明的那几样：运行清单、作者的决定，与“收下就写进正文”。
 */

import {describe, expect, it} from "bun:test";
import {effectScope, ref, shallowRef} from "@vue/reactivity";
import type {TextRef} from "@notnotype/nb-ui/text";

import type {HistoryRevert, RevertOutcome, RevertSelector} from "nbook/plugins/history/shared/contracts";
import type {ChapterDraft} from "nbook/plugins/inline-ai/shared/contracts";
import type {FlowRunSummary, WorkflowLiveText, WorkflowRunHandle} from "nbook/plugins/workflow/shared/contracts";

import type {ChapterVersionSummary, ReplacedSpan, SettledDraft, StartWritingInput} from "../shared/contracts";
import {appendedDraft, draftMarkdown, draftTail, landDraft} from "../shared/landing";
import {writingText} from "../shared/text";
import {createChapterDrafts, followFinished} from "./chapter-drafts";
import {chapterTarget, DRAFT_WAIT_MS, WRITING_FLOWS} from "./chapters";
import {createWritingSession} from "./session";
import type {WritingSession, WritingSessionOptions} from "./session";

const PATH = "manuscripts.binder/012-渡口.md";
const ADDRESS = `project://${PATH}`;
const HEAD = "---\ntitle: 渡口\n---\n\n";
const T0 = 1_800_000_000_000;

interface FakeRun {
    readonly input: Readonly<Record<string, unknown>>;
    readonly texts: Map<string, {readonly text: string; readonly cut: boolean}>;
    readonly summary: ReturnType<typeof shallowRef<FlowRunSummary>>;
    readonly live: ReturnType<typeof shallowRef<ReadonlyMap<string, WorkflowLiveText>>>;
}

/** 换之前要删掉的那一段。 */
const SPAN: ReplacedSpan = {removed: "旧的一版。他自己添的一句。", authored: ["他自己添的一句。"], fingerprint: "f1", whole: false};

/** 收下看着的这一版，写进去了没有。 */
const take = async (draft: ChapterDraft): Promise<boolean> => (await draft.use(draft.state.value?.id ?? "")).status === "used";

/** 一部作品：一章的文件、运行与决定。 */
function world(options: {readonly body?: string | null; readonly saveFails?: boolean} = {}) {
    let clock = T0;
    const tick = (): number => (clock += 1000);
    const disk: {text: string | null; version: number; path: string} = {text: options.body === null ? null : HEAD + (options.body ?? ""), version: 1, path: PATH};
    const watchers = new Set<(message: unknown) => void>();
    const runs = new Map<string, FakeRun>();
    const list = shallowRef<readonly FlowRunSummary[]>([]);
    const settled: SettledDraft[] = [];
    const sinks = new Set<(all: readonly SettledDraft[]) => void>();
    const log: string[] = [];
    const starts: StartWritingInput[] = [];
    const notices: string[] = [];
    /** 服务端那份清单；为 null 时照运行与此刻的正文现算。`lists` 是每次来读时带着的没存盘的字。 */
    const versions: {value: readonly ChapterVersionSummary[] | null} = {value: null};
    /** 同一章只有一批：此刻在正文里的是最后写进去、还找得到的那一版。 */
    const listedNow = (text: string): ChapterVersionSummary[] => {
        const body = text.slice(HEAD.length);
        const written = [...runs.entries()].flatMap(([run, item]) => {
            const snapshotId = item.summary.value!.snapshots.at(-1)?.snapshotId;
            return snapshotId === undefined ? [] : [{run, snapshotId, input: item.input, draft: item.texts.get(snapshotId)!}];
        });
        const active = [...settled].sort((a, b) => b.at - a.at).find((item) => item.snapshotId !== null && body.includes(draftMarkdown(runs.get(item.run)!.texts.get(item.snapshotId)!.text)))?.run;
        return written.map(({run, snapshotId, input, draft}, index) => {
            const inText = draftMarkdown(draft.text);
            return {
                version: index + 1, runId: run, snapshotId, contentHash: "h", batchId: typeof input["batchId"] === "string" ? input["batchId"] : "b", wordCount: inText.length, createdAt: T0 + index, opening: inText.split("\n")[0]!,
                origin: {kind: "beats"}, instruction: typeof input["instruction"] === "string" ? input["instruction"] : "", instructionWithheld: false, cut: draft.cut, polished: false, unchecked: false,
                used: settled.some((item) => item.run === run && item.snapshotId !== null), active: run === active, editedInChapter: false,
                swapsVersion: active === undefined || active === run || runs.get(active)!.input["batchId"] !== input["batchId"] ? null : written.findIndex((item) => item.run === active) + 1, lands: run === active ? null : active !== undefined && runs.get(active)!.input["batchId"] === input["batchId"] ? "swap" : input["placement"] === "replace" && body.trim() !== "" ? "whole" : "append", placement: "append",
                inProse: run === active ? {start: body.indexOf(inText), text: inText} : null,
            };
        });
    };
    const lists: (string | null)[] = [];
    const unsaved: {text: string | null} = {text: null};
    /** 读清单要等它；平常当即读到。 */
    const reading: {until: Promise<void>} = {until: Promise.resolve()};
    const refuse: {start: string | null; startRole?: string; commit: string | null; settled: boolean; undo: RevertOutcome | null} = {start: null, commit: null, settled: false, undo: null};
    /** 每次写进正文以前的正文，第几次就是账本里的第几组。 */
    const before: string[] = [];
    const history = {
        revert: async (selector: RevertSelector): Promise<RevertOutcome> => {
            const group = "groups" in selector ? selector.groups[0]! : "";
            log.push(`revert ${group}`);
            if (refuse.undo !== null) return refuse.undo;
            edit(before[Number(group.slice(1)) - 1]!);
            return {status: "reverted", group: "undo", files: []};
        },
    } as HistoryRevert;

    const changed = (): void => {
        for (const watcher of watchers) watcher({kind: "batch", events: [{type: "changed", path: PATH}]});
    };
    const edit = (body: string): void => {
        disk.text = HEAD + body;
        disk.version += 1;
        changed();
    };
    const publish = (): void => void (list.value = [...runs.values()].map((run) => run.summary.value!).sort((a, b) => b.createdAt - a.createdAt));
    const patch = (run: string, next: Partial<FlowRunSummary>): void => {
        const item = runs.get(run)!.summary;
        item.value = {...item.value!, updatedAt: tick(), ...next};
        publish();
    };
    const decide = (one: SettledDraft): void => {
        settled.splice(0, settled.length, ...settled.filter((item) => item.run !== one.run), one);
        for (const sink of sinks) sink([...settled]);
    };
    /** 开出一次运行，像服务端那样定好它放在哪。 */
    const addRun = (input: Readonly<Record<string, unknown>> = {}, flow: string = WRITING_FLOWS.fast): string => {
        const run = `r${String(runs.size + 1)}`;
        const at = tick();
        runs.set(run, {
            input: {chapterId: "12", chapterPath: PATH, placement: "append", join: "paragraph", targetWords: 2000, batchId: "b", ...input},
            texts: new Map(),
            live: shallowRef(new Map()),
            summary: shallowRef({
                run, flow, title: null, version: 1, project: "P", concurrencyKey: `writing:chapter:${String(input["chapterId"] ?? "12")}`, durability: "ephemeral-stream", revision: 1, origin: null, state: "running", ask: null, phase: null, error: null,
                spend: {calls: 1, input: 0, cached: 0, output: 0, cost: 0, incomplete: false}, limits: {calls: 2, cost: null}, snapshots: [], selectedSnapshotId: null, earlyStopped: false, unsettledWrite: false, createdAt: at, updatedAt: at, endedAt: null,
            } satisfies FlowRunSummary),
        });
        publish();
        return run;
    };
    const type = (run: string, text: string): void => void (runs.get(run)!.live.value = new Map([["writeDraft", {text, headless: false}]]));
    /** 写出一稿并停下来：写完、停下或断掉。 */
    const finish = (run: string, text: string, state: FlowRunSummary["state"] = "completed", error: string | null = null): void => {
        const cut = state !== "completed";
        const label = cut ? `${run}:cut:1` : `${run}:v0`;
        if (text !== "") runs.get(run)!.texts.set(label, {text, cut});
        patch(run, {
            state, error, endedAt: clock,
            snapshots: text === "" ? [] : [{snapshotId: label, parentSnapshotId: null, round: 0, label: "v0", contentHash: label, byteSize: 1, gatePassed: true, status: cut ? "needs_review" : "ready", createdAt: new Date(clock).toISOString()}],
        });
    };
    /** 重连、刷新后画面上没有的那份：句柄与窗口都另建。 */
    const window = () => {
        const handleOf = (id: string): WorkflowRunHandle => {
            const run = runs.get(id)!;
            return {
                project: "P", run: id, summary: run.summary, live: run.live, stopping: ref(false),
                input: async () => ({ok: true, value: run.input}),
                text: async (snapshotId: string) => {
                    const found = run.texts.get(snapshotId);
                    return found === undefined ? {ok: false, code: "unknown-snapshot", detail: ""} : {ok: true, value: {text: found.text, metadata: {snapshot: {cut: found.cut}, verdict: {keepSpans: [{quote: "留", quoteVerified: true}, {quote: "没核过", quoteVerified: false}]}}}};
                },
                stop: async () => {
                    log.push(`stop ${id}`);
                    finish(id, [...run.live.value!.values()][0]?.text ?? "", "paused");
                },
                release: () => undefined,
            } as unknown as WorkflowRunHandle;
        };
        const runsUi = {runs: list, track: handleOf, open: async (id: string) => void log.push(`open ${id}`), contribute: () => () => undefined} as unknown as WritingSessionOptions["runsUi"];
        const files = {
            read: async (address: string) => (disk.text === null || address !== `project://${disk.path}` ? {ok: false, code: "not-found"} : {ok: true, value: {text: disk.text, baseline: {hash: `disk-${String(disk.version)}`}}}),
            watch: (_unit: unknown, watcher: (message: unknown) => void) => {
                watchers.add(watcher);
                return () => void watchers.delete(watcher);
            },
        } as unknown as Parameters<typeof createChapterDrafts>[0]["files"];
        const session: WritingSession = createWritingSession({
            project: "P", runsUi, files,
            remote: {
                start: async (input: StartWritingInput) => {
                    starts.push(input);
                    if (refuse.start !== null) return {ok: false, code: refuse.start, detail: {detail: "", ...(refuse.startRole === undefined ? {} : {role: refuse.startRole})}};
                    if (input.supersede !== undefined) patch(input.supersede, {state: "abandoned"});
                    // 照某一版改、另写一版的和它同一批；正文里已经有一版、又没说是哪一版的另一种写法，就是接着往后写，另起一批。
                    const beside = input.revises?.run ?? input.alternativeOf?.run;
                    const active = listedNow(disk.text ?? HEAD).some((item) => item.active);
                    return {ok: true, value: {run: addRun({...input, batchId: beside === undefined ? (active ? `b${String(runs.size + 1)}` : "b") : runs.get(beside)!.input["batchId"]})}};
                },
                refineFromSnapshot: async (input: {readonly snapshotId: string; readonly outline?: string}) => {
                    log.push(`refine ${input.snapshotId} ${input.outline ?? "（现算）"}`);
                    return {ok: true, value: {run: addRun({}, WRITING_FLOWS.refine)}};
                },
                commitDraft: async (input: {readonly runId: string; readonly snapshotId: string; readonly chapterPath: string; readonly expectedBaselineHash?: string; readonly mode?: "adopt" | "switch" | "append"; readonly confirmed?: string}) => {
                    log.push(`commit ${input.snapshotId} over ${input.expectedBaselineHash ?? "（不看）"}${input.chapterPath === PATH ? "" : ` 写到 ${input.chapterPath}`}${input.mode === "adopt" ? "" : ` [${String(input.mode)}]`}${input.confirmed === undefined ? "" : ` [点过头 ${input.confirmed}]`}`);
                    // 真的服务端一样：点头只对给他看过的那一段算数，接到后面的不用问。
                    if (refuse.commit === "draft-edited" && input.confirmed !== SPAN.fingerprint) return {ok: false, code: "draft-edited", detail: {detail: "", span: SPAN}};
                    if (refuse.commit !== null && refuse.commit !== "draft-edited" && !(refuse.commit === "draft-missing" && input.mode === "append")) return {ok: false, code: refuse.commit, detail: {detail: ""}};
                    const run = runs.get(input.runId)!;
                    const draft = run.texts.get(input.snapshotId)!;
                    const body = (disk.text ?? HEAD).slice(HEAD.length);
                    const replaced = input.mode === "switch" ? listedNow(HEAD + body).find((item) => item.active)?.inProse ?? null : null;
                    before.push(body);
                    edit(replaced === null
                        ? landDraft(body, draft.text, {placement: run.input["placement"] as "append", join: run.input["join"] as "paragraph"})
                        : `${body.slice(0, replaced.start)}${draftMarkdown(draft.text)}${body.slice(replaced.start + replaced.text.length)}`);
                    const at = tick();
                    decide({run: input.runId, chapterId: "12", snapshotId: input.snapshotId, at, cut: draft.cut, ...(draft.cut ? {tail: draftTail(draft.text)} : {})});
                    return {ok: true, value: {committedAt: new Date(at).toISOString(), cut: draft.cut, savedBytesHash: `disk-${String(disk.version)}`, historyGroupId: `g${String(before.length)}`}};
                },
                listVersions: async (input: {readonly unsaved?: string}) => {
                    lists.push(input.unsaved ?? null);
                    await reading.until;
                    return {ok: true, value: versions.value ?? listedNow(input.unsaved ?? disk.text ?? HEAD)};
                },
                dismissDraft: async (input: {readonly runId: string}) => {
                    log.push(`dismiss ${input.runId}`);
                    const one: SettledDraft = {run: input.runId, chapterId: "12", snapshotId: null, at: tick(), cut: false};
                    decide(one);
                    return {ok: true, value: one};
                },
                events: {settled: {subscribe: async (_filter: unknown, sink: (all: readonly SettledDraft[]) => void) => {
                    if (refuse.settled) return {ok: false, code: "store-unavailable"};
                    sinks.add(sink);
                    sink([...settled]);
                    return {ok: true, value: {release: () => undefined}};
                }}},
            } as unknown as WritingSessionOptions["remote"],
            documents: {
                save: async () => [{ok: options.saveFails !== true}],
                snapshots: () => (unsaved.text === null ? [] : [{address: ADDRESS, dirty: true, text: unsaved.text}]),
            } as unknown as WritingSessionOptions["documents"],
            locate: async (chapterId) => (disk.text !== null && chapterId === "12" ? `project://${disk.path}` : null),
            newId: () => "id", nameOf: () => "旧信浮现", adopted: (label) => void log.push(`adopted ${label}`), report: () => undefined, signal: new AbortController().signal,
        });
        const drafts = createChapterDrafts({session, runsUi, files, matches: {of: () => null, matched: () => null, expect: () => undefined, start: async () => undefined}, history: () => history, now: () => clock, report: () => undefined});
        const scope = effectScope();
        const open = (address: string | null = ADDRESS, paper = true): ChapterDraft => scope.run(() => drafts.open(ref(address), {paper}))!;
        followFinished({runs: list, onPaper: drafts.onPaper, finished: (run: FlowRunSummary, failure: TextRef | null) => void notices.push(`${run.run} ${failure?.key ?? "写好了"}`), moot: (run) => void notices.push(`${run} 收走`)});
        return {session, open, handleOf, close: () => scope.stop()};
    };
    return {window, addRun, type, finish, edit, patch, log, starts, notices, refuse, runs, versions, lists, unsaved, reading, body: () => disk.text?.slice(HEAD.length) ?? null, remove: () => void (disk.text = null), rename: (path: string) => void (disk.path = path), later: (ms: number) => void (clock += ms)};
}
const flush = async (): Promise<void> => {
    for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
};
async function writing(options: Parameters<typeof world>[0] = {}) {
    const w = world(options);
    const view = w.window();
    const draft = view.open();
    await flush();
    const write = async (): Promise<string> => {
        await draft.start({targetWords: 3000, review: false});
        await flush();
        return [...w.runs.keys()].at(-1)!;
    };
    return {...w, view, draft, write, state: () => draft.state.value};
}

describe("从细纲写出正文", () => {
    it("点了就写，不带大纲；字一边来一边看得到；写完收下，接在正文后面，稿就没了", async () => {
        const w = await writing({body: "他站在门外。\n"});
        expect(w.state()).toBeNull();
        const run = await w.write();
        expect(w.starts).toEqual([{project: "P", requestId: "id", chapterId: "12", chapterPath: PATH, chapterName: "旧信浮现", targetWords: 2994, preset: "fast_single", placement: "append"}]);
        expect(w.state()).toMatchObject({id: run, phase: "writing", text: "", covers: null});
        w.type(run, "门开了。\n　　里面");
        expect(w.state()).toMatchObject({phase: "writing", text: "门开了。\n\n里面"});
        w.finish(run, "门开了。\n　　里面没有灯。");
        await flush();
        expect(w.state()).toMatchObject({phase: "ready", text: "门开了。\n\n里面没有灯。", cut: false, version: 1, failure: null});
        expect(w.body()).toBe("他站在门外。\n");

        expect(await take(w.draft)).toBe(true);
        await flush();
        expect(w.body()).toBe("他站在门外。\n\n门开了。\n\n里面没有灯。\n");
        expect(w.log).toEqual([`commit ${run}:v0 over （不看）`]);
        expect(w.state()).toBeNull();
    });

    it("整章目标减去写好的字数；快写满了也给够一段的量；没定过目标写三千字，要审修就说", async () => {
        const words = async (body: string, targetWords: number | null, review = false) => {
            const w = await writing({body});
            await w.draft.start({targetWords, review});
            return [w.starts[0]!.targetWords, w.starts[0]!.preset];
        };
        expect(await words("", 4000)).toEqual([4000, "fast_single"]);
        expect(await words("字".repeat(3900), 4000)).toEqual([800, "fast_single"]);
        expect(await words("", null, true)).toEqual([3000, "quality_review"]);
    });

    it("刷新、另开一个窗口：正在写的、写好没定的都还在；换到别的章看不到它", async () => {
        const w = await writing();
        const run = await w.write();
        w.type(run, "门开了");
        const other = w.window();
        const again = other.open();
        await flush();
        expect(again.state.value).toMatchObject({id: run, phase: "writing", text: "门开了"});
        expect(other.open("project://manuscripts.binder/013-上船.md").state.value).toBeNull();
        expect(other.open(null).state.value).toBeNull();
        w.finish(run, "门开了。");
        await flush();
        expect(again.state.value).toMatchObject({phase: "ready", text: "门开了。"});
        // 一个窗口收下，两边都收起来。
        await take(again);
        await flush();
        expect([again.state.value, w.state()]).toEqual([null, null]);
    });

    it("停下：写出来的留着能收；还一个字没有就当没开始过", async () => {
        const w = await writing();
        const run = await w.write();
        w.type(run, "门开了。他伸手去");
        await w.draft.stop();
        await flush();
        expect(w.state()).toMatchObject({phase: "ready", cut: true, text: "门开了。他伸手去", failure: null});
        await take(w.draft);
        await flush();
        expect(w.body()).toBe("门开了。他伸手去\n");

        const blank = await writing();
        const empty = await blank.write();
        await blank.draft.stop();
        await flush();
        expect(blank.log).toEqual([`stop ${empty}`]);
        expect(blank.state()).toBeNull();
    });

    it("上一稿断在半句：这一稿头一行接在那一段里；稿子自己先空了行就另起一段", async () => {
        const w = await writing();
        w.type(await w.write(), "门开了。他伸手去");
        await w.draft.stop();
        await flush();
        await take(w.draft);
        const run = w.addRun({join: "sentence", batchId: "b2"});
        w.type(run, "拿那盏灯。");
        await flush();
        expect(w.state()).toMatchObject({joinsAfter: "门开了。他伸手去", text: "拿那盏灯。"});
        w.type(run, "\n\n拿那盏灯。");
        expect(w.state()).toMatchObject({joinsAfter: null});
    });

    it("换一版：旧的一版留着能翻回去，收下的是看着的那一版；带一句要求就在这一版上改；退回是都不要了", async () => {
        const w = await writing();
        const first = await w.write();
        w.finish(first, "第一版。");
        await flush();
        await w.draft.again("冷一点");
        await flush();
        const second = [...w.runs.keys()].at(-1)!;
        expect(w.starts.at(-1)).toMatchObject({instruction: "冷一点", revises: {run: first, snapshotId: `${first}:v0`}, placement: "append", targetWords: 3000});
        expect(w.starts.at(-1)!.supersede).toBeUndefined();
        w.finish(second, "第二版。");
        await flush();
        expect(w.state()).toMatchObject({text: "第二版。", version: 2, request: "冷一点"});
        // 只点“换一版”：照同一句要求、同一版底稿另写。
        await w.draft.again("");
        expect(w.starts.at(-1)).toMatchObject({instruction: "冷一点", revises: {run: first, snapshotId: `${first}:v0`}});
        await flush();
        const third = [...w.runs.keys()].at(-1)!;
        w.finish(third, "第三版。");
        await flush();
        expect(w.draft.viewing.value).toBe(third);
        w.draft.view(first);
        await flush();
        expect(w.state()).toMatchObject({id: first, text: "第一版。", version: 1});
        expect(w.body()).toBe("");
        await take(w.draft);
        await flush();
        expect(w.body()).toBe("第一版。\n");
        expect(w.state()).toBeNull();

        const x = await writing();
        x.finish(await x.write(), "一。");
        await flush();
        await x.draft.again("");
        await flush();
        x.finish([...x.runs.keys()].at(-1)!, "二。");
        await flush();
        await x.draft.reject();
        await flush();
        expect(x.state()).toBeNull();
        expect(x.body()).toBe("");
    });

    it("停着的那次占着这一章：另写一版时让它让位，写出来的那一稿还翻得回去", async () => {
        const w = await writing();
        const run = await w.write();
        w.finish(run, "门开了，他", "failed", "model-network");
        await flush();
        expect(w.state()).toMatchObject({cut: true, failure: {text: writingText("errors.network"), settings: null}});
        await w.draft.again("");
        await flush();
        expect(w.starts.at(-1)).toMatchObject({supersede: run});
        expect(w.state()).toMatchObject({phase: "writing", version: 2});
        // 正在写时稿纸跟着它，不翻别的版；写完以后才翻。
        w.draft.view(run);
        expect(w.state()).toMatchObject({phase: "writing"});
        w.finish([...w.runs.keys()].at(-1)!, "门开了。");
        await flush();
        w.draft.view(run);
        await flush();
        expect(w.state()).toMatchObject({cut: true, text: "门开了，他", version: 1});
    });

    it("半截稿再试一次又没写成：半截稿还在、收得下，写明这一次为什么没成，再试照这一次的要求；刷新后也一样", async () => {
        const w = await writing();
        const cut = await w.write();
        w.finish(cut, "门开了，他", "failed", "model-network");
        await flush();
        await w.draft.again("冷一点");
        await flush();
        const failed = [...w.runs.keys()].at(-1)!;
        w.finish(failed, "", "failed", "model-quota");
        await flush();
        const kept = {id: cut, phase: "ready", text: "门开了，他", cut: true, version: 1, failure: {text: writingText("errors.quota"), settings: "roles", focus: "prose"}};
        expect(w.state()).toMatchObject(kept);
        const again = w.window().open();
        await flush();
        expect(again.state.value).toMatchObject(kept);

        await w.draft.again("");
        await flush();
        expect(w.starts.at(-1)).toMatchObject({instruction: "冷一点", revises: {run: cut, snapshotId: `${cut}:cut:1`}, supersede: failed});
        await w.draft.stop();
        await flush();
        expect(w.state()).toMatchObject({id: cut, text: "门开了，他", failure: null});
        expect(await take(w.draft)).toBe(true);
        await flush();
        expect(w.body()).toBe("门开了，他\n");
        expect(w.state()).toBeNull();
    });

    it("审修中途停下的写明没审完；直写停在半截的只说停在半截", async () => {
        const w = await writing();
        const quality = w.addRun({}, WRITING_FLOWS.quality);
        w.finish(quality, "初稿写完了。");
        w.patch(quality, {state: "paused"});
        await flush();
        expect(w.state()).toMatchObject({text: "初稿写完了。", cut: false, unchecked: true});
        const fast = await writing();
        fast.finish(await fast.write(), "门开了，他", "paused");
        await flush();
        expect(fast.state()).toMatchObject({cut: true, unchecked: false});
    });
});

describe("没写成、没收下", () => {
    it("各种原因各有说法；去设置才解决得了的指到具体角色或服务商", async () => {
        const said = async (error: string, phase: string | null = null) => {
            const w = await writing();
            const run = await w.write();
            if (phase !== null) w.patch(run, {phase});
            w.finish(run, "", "failed", error);
            await flush();
            const {text, phase: statePhase, failure} = w.state()!;
            return [statePhase, text, failure?.text.key, failure?.settings, failure?.focus ?? null];
        };
        expect(await said("no-model")).toEqual(["ready", "", "errors.unbound", "roles", "main"]);
        expect(await said("unknown-model")).toEqual(["ready", "", "errors.unavailable", "roles", "prose"]);
        expect(await said("unknown-model", "review")).toEqual(["ready", "", "errors.unavailable", "roles", "fast"]);
        expect(await said("model-auth")).toEqual(["ready", "", "errors.auth", "providers", null]);
        expect(await said("model-quota")).toEqual(["ready", "", "errors.quota", "roles", "prose"]);
        expect(await said("model-quota", "review")).toEqual(["ready", "", "errors.quota", "roles", "fast"]);
        expect(await said("model-network")).toEqual(["ready", "", "errors.network", null, null]);
        expect(await said("hard-gate-failed")).toEqual(["ready", "", "errors.gate", null, null]);
        const w = await writing();
        w.finish(await w.write(), "", "interrupted");
        await flush();
        expect(w.state()?.failure?.text).toEqual(writingText("errors.lost"));
        expect(await said("某个没见过的")).toEqual(["ready", "", "errors.other", null, null]);
    });

    it("没能开始：说明原因并带出问题的角色，再试照原来的要求；退回就收起来", async () => {
        const w = await writing();
        w.refuse.start = "unknown-model";
        w.refuse.startRole = "fast";
        await w.draft.start({targetWords: 2500, review: true});
        expect(w.state()).toMatchObject({phase: "ready", text: "", failure: {text: writingText("errors.unavailable"), settings: "roles", focus: "fast"}});
        w.refuse.start = "no-model";
        w.refuse.startRole = undefined;
        await w.draft.again("");
        expect(w.state()).toMatchObject({phase: "ready", text: "", failure: {text: writingText("errors.unbound"), settings: "roles", focus: "main"}});
        w.refuse.start = null;
        await w.draft.again("");
        await flush();
        expect(w.starts.at(-1)).toMatchObject({targetWords: 2500, preset: "quality_review"});
        expect(w.state()).toMatchObject({phase: "writing", failure: null});

        const x = await writing({saveFails: true});
        await x.draft.start({targetWords: null, review: false});
        expect(x.state()?.failure?.text).toEqual(writingText("errors.blocked"));
        expect(x.starts).toEqual([]);
        await x.draft.reject();
        expect(x.state()).toBeNull();
    });

    it("收下没写成：稿还在，说明原因，再点一次接着收", async () => {
        const w = await writing();
        w.finish(await w.write(), "门开了。");
        await flush();
        w.refuse.commit = "write-failed";
        expect(await take(w.draft)).toBe(false);
        expect(w.state()).toMatchObject({text: "门开了。", failure: {text: writingText("errors.other")}});
        expect(w.body()).toBe("");
        w.refuse.commit = null;
        expect(await take(w.draft)).toBe(true);
        expect(w.body()).toBe("门开了。\n");
    });

    it("决定的记录读不到：当作没有记录，稿照样给作者看", async () => {
        const w = world();
        w.refuse.settled = true;
        const draft = w.window().open();
        await flush();
        w.finish(w.addRun(), "门开了。");
        await flush();
        expect(draft.state.value).toMatchObject({text: "门开了。"});
    });
});

describe("放着没定的稿", () => {
    it("早先没定的稿放了一周、或在那之后收下过别的，不再冒出来", async () => {
        const w = world();
        w.finish(w.addRun(), "很久以前的一稿。");
        const draft = w.window().open();
        await flush();
        expect(draft.state.value).not.toBeNull();
        w.later(DRAFT_WAIT_MS + 1);
        const late = w.window().open();
        await flush();
        expect(late.state.value).toBeNull();
    });
});

describe("换掉整章的稿（对话里的助手起的）", () => {
    const whole = async (body: string) => {
        const w = await writing({body});
        const run = w.addRun({placement: "replace"});
        w.finish(run, "整章重写。");
        await flush();
        return {...w, run};
    };
    it("会删到作者的字：把要删的原话交给他，取消什么也不动，点了头只对他看过的那一段算数", async () => {
        const w = await whole("作者的一段。\n");
        w.refuse.commit = "draft-edited";
        expect(w.state()).toMatchObject({covers: {kind: "whole"}, text: "整章重写。"});
        expect(await take(w.draft)).toBe(false);
        expect(w.draft.asking.value).toEqual({kind: "edited", run: w.run, removed: SPAN.removed, authored: SPAN.authored, whole: false});
        expect(await w.draft.answer(false)).toBeNull();
        expect(w.draft.asking.value).toBeNull();
        expect(w.body()).toBe("作者的一段。\n");
        await take(w.draft);
        expect(await w.draft.answer(true)).toEqual({status: "used", run: w.run});
        expect(w.log.at(-1)).toBe(`commit ${w.run}:v0 over disk-1 [点过头 f1]`);
        expect(w.body()).toBe("整章重写。\n");
    });

    it("正文是空的：直接写", async () => {
        const w = await whole("");
        expect(await take(w.draft)).toBe(true);
    });
});

describe("运行图里的候选稿", () => {
    it("在那里收下，稿纸这边跟着收起来；收过的写明已收下", async () => {
        const w = await writing();
        const run = await w.write();
        w.finish(run, "门开了。");
        await flush();
        const card = w.view.session.draft(w.view.handleOf(run));
        expect([card.shown.value?.label, card.settled.value]).toEqual(["v0", false]);
        expect((await card.read(`${run}:v0`))?.keeps).toEqual(["留"]);
        await card.adopt();
        await flush();
        expect(card.settled.value).toBe(true);
        expect(w.log.at(-1)).toBe("adopted v0");
        expect(w.state()).toBeNull();
        expect(w.body()).toBe("门开了。\n");
    });

    it("再精修一轮从看着的那一稿起，细纲照作品现在的算，自己给过细纲的照旧，并打开新的运行", async () => {
        const w = await writing();
        const run = w.addRun();
        const given = w.addRun({outline: "渡河"});
        w.finish(run, "一。");
        w.finish(given, "二。");
        await flush();
        await w.view.session.draft(w.view.handleOf(run)).refine();
        await w.view.session.draft(w.view.handleOf(given)).refine();
        expect(w.log).toEqual([`refine ${run}:v0 （现算）`, "open r3", `refine ${given}:v0 渡河`, "open r4"]);
    });

    it("开写以后这一章删掉了：收下与再精修都拒绝并写明原因，不在旧路径上新建", async () => {
        const w = await writing({body: "旧稿。\n"});
        const run = await w.write();
        w.finish(run, "门开了。");
        await flush();
        w.remove();
        const card = w.view.session.draft(w.view.handleOf(run));
        // 写完的通知照它定：没有地方可去，就不给“去看”。
        expect(await w.view.session.whereIs(run, {address: ADDRESS, chapterId: "12", path: PATH})).toBeNull();
        await card.adopt();
        expect(card.failure.value).toEqual(writingText("errors.moved"));
        await card.refine();
        expect(card.failure.value).toEqual(writingText("errors.moved"));
        await take(w.draft);
        expect(w.state()?.failure).toMatchObject({text: writingText("errors.moved"), copy: true});
        expect(w.log).toEqual([]);
    });

    it("开写以后这一章改了名、挪了卷：两处收下都写进它此刻的文件，精修也照新的地址开", async () => {
        const w = await writing({body: "旧稿。\n"});
        const moved = "manuscripts.binder/01-北行/012-城门未开.md";
        const first = await w.write();
        w.finish(first, "门开了。");
        await flush();
        w.rename(moved);
        await w.view.session.draft(w.view.handleOf(first)).adopt();
        const second = w.addRun({batchId: "b2"});
        w.finish(second, "灯灭了。");
        const here = w.view.open(`project://${moved}`);
        await flush();
        expect(await take(here)).toBe(true);
        expect(w.log).toEqual([`commit ${first}:v0 over （不看） 写到 ${moved}`, "adopted v0", `commit ${second}:v0 over （不看） 写到 ${moved}`]);
        expect(w.body()).toBe("旧稿。\n\n门开了。\n\n灯灭了。\n");
    });
});

describe("写完了告诉作者", () => {
    it("这一章的稿纸没开着才说；没写成的说原因；自己停下的、重开窗口之前就写完的不说", async () => {
        const w = world();
        w.finish(w.addRun(), "早就写完的。");
        const view = w.window();
        const away = w.addRun({chapterId: "13"});
        const failed = w.addRun({chapterId: "14"});
        const stopped = w.addRun({chapterId: "15"});
        view.open();
        const here = w.addRun();
        w.finish(away, "写好了。");
        w.finish(failed, "", "failed", "model-quota");
        w.finish(stopped, "半截", "paused");
        w.finish(here, "写好了。");
        expect(w.notices).toEqual([`${away} 写好了`, `${failed} errors.quota`]);
        view.close();
        w.finish(w.addRun(), "人走开以后写好的。");
        expect(w.notices).toHaveLength(3);
    });

    it("说过以后作者自己回到这一章，或在别处定下了，那一条收走，只收一次", async () => {
        const w = world();
        const view = w.window();
        const back = w.addRun();
        const settled = w.addRun({chapterId: "13"});
        w.finish(back, "写好了。");
        w.finish(settled, "写好了。");
        expect(w.notices.splice(0)).toEqual([`${back} 写好了`, `${settled} 写好了`]);
        view.open();
        expect(w.notices.splice(0)).toEqual([`${back} 收走`]);
        w.patch(settled, {state: "abandoned"});
        expect(w.notices.splice(0)).toEqual([`${settled} 收走`]);
        view.close();
        w.patch(settled, {selectedSnapshotId: "v0"});
        expect(w.notices).toEqual([]);
    });
});

it("服务端把稿接到末尾、作者同时又打了字：拿得下来、接得回去，字在前、稿在后；接在半句上的也一样", () => {
    const land = (before: string, draft: string, join: "paragraph" | "sentence") => HEAD + landDraft(before, draft, {placement: "append", join});
    const draft = "门开了。\n　　里面没有灯。";
    for (const before of ["", "他站在门外。\n", "他站在门外。", "他站在门外。\r\n\r\n雪很厚。\r\n"]) {
        const appended = appendedDraft(draft, "paragraph");
        const bare = appended.lift(land(before, draft, "paragraph"));
        expect(bare?.trimEnd()).toBe((HEAD + before).trimEnd());
        expect(appended.land(HEAD + before)).toBe(land(before, draft, "paragraph"));
        expect(appended.land(`${HEAD}${before.trimEnd()}又打的\n`)).toBe(land(`${before.trimEnd()}又打的\n`, draft, "paragraph"));
    }
    const half = appendedDraft("拿那盏灯。", "sentence");
    expect(half.lift(land("他伸手去\n", "拿那盏灯。", "sentence"))?.trimEnd()).toBe(`${HEAD}他伸手去`);
    expect(half.land(`${HEAD}他伸手去\n`)).toBe(`${HEAD}他伸手去拿那盏灯。\n`);
    expect(half.land(`${HEAD}他伸手去够\n`)).toBe(`${HEAD}他伸手去够\n\n拿那盏灯。\n`);
    expect(half.lift(`${HEAD}别处改过的正文。\n`)).toBeNull();
});

it("活页夹里的章按章号认，别处的按路径；不是作品里的 Markdown 不能写", () => {
    expect(chapterTarget("project://manuscripts.binder/01-卷/012-渡口.md")?.chapterId).toBe("12");
    expect(chapterTarget("project://notes/想法.md")).toEqual({address: "project://notes/想法.md", chapterId: "notes/想法.md", path: "notes/想法.md"});
    for (const other of [null, "user://a.md", "project://cover.png"]) expect(chapterTarget(other)).toBeNull();
});

describe("写前交代一句：透传与失败/没额度时保留原话", () => {
    it("开写时可带上交代；纯空白不传；首版失败或已有旧版时新一版没额度，原话都在且再试照它发", async () => {
        const w = await writing({body: ""});
        // 空白不带 instruction 字段
        await w.draft.start({targetWords: 2000, review: false, instruction: "   "});
        await flush();
        expect(w.starts[0]!.instruction).toBeUndefined();
        const r1 = [...w.runs.keys()].at(-1)!;
        w.finish(r1, "第一版正文。\n\n第二段。");
        await flush();

        // 已有第 1 版，再说一句改，但模型没额度（运行中失败 -> missed）：那句话仍在 state.request 里
        await w.draft.again("对话再冲一点，少点铺垫");
        await flush();
        const r2 = [...w.runs.keys()].at(-1)!;
        expect(w.starts[1]!.instruction).toBe("对话再冲一点，少点铺垫");
        w.finish(r2, "", "failed", "model-quota");
        await flush();
        expect(w.state()?.request).toBe("对话再冲一点，少点铺垫");
        expect(w.state()?.failure?.settings).toBe("roles");
        expect(w.state()?.failure?.focus).toBe("prose");

        // 发起前置失败（没接模型）：原话也保留在 state.request
        w.refuse.start = "no-model";
        await w.draft.again("换成第一人称试一试");
        await flush();
        expect(w.state()?.request).toBe("换成第一人称试一试");
        expect(w.state()?.failure?.settings).toBe("roles");
        w.refuse.start = null;
        await w.draft.again("");
        await flush();
        expect(w.starts.at(-1)?.instruction).toBe("换成第一人称试一试");
    });

    it("首版开写带交代但前置失败（没接模型）：原话留在 state.request，再试原样发出", async () => {
        const w = await writing({body: ""});
        w.refuse.start = "no-model";
        await w.draft.start({targetWords: 1500, review: false, instruction: "从推门那一刻直接开始"});
        await flush();
        expect(w.state()?.request).toBe("从推门那一刻直接开始");
        expect(w.state()?.failure?.settings).toBe("roles");

        w.refuse.start = null;
        await w.draft.again("");
        await flush();
        expect(w.starts.at(-1)?.instruction).toBe("从推门那一刻直接开始");
    });

    it("交代被扣下：一开始写就看得到", async () => {
        const w = await writing();
        w.addRun({instruction: "别写破他就是勇者", instructionWithheld: true});
        await flush();
        expect(w.state()).toMatchObject({phase: "writing", request: "别写破他就是勇者", requestWithheld: true});
    });
});

describe("一章的几版", () => {
    const listed = (run: string, version: number, more: Partial<ChapterVersionSummary> = {}): ChapterVersionSummary => ({
        version, runId: run, snapshotId: `${run}:v0`, contentHash: "h", batchId: "b", wordCount: 5, createdAt: T0, opening: "第一版。", origin: {kind: "beats"}, instruction: "", instructionWithheld: false,
        cut: false, polished: false, unchecked: false, used: false, active: false, editedInChapter: false, swapsVersion: null, lands: "append", inProse: null, placement: "append", ...more,
    });
    const two = async () => {
        const w = await writing({body: "第一版。\n"});
        const [first, second] = [w.addRun(), w.addRun()];
        w.finish(first, "第一版。");
        w.finish(second, "第二版。\n　　又一段。");
        w.versions.value = [listed(first, 1, {used: true, active: true}), listed(second, 2, {origin: {kind: "revise", runId: first, snapshotId: `${first}:v0`, version: 1}, instruction: "短些", swapsVersion: 1, lands: "swap"})];
        w.edit("第一版。\n");
        await flush();
        return {...w, first, second};
    };

    it("清单带着怎么来的、在用哪一版、用它会换掉第几版；正文一变就跟着重读，没存的字也带上；读全文不动正文", async () => {
        const w = await two();
        expect(w.draft.versions.value).toMatchObject([
            {run: w.first, version: 1, active: true, edited: false, origin: {kind: "beats"}},
            {run: w.second, version: 2, active: false, lands: {kind: "swap", version: 1}, origin: {kind: "revise", version: 1}, request: "短些"},
        ]);
        expect(await w.draft.read(w.second)).toBe("第二版。\n\n又一段。");
        expect(w.body()).toBe("第一版。\n");
        expect(w.log).toEqual([]);
        w.versions.value = [listed(w.first, 1, {used: true, active: true, editedInChapter: true})];
        w.unsaved.text = `${HEAD}第一版，改。\n`;
        w.edit("第一版，改。\n");
        await flush();
        expect(w.draft.versions.value).toMatchObject([{run: w.first, edited: true}]);
        expect(w.lists.at(-1)).toBe(w.unsaved.text);
        // 又打了字还没存：稿纸说一声就重看，不等存盘。
        w.unsaved.text = `${HEAD}第一版，再改。\n`;
        w.draft.touched();
        await flush();
        expect(w.lists.at(-1)).toBe(w.unsaved.text);
    });

    it("正文里有同一段的另一版：只换掉它；说不准它在哪就问，点头才接到最后", async () => {
        const w = await two();
        w.refuse.commit = "draft-missing";
        expect(await w.draft.use(w.second)).toEqual({status: "asking"});
        expect(w.log).toEqual([`commit ${w.second}:v0 over disk-2 [switch]`]);
        expect(w.draft.asking.value).toEqual({kind: "missing", run: w.second});
        expect(w.body()).toBe("第一版。\n");
        expect(await w.draft.answer(true)).toEqual({status: "used", run: w.second});
        expect(w.log.at(-1)).toBe(`commit ${w.second}:v0 over （不看） [append]`);
        expect(w.draft.asking.value).toBeNull();
    });

    it("翻看别的版只画在稿纸上，让开的是在用的那一段；不翻了、翻回在用的那一版就是正文；换了以后在用的是它，能撤回", async () => {
        const w = await writing({body: "他站在门外。\n"});
        w.finish(await w.write(), "第一版。");
        await flush();
        const [first] = [...w.runs.keys()];
        await take(w.draft);
        await flush();
        expect([w.draft.viewing.value, w.state(), w.draft.undecided.value]).toEqual([first, null, false]);

        // 用了以后再写一版：换的是在用的那一段，写手不当它是前文；正在写时就画在那一段的位置上。
        await w.draft.again("");
        expect(w.starts.at(-1)).toMatchObject({alternativeOf: {run: first}, placement: "append"});
        await flush();
        const covers = {kind: "part", start: "他站在门外。\n\n".length, text: "第一版。"} as const;
        expect(w.state()).toMatchObject({phase: "writing", covers, version: 2});
        const second = [...w.runs.keys()].at(-1)!;
        w.finish(second, "第二版。");
        await flush();
        expect([w.draft.viewing.value, w.draft.undecided.value]).toEqual([second, true]);
        expect(w.state()).toMatchObject({text: "第二版。", covers});
        w.draft.view(first!);
        await flush();
        expect([w.draft.viewing.value, w.state()]).toEqual([first, null]);
        w.draft.view(null);
        expect(w.draft.viewing.value).toBe(second);
        expect(w.body()).toBe("他站在门外。\n\n第一版。\n");

        const read = Promise.withResolvers<void>();
        w.reading.until = read.promise;
        expect(await w.draft.use(second)).toEqual({status: "used", run: second});
        // 清单还没读回来，说的也已经是新的：离开“稿子”页时翻回在用的那一版，不能翻到刚换下去的。
        expect(w.draft.versions.value!.map((item) => item.active)).toEqual([false, true]);
        read.resolve();
        await flush();
        expect(w.draft.versions.value!.map((item) => item.active)).toEqual([false, true]);
        expect(w.body()).toBe("他站在门外。\n\n第二版。\n");
        expect([w.draft.viewing.value, w.state(), w.draft.undecided.value]).toEqual([second, null, false]);
        expect(w.draft.applied.value).toMatchObject({run: second, version: 2, undoing: false, failure: null});
        await w.draft.applied.value!.undo!();
        await flush();
        expect(w.body()).toBe("他站在门外。\n\n第一版。\n");
        expect([w.draft.applied.value, w.draft.viewing.value, w.state()]).toEqual([null, first, null]);
    });

    it("撤回：那一段后来又改过就一个字不动，写明原因；作者自己撤掉了就没什么可撤的", async () => {
        const w = await writing();
        w.finish(await w.write(), "第一版。");
        await flush();
        await take(w.draft);
        await flush();
        w.refuse.undo = {status: "blocked", files: [{path: PATH, result: "conflict"}]} as RevertOutcome;
        await w.draft.applied.value!.undo!();
        expect(w.draft.applied.value).toMatchObject({failure: writingText("errors.rewritten"), undoing: false});
        expect(w.body()).toBe("第一版。\n");
        // 换回别的版没换成：原因直接交回来，也还说着，不是点了没反应。
        w.refuse.commit = "chapter-missing";
        const failure = {text: writingText("errors.moved"), settings: null, copy: true};
        expect(await w.draft.use(w.draft.viewing.value!)).toEqual({status: "failed", failure});
        expect(w.state()).toMatchObject({text: "", failure});
        w.draft.view(null);
        expect(w.state()).toBeNull();
        w.edit("");
        await flush();
        expect([w.draft.applied.value, w.state()]).toEqual([null, null]);
        expect(w.draft.versions.value).toHaveLength(1);
    });

    it("有一版在用、新的没写成：只说原因，稿纸上还是正文；知道了就不再说，刷新以后也不说", async () => {
        const w = await writing();
        const first = await w.write();
        w.finish(first, "第一版。");
        await flush();
        await take(w.draft);
        await flush();
        await w.draft.again("冷一点");
        await flush();
        w.finish([...w.runs.keys()].at(-1)!, "", "failed", "model-network");
        await flush();
        expect(w.state()).toMatchObject({phase: "ready", text: "", request: "冷一点", failure: {text: writingText("errors.network")}});
        expect(w.draft.viewing.value).toBe(first);
        await w.draft.dismiss();
        await flush();
        expect([w.state(), w.draft.viewing.value, w.body()]).toEqual([null, first, "第一版。\n"]);
        const later = w.window().open();
        await flush();
        expect(later.state.value).toBeNull();
    });
});
