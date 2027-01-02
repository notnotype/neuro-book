/**
 * “剧情”分节里五行核查的数（docs/specs/plot/author-ui.md 输出 1）：
 * - 待定与约束一直读（IDE 模式里）：分节标题与活动栏“故事”入口的计数要它，视图收着、没加载时也要；
 * - 另外四张表要翻完整张表才数得出，只在分节看得见时读，按“世界版本、线、位置”记住读过的那一份，写正文期间收着就不读。
 *   哪一张没读出来，那一行退回说明句，别的照常；下次变成看得见时再读一次。
 */

import {computed, effectScope, shallowRef, watch} from "vue";
import type {ComputedRef} from "vue";

import type {ReadPosition} from "@notnotype/nb-canon/schema";

import {MAIN_LINE} from "nbook/plugins/canon/shared/contracts";
import type {CanonResult} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorOutputs, PlotAuthorClient} from "./author";
import type {AuditStats} from "./nav-items";
import {fetchTimeline, placedBound} from "./timeline/read";

type LazyStats = Omit<AuditStats, "decisions">;

const NOTHING: LazyStats = {timeline: null, ledger: null, secrets: null, goals: null};
/** 一页至多 200 条（`shared/author.ts`）。 */
const PAGE = 200;

/** 出错一律抛：由 `Promise.allSettled` 收成“这一张没读出来”。 */
async function timelineStats(client: PlotAuthorClient, line: string): Promise<AuditStats["timeline"]> {
    const read = await fetchTimeline(client, {lines: [line], who: []});
    if (!read.ok) throw new Error(read.failure.code);
    const times = read.value.lines[line];
    if (times === undefined) return null;
    return {
        // 与时间轴页同一个判断：落得了格的才算节点，没有日期的是“待落格”。
        nodes: times.rows.filter((row) => placedBound(row.start) !== null).length,
        beats: times.rows.length,
        conflicts: times.problems.items.length,
    };
}

async function ledgerStats(client: PlotAuthorClient, position: ReadPosition): Promise<AuditStats["ledger"]> {
    const read = await client.call("ledger", {position, segment: "unpaid", limit: 1});
    if (!read.ok) throw new Error(read.failure.code);
    return {unpaid: read.value.counts.unpaid, silent: read.value.counts.silent, all: read.value.counts.all};
}

/** 翻完一张表的各页；`read` 读一页。 */
async function allPages<Page extends {readonly cursor?: string}>(read: (at: {readonly cursor?: string}) => Promise<CanonResult<Page>>): Promise<readonly Page[]> {
    const pages: Page[] = [];
    let cursor: string | undefined;
    do {
        const page = await read(cursor === undefined ? {} : {cursor});
        if (!page.ok) throw new Error(page.failure.code);
        pages.push(page.value);
        cursor = page.value.cursor;
    } while (cursor !== undefined);
    return pages;
}

async function secretsStats(client: PlotAuthorClient, position: ReadPosition): Promise<AuditStats["secrets"]> {
    const pages = await allPages<AuthorOutputs["secrets"]>((at) => client.call("secrets", {position, segment: "all", limit: PAGE, ...at}));
    const wrong = (person: {readonly degree: string}): boolean => person.degree === "misbelieves";
    const rows = pages.flatMap((page) => page.items);
    return {
        all: pages[0]?.counts.all ?? 0,
        misbelieves: rows.reduce((sum, row) => sum + Object.values(row.people).filter(wrong).length + row.others.filter(wrong).length, 0),
    };
}

async function goalsStats(client: PlotAuthorClient, position: ReadPosition): Promise<AuditStats["goals"]> {
    const pages = await allPages<AuthorOutputs["goals"]>((at) => client.call("goals", {position, finished: false, limit: PAGE, ...at}));
    return {active: pages.flatMap((page) => page.items).reduce((sum, holder) => sum + holder.goals.length, 0)};
}

const settled = <T>(result: PromiseSettledResult<T>): T | null => (result.status === "fulfilled" ? result.value : null);

export interface AuditStatsOptions {
    readonly reads: CanonReads;
    readonly client: PlotAuthorClient;
    /** 要不要待定的条数：场景模式里没有活动栏与分节标题，不读。 */
    readonly counting: () => boolean;
    /** “剧情”分节此刻看得见。 */
    readonly visible: () => boolean;
    readonly signal: AbortSignal;
}

export interface AuditStatsSource {
    readonly stats: ComputedRef<AuditStats>;
    /** 待定几条；没读到、没有时为 null。 */
    readonly pending: ComputedRef<number | null>;
}

export function createAuditStats({reads, client, counting, visible, signal}: AuditStatsOptions): AuditStatsSource {
    const scope = effectScope(true);
    const source = scope.run((): AuditStatsSource => {
        const position = reads.usePosition(() => "");
        const bound = computed(() => reads.connection.value !== "no-project");
        const decisions = reads.useExternal(
            "audit-pending-decisions",
            () => (counting() && bound.value && position.value !== null ? {position: position.value.position} : null),
            (input) => client.call("decisions", {...input, segment: "pending", limit: PAGE}),
        );

        const lazy = shallowRef<LazyStats>(NOTHING);
        /** 读过、而且四张都读出来了的那一份；空串是没有。 */
        let cached = "";
        /** 只认最后发出的那一轮，晚到的旧结果不盖新的。 */
        let round = 0;
        watch(bound, (now) => {
            if (now) return;
            round += 1;
            cached = "";
            lazy.value = NOTHING;
        });
        watch([visible, bound, reads.version, position], async ([shown, hasProject, version, at]) => {
            if (!shown || !hasProject || version === null || at === null) return;
            const line = at.line === "" ? MAIN_LINE : at.line;
            const key = `${version}:${line}:${JSON.stringify(at.position)}`;
            if (key === cached) return;
            const mine = ++round;
            const [timeline, ledger, secrets, goals] = await Promise.allSettled([
                timelineStats(client, line),
                ledgerStats(client, at.position),
                secretsStats(client, at.position),
                goalsStats(client, at.position),
            ]);
            if (signal.aborted || mine !== round) return;
            cached = [timeline, ledger, secrets, goals].every((result) => result.status === "fulfilled") ? key : "";
            lazy.value = {timeline: settled(timeline), ledger: settled(ledger), secrets: settled(secrets), goals: settled(goals)};
        }, {immediate: true});

        const stats = computed((): AuditStats => {
            const read = bound.value ? decisions.value?.data : undefined;
            return {
                ...lazy.value,
                // 超期的排在最前（`core/author/decisions.ts`），第一页数得全。
                decisions: read === undefined || read === null ? null : {pending: read.counts.pending, decided: read.counts.decided, overdue: read.items.filter((item) => item.overdue).length},
            };
        });
        return {stats, pending: computed(() => stats.value.decisions?.pending || null)};
    })!;
    if (signal.aborted) scope.stop();
    else signal.addEventListener("abort", () => scope.stop(), {once: true});
    return source;
}
