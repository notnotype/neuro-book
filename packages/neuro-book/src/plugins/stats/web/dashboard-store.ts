/**
 * 统计视图的读数（docs/specs/stats/local.md 输出 13、16）：经 `nbook.stats/read` 的 `range` 读日记录，交给页面去算。这里不翻译、不算，
 * 失败交回码，由页面写“读不到”（视图不显示错误码）。
 *
 * 不按指标过滤：读的是全部指标。按字数与模型用量的指标过滤时，声明它们的插件停用了，服务端就报 `metric_unknown`，整个视图读不到；
 * 记下的数照样在，只是没有声明者（Task 计划第 13 节）。
 *
 * 两份读数：`year` 是今天往前 371 天（热力图、汇总、近 30 天与近一年），每次重读都读；`all` 是从 1970-01-01 到今天，第一次切到“全部”
 * 时才读，之后随 `year` 一起重读。重读时旧的读数留在页面上，新结果回来再换，不闪“正在读取”；读失败之后的重读（“重试”）先回到读取中。
 *
 * 先后：每份读数带一个序号，旧的回来晚了不覆盖新的（窗口连着拿到几次焦点）；作废时序号也加一，作废之前发出的读回来不算。“今天”在每次读的时候取，结果带着它，页面按读数自己的
 * 今天算，跨过午夜也一致。
 */

import {shallowRef} from "vue";
import type {Ref} from "vue";

import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {LocalDay, StatsDay, statsReadContract} from "../shared/contracts";
import {ALL_FROM, yearReadFrom} from "./dashboard";

export type StatsReadRemote = RemoteClient<typeof statsReadContract>;

export type DashboardRead =
    | {readonly status: "loading"}
    | {readonly status: "ready"; readonly today: LocalDay; readonly days: ReadonlyArray<StatsDay>}
    /** `code` 是远程调用或只读接口的失败码（`stats_unavailable`、`unavailable` 等）。 */
    | {readonly status: "failed"; readonly code: string};

/** 设置里“统计”页的清除结果（`nbook.stats/admin` 的 `clear`）；失败码是远程调用或清除接口的码。 */
export type StatsClearResult = {readonly ok: true} | {readonly ok: false; readonly code: string};

export interface DashboardStore {
    readonly year: Readonly<Ref<DashboardRead>>;
    /** “全部”的读数；还没切到过“全部”时为 null。 */
    readonly all: Readonly<Ref<DashboardRead | null>>;
    /** 重读：`year` 总读，`all` 读过才读。失败的那一份先回到读取中。 */
    reload(): Promise<void>;
    /** 切到“全部”：还没读过时读一次；读过的由 `reload` 管。 */
    includeAll(): Promise<void>;
    /**
     * 作废：两份读数回到读取中（“全部”没读过的仍为 null），不发读。清除成功而没有开着的统计页时用：下次挂上先写读取中，
     * 不先画清除之前的数。
     */
    invalidate(): void;
    dispose(): void;
}

export function createDashboardStore(remote: StatsReadRemote, today: () => LocalDay): DashboardStore {
    const year = shallowRef<DashboardRead>({status: "loading"});
    const all = shallowRef<DashboardRead | null>(null);
    const sequence = {year: 0, all: 0};
    let disposed = false;

    const targets = {
        year: {get: (): DashboardRead | null => year.value, set: (value: DashboardRead) => (year.value = value)},
        all: {get: (): DashboardRead | null => all.value, set: (value: DashboardRead) => (all.value = value)},
    };

    const read = async (which: "year" | "all"): Promise<void> => {
        const target = targets[which];
        const token = (sequence[which] += 1);
        const current = target.get();
        if (current === null || current.status === "failed") target.set({status: "loading"});
        const day = today();
        const result = await remote.range({from: which === "year" ? yearReadFrom(day) : ALL_FROM, to: day});
        if (disposed || token !== sequence[which]) return;
        const previous = target.get();
        // 窗口每拿到一次焦点就重读：数没变时留着旧对象，页面不重算、图不重画（重画会重放动画）。
        if (result.ok && previous?.status === "ready" && previous.today === day && JSON.stringify(previous.days) === JSON.stringify(result.value)) return;
        target.set(result.ok ? {status: "ready", today: day, days: result.value} : {status: "failed", code: result.code});
    };

    return {
        year,
        all,
        reload: async () => {
            await Promise.all([read("year"), ...(all.value === null ? [] : [read("all")])]);
        },
        includeAll: async () => {
            if (all.value === null) await read("all");
        },
        invalidate: () => {
            sequence.year += 1;
            year.value = {status: "loading"};
            if (all.value === null) return;
            sequence.all += 1;
            all.value = {status: "loading"};
        },
        dispose: () => {
            disposed = true;
        },
    };
}
