/**
 * 剧情作者界面共用的写入协调、编辑意图串行队列与锚定浮层快照绑定（docs/specs/plot/author-ui.md；plan.md 3.6）。
 *
 * - 所有剧情写入统一经 `CanonReads.write`（窗口 `world.write` 协调层）发布，返回前已完成本窗口重读与 `unknown-outcome` 查结局；
 * - 连续按键写入使用基于编辑意图的串行队列：队列只存意图与字段级基线检查函数，出队时重新读取最新对象重建 `after`，
 *   绝不把旧整对象套新 `baseVersion` 覆盖并行修改；
 * - 锚定浮层打开时绑定 `{version, inputDigest, line, position, mode}`：换线、换位置、切实际/计划模式或锚点行消失时自动关闭，
 *   世界版本或输入摘要变化时标为 `stale` 提醒作者重新核对。
 */

import {computed, shallowRef, watch} from "vue";
import type {ComputedRef, ShallowRef} from "vue";

import type {ObjectRef, WriteRequest} from "@notnotype/nb-canon/schema";

import type {AuthorConfirm, CanonFailure, CanonOutputs, CanonResult} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotAuthorClient} from "./author";
import type {PlotText} from "./text";

/** 打开锚定浮层时绑定的读取快照，防止换线/换位置/重筛选后把旧行误写到新上下文。 */
export interface PopoverSnapshot {
    readonly version: number;
    readonly inputDigest: string;
    readonly line: string;
    readonly position: string;
    readonly mode: "actual" | "planned";
}

export function samePopoverContext(a: PopoverSnapshot, b: PopoverSnapshot): boolean {
    return a.line === b.line && a.position === b.position && a.mode === b.mode;
}

export function isSnapshotStale(opened: PopoverSnapshot, current: PopoverSnapshot): boolean {
    return opened.version !== current.version || opened.inputDigest !== current.inputDigest;
}

export function cloneJson<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}

export function formatCanonFailure(failure: CanonFailure): string {
    if (typeof failure.detail === "string" && failure.detail.trim() !== "") return failure.detail;
    const message = (failure as {readonly message?: unknown}).message;
    if (typeof message === "string" && message.trim() !== "") return message;
    const problems = (failure as {readonly problems?: unknown}).problems;
    if (Array.isArray(problems) && problems.length > 0) {
        const first = problems[0] as {readonly message?: unknown; readonly code?: unknown} | undefined;
        if (typeof first?.message === "string" && first.message.trim() !== "") return first.message;
        if (typeof first?.code === "string") return `${failure.code}: ${first.code}`;
    }
    return failure.code;
}

/** 写入被拒时常碰到的几种，写成作者看得懂、知道下一步做什么的一句。 */
export const FAILURE_TEXTS = {
    "version-conflict": "writeFailure.changed",
    "baseline-conflict": "writeFailure.changed",
    "value-conflict": "writeFailure.changed",
    "element-missing": "writeFailure.changed",
    "author-source-required": "writeFailure.confirmAgain",
    "not-found": "writeFailure.gone",
    "element-from-change": "writeFailure.fromChange",
    "write-failed": "writeFailure.notWritten",
    "world-locked": "writeFailure.locked",
    "world-read-only": "writeFailure.readOnly",
    busy: "writeFailure.busy",
    unavailable: "writeFailure.offline",
    disconnected: "writeFailure.offline",
    "external-failed": "writeFailure.offline",
    "unknown-outcome": "writeFailure.unknown",
    "write-unknown": "writeFailure.unknown",
} as const;

/** 写入失败给作者看的一句：不写失败码；认不出的，检查说明原样带上。 */
export function writeFailureText(failure: CanonFailure, text: PlotText): string {
    const key = (FAILURE_TEXTS as Readonly<Record<string, (typeof FAILURE_TEXTS)[keyof typeof FAILURE_TEXTS] | undefined>>)[failure.code];
    if (key !== undefined) return text(key);
    const first = Array.isArray(failure.problems) ? (failure.problems[0] as {readonly message?: unknown} | undefined) : undefined;
    return typeof first?.message === "string" && first.message.trim() !== "" ? text("writeFailure.invalid", {reason: first.message}) : text("writeFailure.other");
}

export interface BoundPopover<Target> {
    readonly open: ShallowRef<boolean>;
    readonly anchor: ShallowRef<HTMLElement | null>;
    readonly target: ShallowRef<Target | null>;
    readonly snapshot: ShallowRef<PopoverSnapshot | null>;
    readonly stale: ShallowRef<boolean>;
    readonly saving: ShallowRef<boolean>;
    show(target: Target, anchor: HTMLElement | null, snapshot: PopoverSnapshot): void;
    close(): void;
    rebind(snapshot: PopoverSnapshot, nextTarget?: Target): void;
}

/**
 * 绑定读取快照的锚定浮层状态：
 * - `line` / `position` / `mode` 变化时立即关闭；
 * - 目标行/锚点在当前列表中消失且未在保存中时立即关闭；
 * - 同一上下文下 `version` 或 `inputDigest` 变化时标 `stale = true`，不丢弃用户输入，交由界面提示重新核对。
 */
export function useBoundPopover<Target>(
    currentSnapshot: () => PopoverSnapshot | null,
    hasTarget: (target: Target) => boolean,
): BoundPopover<Target> {
    const open = shallowRef(false);
    const anchor = shallowRef<HTMLElement | null>(null);
    const target = shallowRef<Target | null>(null);
    const snapshot = shallowRef<PopoverSnapshot | null>(null);
    const stale = shallowRef(false);
    const saving = shallowRef(false);

    const close = (): void => {
        open.value = false;
        anchor.value = null;
        target.value = null;
        snapshot.value = null;
        stale.value = false;
    };

    const show = (nextTarget: Target, nextAnchor: HTMLElement | null, nextSnapshot: PopoverSnapshot): void => {
        target.value = nextTarget;
        anchor.value = nextAnchor;
        snapshot.value = nextSnapshot;
        stale.value = false;
        open.value = true;
    };

    const rebind = (nextSnapshot: PopoverSnapshot, nextTarget?: Target): void => {
        snapshot.value = nextSnapshot;
        if (nextTarget !== undefined) target.value = nextTarget;
        stale.value = false;
    };

    watch(
        () => {
            const current = currentSnapshot();
            const currentTarget = target.value;
            return {
                isOpen: open.value,
                current,
                present: currentTarget !== null && hasTarget(currentTarget),
            };
        },
        ({isOpen, current, present}) => {
            if (!isOpen || snapshot.value === null) return;
            if (current === null) {
                if (!saving.value) close();
                return;
            }
            if (!samePopoverContext(snapshot.value, current)) {
                close();
                return;
            }
            if (!present && !saving.value) {
                close();
                return;
            }
            if (isSnapshotStale(snapshot.value, current)) {
                stale.value = true;
            }
        },
        {flush: "sync"},
    );

    return {open, anchor, target, snapshot, stale, saving, show, close, rebind};
}

export interface RebuildObjectWrite<Obj> {
    readonly reads: CanonReads;
    readonly client: PlotAuthorClient;
    readonly ref: ObjectRef;
    readonly title: string;
    readonly what?: WriteRequest["what"];
    readonly requestId?: string;
    readonly authorConfirm?: AuthorConfirm;
    /** 基于最新已读对象做字段级基线核对；返回 false 时拒绝写入并返回 `baseline-conflict`。 */
    readonly checkBaseline?: (latest: Obj) => boolean;
    /** 在最新已读对象的深拷贝上应用编辑意图，返回完整 `after`（或额外 `puts`）。 */
    readonly apply: (latest: Obj) => {readonly after: unknown; readonly extraPuts?: WriteRequest["puts"]};
}

/**
 * 出队/提交时重新读取最新对象并重建 `after`，经窗口 `world.write("publish", ...)` 原子发布。
 * 若提供了 `authorConfirm`，仍使用调用方显式确认过的 `previewVersion` 作为 `baseVersion` 与 `authorConfirm.previewVersion`。
 */
export async function rebuildAndPublish<Obj>(options: RebuildObjectWrite<Obj>): Promise<CanonResult<CanonOutputs["publish"]>> {
    const read = await options.client.canonRead("object", {ref: options.ref});
    if (!read.ok) return read;
    const raw = read.value.object;
    if (raw === null || raw === undefined) return {ok: false, failure: {code: "not-found"}};
    const latest = cloneJson(raw as Obj);
    if (options.checkBaseline !== undefined && !options.checkBaseline(latest)) {
        return {ok: false, failure: {code: "baseline-conflict"}};
    }
    const baseVersion = options.authorConfirm?.previewVersion ?? read.value.version ?? options.reads.version.value;
    if (baseVersion === null || baseVersion === undefined) return {ok: false, failure: {code: "no-project"}};
    const built = options.apply(cloneJson(latest));
    const puts: WriteRequest["puts"] = [
        ...(built.extraPuts ?? []),
        {ref: options.ref, after: built.after},
    ];
    return options.reads.write("publish", {
        request: {
            requestId: options.requestId ?? `plot-pub-${crypto.randomUUID()}`,
            by: {kind: "author"},
            what: options.what ?? "edit",
            baseVersion,
            title: options.title,
            puts,
        },
        ...(options.authorConfirm === undefined ? {} : {authorConfirm: options.authorConfirm}),
    });
}

export interface IntentQueue {
    readonly pending: Readonly<ShallowRef<number>>;
    readonly busy: ComputedRef<boolean>;
    readonly lastError: Readonly<ShallowRef<CanonFailure | null>>;
    enqueue<T>(run: () => Promise<CanonResult<T>>): Promise<CanonResult<T>>;
    clearError(): void;
}

/**
 * 基于编辑意图的 FIFO 串行写入队列：保证同一页面的连续快捷操作按序出队、前一次写入完成（含本窗口重读）后再读最新状态重建下一次 `after`。
 */
export function createIntentQueue(): IntentQueue {
    const pending = shallowRef(0);
    const lastError = shallowRef<CanonFailure | null>(null);
    let tail: Promise<unknown> = Promise.resolve();

    const enqueue = <T>(run: () => Promise<CanonResult<T>>): Promise<CanonResult<T>> => {
        pending.value += 1;
        const job = tail.then(async (): Promise<CanonResult<T>> => {
            try {
                const res = await run();
                if (!res.ok) lastError.value = res.failure;
                return res;
            } catch (error) {
                const failure: CanonFailure = {code: "write-failed", detail: error instanceof Error ? error.message : String(error)};
                lastError.value = failure;
                return {ok: false, failure};
            } finally {
                pending.value = Math.max(0, pending.value - 1);
            }
        });
        tail = job.then(() => undefined, () => undefined);
        return job;
    };

    return {
        pending,
        busy: computed(() => pending.value > 0),
        lastError,
        enqueue,
        clearError: () => {
            lastError.value = null;
        },
    };
}
