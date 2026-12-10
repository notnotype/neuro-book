/**
 * 对话里的 `feedback_draft` 卡片查草稿用的共享摘要订阅（docs/specs/feedback/messages.md 输出 7、23）：一页上可能有很多张卡，
 * 窗口没打开时也要显示它们现在是草稿、正在发送、已发送还是已经不在，所以摘要在这里读一份放内存，卡片按编号查，不各调一次远程。
 *
 * 最难懂的是它的寿命：模块级单例，按使用者个数计数。第一个使用者出现时才订阅并读第一份摘要，最后一个使用者走后退订并清空内存，
 * 没有卡片的对话不占一条订阅。远程接口由浏览器入口（`tool-cards.ts`）在激活时交进来（`provideDraftIndexApi`），所以卡片先于它挂载
 * 时只是等着，接口交来之后才开始。
 *
 * 事件与第一次读的先后同 `session.ts`：先订阅再读。订阅期间到达的事件直接并进内存，读的过程中到达的事件让这次读之后再读一遍
 * （`dirty`），免得旧的读结果盖掉较新的事件。断线重连之后事件不补发，`onResync` 重读（nb-runtime 的约定）。
 *
 * 这个文件在后端的类型检查范围里（入口导入它），不碰 DOM。
 */

import {getCurrentScope, onScopeDispose, shallowRef} from "vue";

import type {DraftSummary, MessageIndex, OutboxView} from "../shared/messages";
import type {MessagesApi} from "./session";

/**
 * 一份草稿此刻在本机的样子。`loading` 是第一份摘要还没读到（或读不到）：卡片这时不知道草稿在哪，画成没有动作的样子，
 * 不能写成“草稿已不在”。
 */
export type DraftCardState =
    | {readonly kind: "loading"}
    | {readonly kind: "draft"; readonly title: string; readonly excerpt: string; readonly owner: DraftSummary["owner"]}
    | {readonly kind: "pending"; readonly title: string; readonly excerpt: string}
    | {readonly kind: "sent"; readonly title: string; readonly excerpt: string}
    | {readonly kind: "missing"};

export interface DraftIndex {
    /** 按草稿编号查（响应式：摘要变了，读它的计算属性与渲染跟着重算）。 */
    stateOf(draftId: string): DraftCardState;
    /** 不再使用。在组件的 setup 里调 `useDraftIndex` 时随作用域自动调，不用再调；调多次无妨。 */
    release(): void;
}

type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

interface Run {
    cancelled: boolean;
    unsubscribe: (() => void) | null;
    reading: boolean;
    dirty: boolean;
}

const drafts = shallowRef<readonly DraftSummary[]>([]);
const outbox = shallowRef<OutboxView>({pending: [], sent: []});
/** 第一份摘要读到了。 */
const loaded = shallowRef(false);
/**
 * 见过的草稿正文摘要，按编号。待发的摘要（`PendingSummary`）没有正文，而草稿一旦确认就离开草稿列表：卡片在“正在发送”时靠它仍能
 * 显示正文。非响应式：每次改它之后紧接着改 `drafts`，读它的计算属性随 `drafts` 重算。
 */
const excerpts = new Map<string, string>();

let api: MessagesApi | null = null;
let warn: Warn | null = null;
let users = 0;
let run: Run | null = null;

function applyIndex(index: MessageIndex): void {
    for (const draft of index.drafts) excerpts.set(draft.id, draft.excerpt);
    drafts.value = index.drafts;
    outbox.value = index.outbox;
    loaded.value = true;
}

/** 读一份摘要；读的过程中又来了事件或重连通知时读到不再有新通知为止。读不到时留着原样：没有第一份摘要的卡片继续等。 */
async function read(mine: Run, source: MessagesApi): Promise<void> {
    if (mine.reading) {
        mine.dirty = true;
        return;
    }
    mine.reading = true;
    try {
        do {
            mine.dirty = false;
            const index = await source.index();
            if (mine.cancelled) return;
            applyIndex(index);
        } while (mine.dirty);
    } catch (error) {
        warn?.("feedback.draft-index-failed", "the draft cards could not read the feedback lists", {failure: error instanceof Error ? error.message : String(error)});
    } finally {
        mine.reading = false;
    }
}

function start(): void {
    if (run !== null || api === null || users === 0) return;
    const mine: Run = {cancelled: false, unsubscribe: null, reading: false, dirty: false};
    const source = api;
    run = mine;
    void (async () => {
        try {
            const unsubscribe = await source.subscribe({
                draftChanged: (summary) => {
                    if (mine.cancelled) return;
                    if (mine.reading) mine.dirty = true;
                    excerpts.set(summary.id, summary.excerpt);
                    drafts.value = [...drafts.value.filter((draft) => draft.id !== summary.id), summary];
                },
                draftRemoved: (id) => {
                    if (mine.cancelled) return;
                    if (mine.reading) mine.dirty = true;
                    drafts.value = drafts.value.filter((draft) => draft.id !== id);
                },
                outboxChanged: (view) => {
                    if (mine.cancelled) return;
                    if (mine.reading) mine.dirty = true;
                    outbox.value = view;
                },
                resync: () => {
                    if (!mine.cancelled) void read(mine, source);
                },
            });
            // 等订阅的过程中最后一个使用者走了：订阅已经没有人要。
            if (mine.cancelled) unsubscribe();
            else mine.unsubscribe = unsubscribe;
        } catch (error) {
            // 订阅不上时仍读一次：卡片有第一份摘要，只是之后不会实时更新。
            warn?.("feedback.draft-index-unsubscribed", "the draft cards could not subscribe to draft changes", {failure: error instanceof Error ? error.message : String(error)});
        }
        if (!mine.cancelled) await read(mine, source);
    })();
}

function stop(): void {
    const mine = run;
    if (mine === null) return;
    run = null;
    mine.cancelled = true;
    mine.unsubscribe?.();
    mine.unsubscribe = null;
    drafts.value = [];
    outbox.value = {pending: [], sent: []};
    loaded.value = false;
    excerpts.clear();
}

/**
 * 交进远程接口（浏览器入口激活时）；交回收回它的函数（入口停止时）。已经有使用者在等的话立刻开始订阅；收回时在用的订阅退掉，
 * 使用者回到“还没读到”。
 */
export function provideDraftIndexApi(next: MessagesApi, onWarn?: Warn): () => void {
    stop();
    api = next;
    warn = onWarn ?? null;
    start();
    return () => {
        if (api !== next) return;
        stop();
        api = null;
        warn = null;
    };
}

function stateOf(draftId: string): DraftCardState {
    if (!loaded.value) return {kind: "loading"};
    // 先看待发：草稿与待发的搬动分两次写（`shared/messages.ts` 文件头），两边同时有的那一刻按“正在发送”显示，不回头显示成草稿。
    const pending = outbox.value.pending.find((entry) => entry.draftId === draftId);
    if (pending !== undefined) return {kind: "pending", title: pending.title, excerpt: excerpts.get(draftId) ?? ""};
    const draft = drafts.value.find((entry) => entry.id === draftId);
    if (draft !== undefined) return {kind: "draft", title: draft.title, excerpt: draft.excerpt, owner: draft.owner};
    const sent = outbox.value.sent.find((entry) => entry.draftId === draftId);
    if (sent !== undefined) return {kind: "sent", title: sent.title, excerpt: sent.excerpt};
    return {kind: "missing"};
}

/**
 * 在组件的 setup 里调：登记成一个使用者，作用域结束时自动退出。第一个使用者带起订阅，最后一个走后退订。
 * 在作用域之外调（测试）要自己调返回值的 `release`。
 */
export function useDraftIndex(): DraftIndex {
    users += 1;
    start();
    let released = false;
    const release = (): void => {
        if (released) return;
        released = true;
        users -= 1;
        if (users === 0) stop();
    };
    if (getCurrentScope() !== undefined) onScopeDispose(release);
    return {stateOf, release};
}
