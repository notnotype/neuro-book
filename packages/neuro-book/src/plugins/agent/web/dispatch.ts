/**
 * 派出去的活（docs/specs/agent/conversation.md 输出 83）：把一场主对话的子代理树（`tree`）换成“活”。主对话直接派出的、不是 fork 的子会话
 * 各是一件；更深的后代算在派出它们的那件里，状态按整枝定。名单第二行（docs/specs/bots/view.md 输出 2）也从这里算。
 *
 * 树的订阅按根计数借用（`createDispatchTrees`）：消息视图的聊天、“会话”视图的各组、名单上有动静的联系人各借一份，同一个根只订一次；
 * 最后一个借用者还回之后留 30 秒再退订，来回切视图不重读。
 */

import {shallowRef} from "vue";
import type {ShallowRef} from "vue";

import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {agentSessionsContract} from "../shared/remote";
import type {TreeItem, TreePending} from "../shared/subagents";

/** 活的状态：等你、在做、没成、停掉、做完；清单与“会话”视图按这个次序排。 */
export type WorkState = "wait" | "run" | "fail" | "stop" | "done";

export const WORK_ORDER: readonly WorkState[] = ["wait", "run", "fail", "stop", "done"];

/** 第二行写什么（文字由画的一方按目录写）。 */
export type WorkDetail =
    | {readonly kind: "pending"; readonly pending: TreePending}
    | {readonly kind: "waiting"}
    | {readonly kind: "step"; readonly step: {readonly tool: string; readonly target?: string} | null}
    | {readonly kind: "question"}
    | {readonly kind: "done"; readonly line: string | null}
    | {readonly kind: "error"; readonly runId: string}
    | {readonly kind: "interrupted"}
    | {readonly kind: "aborted"}
    | {readonly kind: "unknown"};

export interface Work {
    /** 子会话 id。 */
    readonly id: string;
    readonly title: string | null;
    readonly profile: string | null;
    readonly state: WorkState;
    readonly detail: WorkDetail;
    /** 在做是这一轮开始的时刻（右边写用时），其余是最近活动。 */
    readonly at: number;
    /** 整枝此刻在跑的运行（停掉时各停一次）。 */
    readonly running: readonly {readonly sessionId: string; readonly runId: string}[];
    /** 整枝等你的事项，按树的次序。 */
    readonly pending: readonly TreePending[];
    /** 同一批事项，各带它所在的会话（委托单的确认卡答它们、写是谁在问）。 */
    readonly asks: readonly {readonly from: TreeItem; readonly item: TreePending}[];
}

const DONE_REASONS = new Set(["completed", "finished"]);

/** 一枝：这件活与它的全部后代（含 fork 出来的）。 */
function branchOf(head: TreeItem, children: ReadonlyMap<string, readonly TreeItem[]>): TreeItem[] {
    const out: TreeItem[] = [];
    const stack = [head];
    while (stack.length > 0) {
        const item = stack.pop()!;
        out.push(item);
        stack.push(...(children.get(item.id) ?? []));
    }
    return out;
}

function workOf(head: TreeItem, branch: readonly TreeItem[]): Work {
    const asks = branch.flatMap((from) => (from.pending ?? []).map((item) => ({from, item})));
    const pending = asks.map((ask) => ask.item);
    const running = branch.flatMap((item) => (item.state !== "idle" && item.runId !== undefined ? [{sessionId: item.id, runId: item.runId}] : []));
    const last = head.runs.at(-1);
    const latest = Math.max(0, ...branch.map((item) => Math.max(item.startedAt ?? 0, item.runs.at(-1)?.endedAt ?? 0)));
    const base = {id: head.id, title: head.name, profile: head.profile, pending, asks, running};
    if (pending.length > 0) return {...base, state: "wait", detail: {kind: "pending", pending: pending[0]!}, at: latest};
    if (branch.some((item) => item.state === "waiting")) return {...base, state: "wait", detail: {kind: "waiting"}, at: latest};
    if (branch.some((item) => item.state === "running" || item.state === "question")) {
        // 当前一步取最深那个在跑的：子代理又派了活时，写正在干活的那一个。
        const busy = [...branch].reverse().find((item) => item.state === "running" && item.step !== undefined);
        const detail: WorkDetail = head.state === "question" ? {kind: "question"} : {kind: "step", step: busy?.step ?? null};
        return {...base, state: "run", detail, at: head.startedAt ?? latest};
    }
    if (last === undefined) return {...base, state: "stop", detail: {kind: "unknown"}, at: latest};
    if (DONE_REASONS.has(last.reason)) return {...base, state: "done", detail: {kind: "done", line: last.line ?? null}, at: latest};
    if (last.reason === "error") return {...base, state: "fail", detail: {kind: "error", runId: last.runId}, at: latest};
    if (last.reason === "interrupted") return {...base, state: "fail", detail: {kind: "interrupted"}, at: latest};
    return {...base, state: "stop", detail: {kind: "aborted"}, at: latest};
}

/** 一场对话（`root`）派出去的活，按状态、再按最近活动排。 */
export function worksOf(root: string, tree: readonly TreeItem[]): Work[] {
    const children = new Map<string, TreeItem[]>();
    for (const item of tree) {
        const list = children.get(item.parent);
        if (list === undefined) children.set(item.parent, [item]);
        else list.push(item);
    }
    const heads = (children.get(root) ?? []).filter((item) => !item.forked);
    return heads
        .map((head) => workOf(head, branchOf(head, children)))
        .sort((a, b) => WORK_ORDER.indexOf(a.state) - WORK_ORDER.indexOf(b.state) || b.at - a.at);
}

export interface WorkCounts {
    readonly wait: number;
    readonly run: number;
    readonly fail: number;
    readonly stop: number;
    readonly done: number;
}

export function countWorks(works: readonly Work[]): WorkCounts {
    const counts = {wait: 0, run: 0, fail: 0, stop: 0, done: 0};
    for (const work of works) counts[work.state] += 1;
    return counts;
}

/**
 * 汇总的指纹：活的集合与各自的状态。“收走”记下它，到下一次有新的活或哪件的状态变了之前汇总不出现（输出 83）。
 */
export function worksFingerprint(works: readonly Work[]): string {
    return works.map((work) => `${work.id}:${work.state}`).sort().join(",");
}

/** 名单第二行（bots/view.md 输出 2）：等你点头、在做；都没有时为 null（写最近一句）。 */
export type ContactStatus =
    | {readonly kind: "waiting"; readonly title: string | null; readonly count: number}
    | {readonly kind: "running"; readonly step: Work["detail"] | null; readonly count: number};

/**
 * 按主对话自己的状态（`self`：`activity` 里根那一项）与它派出去的活算。活还没读到（`works` 为 null）时只按 `activity` 写：
 * 有等你的写“等你点头”，有在跑的写“正在回复…”。
 */
export function contactStatusOf(self: "idle" | "running" | "waiting", works: readonly Work[] | null, branchBusy: "idle" | "running" | "waiting"): ContactStatus | null {
    const waiting = works?.filter((work) => work.state === "wait") ?? [];
    if (waiting.length === 1) return {kind: "waiting", title: waiting[0]!.title, count: 1};
    if (waiting.length > 1) return {kind: "waiting", title: null, count: waiting.length};
    if (self === "waiting" || (works === null && branchBusy === "waiting")) return {kind: "waiting", title: null, count: 0};
    const running = works?.filter((work) => work.state === "run") ?? [];
    if (running.length === 1) return {kind: "running", step: running[0]!.detail, count: 1};
    if (running.length > 1) return {kind: "running", step: null, count: running.length};
    if (self === "running" || (works === null && branchBusy === "running")) return {kind: "running", step: null, count: 0};
    return null;
}

// ─── 订阅 ─────────────────────────────────────────────────────────────────

/** 一个根的树：`null` 是还没读到；读失败时 `failed` 为真、`items` 留着上一次的。 */
export interface RootTree {
    readonly items: readonly TreeItem[] | null;
    readonly failed: boolean;
}

export interface DispatchTrees {
    /** 此刻各根的树（响应式）；没借过或已退订的根不在里面。 */
    readonly trees: ShallowRef<ReadonlyMap<string, RootTree>>;
    /** 借一份根的树，交回还回的函数（还两次只算一次）。 */
    borrow(root: string): () => void;
    /** 读失败的那一组的“重试”。 */
    reload(root: string): void;
    dispose(): void;
}

/** 最后一个借用者还回之后留多久再退订。 */
export const RELEASE_AFTER_MS = 30_000;

export interface DispatchTreesOptions {
    readonly remote: Pick<RemoteClient<typeof agentSessionsContract>, "tree" | "events">;
    readonly report: (code: string, message: string) => void;
    /** 定时器；缺省 `setTimeout`。 */
    readonly later?: (milliseconds: number, run: () => void) => () => void;
}

export function createDispatchTrees(options: DispatchTreesOptions): DispatchTrees {
    const later = options.later ?? ((milliseconds, run) => {
        const timer = setTimeout(run, milliseconds);
        return () => clearTimeout(timer);
    });
    const trees = shallowRef<ReadonlyMap<string, RootTree>>(new Map());
    interface Entry {
        borrowers: number;
        stop: (() => void) | null;
        cancelRelease: (() => void) | null;
        /** 每次重读加一：慢的旧读不盖新的。 */
        reads: number;
        disposed: boolean;
    }
    const entries = new Map<string, Entry>();

    const write = (root: string, next: RootTree | null): void => {
        const map = new Map(trees.value);
        if (next === null) map.delete(root);
        else map.set(root, next);
        trees.value = map;
    };

    const read = async (root: string, entry: Entry): Promise<void> => {
        const seq = ++entry.reads;
        const result = await options.remote.tree({sessionId: root}).catch((error: unknown) => ({ok: false as const, code: String(error)}));
        if (entry.disposed || seq !== entry.reads) return;
        if (result.ok) {
            write(root, {items: result.value, failed: false});
        } else {
            options.report("dispatch-tree-failed", `reading tree of ${root}: ${result.code}`);
            write(root, {items: trees.value.get(root)?.items ?? null, failed: true});
        }
    };

    const start = (root: string, entry: Entry): void => {
        write(root, {items: null, failed: false});
        void options.remote.events.treeChanged.subscribe({sessionId: root}, (items) => {
            if (entry.disposed) return;
            entry.reads += 1;
            write(root, {items, failed: false});
        }, {onResync: () => void read(root, entry)}).then((subscription) => {
            if (!subscription.ok) {
                options.report("dispatch-tree-failed", `subscribing to tree of ${root}: ${subscription.code}`);
                return;
            }
            if (entry.disposed) subscription.value.release();
            else entry.stop = () => subscription.value.release();
        });
        void read(root, entry);
    };

    const drop = (root: string, entry: Entry): void => {
        entry.disposed = true;
        entry.stop?.();
        entries.delete(root);
        write(root, null);
    };

    return {
        trees,
        borrow: (root) => {
            let entry = entries.get(root);
            if (entry === undefined) {
                entry = {borrowers: 0, stop: null, cancelRelease: null, reads: 0, disposed: false};
                entries.set(root, entry);
                start(root, entry);
            }
            const held = entry;
            held.borrowers += 1;
            held.cancelRelease?.();
            held.cancelRelease = null;
            let returned = false;
            return () => {
                if (returned) return;
                returned = true;
                held.borrowers -= 1;
                if (held.borrowers > 0 || held.disposed) return;
                held.cancelRelease = later(RELEASE_AFTER_MS, () => drop(root, held));
            };
        },
        reload: (root) => {
            const entry = entries.get(root);
            if (entry !== undefined) void read(root, entry);
        },
        dispose: () => {
            for (const [root, entry] of [...entries]) {
                entry.cancelRelease?.();
                drop(root, entry);
            }
        },
    };
}
