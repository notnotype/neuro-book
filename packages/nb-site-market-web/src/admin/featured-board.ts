import {MARKET_LIMITS, type FeaturedAdminItem} from "@notnotype/nb-site-market-contract/constants";
import {ref, shallowRef} from "vue";

import {useAppContext} from "../app-context";
import {useWrite} from "../console/use-write";

/** 编辑语按码位计（`Array.from` 按码位拆，不按 UTF-16 单元）。 */
export function noteLength(note: string): number {
    return Array.from(note).length;
}

/**
 * 精选板的状态与操作（`site.market-web` 输出 17）：每次操作（添加、移出、换序、改编辑语）都即时提交一次整表 `PUT`。
 *
 * 时序：操作排成一条队，同时只有一个 `PUT` 在途；每个操作在轮到它时才读当前的表和修订号来算新表，所以前一个成功后
 * 后一个用的是它返回的修订号。`review_stale`（别人先改了）时重读，丢弃队列里还没执行的操作，并置 `stale` 提示一次。
 * 别的失败（网络、服务端错误）同样丢弃排队中的后续操作并重读：它们是照“前一步成功了”的表点出来的，在失败后的表上执行会作用在
 * 用户看不到的状态上；失败说明留在 `write.failure`，重读之后不清，直到用户做下一个操作。
 * 页面离开时 `dispose` 让队列里没执行的操作作废。
 */
export function useFeaturedBoard() {
    const ctx = useAppContext();
    const write = useWrite();
    const items = shallowRef<readonly FeaturedAdminItem[]>([]);
    const revision = ref(0);
    const loaded = ref(false);
    const loadFailed = ref(false);
    /** 排队中或在途的操作数：页面据此显示“正在保存”。 */
    const queued = ref(0);
    const stale = ref(false);
    let generation = 0;
    let chain: Promise<unknown> = Promise.resolve();

    async function load(): Promise<void> {
        const result = await ctx.api.adminFeatured();
        if (!result.ok) {
            loadFailed.value = true;
            return;
        }
        loadFailed.value = false;
        items.value = result.value.items;
        revision.value = result.value.revision;
        loaded.value = true;
    }

    /** 排一个操作：`next` 从当前的表算出新表（顺序与编辑语），返回的 Promise 在这个操作 `PUT` 完成后 resolve：成功为真，失败、被丢弃为假。 */
    function enqueue(next: (current: readonly FeaturedAdminItem[]) => Array<{pluginId: string; note: string | null}>): Promise<boolean> {
        const mine = generation;
        queued.value += 1;
        const task = chain.then(async () => {
            try {
                if (mine !== generation) return false;
                const body = {revision: revision.value, items: next(items.value).map((entry) => (entry.note === null || entry.note === "" ? {pluginId: entry.pluginId} : {pluginId: entry.pluginId, note: entry.note}))};
                const result = await write.run(() => ctx.api.adminReplaceFeatured(body));
                if (result.ok) {
                    items.value = result.value.items;
                    revision.value = result.value.revision;
                    return true;
                }
                if (result.failure.kind === "aborted") return false;
                generation += 1;
                if (result.failure.kind === "code" && result.failure.code === "review_stale") stale.value = true;
                await load();
                return false;
            } finally {
                queued.value -= 1;
            }
        });
        chain = task.catch(() => undefined);
        return task;
    }

    const asDraft = (entry: FeaturedAdminItem): {pluginId: string; note: string | null} => ({pluginId: entry.pluginId, note: entry.note});

    return {
        items,
        revision,
        loaded,
        loadFailed,
        queued,
        stale,
        write,
        full: () => items.value.length >= MARKET_LIMITS.featuredMax,
        load,
        add: (pluginId: string) => enqueue((current) => (current.some((entry) => entry.pluginId === pluginId) || current.length >= MARKET_LIMITS.featuredMax ? current.map(asDraft) : [...current.map(asDraft), {pluginId, note: null}])),
        remove: (pluginId: string) => enqueue((current) => current.filter((entry) => entry.pluginId !== pluginId).map(asDraft)),
        move: (pluginId: string, toIndex: number) =>
            enqueue((current) => {
                const list = current.map(asDraft);
                const from = list.findIndex((entry) => entry.pluginId === pluginId);
                if (from < 0) return list;
                const [moved] = list.splice(from, 1);
                list.splice(Math.max(0, Math.min(list.length, toIndex)), 0, moved!);
                return list;
            }),
        /** 成功为真：编辑语的草稿只在成功之后才放掉，失败时输入框里的字还在。 */
        /** 上移（-1）与下移（1）：位置轮到这个操作时才算，前面排着的操作改了顺序也不会错位。 */
        shift: (pluginId: string, delta: -1 | 1) =>
            enqueue((current) => {
                const list = current.map(asDraft);
                const from = list.findIndex((entry) => entry.pluginId === pluginId);
                const to = from + delta;
                if (from < 0 || to < 0 || to >= list.length) return list;
                const [moved] = list.splice(from, 1);
                list.splice(to, 0, moved!);
                return list;
            }),
        setNote: (pluginId: string, note: string) => enqueue((current) => current.map((entry) => (entry.pluginId === pluginId ? {pluginId, note: note.trim()} : asDraft(entry)))),
        dismissStale: () => {
            stale.value = false;
        },
        dispose: () => {
            generation += 1;
        },
    };
}

export type FeaturedBoard = ReturnType<typeof useFeaturedBoard>;
