/**
 * 因果网图在页面里怎么跑 elkjs（w00039 t54 第 24 轮）：交给一个共用的 Worker（`story-beat-elk-worker.ts`），排好的结果按
 * 样本的版本、世界线、方向、筛选缓存在页面里（同一份样本换回去不再排）。Bun 脚本不用这里，直接把 elkjs 当 `ElkRunner` 给
 * `layoutBeatGraph`。
 */
import type {ElkNode} from "elkjs/lib/elk-api";

import {readElkLayout, toElkGraph, type BeatDirection, type BeatGraphSpec, type BeatLayout} from "./story-beat-graph";
import {bt} from "./beat-text";

interface Pending {
    readonly resolve: (value: {graph: ElkNode; ms: number}) => void;
    readonly reject: (error: Error) => void;
}

let worker: Worker | null = null;
let workerUnavailable = false;
let inlineElkPromise: Promise<{layout: (graph: ElkNode) => Promise<ElkNode>}> | null = null;
let seq = 0;
const pending = new Map<number, Pending>();

async function runInline(graph: ElkNode): Promise<{graph: ElkNode; ms: number}> {
    if (!inlineElkPromise) {
        inlineElkPromise = import("elkjs/lib/elk.bundled.js").then((mod) => {
            const Ctor = (mod as unknown as {default?: new () => {layout: (g: ElkNode) => Promise<ElkNode>}}).default ?? (globalThis as unknown as {ELK: new () => {layout: (g: ElkNode) => Promise<ElkNode>}}).ELK;
            return new Ctor();
        });
    }
    const elk = await inlineElkPromise;
    const t0 = performance.now();
    const result = await elk.layout(graph);
    return {graph: result, ms: performance.now() - t0};
}

function failAll(error: Error): void {
    for (const p of pending.values()) p.reject(error);
    pending.clear();
}

function isVitestEnv(): boolean {
    return typeof (globalThis as {process?: {env?: Record<string, string | undefined>}}).process?.env?.VITEST === "string";
}

function ensureWorker(): Worker | null {
    if (workerUnavailable || typeof Worker === "undefined" || isVitestEnv()) return null;
    if (worker) return worker;
    try {
        const w = new Worker(new URL("./story-beat-elk-worker.ts", import.meta.url), {type: "module", name: "story-beat-elk"});
        w.onmessage = (event: MessageEvent<{id: number; graph?: ElkNode; ms?: number; error?: string}>) => {
            const p = pending.get(event.data.id);
            if (!p) return;
            pending.delete(event.data.id);
            if (event.data.graph) p.resolve({graph: event.data.graph, ms: event.data.ms ?? 0});
            else p.reject(new Error(event.data.error ?? bt("elkjsReturnedNoResult")));
        };
        // Worker 起不来或中途崩了：这一批都算失败，下次重建
        w.onerror = (event) => {
            event.preventDefault();
            failAll(new Error(event.message || bt("theLayoutWorkerFailed")));
            w.terminate();
            if (worker === w) worker = null;
        };
        worker = w;
        return w;
    } catch {
        workerUnavailable = true;
        return null;
    }
}

function runInWorker(graph: ElkNode): Promise<{graph: ElkNode; ms: number}> {
    const w = ensureWorker();
    if (w === null) return runInline(graph);
    const id = (seq += 1);
    return new Promise((resolve, reject) => {
        pending.set(id, {resolve, reject});
        w.postMessage({id, graph});
    });
}

export interface BeatLayoutResult {
    readonly layout: BeatLayout;
    /** elkjs 在 Worker 里花的时间；从缓存取的为 null。 */
    readonly elkMs: number | null;
    /** 主线程上读结果花的时间。 */
    readonly readMs: number;
}

/**
 * 排版缓存按大小限额（`r24-perf.txt` 第 6 节第 4 条）：一份的大小按节点、引用节点与线的个数估（霜钟录一份约 1600，星瑕 r2 约
 * 340）。份数超过 `CACHE_LIMIT` 或总大小超过 `CACHE_BUDGET` 时先扔最久没用的，刚放进来的那一份总留着。编辑时每改一处
 * `stateVersion` 加一（撤销也是新版本），旧版本的排版不会再被取到，靠“最久没用”自己被挤掉；换横纵、换线再回来几次都在里面。
 */
const CACHE_LIMIT = 8;
const CACHE_BUDGET = 8000;
const cache = new Map<string, {readonly layout: BeatLayout; readonly weight: number}>();
const weightOf = (l: BeatLayout) => l.nodes.size + l.refs.length + l.edges.length + l.longEdges.length + l.connectors.length;
let nextStoreSeq = 0;
const storeSeqs = new WeakMap<object, number>();

/** 为每个共享拍商店实例分配稳定序号，避免跨作品/跨测试实例的相同查询摘要命中上一本书的排版缓存。 */
export function layoutStoreKey(store: object): string {
    let seqId = storeSeqs.get(store);
    if (seqId === undefined) {
        seqId = (nextStoreSeq += 1);
        storeSeqs.set(store, seqId);
    }
    return `s${seqId}`;
}

export function cachedBeatLayout(key: string, spec?: BeatGraphSpec): BeatLayout | null {
    const hit = cache.get(key);
    if (!hit) return null;
    if (spec !== undefined && (hit.layout.nodes.size !== spec.nodes.length || !spec.nodes.every((node) => hit.layout.nodes.has(node.id)))) {
        return null;
    }
    cache.delete(key);
    cache.set(key, hit);
    return hit.layout;
}

/** 缓存里现在有几份、合计多大（给验证读）。 */
export function beatLayoutCacheStats(): {readonly count: number; readonly weight: number} {
    let weight = 0;
    for (const e of cache.values()) weight += e.weight;
    return {count: cache.size, weight};
}

function remember(key: string, layout: BeatLayout): void {
    cache.delete(key);
    cache.set(key, {layout, weight: weightOf(layout)});
    let total = 0;
    for (const e of cache.values()) total += e.weight;
    while (cache.size > 1 && (cache.size > CACHE_LIMIT || total > CACHE_BUDGET)) {
        const oldest = cache.keys().next().value!;
        total -= cache.get(oldest)!.weight;
        cache.delete(oldest);
    }
}

/** `key` 由调用方给，要能区分样本与它的版本、世界线、方向与筛选（`StoryBeatNet` 的 `layoutKey`）。 */
export async function computeBeatLayout(key: string, spec: BeatGraphSpec, dir: BeatDirection): Promise<BeatLayoutResult> {
    const hit = cachedBeatLayout(key);
    if (hit) return {layout: hit, elkMs: null, readMs: 0};
    const {graph, ms} = await runInWorker(toElkGraph(spec, dir));
    const t0 = performance.now();
    const layout = readElkLayout(spec, graph, dir);
    const readMs = performance.now() - t0;
    remember(key, layout);
    return {layout, elkMs: ms, readMs};
}
