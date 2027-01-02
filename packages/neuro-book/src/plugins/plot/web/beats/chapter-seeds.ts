/** “伏笔”页的数据（docs/specs/plot/author-ui.md 输出 38）：这一章的伏笔、久未提起的、到期与待定的事。 */

import type {AuthorDecisionItem} from "../../core/author/decisions";
import type {AuthorLedgerNode, AuthorLedgerRow} from "../../core/author/ledger";
import type {Role} from "../../core/foreshadowing";
import type {AuthorName} from "../../core/author/knowing";

/** 埋、提、收三步各在哪一章；没排的为 null。 */
export type SeedStep = "plant" | "echo" | "payoff";
export const SEED_STEPS: readonly SeedStep[] = ["plant", "echo", "payoff"];
/** 误导与半揭都是读者又看见它一次，落在“提”这一步；这一章做的具体是什么由徽标写明。 */
const STEP_OF: Readonly<Record<Role, SeedStep>> = {plant: "plant", echo: "echo", mislead: "echo", partial: "echo", payoff: "payoff"};

export interface SeedRow {
    readonly id: string;
    readonly name: string;
    /** 在这一章做什么、写了没有；不在这一章的为空。 */
    readonly here: readonly {readonly role: Role; readonly written: boolean}[];
    readonly steps: Readonly<Record<SeedStep, {readonly chapter: string; readonly written: boolean} | null>>;
    readonly dropped: boolean;
    readonly paidOff: boolean;
    readonly note: string | null;
}

export interface SilentSeed {
    readonly id: string;
    readonly name: string;
    readonly chapters: number;
    /** 上次在哪一章提到；没有时是埋下的那一章。 */
    readonly since: string | null;
}

export interface ChapterSeeds {
    readonly here: readonly SeedRow[];
    readonly others: readonly SeedRow[];
    readonly silent: readonly SilentSeed[];
}

/** 久未提起的至多列这么多条：再多就该去账本看。 */
const SILENT_MAX = 8;

export function chapterSeeds(chapter: string, rows: readonly AuthorLedgerRow[], names: Readonly<Record<string, Pick<AuthorName, "name">>>): ChapterSeeds {
    const seedRow = (row: AuthorLedgerRow): SeedRow => {
        const mine = row.nodes.filter((node) => node.chapter === chapter);
        // 同一步有几处时：这一章的那处优先，其次最早的。
        const stepAt = (step: SeedStep): AuthorLedgerNode | undefined => mine.find((node) => STEP_OF[node.role] === step) ?? row.nodes.find((node) => STEP_OF[node.role] === step);
        return {
            id: row.id,
            name: names[row.id]?.name ?? row.name,
            here: mine.filter((node, at) => mine.findIndex((other) => other.role === node.role) === at).map(({role, written}) => ({role, written})),
            steps: Object.fromEntries(SEED_STEPS.map((step) => {
                const node = stepAt(step);
                return [step, node === undefined ? null : {chapter: node.chapter, written: node.written}];
            })) as SeedRow["steps"],
            dropped: row.dropped,
            paidOff: row.stage === "paidOff",
            note: mine.find((node) => node.note !== null)?.note ?? null,
        };
    };
    const isSilent = (row: AuthorLedgerRow): boolean => row.silence?.long === true && !row.dropped && row.stage !== "paidOff";
    const elsewhere = rows.filter((row) => !row.nodes.some((node) => node.chapter === chapter));
    return {
        here: rows.filter((row) => row.nodes.some((node) => node.chapter === chapter)).map(seedRow),
        others: elsewhere.filter((row) => !isSilent(row)).map(seedRow),
        silent: elsewhere.filter(isSilent)
            .map((row): SilentSeed => ({id: row.id, name: names[row.id]?.name ?? row.name, chapters: row.silence!.chapters, since: row.lastMentioned ?? row.nodes.find((node) => node.role === "plant")?.chapter ?? null}))
            .sort((a, b) => b.chapters - a.chapters)
            .slice(0, SILENT_MAX),
    };
}

/** 到期没定的、到期章就是这一章的、挂在这一章或 `near` 里的条目与拍上的待定决策；到期的在前。 */
export function dueDecisions(chapter: string, items: readonly AuthorDecisionItem[], near: ReadonlySet<string>): readonly AuthorDecisionItem[] {
    const related = (item: AuthorDecisionItem): boolean => item.about.some((about) => (about.kind === "chapter" ? about.id === chapter : about.kind === "address" ? near.has(about.entry) : near.has(about.id)));
    return items
        .filter((item) => item.status === "pending" && (item.overdue || item.due === chapter || related(item)))
        .sort((a, b) => Number(b.overdue) - Number(a.overdue) || Number(b.due === chapter) - Number(a.due === chapter));
}

/** “伏笔”页签旁的点：有到期没定的事、排了没写的伏笔或久未提起的伏笔。 */
export function seedsWaiting(seeds: ChapterSeeds, decisions: readonly AuthorDecisionItem[]): boolean {
    return seeds.silent.length > 0 || decisions.some((item) => item.overdue) || seeds.here.some((row) => row.here.some((node) => !node.written));
}
