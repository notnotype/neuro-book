/**
 * 内存里的反馈摘要来源：实现窗口调服务端的窄接口（`../session.ts` 的 `MessagesApi`），摘要与三种事件的订阅都是真的，只是数据放在内存。
 * Lab 场景与卡片、摘要订阅的测试共用：测试与场景改它的数据，订阅者照真实的方式收到事件；`reconnect` 模拟断线重连
 * （事件不补发，订阅者靠 `resync` 重读）。草稿的写操作（保存、确认等）不在卡片的范围里，调了就抛。
 */

import type {DraftSummary, MessageIndex, OutboxView} from "../../shared/messages";
import type {MessagesApi, MessagesListener} from "../session";

export interface MemoryMessages extends MessagesApi {
    /** 现在的数据（只读；改它走下面的方法）。 */
    readonly data: MessageIndex;
    readonly stats: {
        /** 累计订阅过几次。 */
        subscriptions: number;
        /** 现在还在订阅的个数。 */
        active: number;
        /** `index()` 被调了几次。 */
        indexCalls: number;
    };
    /** 新建或改一份草稿的摘要；`emit: false` 时不发事件（模拟断线期间发生的改动）。 */
    setDraft(summary: DraftSummary, options?: {readonly emit?: boolean}): void;
    removeDraft(id: string, options?: {readonly emit?: boolean}): void;
    setOutbox(view: OutboxView, options?: {readonly emit?: boolean}): void;
    /** 对所有订阅者发 `resync`：断线重连之后的通知。 */
    reconnect(): void;
    /** 接下来的 `index()` 和 `subscribe()` 失败；`false` 恢复。 */
    failReads(failing: boolean): void;
    failSubscribe(failing: boolean): void;
    /** 下一次 `index()` 在调用那一刻取下数据，却等到返回的 `release` 才交回：模拟读的过程中数据又变了。只卡一次。 */
    holdNextIndex(): {release(): void};
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function createMemoryMessages(initial: {readonly drafts?: readonly DraftSummary[]; readonly outbox?: OutboxView} = {}): MemoryMessages {
    const data: {drafts: DraftSummary[]; outbox: OutboxView; network: MessageIndex["network"]} = {
        drafts: [...(initial.drafts ?? [])],
        outbox: initial.outbox ?? {pending: [], sent: []},
        network: "ok",
    };
    const listeners = new Set<MessagesListener>();
    const stats = {subscriptions: 0, active: 0, indexCalls: 0};
    let failingReads = false;
    let failingSubscribe = false;
    let hold: Promise<void> | null = null;

    const unused = async (): Promise<never> => {
        throw new Error("the memory messages only serve the card lists");
    };

    return {
        data: data as MessageIndex,
        stats,
        index: async () => {
            stats.indexCalls += 1;
            if (failingReads) throw new Error("disconnected");
            const snapshot = clone({drafts: data.drafts, outbox: data.outbox, network: data.network});
            const held = hold;
            hold = null;
            if (held !== null) await held;
            return snapshot;
        },
        newDraft: unused,
        readDraft: unused,
        saveDraft: unused,
        openDraft: unused,
        deleteDraft: unused,
        confirm: unused,
        cancel: unused,
        abandon: unused,
        deleteSent: unused,
        subscribe: async (listener) => {
            if (failingSubscribe) throw new Error("disconnected");
            listeners.add(listener);
            stats.subscriptions += 1;
            stats.active += 1;
            let released = false;
            return () => {
                if (released) return;
                released = true;
                listeners.delete(listener);
                stats.active -= 1;
            };
        },
        setDraft: (summary, options) => {
            data.drafts = [...data.drafts.filter((draft) => draft.id !== summary.id), summary];
            if (options?.emit !== false) for (const listener of listeners) listener.draftChanged(summary);
        },
        removeDraft: (id, options) => {
            data.drafts = data.drafts.filter((draft) => draft.id !== id);
            if (options?.emit !== false) for (const listener of listeners) listener.draftRemoved(id);
        },
        setOutbox: (view, options) => {
            data.outbox = view;
            if (options?.emit !== false) for (const listener of listeners) listener.outboxChanged(view);
        },
        reconnect: () => {
            for (const listener of listeners) listener.resync();
        },
        failReads: (failing) => {
            failingReads = failing;
        },
        failSubscribe: (failing) => {
            failingSubscribe = failing;
        },
        holdNextIndex: () => {
            let release = (): void => undefined;
            hold = new Promise<void>((resolve) => {
                release = resolve;
            });
            return {release};
        },
    };
}

/** 一份草稿的摘要，没写的字段取缺省。 */
export function draftSummary(id: string, patch: Partial<DraftSummary> = {}): DraftSummary {
    return {
        id,
        origin: "agent",
        owner: "agent",
        sessionId: "s-1",
        category: "problem",
        title: "",
        excerpt: "",
        updatedAt: 0,
        returnedReason: null,
        edited: false,
        version: 1,
        ...patch,
    };
}
