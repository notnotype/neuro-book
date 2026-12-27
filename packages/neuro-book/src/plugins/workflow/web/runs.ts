/**
 * 一个窗口里的工作流运行（docs/specs/workflow/host.md 的“窗口里的运行视图”）：作品的运行清单，加上每次被跟踪的运行的图与正在写的文字。
 *
 * - 清单只有一条 `changed` 订阅，入口启动就挂上；推送是整份清单，直接换掉。
 * - 被跟踪的运行各一条 `stream` 订阅，几处同时跟踪同一次运行时共用，最后一处放开才退订。先订阅再读图；流里的图与读到的图按 `updatedAt`
 *   取新的，读得慢也不会把画面退回去。
 * - 运行停下、图也到了最后一张，就放开它的 `stream`：长对话里每张卡片都跟踪一次运行，不放会一直攒着。清单说它又在走了再接上；
 *   停着时采用、放弃也会改图，清单里的修订号一变就补读一次图。
 * - 断线重连后（`onResync`）整份重读：中间漏掉的增量补不回来，正在写的文字清掉，从下一截起算作缺头。
 */

import {shallowRef} from "@vue/reactivity";
import type {ShallowRef} from "@vue/reactivity";

import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import type {WorkflowStreamDelta} from "@notnotype/nb-workflow/protocol";

import type {
    FlowRunSummary,
    JsonValue,
    StreamEnvelope,
    WorkflowGraphSnapshot,
    WorkflowLiveText,
    WorkflowRead,
    WorkflowRunHandle,
    workflowRunsContract,
} from "../shared/contracts";
import {isLive} from "./run-state";

/** 正在写的文字最多留这么多字；整章放得下，再长只留末尾。 */
export const LIVE_TEXT_MAX = 60_000;

interface LiveStream extends WorkflowLiveText {
    readonly streamId: string;
    /** 下一截应当从这个字节开始。 */
    readonly nextOffset: number;
}

const bytes = new TextEncoder();

/** 接上一截。对不上（换了一次请求、漏了一截）时从这一截重新开始，并记下开头缺了。 */
export function appendDelta(before: LiveStream | undefined, delta: WorkflowStreamDelta): LiveStream {
    const nextOffset = delta.offsetBytes + bytes.encode(delta.text).length;
    const joined = before !== undefined && before.streamId === delta.streamId && before.nextOffset === delta.offsetBytes;
    const text = joined ? before.text + delta.text : delta.text;
    return {
        streamId: delta.streamId,
        nextOffset,
        text: text.length > LIVE_TEXT_MAX ? text.slice(-LIVE_TEXT_MAX) : text,
        headless: (joined ? before.headless : delta.offsetBytes > 0) || text.length > LIVE_TEXT_MAX,
    };
}

export interface RunsStore {
    readonly runs: ShallowRef<readonly FlowRunSummary[]>;
    /** 清单读到过一次；之前的空不能当“没有运行”。 */
    readonly loaded: ShallowRef<boolean>;
    track(run: string): WorkflowRunHandle;
}

export interface RunsStoreOptions {
    readonly remote: RemoteClient<typeof workflowRunsContract>;
    /** 窗口绑定的作品 id；没有绑定作品的窗口为 null。 */
    readonly project: string | null;
    readonly signal: AbortSignal;
    readonly commandId: () => string;
    /** 用户点的动作没成：告诉用户。 */
    readonly refused: (action: "stop" | "resume", summary: FlowRunSummary | null) => void;
    readonly report: (message: string) => void;
}

interface Tracker {
    readonly handle: Omit<WorkflowRunHandle, "release">;
    holders: number;
    takeSummary(summary: FlowRunSummary): void;
    close(): void;
}

const detailOf = (detail: unknown): string => {
    if (typeof detail === "string") return detail;
    const inner = typeof detail === "object" && detail !== null && "detail" in detail ? detail.detail : null;
    return typeof inner === "string" ? inner : "";
};

const readOf = <T>(result: {readonly ok: true; readonly value: T} | {readonly ok: false; readonly code: string; readonly detail?: unknown}): WorkflowRead<T> =>
    (result.ok ? {ok: true, value: result.value} : {ok: false, code: result.code, detail: detailOf(result.detail)});

const newestFirst = (runs: readonly FlowRunSummary[]): readonly FlowRunSummary[] => [...runs].sort((a, b) => b.createdAt - a.createdAt || (a.run < b.run ? 1 : -1));

export function createRunsStore(options: RunsStoreOptions): RunsStore {
    const {remote, project, signal, report} = options;
    const runs = shallowRef<readonly FlowRunSummary[]>([]);
    const loaded = shallowRef(false);
    const trackers = new Map<string, Tracker>();

    const take = (next: readonly FlowRunSummary[]): void => {
        if (signal.aborted) return;
        runs.value = newestFirst(next);
        loaded.value = true;
        for (const [run, tracker] of trackers) {
            const summary = next.find((item) => item.run === run);
            if (summary !== undefined) tracker.takeSummary(summary);
        }
    };

    if (project !== null) {
        const read = async (): Promise<void> => {
            const listed = await remote.list({project});
            if (listed.ok) take(listed.value);
            else report(`workflow: list failed: ${listed.code}`);
        };
        void (async () => {
            const subscription = await remote.events.changed.subscribe({project}, take, {
                onResync: () => void read(),
                onEnd: (reason) => {
                    if (!signal.aborted) report(`workflow: runs subscription ended: ${reason}`);
                },
            });
            if (!subscription.ok) {
                report(`workflow: runs subscribe failed: ${subscription.code}`);
                return;
            }
            if (signal.aborted) subscription.value.release();
            else signal.addEventListener("abort", () => subscription.value.release(), {once: true});
        })();
    }

    function createTracker(run: string): Tracker {
        const state = shallowRef<"loading" | "ready" | "missing" | "failed">(project === null ? "missing" : "loading");
        const summary = shallowRef<FlowRunSummary | null>(runs.value.find((item) => item.run === run) ?? null);
        const graph = shallowRef<WorkflowGraphSnapshot | null>(null);
        const live = shallowRef<ReadonlyMap<string, LiveStream>>(new Map());
        const stopping = shallowRef(false);
        const at = {project: project ?? "", run};
        let closed = false;
        let generation = 0;
        let unsubscribe: (() => void) | null = null;
        /** 运行已经停下，`stream` 放开了。 */
        let resting = false;

        /** 停下了、图也写着停下了才放：清单可能比最后一张图先到。 */
        const rest = (): void => {
            if (unsubscribe === null || state.value !== "ready" || summary.value === null || isLive(summary.value)) return;
            if (graph.value === null || graph.value.status === "running" || graph.value.status === "waiting") return;
            generation += 1;
            unsubscribe();
            unsubscribe = null;
            resting = true;
        };
        const takeGraph = (next: WorkflowGraphSnapshot): void => {
            if (graph.value === null || next.updatedAt >= graph.value.updatedAt) graph.value = next;
            rest();
        };
        let redraws = 0;
        /** `stream` 放开以后图变了：补读一次。连着变几次只认最后一次读到的，期间重新接上了就交给新的订阅。 */
        const redraw = async (): Promise<void> => {
            const mine = ++redraws;
            const since = generation;
            const drawn = await remote.graph(at);
            if (closed || mine !== redraws || since !== generation) return;
            if (drawn.ok) takeGraph(drawn.value);
            else report(`workflow: rereading graph of ${run} failed: ${drawn.code}`);
        };
        const takeSummary = (next: FlowRunSummary): void => {
            const before = summary.value;
            summary.value = next;
            if (!resting || closed) rest();
            else if (isLive(next)) connect();
            else if (before?.revision !== next.revision || before.selectedSnapshotId !== next.selectedSnapshotId) void redraw();
        };
        const onFrame = ({frame}: StreamEnvelope): void => {
            if (frame.kind === "graph") takeGraph(frame.graph);
            else if (frame.kind === "delta") live.value = new Map(live.value).set(frame.delta.stepKey, appendDelta(live.value.get(frame.delta.stepKey), frame.delta));
            else if (frame.kind === "reset") live.value = frame.reason === "ring_overflow" ? new Map() : new Map([...live.value].filter(([, item]) => item.streamId !== frame.streamId));
        };
        const connect = (): void => {
            if (project === null) return;
            const mine = ++generation;
            resting = false;
            unsubscribe?.();
            unsubscribe = null;
            const current = (): boolean => !closed && mine === generation;
            const read = async (): Promise<void> => {
                const [found, drawn] = await Promise.all([remote.get(at), remote.graph(at)]);
                if (!current()) return;
                if (found.ok) takeSummary(found.value.summary);
                if (drawn.ok) takeGraph(drawn.value);
                if (found.ok && drawn.ok) {
                    state.value = "ready";
                    rest();
                    return;
                }
                const code = found.ok ? (drawn.ok ? "" : drawn.code) : found.code;
                state.value = code === "unknown-run" ? "missing" : "failed";
                if (state.value === "failed") report(`workflow: reading run ${run} failed: ${code}`);
            };
            void (async () => {
                let ended = false;
                const subscription = await remote.events.stream.subscribe({...at, afterSeq: 0}, (envelope) => {
                    if (current()) onFrame(envelope);
                }, {
                    onResync: () => {
                        if (!current()) return;
                        live.value = new Map();
                        void read();
                    },
                    onEnd: (reason) => {
                        ended = true;
                        if (!current()) return;
                        report(`workflow: stream of ${run} ended: ${reason}`);
                        unsubscribe = null;
                        state.value = "failed";
                    },
                });
                if (!subscription.ok) {
                    if (!current()) return;
                    report(`workflow: stream subscribe failed: ${subscription.code}`);
                    state.value = "failed";
                    return;
                }
                if (!current() || ended) {
                    subscription.value.release();
                    return;
                }
                unsubscribe = () => subscription.value.release();
                await read();
            })();
        };
        connect();

        return {
            holders: 0,
            takeSummary,
            close: () => {
                closed = true;
                generation += 1;
                unsubscribe?.();
                unsubscribe = null;
            },
            handle: {
                project: at.project,
                run,
                state,
                summary,
                graph,
                live,
                stopping,
                detail: async (nodeId) => readOf(await remote.nodeDetail({...at, nodeId})),
                input: async () => {
                    const found = readOf(await remote.get(at));
                    return found.ok ? {ok: true, value: found.value.input} : found;
                },
                text: async (snapshotId) => {
                    let text = "";
                    let metadata: JsonValue = null;
                    let offset: number | null = 0;
                    while (offset !== null) {
                        const page: Awaited<ReturnType<typeof remote.readSnapshot>> = await remote.readSnapshot({...at, snapshotId, offsetChars: offset});
                        if (!page.ok) return {ok: false, code: page.code, detail: detailOf(page.detail)};
                        text += page.value.slice;
                        metadata = page.value.metadata ?? metadata;
                        // 服务端不前进就是坏了：停在这里，不无限读下去。
                        if (page.value.nextOffsetChars !== null && page.value.nextOffsetChars <= offset) return {ok: false, code: "store-unavailable", detail: "snapshot paging did not advance"};
                        offset = page.value.nextOffsetChars;
                    }
                    return {ok: true, value: {text, metadata}};
                },
                select: async (snapshotId) => {
                    // 修订号取最新的：清单是攒着推的，刚跑完那一刻手里的可能旧一号。
                    const found = await remote.get(at);
                    if (!found.ok) return {ok: false, code: found.code, detail: detailOf(found.detail)};
                    const snapshot = found.value.summary.snapshots.find((item) => item.snapshotId === snapshotId);
                    if (snapshot === undefined) return {ok: false, code: "unknown-snapshot", detail: snapshotId};
                    if (found.value.selection?.snapshotId === snapshotId) return {ok: true, value: found.value.selection};
                    return readOf(await remote.select({...at, expectedRevision: found.value.summary.revision, snapshotId, contentHash: snapshot.contentHash, commandId: options.commandId()}));
                },
                stop: async () => {
                    if (stopping.value) return;
                    stopping.value = true;
                    try {
                        const result = await remote.stop(at);
                        if (result.ok) takeSummary(result.value);
                        else {
                            report(`workflow: stop ${run} failed: ${result.code}`);
                            options.refused("stop", summary.value);
                        }
                    } finally {
                        stopping.value = false;
                    }
                },
                resume: async () => {
                    const result = await remote.resume(at);
                    if (result.ok) {
                        takeSummary(result.value);
                        return;
                    }
                    report(`workflow: resume ${run} failed: ${result.code}`);
                    options.refused("resume", summary.value);
                },
                retry: () => {
                    if (closed || project === null) return;
                    state.value = "loading";
                    connect();
                },
            },
        };
    }

    signal.addEventListener("abort", () => {
        for (const tracker of trackers.values()) tracker.close();
        trackers.clear();
    }, {once: true});

    return {
        runs,
        loaded,
        track(run) {
            let tracker = trackers.get(run);
            if (tracker === undefined) {
                tracker = createTracker(run);
                trackers.set(run, tracker);
            }
            const mine = tracker;
            mine.holders += 1;
            let released = false;
            // 每个持有者各拿一份浅拷贝：里面的 ref 是同一份，只有 `release` 各管各的。
            return {
                ...mine.handle,
                release: () => {
                    if (released) return;
                    released = true;
                    mine.holders -= 1;
                    if (mine.holders > 0) return;
                    mine.close();
                    if (trackers.get(run) === mine) trackers.delete(run);
                },
            };
        },
    };
}
