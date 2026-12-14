/**
 * 会话视图列哪些会话（docs/specs/workbench/files-explorer.md 的“会话视图”）。数据来自 `explorer.conversation-source`；这里只管取数的
 * 时序，行怎么画在 `../tree/rows.ts` 的 `projectSessionRows` 与组件里。
 *
 * - “开着的”：来源给的清单，按它的先后；标题与时间按 id 另取，取到之前（或取不到）行照样在。
 * - “全部”：分批。同一时刻至多一个在途请求；换了搜索词、范围或来源时代次加一，旧请求与重试计时器作废。
 * - 失败先自动重试两次（间隔变长），仍失败停下，等手动重试，或离底一段之后再滚到底。
 * - 内容变了（来源通知）或视图重新看得见时，按已加载的条数从头重取、整份换掉；展开与滚动按行 id 保留。看不见时不取、不计时。
 */

import {computed, shallowRef, watch} from "@vue/reactivity";
import type {ComputedRef, ShallowRef} from "@vue/reactivity";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {ConversationSummary, ExplorerConversationSource} from "../../shared/contracts";

export type SessionScope = "open" | "all";

/** 一批几个、搜索词停多久才发、两次自动重试各等多久。 */
export const SESSION_BATCH = 20;
export const SEARCH_DEBOUNCE_MS = 250;
export const RETRY_DELAYS_MS: readonly number[] = [600, 1200];
/** 离底这么近就取下一批；失败之后要先离开 `REARM_DISTANCE` 再回到这么近才算又试一次。 */
export const END_DISTANCE = 48;
export const REARM_DISTANCE = 72;
/** 一次请求至多要几条（服务端的上限）。 */
const PAGE_MAX = 50;

/** `loading` 含等着自动重试的那段；`failed` 是两次都没成。 */
export type SessionListStatus = "ready" | "loading" | "failed";

export interface SessionItem {
    readonly id: string;
    readonly title: string | null;
    /** 还没取到摘要时为 null。 */
    readonly updatedAt: number | null;
    readonly hasTemps: boolean;
    readonly open: boolean;
    readonly current: boolean;
}

export interface SessionList {
    /** 有没有来源：没有时视图只有空态、没有“新对话”。 */
    readonly available: ComputedRef<boolean>;
    readonly items: ComputedRef<readonly SessionItem[]>;
    /** 这个会话来源说它归属还没判出来、先不列（`ExplorerConversationSource.open` 的 `pending`）：行还没有，但之后可能出现。响应式。 */
    pending(sessionId: string): boolean;
    /** 以下几项只对“全部”有意义。 */
    readonly status: Readonly<ShallowRef<SessionListStatus>>;
    /** 在取或没取成的是哪一段：还没有任何结果时是首批或搜索，否则是下一批。 */
    readonly context: ComputedRef<"initial" | "search" | "more">;
    readonly total: Readonly<ShallowRef<number>>;
    readonly hasMore: ComputedRef<boolean>;
    /** 拿到过至少一次结果（区分“还没有”与“还没取到”）。 */
    readonly settled: ComputedRef<boolean>;
    readonly query: Readonly<ShallowRef<string>>;
    /** 行尾相对时间按它算：看得见时每分钟走一次。 */
    readonly now: Readonly<ShallowRef<number>>;
    setQuery(query: string): void;
    /** 临时列出一个不在列表里的会话（揭示到它的文件时）；换范围时撤掉。 */
    reveal(sessionId: string): void;
    /** 树离底的像素；内容不够一屏时是 0。 */
    reachEnd(distance: number): void;
    retry(): void;
    dispose(): void;
}

export interface SessionListOptions {
    readonly source: () => ExplorerConversationSource | null;
    readonly scope: () => SessionScope;
    /** 会话视图此刻看得见。 */
    readonly visible: () => boolean;
    readonly clock: RuntimeClock;
}

export function createSessionList(options: SessionListOptions): SessionList {
    const {clock} = options;
    const source = computed(options.source);
    /** 取到过的摘要，两种范围共用。 */
    const known = shallowRef<ReadonlyMap<string, ConversationSummary>>(new Map());
    const remember = (items: readonly ConversationSummary[]): void => {
        if (items.length === 0) return;
        const next = new Map(known.value);
        for (const item of items) next.set(item.id, item);
        known.value = next;
    };

    // ---- 全部 ----

    const loaded = shallowRef<readonly string[]>([]);
    /** 下一批的游标：`undefined` 是还没取过首批，null 是到底了。 */
    const cursor = shallowRef<string | null | undefined>(undefined);
    const status = shallowRef<SessionListStatus>("ready");
    const total = shallowRef(0);
    const query = shallowRef("");
    /** 已经发给来源的搜索词（防抖之后）。 */
    const applied = shallowRef("");
    let generation = 0;
    let inflight = false;
    let failures = 0;
    let retryTimer: (() => void) | null = null;
    let searchTimer: (() => void) | null = null;
    /** 取的途中、或等着自动重试时又要刷新：取成之后再刷（打断重试的话，刷新失败后没人再重试）。 */
    let stale = false;
    /** 树最后一次说的“离底多近”：刷新可能让下一批重新出现而行数不变，树不会再说一次。 */
    let atEnd = false;
    /** 失败后离开过底部。 */
    let rearmed = false;
    let disposed = false;

    const watching = (): boolean => !disposed && options.visible() && options.scope() === "all" && source.value !== null;
    const stopRetry = (): void => {
        retryTimer?.();
        retryTimer = null;
    };
    const input = (after: string | null | undefined, limit: number) => ({
        ...(applied.value === "" ? {} : {query: applied.value}),
        ...(typeof after === "string" ? {cursor: after} : {}),
        limit,
    });

    const reset = (): void => {
        generation += 1;
        inflight = false;
        failures = 0;
        stale = false;
        stopRetry();
        atEnd = false;
        loaded.value = [];
        cursor.value = undefined;
        total.value = 0;
        status.value = "ready";
        if (watching()) void next();
    };

    const failed = (): void => {
        const delay = RETRY_DELAYS_MS[failures];
        failures += 1;
        if (delay === undefined) {
            status.value = "failed";
            rearmed = false;
            return;
        }
        retryTimer = clock.schedule(() => {
            retryTimer = null;
            void next();
        }, delay);
    };

    const next = async (): Promise<void> => {
        const from = source.value;
        if (from === null || inflight || cursor.value === null || !watching()) return;
        stopRetry();
        const mine = generation;
        inflight = true;
        status.value = "loading";
        const result = await from.page(input(cursor.value, SESSION_BATCH));
        if (mine !== generation) return;
        inflight = false;
        if (!result.ok) {
            failed();
            return;
        }
        failures = 0;
        remember(result.items);
        const have = new Set(loaded.value);
        const added = result.items.map((item) => item.id).filter((id) => !have.has(id));
        loaded.value = [...loaded.value, ...added];
        cursor.value = result.nextCursor;
        total.value = result.total;
        status.value = "ready";
        if (stale) void refresh();
        // 这一批全是已经有的：行数不变，树不会再说离底多近。
        else if (added.length === 0) void next();
    };

    /** 从头重取已加载的那么多条，整份换掉。失败时留着现有的。 */
    const refresh = async (): Promise<void> => {
        const from = source.value;
        if (from === null || !watching()) return;
        if (inflight || retryTimer !== null) {
            stale = true;
            return;
        }
        if (cursor.value === undefined) {
            if (status.value !== "failed") void next();
            return;
        }
        stale = false;
        const mine = generation;
        inflight = true;
        const wanted = Math.max(loaded.value.length, SESSION_BATCH);
        const ids: string[] = [];
        const items: ConversationSummary[] = [];
        let after: string | null | undefined = undefined;
        let count = 0;
        while (ids.length < wanted && after !== null) {
            const result: Awaited<ReturnType<ExplorerConversationSource["page"]>> = await from.page(input(after, Math.min(PAGE_MAX, wanted - ids.length)));
            if (mine !== generation) return;
            if (!result.ok) {
                inflight = false;
                return;
            }
            items.push(...result.items);
            for (const item of result.items) if (!ids.includes(item.id)) ids.push(item.id);
            after = result.nextCursor;
            count = result.total;
        }
        inflight = false;
        remember(items);
        loaded.value = ids;
        cursor.value = after ?? null;
        total.value = count;
        failures = 0;
        stopRetry();
        status.value = "ready";
        if (stale) void refresh();
        else if (atEnd) void next();
    };

    // ---- 开着的 ----

    const openEntries = computed(() => source.value?.open() ?? []);
    const opened = computed(() => openEntries.value.filter((entry) => entry.pending !== true));
    const openKey = computed(() => opened.value.map((item) => item.sessionId).join("\n"));
    let openSeq = 0;
    const refreshOpen = async (): Promise<void> => {
        const from = source.value;
        const ids = opened.value.map((item) => item.sessionId);
        if (from === null || disposed || !options.visible() || ids.length === 0) return;
        const mine = ++openSeq;
        const result = await from.page({ids});
        if (mine === openSeq && result.ok) remember(result.items);
    };

    const now = shallowRef(clock.now());
    let minute: (() => void) | null = null;
    const stopMinute = (): void => {
        minute?.();
        minute = null;
    };
    const everyMinute = (): void => {
        now.value = clock.now();
        minute = clock.schedule(everyMinute, 60_000);
    };

    // ---- 何时取 ----

    let unsubscribe: (() => void) | null = null;
    const changed = (): void => {
        void refreshOpen();
        if (options.scope() === "all") void refresh();
    };
    const stops = [
        // 看得见时订阅来源的变化；重新看得见时补取一次（看不见期间的变化没收到）。
        watch([source, () => options.visible()], ([from, visible]) => {
            unsubscribe?.();
            unsubscribe = null;
            stopMinute();
            if (visible) everyMinute();
            if (from === null || !visible) {
                stopRetry();
                return;
            }
            unsubscribe = from.changed(changed);
            void refreshOpen();
            if (options.scope() !== "all") return;
            // 失败停着的照旧停着，等用户重试。
            if (status.value === "loading" && !inflight) void next();
            else void refresh();
        }, {immediate: true}),
        watch(source, () => {
            known.value = new Map();
            reset();
        }),
        watch(openKey, () => void refreshOpen()),
        watch(() => options.scope(), (scope) => {
            if (scope !== "all") {
                stopRetry();
                return;
            }
            if (status.value === "loading" && !inflight) void next();
            else void refresh();
        }),
    ];

    /** 因揭示临时列出的会话。 */
    const revealed = shallowRef<string | null>(null);
    stops.push(watch(() => options.scope(), () => {
        revealed.value = null;
    }));

    const item = (id: string, open: boolean, current: boolean): SessionItem => {
        const summary = known.value.get(id);
        return {id, title: summary?.title ?? null, updatedAt: summary?.updatedAt ?? null, hasTemps: summary?.hasTemps ?? false, open, current};
    };

    return {
        available: computed(() => source.value !== null),
        items: computed(() => {
            const open = new Map(opened.value.map((entry) => [entry.sessionId, entry.current]));
            const ids = options.scope() === "open" ? opened.value.map((entry) => entry.sessionId) : loaded.value;
            const extra = revealed.value;
            // “开着的”里排在后面（当前对话仍在最前），“全部”里排在前面（不用先滚到底）。
            const listed = extra === null || ids.includes(extra) ? ids : options.scope() === "open" ? [...ids, extra] : [extra, ...ids];
            return listed.map((id) => item(id, open.has(id), open.get(id) === true));
        }),
        pending: (sessionId) => openEntries.value.some((entry) => entry.sessionId === sessionId && entry.pending === true),
        status,
        context: computed(() => (loaded.value.length > 0 ? "more" : applied.value === "" ? "initial" : "search")),
        total,
        hasMore: computed(() => cursor.value !== null),
        settled: computed(() => cursor.value !== undefined),
        query,
        now,
        setQuery: (text) => {
            query.value = text;
            searchTimer?.();
            const send = (): void => {
                searchTimer = null;
                const trimmed = text.trim();
                if (trimmed === applied.value) return;
                applied.value = trimmed;
                reset();
            };
            // 清掉搜索立刻回到全部，打字时等停下。
            if (text.trim() === "") send();
            else searchTimer = clock.schedule(send, SEARCH_DEBOUNCE_MS);
        },
        reveal: (sessionId) => {
            revealed.value = sessionId;
            const from = source.value;
            if (from === null || known.value.has(sessionId)) return;
            void from.page({ids: [sessionId]}).then((result) => {
                if (!disposed && result.ok) remember(result.items);
            });
        },
        reachEnd: (distance) => {
            atEnd = distance <= END_DISTANCE;
            if (status.value === "failed") {
                if (distance > REARM_DISTANCE) rearmed = true;
                else if (rearmed && distance <= END_DISTANCE) {
                    rearmed = false;
                    failures = 0;
                    void next();
                }
                return;
            }
            if (status.value === "ready" && cursor.value !== undefined && distance <= END_DISTANCE) void next();
        },
        retry: () => {
            if (status.value !== "failed") return;
            failures = 0;
            void next();
        },
        dispose: () => {
            disposed = true;
            generation += 1;
            stopRetry();
            stopMinute();
            searchTimer?.();
            searchTimer = null;
            unsubscribe?.();
            unsubscribe = null;
            for (const stop of stops) stop();
        },
    };
}
