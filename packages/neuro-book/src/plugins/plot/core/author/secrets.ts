/**
 * 作者用的保密表（docs/specs/plot/knowledge.md 输出 14）与主要角色（docs/specs/plot/goals.md 输出 6）：“谁知道什么”一页要的全部
 * 东西，用同一份读取视图算。整张表算完再分页：分段条数、候选的人要按全表算，行要按主体在条目树里的顺序排。
 *
 * 导出的读取按视图、模式、位置与参数缓存整张结果（`../view-cache.ts`，同知情索引）：同一份读取输入上的再读、下一页与几个分页读
 * 同一个人只做投影（plot/author-ui.md 输出 20 的“再读与下一页 100 毫秒”）。返回的对象共用，调用方不改它。
 */

import {compareIds} from "@notnotype/nb-canon/schema";
import type {CanonReadView, Entry, Mode, ReadPosition, StoryChange} from "@notnotype/nb-canon/schema";

import {ENTRY_TYPES, MARK_IDS} from "../../shared/declarations";
import type {How, Secrecy} from "../../shared/declarations";
import {beatChapters, effectiveTellings, isPositionFailure, isStoryTelling} from "../change-index";
import {knowingIndex} from "../knowledge";
import type {KnowingIndex} from "../knowledge";
import {perViewCache} from "../view-cache";
import {authorDecision, authorPeople, bodyOf, firstReveals, isSecret, pointsAt, readerAt, secrecyOf} from "./knowing";
import type {AuthorDecision, AuthorDegree, AuthorPlace} from "./knowing";

export const SECRET_SEGMENTS = ["all", "readerOnly", "readerUnaware", "noPlan"] as const;
export type SecretSegment = (typeof SECRET_SEGMENTS)[number];

/** “别的人”一格至多列这么多人，其余只给总数。 */
export const OTHERS_MAX = 12;

export interface SecretReveal {
    readonly plan: string;
    /** 这条讲述所在的章。 */
    readonly chapter: string | null;
    readonly mode: "hint" | "explicit";
    /** 在所选位置之前已经落到正文并定位。 */
    readonly done: boolean;
}

/** 点名的人对一个秘密的有效知情在哪一拍起了变化（程度或他以为的变了才算），按先后。 */
export interface SecretTurn {
    /** 造成变化的那一拍；初值与隐秘目标推出的没有。 */
    readonly change: string | null;
    /** 那一拍第一次讲到的章；没讲过、不是某一拍造成的为 null。 */
    readonly chapter: string | null;
    readonly degree: AuthorDegree;
    readonly belief: string | null;
}

/** 点名的人的一格。 */
export interface SecretPerson {
    /** 没有行是 `none`。 */
    readonly degree: AuthorDegree;
    /** 他以为的那句。 */
    readonly belief: string | null;
    /** 怎么知道的；没写为空。 */
    readonly how?: How | null;
    /** 到读取位置为止的每一次变化；最后一项就是现在这一格的来处。 */
    readonly turns?: readonly SecretTurn[];
}

export interface SecretRow {
    readonly point: string;
    readonly secrecy: Secrecy;
    /** 条目树里的父条目；根下为 null。 */
    readonly subject: string | null;
    /** 读者要猜的那句（知识点的“读者问题”）；没写为空。 */
    readonly question?: string | null;
    /** 点名的人各自的一格。 */
    readonly people: Readonly<Record<string, SecretPerson>>;
    /** 没点名的人里知道、信错了、怀疑、忘了的，至多 `OTHERS_MAX` 个。 */
    readonly others: readonly {readonly person: string; readonly degree: AuthorDegree}[];
    readonly othersTotal: number;
    readonly reader: {readonly degree: "knows" | "suspects" | "unaware"; readonly suspects: AuthorPlace | null; readonly knows: AuthorPlace | null};
    readonly reveals: readonly SecretReveal[];
    /** 直接挂在它上面、待定或已定的决策。 */
    readonly decisions: readonly AuthorDecision[];
    /** 只经读者守卫关联的决策。 */
    readonly guards: readonly AuthorDecision[];
}

export interface SecretsTable {
    readonly rows: readonly SecretRow[];
    readonly counts: Readonly<Record<SecretSegment, number>>;
    /**
     * 候选的人：读取位置上的全部人物与组织（`authorPeople`），按 id 排。还没有知情记录的人也在里面：表格是记知情的入口，只列记过的人，
     * 新书里就一个人也选不出来、第一条也记不进去。
     */
    readonly candidates: readonly string[];
    readonly main: readonly string[];
    /** 每个人在多少行里知道、信错了、怀疑或忘了（缺省点名用）。 */
    readonly appearances: ReadonlyMap<string, number>;
}

const KNOWING_DEGREES: ReadonlySet<AuthorDegree> = new Set(["knows", "misbelieves", "suspects", "forgot"]);
const AWARE_DEGREES: ReadonlySet<AuthorDegree> = new Set(["knows", "misbelieves", "suspects"]);

/** “谁知道什么”缺省选几个人（plot/author-ui.md 输出 10）。 */
export const DEFAULT_PEOPLE = 3;

/**
 * 缺省点名的人（plot/author-ui.md 输出 10）：主要角色里按名字的前 3 个；没有主要角色时，候选里出现在行里最多的前 3 个（一样多时人物在
 * 组织前，再按名字）。名字按同一份视图读。
 */
export function defaultPeople(view: CanonReadView, position: ReadPosition, mode: Mode, table: Pick<SecretsTable, "main" | "candidates" | "appearances">): string[] {
    const nameOf = (id: string): string => {
        const read = view.entry(id, position, mode);
        return read === null || isPositionFailure(read) ? id : read.name;
    };
    const byName = (a: string, b: string) => (nameOf(a) < nameOf(b) ? -1 : nameOf(a) > nameOf(b) ? 1 : a < b ? -1 : 1);
    if (table.main.length > 0) return [...table.main].sort(byName).slice(0, DEFAULT_PEOPLE);
    const isPerson = (id: string): number => ((view.object({kind: "entry", id}) as Entry | undefined)?.type === ENTRY_TYPES.person ? 1 : 0);
    return [...table.candidates].sort((a, b) => (table.appearances.get(b) ?? 0) - (table.appearances.get(a) ?? 0) || isPerson(b) - isPerson(a) || byName(a, b)).slice(0, DEFAULT_PEOPLE)
        // 选谁看记录多少，列的先后不看：不然给一个人记一条，他那一列就从手底下挪走。
        .sort((a, b) => isPerson(b) - isPerson(a) || byName(a, b));
}

/**
 * 主要角色（goals.md 输出 6）：读取位置上持有进行或受挫目标的人或组织（本体），按 id 排。持有者要在作者用的人群里（knowledge.md
 * 输出 13：已出场、未删除）：目标可以早于持有者出场，删了持有者也不删它的目标。
 */
export function mainCharacters(view: CanonReadView, position: ReadPosition, mode: Mode): string[] {
    const people = new Set(authorPeople(view, position));
    const holders = new Set<string>();
    for (const entry of view.entries()) {
        if (entry.type !== ENTRY_TYPES.goal || entry.deleted === true || entry.parent === null) continue;
        const read = view.entry(entry.id, position, mode);
        if (read === null || isPositionFailure(read) || read.deleted || !read.appeared) continue;
        const status = read.namespaces.goal?.fields.状态?.value;
        const holder = bodyOf(view, entry.parent);
        if ((status === "active" || status === "blocked") && people.has(holder)) holders.add(holder);
    }
    return [...holders].sort();
}

/** 条目在条目树里的排序键：从根到它，每一层的（顺序，id）。 */
export function treeKey(view: CanonReadView, id: string | null): readonly (string | number)[] {
    const chain: (string | number)[] = [];
    const seen = new Set<string>();
    let current = id;
    while (current !== null && !seen.has(current)) {
        seen.add(current);
        const entry = view.object({kind: "entry", id: current}) as Entry | undefined;
        if (entry === undefined) break;
        chain.unshift(entry.order, entry.id);
        current = entry.parent;
    }
    return chain;
}

/** 两个树路径键的先后：每层先比顺序，同顺序再按 canon 的 id 比（`compareIds`：同前缀的编号按数值，e9 在 e10 前），同 canon 的条目树。 */
export function compareKeys(a: readonly (string | number)[], b: readonly (string | number)[]): number {
    for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
        const x = a[index]!;
        const y = b[index]!;
        if (x === y) continue;
        return typeof x === "number" && typeof y === "number" ? x - y : compareIds(String(x), String(y));
    }
    return a.length - b.length;
}

/** 所选线上看得到、生效、定了、没落选的拍里带揭示标注、还没落到正文的故事讲述（knowledge.md 输出 14），按知识点分组。 */
function revealsByPoint(view: CanonReadView): Map<string, SecretReveal[]> {
    const found = new Map<string, SecretReveal[]>();
    const written = new Set<string>();
    for (const item of effectiveTellings(view)) {
        if (item.owner.kind === "change" && item.located.kind === "found") {
            written.add(`${item.owner.id}:${item.telling.id}`);
        }
    }
    for (const beat of view.changes({status: "active", inView: view.line, discarded: false}) as readonly StoryChange[]) {
        if (beat.certainty === "idea") continue;
        for (const telling of beat.told) {
            if (!isStoryTelling(telling)) continue;
            if (telling.source === "chapter" && written.has(`${beat.id}:${telling.id}`)) continue;
            for (const mark of telling.marks ?? []) {
                if (mark.kind !== MARK_IDS.reveal || mark.version !== 1 || typeof mark.point !== "string") continue;
                const list = found.get(mark.point) ?? [];
                list.push({plan: beat.id, chapter: telling.chapter ?? null, mode: mark.mode === "explicit" ? "explicit" : "hint", done: false});
                found.set(mark.point, list);
            }
        }
    }
    return found;
}

/** 一个人对一个秘密的每一次变化（作者表格里的来处、因果网图的演员视角共用）。 */
function turnsOf(index: KnowingIndex, chapters: ReadonlyMap<string, string | null>, person: string, point: string): SecretTurn[] {
    return index.transitions(person, point).map((turn) => ({
        change: turn.change ?? turn.via ?? null,
        chapter: turn.change === undefined ? null : (chapters.get(turn.change) ?? null),
        degree: turn.after === null ? "none" : (turn.after.程度 ?? "unset"),
        belief: turn.after?.他以为的 ?? null,
    }));
}

function questionOf(read: ReturnType<CanonReadView["entry"]>): string | null {
    const value = read === null || isPositionFailure(read) ? null : read.namespaces.point?.fields.读者问题?.value;
    return typeof value === "string" && value.trim() !== "" ? value : null;
}

/**
 * 整张保密表。`people` 是调用方点名的人（表的列）；其余的人进“别的人”一格。行按主体在条目树里的顺序、再按名字排；分段只筛行，
 * 条数与候选按全表算。
 */
export function secretsTable(view: CanonReadView, mode: Mode, position: ReadPosition, people: readonly string[], segment: SecretSegment = "all"): SecretsTable {
    return tableCache(view, JSON.stringify([mode, position, people, segment]), () => buildSecretsTable(view, mode, position, people, segment));
}
const tableCache = perViewCache<SecretsTable>();

function buildSecretsTable(view: CanonReadView, mode: Mode, position: ReadPosition, people: readonly string[], segment: SecretSegment): SecretsTable {
    const index = knowingIndex(view, mode, position);
    const everyone = authorPeople(view, position);
    const named = new Set(people.map((person) => bodyOf(view, person)));
    const main = mainCharacters(view, position, mode);
    const reveals = revealsByPoint(view);
    const chapters = beatChapters(view);
    const live = view.decisions().filter((decision) => decision.status === "pending" || decision.status === "decided");
    const appearances = new Map<string, number>();
    const hangs = (decision: (typeof live)[number], point: string): boolean => decision.about.some((about) => (about.kind === "entry" && about.id === point) || (about.kind === "address" && about.at.entry === point));
    const guards = (decision: (typeof live)[number], point: string): boolean => !hangs(decision, point) && (decision.marks ?? []).some((mark) => mark.kind === MARK_IDS.guardReader && (mark as {point?: unknown}).point === point);
    /** 排序与分段要的几样，不进结果：名字、主体在树里的键、是不是有人知道、信错了或怀疑。 */
    const built: {readonly row: SecretRow; readonly name: string; readonly order: readonly (string | number)[]; readonly aware: boolean}[] = [];
    for (const point of pointsAt(view, position, mode)) {
        const secrecy = secrecyOf(view, point.id, position, mode);
        if (!isSecret(secrecy)) continue;
        const columns: Record<string, SecretPerson> = {};
        const others: {person: string; degree: AuthorDegree}[] = [];
        let aware = false;
        for (const person of everyone) {
            const row = index.effective(person, point.id);
            const degree: AuthorDegree = row === null ? "none" : (row.程度 ?? "unset");
            if (KNOWING_DEGREES.has(degree)) appearances.set(person, (appearances.get(person) ?? 0) + 1);
            if (AWARE_DEGREES.has(degree)) aware = true;
            if (named.has(person)) columns[person] = {degree, belief: row?.他以为的 ?? null, how: row?.怎么知道 ?? null, turns: turnsOf(index, chapters, person, point.id)};
            else if (KNOWING_DEGREES.has(degree)) others.push({person, degree});
        }
        for (const person of named) columns[person] ??= {degree: "none", belief: null, how: null, turns: []};
        const first = firstReveals(view, point.id);
        const place = (found: AuthorPlace | null): AuthorPlace | null => (found === null ? null : {chapter: found.chapter, paragraph: found.paragraph});
        const read = view.entry(point.id, position, mode);
        built.push({
            row: {
                point: point.id,
                secrecy,
                subject: point.parent,
                question: questionOf(read),
                people: columns,
                others: others.slice(0, OTHERS_MAX),
                othersTotal: others.length,
                reader: {degree: readerAt(view, point.id, position), suspects: place(first.suspects), knows: place(first.knows)},
                reveals: reveals.get(point.id) ?? [],
                decisions: live.filter((decision) => hangs(decision, point.id)).map(authorDecision),
                guards: live.filter((decision) => guards(decision, point.id)).map(authorDecision),
            },
            name: read === null || isPositionFailure(read) ? point.init.name : read.name,
            order: treeKey(view, point.parent),
            aware,
        });
    }
    built.sort((a, b) => compareKeys(a.order, b.order) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || (a.row.point < b.row.point ? -1 : 1));
    const inSegment = (item: (typeof built)[number], which: SecretSegment): boolean => {
        if (which === "readerOnly") return item.row.reader.degree !== "unaware" && !item.aware;
        if (which === "readerUnaware") return item.row.reader.degree === "unaware";
        if (which === "noPlan") return item.row.reader.degree !== "knows" && item.row.reveals.length === 0 && item.row.decisions.length === 0;
        return true;
    };
    const counts = Object.fromEntries(SECRET_SEGMENTS.map((which) => [which, built.filter((item) => inSegment(item, which)).length])) as Record<SecretSegment, number>;
    return {rows: built.filter((item) => inSegment(item, segment)).map((item) => item.row), counts, candidates: everyone, main, appearances};
}
