/**
 * `nbook.plot` 的项目入口：经 canon 的项目内接口（`canonProjectKey`）登记剧情的诊断计算、取世界的快照（ADR 0041：剧情插件
 * 只读世界，在内核的机制之上算语义），并提供剧情的读取视图（远程合同 `nbook.plot/world`）。
 *
 * 每次远程调用取一份快照，在同一个同步段里算完：快照在中间 `await` 过以后就不能再用（canon 的项目内接口）。
 */

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";
import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";
import type {CanonReadView, Mode, ReadPosition} from "@notnotype/nb-canon/schema";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";

import {BINDER_DIR, CANON_BUDGET_BYTES, canonProjectKey, encodedBytes} from "nbook/plugins/canon/shared/contracts";
import {projectFilesContract, workspaceFilesKey} from "nbook/plugins/files/shared/contracts";
import {BEATS_SEARCH_PROVIDER_ID, SEARCH_PROVIDERS_POINT} from "nbook/plugins/search/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import type {CanonProject} from "nbook/plugins/canon/shared/contracts";
import {clockKey} from "nbook/shared/host";
import {currentProjectKey} from "nbook/shared/projects";

import {isPositionFailure} from "../core/change-index";
import {beatCheckDiagnostics, causalCheckMatches} from "../core/beats/checks";
import {foreshadowDiagnostics, ledger} from "../core/foreshadowing";
import {beforeWriting} from "../core/before-writing";
import {composeBrief, composePipelineBrief} from "../core/brief";
import {decisionDiagnostics, involvedDecisions} from "../core/decisions";
import {goalDiagnostics} from "../core/goal-checks";
import {guardDiagnostics} from "../core/guards";
import {instructionDiagnostics} from "../core/instruction-checks";
import {conflictsOf, goalTable} from "../core/goals";
import {experienceChanges, firstReveal, knowingIndex, readerKnowing} from "../core/knowledge";
import {Viewpoint, type ViewpointGrant} from "../core/viewpoint";
import {knowingDiagnostics} from "../core/knowledge-checks";
import {descriptor} from "../plugin";
import {remoteAuthor} from "./author";
import {digest, fail, fitted, latest, lineViewOf, pagedList} from "./results";
import type {Failure, Ok} from "./results";
import {plotAuthorContract} from "../shared/author";
import {plotBeatsContract} from "../shared/beats";
import {plotWorldContract} from "../shared/contracts";
import {checkDiagnostics} from "../core/checks/diagnostics";
import {recordFindings} from "../core/checks/findings";
import {readerKnown, revealDependencies, secretLedger} from "../core/checks/ledgers";
import {createCheckSource} from "../core/checks/source";
import {CheckDependenciesSchema, CheckRecordSchema, plotChecksContract, SelfReportSchema, type CheckDependencies, type CheckRecord, type SelfReport} from "../shared/checks";
import {plotChapterDraftContract} from "../shared/chapter-draft";
import {plotRecordContract} from "../shared/record";
import {plotModelContract} from "../shared/model";
import {plotSplitWorkContract} from "../shared/split";
import {InstructionSnapshotSchema, plotInstructionsContract, type InstructionSnapshot} from "../shared/instructions";
import {remoteCheckModels} from "./check-models";
import {remoteChapterDraft} from "./chapter-draft";
import {createChecks, writeBackDependencies} from "./checks";
import {BinderManager} from "./binder";
import {followBinderFiles} from "./binder-follow";
import {PlacementStore, remoteBeatsPlacement} from "./placement";
import {remoteRecord} from "./record";
import {remoteSplitWork} from "./split-work";
import {createPlotBeatsSearchProvider, PLOT_SEARCH_DECLARATION} from "./search-provider";
import {PlotStore, type ChapterTable} from "./store";


/** 一个调用方打开的视角：句柄到内核令牌与看的人、上限、用途。 */
type Viewpoints = Map<string, {readonly token: string; readonly grant: ViewpointGrant; readonly purpose: string; readonly line: string}>;
/** 最近关掉的句柄的看的人与用途（每个调用方最多留这么多）：之后再用它被拒时，审计里照样写得出是谁。 */
const CLOSED_KEPT = 100;
let viewpointSequence = 0;

function remotePlot(canon: CanonProject, viewpoints: Viewpoints, instructions: ChapterTable<InstructionSnapshot> | null): RemoteImplementation<typeof plotWorldContract> {
    const closed = new Map<string, {readonly viewer: string | null; readonly purpose: string}>();
    /** 取一份快照，在同一个同步段里算完。 */
    const withView = async <R>(run: (view: CanonReadView) => R): Promise<R | Failure> => {
        const snapshot = await canon.snapshot();
        if ("code" in snapshot) return fail(snapshot.code);
        return run(snapshot.view);
    };
    /**
     * 带视角句柄的读取：取一份快照，在它上面建这张视图，同步算完。句柄不在（关了、别人的、从没有过）就是 `view-denied`，并记进
     * 内核的视图审计（knowledge.md 输出 9：每次拒绝都记）。
     */
    const withViewpoint = async <R>(handle: string, method: string, run: (viewpoint: Viewpoint) => R | string, page?: (viewpoint: Viewpoint, result: R) => Ok<unknown> | Failure): Promise<Ok<unknown> | Failure> => {
        const held = viewpoints.get(handle);
        if (held === undefined) {
            await canon.deny(closed.get(handle) ?? {viewer: null, purpose: ""}, method);
            return fail("view-denied");
        }
        const snapshot = await canon.snapshot();
        if ("code" in snapshot) return fail(snapshot.code);
        // 视角挂在它开的那条线上：剧情的算法在这条线的读取视图上算。
        const lineView = snapshot.view.line === held.line ? snapshot.view : snapshot.view.onLine(held.line);
        if ("code" in lineView) return fail(lineView.code);
        const viewpoint = new Viewpoint(lineView, snapshot.viewed(held.token), held.grant, (method, blocked) => void canon.audit(held.token, {method, blocked: blocked.map((id) => ({kind: "entry" as const, id}))}));
        const result = run(viewpoint);
        if (typeof result === "string") return fail(result);
        return page === undefined ? fitted(result) : page(viewpoint, result);
    };
    return {
        methods: {
            knowing: (input) => withView((main) => {
                const position = input.position ?? latest(main);
                const mode = input.mode ?? "actual";
                const view = lineViewOf(main, position, mode);
                if ("ok" in view) return view;
                const pk = view.positionKey(position);
                if (isPositionFailure(pk)) return fail(pk);
                const index = knowingIndex(view, input.mode ?? "actual", position);
                const rows = input.point === undefined ? index.all(input.person) : [index.effective(input.person, input.point)].filter((row) => row !== null);
                return pagedList(view, rows, input, {method: "knowing", person: input.person, point: input.point ?? null, position, mode: input.mode ?? "actual"});
            }),
            experience: (input) => withView((main) => {
                const position = input.position ?? latest(main);
                const mode = input.mode ?? "actual";
                const view = lineViewOf(main, position, mode);
                if ("ok" in view) return view;
                const pk = view.positionKey(position);
                if (isPositionFailure(pk)) return fail(pk);
                const present = experienceChanges(view, input.mode ?? "actual", position, input.person);
                return pagedList(view, present.changes, input, {method: "experience", person: input.person, position, mode: input.mode ?? "actual"}, {uncast: present.uncast});
            }),
            conflicts: (input) => withView((main) => {
                const position = input.position ?? latest(main);
                const view = lineViewOf(main, position, input.mode ?? "actual");
                if ("ok" in view) return view;
                const pk = view.positionKey(position);
                if (isPositionFailure(pk)) return fail(pk);
                const conflicts = conflictsOf(view, input.goal, position, input.mode ?? "actual");
                // 目标不存在、已删或在这个位置还没出场：同 canon 的 `not-found`（canon.project 的失败码）。
                if (conflicts === null) return fail("not-found");
                return fitted({version: view.version, inputDigest: view.stamp.inputDigest, conflicts});
            }),
            reader: (input) => withView((view) => fitted({version: view.version, inputDigest: view.stamp.inputDigest, degree: readerKnowing(view, input.point, input.at), first: firstReveal(view, input.point)})),
            ledger: (input) => withView((main) => {
                const position = input.position ?? latest(main);
                const view = lineViewOf(main, position, input.mode ?? "actual");
                if ("ok" in view) return view;
                const pk = view.positionKey(position);
                if (isPositionFailure(pk)) return fail(pk);
                return pagedList(view, ledger(view, position, input.mode ?? "actual", input.filter ?? {}), input, {method: "ledger", position, mode: input.mode ?? "actual", filter: input.filter ?? {}});
            }),
            goals: (input) => withView((main) => {
                const position = input.position ?? latest(main);
                const mode = input.mode ?? "actual";
                const view = lineViewOf(main, position, mode);
                if ("ok" in view) return view;
                const pk = view.positionKey(position);
                if (isPositionFailure(pk)) return fail(pk);
                return pagedList(view, goalTable(view, position, mode, input.filter ?? {}), input, {method: "goals", position, mode, filter: input.filter ?? {}});
            }),
            decisionsFor: (input) => withView((main) => {
                if (!main.chapters.includes(input.chapter)) return fail("chapter-not-found");
                // 只取这一章讲的线（分段的取各段的线）：每条线一份。
                const mode = input.mode ?? "actual";
                const lines = [...new Set(main.chapterLines(input.chapter).map((segment) => segment.line))];
                const views = lines.map((line) => (line === main.line ? main : main.onLine(line)));
                const failed = views.find((found) => "code" in found);
                if (failed !== undefined && "code" in failed) return fail(failed.code);
                const rows = (views as CanonReadView[]).flatMap((view, index) => involvedDecisions(view, input.chapter, mode).map((decision) => ({line: lines[index]!, ...decision})));
                return pagedList(main, rows, input, {method: "decisionsFor", chapter: input.chapter, mode});
            }),
            beforeWriting: (input) => withView((main) => {
                const result = beforeWriting(main, input.chapter, digest);
                return typeof result === "string" ? fail(result) : fitted({version: main.version, inputDigest: main.stamp.inputDigest, ...result});
            }),
            brief: (input) => withView((main) => {
                const result = composeBrief({view: main, chapter: input.chapter, ...(input.outline === undefined ? {} : {outline: input.outline}), targetWords: input.targetWords, pluginVersion: descriptor.version, digest, instruction: instructions?.get(input.chapter), ...(input.limits === undefined ? {} : {limits: input.limits})});
                return typeof result === "string" ? fail(result) : fitted({version: main.version, ...result});
            }),
            pipelineBrief: (input) => withView((main) => {
                const result = composePipelineBrief({view: main, chapter: input.chapter, ...(input.title === undefined ? {} : {title: input.title}), ...(input.rest === undefined ? {} : {rest: input.rest}), ...(input.writingInstruction === undefined ? {} : {writingInstruction: input.writingInstruction}), ...(input.outline === undefined ? {} : {outline: input.outline}), targetWords: input.targetWords, pluginVersion: descriptor.version, digest, instruction: instructions?.get(input.chapter), ...(input.limits === undefined ? {} : {limits: input.limits})});
                return typeof result === "string" ? fail(result) : fitted({version: main.version, ...result});
            }),
            openViewpoint: async (input) => {
                // 线：写了用写的，不写按活页夹上限那一章讲的线。
                const snapshot = await canon.snapshot();
                if ("code" in snapshot) return fail(snapshot.code);
                const line = input.line ?? snapshot.view.positionLine(input.until);
                const opened = await canon.openView({viewer: input.viewer, line, until: input.until, purpose: input.purpose});
                if (!("token" in opened)) return fail(opened.code);
                const handle = `viewpoint-${String(++viewpointSequence)}`;
                viewpoints.set(handle, {token: opened.token, grant: {viewer: input.viewer, until: input.until}, purpose: input.purpose, line});
                return {ok: true as const, value: {handle}};
            },
            closeViewpoint: async (input) => {
                const held = viewpoints.get(input.handle);
                if (held !== undefined) {
                    viewpoints.delete(input.handle);
                    closed.set(input.handle, {viewer: held.grant.viewer, purpose: held.purpose});
                    if (closed.size > CLOSED_KEPT) closed.delete(closed.keys().next().value!);
                    await canon.closeView(held.token);
                }
                return {ok: true as const, value: null};
            },
            viewpointEntry: (input) => withViewpoint(input.handle, "viewpoint.entry", (viewpoint) => viewpoint.entry(input.id)),
            viewpointLookup: (input) => withViewpoint(input.handle, "viewpoint.lookup", (viewpoint) => viewpoint.lookup(input.names)),
            viewpointExperience: (input) => withViewpoint(input.handle, "viewpoint.experience", (viewpoint) => viewpoint.experience(), (viewpoint, experience) => pagedList(viewpoint.view, experience.items, input, {method: "viewpoint.experience", handle: input.handle}, {uncast: experience.uncast})),
            viewpointKnowing: (input) => withViewpoint(input.handle, "viewpoint.knowing", (viewpoint) => viewpoint.knowing(input.who), (viewpoint, rows) => pagedList(viewpoint.view, rows, input, {method: "viewpoint.knowing", handle: input.handle, who: input.who})),
            causalCheck: (input) => withView((main) => {
                const lineView = input.line === main.line ? main : main.onLine(input.line);
                if ("code" in lineView) return fail(lineView.code);
                const pk = lineView.positionKey(input.position);
                if (isPositionFailure(pk)) return fail(pk);
                return {ok: true as const, value: [...causalCheckMatches(lineView, input.kind, input.position)]};
            }),
        },
        events: {},
    };
}

export const plotProjectPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "project",
        location: "project",
        activationEvents: ["onStartup"],
        dependencies: [{key: canonProjectKey}, {key: storageKey}, {key: diagnosticsKey}, {key: currentProjectKey}, {key: clockKey}, {key: workspaceFilesKey, required: false}],
        remoteProvides: [plotWorldContract, plotInstructionsContract, plotChecksContract, plotAuthorContract, plotBeatsContract, plotChapterDraftContract, plotRecordContract, plotSplitWorkContract],
        contributions: [{capability: SEARCH_PROVIDERS_POINT, id: BEATS_SEARCH_PROVIDER_ID, declaration: PLOT_SEARCH_DECLARATION}],
        activate: async (context) => {
            const canon = context.services.require(canonProjectKey);
            const diagnostics = context.services.require(diagnosticsKey);
            const currentProject = context.services.require(currentProjectKey);
            const warn = (event: string, detail: string) => void diagnostics.record({level: "warn", event, message: detail, source: {plugin: descriptor.id}});
            // 落盘的表（这个项目实例的所有调用方与诊断计算共用，放在闭包里，不放模块级：同一进程里可以有几个项目）。读完才登记：读完之前
            // 剧情的诊断是“不完整”，不是“查过，没有发现”。读不出来时依赖这几张表的诊断不登记，一直标“不完整”。
            const storage = context.services.require(storageKey);
            const store = new PlotStore(storage, warn);
            const placementStore = new PlacementStore(storage, warn);
            const files = await context.services.resolve(workspaceFilesKey);
            const workspaceFiles = files.status === "resolved" ? files.instance : null;
            const binderManager = new BinderManager(currentProject.root, canon, warn, workspaceFiles === null ? undefined : async (from, to) => {
                const renamed = await workspaceFiles.rename(`project://${BINDER_DIR}/${from}`, to.slice(to.lastIndexOf("/") + 1));
                if (!renamed.ok) warn("plot.binder.rename-refused", `${renamed.code}: ${renamed.detail}`);
                return renamed.ok;
            });
            if (workspaceFiles !== null) {
                followBinderFiles({
                    changes: context.remote.use(projectFilesContract).events.changes,
                    clock: context.services.require(clockKey),
                    manager: binderManager,
                    signal: context.signal,
                    warn,
                });
            }
            const instructions = store.table<InstructionSnapshot>({key: "plot-instruction", shape: 1, schema: InstructionSnapshotSchema});
            const selfReports = store.table<SelfReport>({key: "plot-self-report", shape: 1, schema: SelfReportSchema});
            const records = store.table<CheckRecord>({key: "plot-check", shape: 2, schema: CheckRecordSchema});
            const dependencyTable = store.table<CheckDependencies>({key: "plot-check-deps", shape: 1, schema: CheckDependenciesSchema, cache: true});
            const [failed] = await Promise.all([store.load(context.signal), placementStore.load()]);
            const usable = failed === null;
            if (!usable) warn("plot.store.unavailable", `${failed.code}: ${failed.detail}`);
            const report = () => canon.reportDataVersion(store.dataVersion);
            const source = createCheckSource({
                records,
                // 诊断读到的都是表里现在的记录，摘要已经算好在那里。
                recordDigest: (record) => records.digestOf(record.chapter) ?? "",
                dependencies: dependencyTable,
                instructions,
                selfReports,
                pluginVersion: descriptor.version,
                digest,
                writeBack: writeBackDependencies(store, records, dependencyTable, warn),
                warn,
            });
            canon.register({compute: {...knowingDiagnostics(), ...foreshadowDiagnostics(), ...goalDiagnostics(), ...decisionDiagnostics(), ...guardDiagnostics(digest), ...beatCheckDiagnostics(), ...(usable ? {...instructionDiagnostics(instructions), ...checkDiagnostics(source, digest)} : {})}, dataVersion: store.dataVersion});
            const checks = createChecks({canon, store, instructions, selfReports, checks: records, dependencies: dependencyTable, models: remoteCheckModels(context.remote.use(plotModelContract), undefined, currentProject.id), digest, pluginVersion: descriptor.version, dependenciesOf: (view, chapter, followUps, concerned) => source.dependencies(view, chapter, followUps, concerned) ?? "", changed: report, stop: context.signal, warn});
            context.scope.register({kind: "plot-checks", label: `${descriptor.id} checks`, value: checks, release: (value) => value.release()});
            // 每个调用方一份：它打开的视角记在这里，调用方实例失效时关掉对应的内核视图。
            const owned = new WeakMap<object, Viewpoints>();
            const remote = provideRemote(plotWorldContract, () => {
                const viewpoints: Viewpoints = new Map();
                const implementation = remotePlot(canon, viewpoints, usable ? instructions : null);
                owned.set(implementation, viewpoints);
                return implementation;
            }, {
                release: async (implementation) => {
                    const viewpoints = owned.get(implementation);
                    if (viewpoints === undefined) return;
                    for (const {token} of viewpoints.values()) await canon.closeView(token);
                    viewpoints.clear();
                },
            });
            /** 写存储的失败码原样放进详情（`too-large` 等）；读不出来时写不进去。 */
            const instructionsRemote = provideRemote(plotInstructionsContract, () => ({
                methods: {
                    put: async (input) => {
                        if (!usable) return fail("storage-unavailable");
                        // 单条消息的上限：整份快照一次装不下就拒（按章推，不要整书推）。
                        if (encodedBytes(input) > CANON_BUDGET_BYTES) return fail("too-large");
                        // 快照自带的章要与推送的章一致（否则表里的键与内容对不上）。
                        if (input.snapshot !== null && input.snapshot.chapter !== input.chapter) return fail("chapter-mismatch");
                        return store.queued(async () => {
                            if (input.base !== undefined && input.base !== instructions.version) return fail("instructions-conflict");
                            const before = store.dataVersion;
                            const written = await store.write(instructions, input.chapter, input.snapshot);
                            if (!written.ok) return fail(written.code);
                            if (store.dataVersion !== before) report();
                            return {ok: true as const, value: {dataVersion: instructions.version}};
                        });
                    },
                    // 读不出来时不能回“没写过”：接着写回去就把原有的几项丢了。
                    get: ({chapter}) => (usable ? {ok: true as const, value: {snapshot: instructions.get(chapter) ?? null, dataVersion: instructions.version}} : fail("storage-unavailable")),
                    current: () => ({ok: true as const, value: {dataVersion: instructions.version}}),
                },
                events: {},
            }));
            const checksRemote = provideRemote(plotChecksContract, () => ({
                methods: {
                    putSelfReport: async (input) => {
                        if (!usable) return fail("storage-unavailable");
                        if (input.value !== null && input.value.chapter !== input.chapter) return fail("chapter-mismatch");
                        return store.queued(async () => {
                            const before = store.dataVersion;
                            const written = await store.write(selfReports, input.chapter, input.value);
                            if (!written.ok) return fail(written.code);
                            if (store.dataVersion !== before) report();
                            return {ok: true as const, value: {dataVersion: store.dataVersion}};
                        });
                    },
                    run: async (input) => {
                        if (!usable) return fail("storage-unavailable");
                        const result = await checks.run(input.chapter, input.followUps);
                        if (!result.ok) return {ok: false as const, code: "plot" as const, detail: {code: result.code, usage: result.usage, ...(result.kind === undefined ? {} : {kind: result.kind}), ...(result.status === undefined ? {} : {status: result.status}), ...(result.resolution === undefined ? {} : {resolution: result.resolution})}};
                        const {record} = result;
                        return {ok: true as const, value: {chapter: record.chapter, calls: record.calls.length, unasked: record.unasked.length, incomplete: record.incomplete.length, usage: record.usage}};
                    },
                    cancel: (input) => {
                        checks.cancel(input.chapter);
                        return {ok: true as const, value: null};
                    },
                    status: (input) => ({ok: true as const, value: checks.status(input.chapter)}),
                    record: async (input) => {
                        // 读不出来时不能回“没跑过”：不知道有没有。
                        if (!usable) return fail("storage-unavailable");
                        const record = records.get(input.chapter);
                        if (record === undefined) return {ok: true as const, value: {status: "none" as const, record: null, findings: []}};
                        const snapshot = await canon.snapshot();
                        if ("code" in snapshot) return fail(snapshot.code);
                        if (!source.valid(snapshot.view, record)) return fitted({status: "stale" as const, record, findings: []});
                        return fitted({status: "valid" as const, record, findings: recordFindings(snapshot.view, record, digest)});
                    },
                    secretLedger: async (input) => {
                        const snapshot = await canon.snapshot();
                        if ("code" in snapshot) return fail(snapshot.code);
                        const position = (input.position ?? latest(snapshot.view)) as ReadPosition;
                        const mode = input.mode ?? "actual";
                        const view = lineViewOf(snapshot.view, position, mode);
                        if ("ok" in view) return view;
                        const pk = view.positionKey(position);
                        if (isPositionFailure(pk)) return fail(pk);
                        return pagedList(view, secretLedger(view, position, mode), input, {method: "secretLedger", position, mode});
                    },
                    readerKnown: async (input) => {
                        const snapshot = await canon.snapshot();
                        if ("code" in snapshot) return fail(snapshot.code);
                        return pagedList(snapshot.view, readerKnown(snapshot.view), input, {method: "readerKnown"});
                    },
                    revealDependencies: async (input) => {
                        const snapshot = await canon.snapshot();
                        if ("code" in snapshot) return fail(snapshot.code);
                        return fitted({version: snapshot.view.version, inputDigest: snapshot.view.stamp.inputDigest, ...revealDependencies(snapshot.view, input.point, usable ? instructions.all() : [])});
                    },
                },
                events: {},
            }));
            const authorRemote = provideRemote(plotAuthorContract, () => remoteAuthor(canon, (chapter) => (usable ? instructions.get(chapter) : undefined)));
            const draftRemote = provideRemote(plotChapterDraftContract, () => remoteChapterDraft(storage));
            const recordRemote = provideRemote(plotRecordContract, () => remoteRecord(canon));
            const splitRemote = provideRemote(plotSplitWorkContract, () => remoteSplitWork(canon));
            const beatsRemote = provideRemote(plotBeatsContract, () => remoteBeatsPlacement(placementStore, binderManager));
            return {
                remote: [remote, instructionsRemote, checksRemote, authorRemote, beatsRemote, draftRemote, recordRemote, splitRemote],
                contributions: {[SEARCH_PROVIDERS_POINT]: {[BEATS_SEARCH_PROVIDER_ID]: createPlotBeatsSearchProvider(canon)}},
            };
        },
    })],
};
