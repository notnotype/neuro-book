/**
 * 拆粗纲在浏览器测试里的工作流替身：`bun:sqlite` 在这里跑不了，所以运行放在内存里，只给窗口看得到的那一面——清单、边写边来的文字、
 * 停下、结果与收掉。它的行为照 `backend/split.test.ts` 在真实宿主上核对过的写：停下以后没有结果，收掉以后结果为 null，同章再开始交回同一次。
 */

import {shallowRef} from "vue";

import type {FlowRunState, FlowRunSummary, WorkflowLiveText, WorkflowRunHandle, WorkflowRunsUi} from "nbook/plugins/workflow/shared/contracts";

import {SPLIT_ASK, SPLIT_FLOW, splitKey} from "../../shared/split";
import type {SplitBeat, SplitCallInput, SplitResult} from "../../shared/split";
import type {PlotAuthorClient} from "../author";

export interface SplitStandIn {
    readonly flows: Pick<WorkflowRunsUi, "runs" | "track">;
    readonly split: NonNullable<PlotAuthorClient["split"]>;
    /** 开始过几次：一次就是问一遍模型。 */
    readonly started: SplitCallInput<"start">[];
    /** 收掉了几次运行。 */
    readonly finished: string[];
    /** 没有可用的模型。 */
    unconfigured: boolean;
    /** 取结果时连不上。 */
    offline: boolean;
    /** 扣住下一次 `stop` 回执直到放行，模拟高负载下停下还在途。 */
    holdStop(): {readonly arrived: Promise<void>; release(): void};
    /** 扣住下一次 `start` 回执直到放行，模拟高负载下开始还没拿到运行号。 */
    holdStart(): {readonly arrived: Promise<void>; release(): void};
    writes(text: string): void;
    ready(beats: readonly SplitBeat[], extra?: Partial<Pick<SplitResult, "half" | "passed" | "seen" | "rows">>): void;
    fails(code: string): void;
    /** 在任务清单里停下。 */
    pauses(): void;
    /** 在运行页上接着做。 */
    resumes(): void;
    state(run?: string): FlowRunState | null;
}

export const beat = (quote: string, text: string, extra: Partial<SplitBeat> = {}): SplitBeat => ({quote, text, cast: [], place: null, causes: [], patches: [], seeds: [], same: null, ...extra});

export function splitStandIn(): SplitStandIn {
    const runs = shallowRef<readonly FlowRunSummary[]>([]);
    const lives = new Map<string, ReturnType<typeof shallowRef<ReadonlyMap<string, WorkflowLiveText>>>>();
    const results = new Map<string, SplitResult>();
    const inputs = new Map<string, SplitCallInput<"start">>();
    let sequence = 0;
    let stopGate: {arrive: () => void; release: Promise<void>} | null = null;
    let startGate: {arrive: () => void; release: Promise<void>} | null = null;
    const makeGate = () => {
        let arrive!: () => void;
        let release!: () => void;
        const arrived = new Promise<void>((resolve) => (arrive = resolve));
        const done = new Promise<void>((resolve) => (release = resolve));
        return {gate: {arrive, release: done}, handle: {arrived, release}};
    };
    const put = (run: string, patch: Partial<FlowRunSummary>): void => void (runs.value = runs.value.map((item) => (item.run === run ? {...item, ...patch, revision: item.revision + 1} : item)));
    const last = (): string => runs.value[0]!.run;
    const liveOf = (run: string) => {
        if (!lives.has(run)) lives.set(run, shallowRef<ReadonlyMap<string, WorkflowLiveText>>(new Map()));
        return lives.get(run)!;
    };
    const stand: SplitStandIn = {
        started: [],
        finished: [],
        unconfigured: false,
        offline: false,
        flows: {
            runs,
            track: (run) => ({project: "P", run, live: liveOf(run), release: () => undefined}) as unknown as WorkflowRunHandle,
        },
        split: (async (method: string, input: never) => {
            await Promise.resolve();
            if (method === "start") {
                if (startGate !== null) {
                    const gate = startGate;
                    startGate = null;
                    gate.arrive();
                    await gate.release;
                }
                const given = input as SplitCallInput<"start">;
                if (stand.unconfigured) return {ok: false, failure: {code: "unconfigured"}};
                const busy = runs.value.find((item) => item.concurrencyKey === splitKey(given.chapter) && (item.state === "running" || item.state === "waiting"));
                if (busy !== undefined) return {ok: true, value: {run: busy.run}};
                stand.started.push(given);
                const run = `run-${String(++sequence)}`;
                inputs.set(run, given);
                runs.value = [{run, flow: SPLIT_FLOW, title: null, version: 1, project: "P", concurrencyKey: splitKey(given.chapter), durability: "durable", revision: 1, origin: given.window, state: "running", ask: null, phase: "split", error: null, spend: {calls: 1, input: 0, cached: 0, output: 0, cost: 0, incomplete: false}, limits: {calls: 3, cost: null}, snapshots: [], selectedSnapshotId: null, earlyStopped: false, unsettledWrite: false, createdAt: sequence, updatedAt: sequence, endedAt: null}, ...runs.value.map((item) => (item.concurrencyKey === splitKey(given.chapter) ? {...item, state: "abandoned" as const, endedAt: 1} : item))];
                return {ok: true, value: {run}};
            }
            const {run} = input as SplitCallInput<"stop">;
            const now = runs.value.find((item) => item.run === run);
            if (method === "result") {
                if (stand.offline) return {ok: false, failure: {code: "unavailable"}};
                return {ok: true, value: now?.state === "waiting" ? structuredClone(results.get(run)!) : null};
            }
            if (method === "finish") {
                if (now?.state === "waiting") {
                    stand.finished.push(run);
                    put(run, {state: "completed", ask: null, endedAt: 1});
                }
            } else {
                if (stopGate !== null) {
                    const gate = stopGate;
                    stopGate = null;
                    gate.arrive();
                    await gate.release;
                }
                const latest = runs.value.find((item) => item.run === run);
                if (latest !== undefined && latest.endedAt === null) put(run, {state: "abandoned", ask: null, endedAt: 1});
            }
            return {ok: true, value: null};
        }) as unknown as SplitStandIn["split"],
        holdStop: () => {
            const {gate, handle} = makeGate();
            stopGate = gate;
            return handle;
        },
        holdStart: () => {
            const {gate, handle} = makeGate();
            startGate = gate;
            return handle;
        },
        writes: (text) => void (liveOf(last()).value = new Map([["split", {text, headless: false}]])),
        ready: (beats, extra = {}) => {
            const {chapter, line, again} = inputs.get(last())!;
            results.set(last(), {chapter, line, again, beats: [...beats], half: false, passed: [], seen: [], rows: [], ...extra});
            put(last(), {state: "waiting", ask: {id: "a", name: SPLIT_ASK}});
        },
        pauses: () => put(last(), {state: "paused"}),
        resumes: () => put(last(), {state: "running", error: null}),
        fails: (code) => put(last(), {state: "failed", error: code}),
        state: (run) => runs.value.find((item) => item.run === (run ?? runs.value[0]?.run))?.state ?? null,
    };
    return stand;
}
