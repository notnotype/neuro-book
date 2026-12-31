/**
 * “人物”页的数据（docs/specs/plot/author-ui.md 输出 37）：在场的人之间怎么叫、什么态度，谁知道什么，每人此刻的目标与信错的事。
 * 时刻是这一章开头，按计划模式读；全从剧情服务的结果算，没有的不编。
 */

import type {AuthorAttitude, AuthorGoal} from "../../core/author/goals";
import type {AuthorDegree, AuthorKnowing} from "../../core/author/knowing";
import type {AuthorOutputs} from "../author";

/** 画在图上、印章上的一个人。`tint` 是 {@link PERSON_TINTS} 里的第几档，`hue` 是他的视角色（有视角时）。 */
export interface PlotPerson {
    readonly id: string;
    readonly name: string;
    /** 单字印章：取和别人分得开的那个字。 */
    readonly seal: string;
    readonly tint: number;
    readonly hue: string | null;
}

export const PERSON_TINTS = 7;
/** 名册里找不到的人用的颜色：中性的一档，不和认得出的人混。 */
export const UNKNOWN_TINT = 7;
/** 一张图、一排卡至多这么多人；再多的从菜单里一个个看。 */
export const PEOPLE_MAX = 8;
/** 知情表至多几个人的列、几行。 */
export const MATRIX_PEOPLE_MAX = 5;
export const MATRIX_ROWS_MAX = 12;

/** 印章的字：从名字末尾往前找别人名字里没有的字（“星瑕”“星瑾”是“瑕”“瑾”）；括号里的不算，外文名取首字母。 */
export function sealsOf(people: readonly {readonly id: string; readonly name: string}[]): ReadonlyMap<string, string> {
    const chars = people.map(({id, name}) => {
        const plain = name.replace(/[（(【[].*?[）)】\]]/gu, "").trim() || name.trim();
        const han = [...plain].filter((char) => /\p{Script=Han}/u.test(char));
        return {id, chars: han.length > 0 ? han : [...plain.slice(0, 1).toUpperCase()]};
    });
    const owners = new Map<string, number>();
    for (const item of chars) for (const char of new Set(item.chars)) owners.set(char, (owners.get(char) ?? 0) + 1);
    return new Map(chars.map((item) => [item.id, item.chars.findLast((char) => owners.get(char) === 1) ?? item.chars.at(-1) ?? "·"]));
}

/**
 * 没有视角色的人各用哪一档颜色：由条目 id 定，哪一章看都一样，加人、删人也不换别人的；两个人撞上同一档时后一个顺延，
 * 人比颜色多才重复。
 */
export function tintsOf(ids: readonly string[]): ReadonlyMap<string, number> {
    const taken = new Set<number>();
    return new Map(ids.map((id) => {
        const own = [...id].reduce((sum, char) => (sum * 31 + char.codePointAt(0)!) % 9973, 7) % PERSON_TINTS;
        const free = Array.from({length: PERSON_TINTS}, (_, step) => (own + step) % PERSON_TINTS).find((tint) => !taken.has(tint)) ?? own;
        taken.add(free);
        return [id, free];
    }));
}

// ── 关系 ──

export interface Relation {
    readonly from: string;
    readonly to: string;
    readonly address: string | null;
    readonly attitude: string | null;
    /** “兄妹”。 */
    readonly relation: string | null;
    readonly note: string | null;
    /** 两人有目标相撞。 */
    readonly conflict: boolean;
}

export interface PersonRead {
    readonly id: string;
    readonly goals: readonly AuthorGoal[];
    readonly attitudes: readonly AuthorAttitude[];
    readonly knowing: readonly AuthorKnowing[];
}

const live = (goal: AuthorGoal): boolean => goal.状态 === "active" || goal.状态 === "blocked";
/** 人物卡上目标的先后：还在做的在前，做到了的垫底；别的状态（放弃、没开始）不列。 */
const GOAL_ORDER = ["active", "blocked", "achieved"] as const;
export type CardGoalStatus = (typeof GOAL_ORDER)[number];

/** 这几个人之间的关系，一个方向一条；只有目标相撞、没写过关系的两个人也有一条。 */
export function relationsAmong(reads: readonly PersonRead[]): readonly Relation[] {
    const present = new Set(reads.map((read) => read.id));
    const pair = (a: string, b: string): string => [a, b].sort().join("\n");
    const clashes = new Map<string, readonly [string, string]>();
    for (const read of reads) {
        for (const goal of read.goals.filter(live)) {
            for (const conflict of goal.conflicts) {
                if (conflict.holder !== null && conflict.holder !== read.id && present.has(conflict.holder)) clashes.set(pair(read.id, conflict.holder), [read.id, conflict.holder]);
            }
        }
    }
    const relations = reads.flatMap((read) => read.attitudes
        .filter((row) => present.has(row.object) && row.object !== read.id && (row.称呼 ?? row.态度 ?? row.关系 ?? row.备注) !== null)
        .map((row): Relation => ({from: read.id, to: row.object, address: row.称呼, attitude: row.态度, relation: row.关系, note: row.备注, conflict: clashes.has(pair(read.id, row.object))})));
    const drawn = new Set(relations.map((item) => pair(item.from, item.to)));
    return [...relations, ...[...clashes].filter(([key]) => !drawn.has(key)).map(([, [from, to]]): Relation => ({from, to, address: null, attitude: null, relation: null, note: null, conflict: true}))];
}

/** 线上写得下的态度：第一句，至多六个字。 */
export function shortAttitude(attitude: string | null): string | null {
    const first = attitude?.split(/[，。；、,.;]/u)[0]?.trim() ?? "";
    const chars = [...first];
    return chars.length === 0 ? null : chars.length <= 6 ? first : `${chars.slice(0, 6).join("")}…`;
}

// ── 谁知道什么 ──

export type MatrixDegree = "knows" | "misbelieves" | "suspects" | "forgot" | "unaware";
export interface MatrixCell {
    readonly person: string;
    readonly degree: MatrixDegree;
    readonly belief: string | null;
}
export interface MatrixRow {
    readonly point: string;
    readonly name: string;
    readonly topSecret: boolean;
    /** 有保密红线：读者还不能知道到什么程度。 */
    readonly redline: boolean;
    readonly reader: "knows" | "suspects" | "unaware";
    readonly cells: readonly MatrixCell[];
}

const matrixDegree = (degree: AuthorDegree | undefined): MatrixDegree => (degree === "knows" || degree === "misbelieves" || degree === "suspects" || degree === "forgot" ? degree : "unaware");

/** 行是保密的事；列出的人与读者都不知道、又没有红线的不列。`more` 是超过 {@link MATRIX_ROWS_MAX} 没列的条数。 */
export function knowingMatrix(output: AuthorOutputs["secrets"], people: readonly string[]): {readonly rows: readonly MatrixRow[]; readonly more: number} {
    const rows = output.items.flatMap((row): MatrixRow[] => {
        const cells = people.map((person): MatrixCell => {
            const cell = row.people[person];
            const degree = matrixDegree(cell?.degree);
            return {person, degree, belief: degree === "misbelieves" && cell?.belief != null && cell.belief.trim() !== "" ? cell.belief.trim() : null};
        });
        const redline = row.guards.length > 0;
        if (!redline && row.reader.degree === "unaware" && cells.every((cell) => cell.degree === "unaware")) return [];
        return [{point: row.point, name: output.names[row.point]?.name ?? row.point, topSecret: row.secrecy === "topSecret", redline, reader: row.reader.degree, cells}];
    });
    return {rows: rows.slice(0, MATRIX_ROWS_MAX), more: Math.max(0, rows.length - MATRIX_ROWS_MAX)};
}

// ── 人物卡 ──

export interface PersonCard {
    readonly id: string;
    readonly goals: readonly {readonly id: string; readonly name: string; readonly status: CardGoalStatus; readonly conflictWith: string | null}[];
    readonly mistakes: readonly {readonly point: string; readonly belief: string}[];
}

/** 此刻进行、受挫与已达成的目标，还在做的相撞了写与谁；信错的事写他以为的那句。 */
export function personCard(read: PersonRead, nameOf: (id: string) => string | null): PersonCard {
    return {
        id: read.id,
        goals: GOAL_ORDER.flatMap((status) => read.goals.filter((goal) => goal.状态 === status).map((goal) => {
            const holder = live(goal) ? (goal.conflicts.find((conflict) => conflict.holder !== null && conflict.holder !== read.id)?.holder ?? null) : null;
            return {id: goal.id, name: goal.name, status, conflictWith: holder === null ? null : nameOf(holder)};
        })),
        mistakes: read.knowing.flatMap((row) => (row.degree === "misbelieves" && row.belief !== null && row.belief.trim() !== "" ? [{point: row.point, belief: row.belief.trim()}] : [])),
    };
}

// ── 关系图的位置 ──

export const MAP_WIDTH = 340;
export interface MapSpot {
    readonly x: number;
    readonly y: number;
    /** 名字写在圆的上面（下面有线经过）。 */
    readonly above: boolean;
}

/**
 * 两个人左右各一个，两条线上下弯开；三个人是一个三角：关系最多的在上面。四个人以上，关系最多的在正中，别的绕一圈；四个人时一圈只有三个，还是看得清。
 * 位置只由人数与先后定，选中谁、换不换数据都不挪。
 */
export function mapLayout(people: readonly string[], relations: readonly Relation[]): {readonly height: number; readonly radius: number; readonly spots: ReadonlyMap<string, MapSpot>} {
    const weight = (id: string): number => relations.filter((item) => item.from === id || item.to === id).length;
    const center = people.reduce((best, id) => (weight(id) > weight(best) ? id : best), people[0]!);
    const rest = people.filter((id) => id !== center);
    if (people.length <= 2) {
        return {height: 136, radius: 18, spots: new Map(people.map((id, at) => [id, {x: at === 0 ? 44 : MAP_WIDTH - 44, y: 68, above: false}] as const))};
    }
    if (people.length === 3) {
        const corners: readonly MapSpot[] = [{x: 48, y: 170, above: false}, {x: MAP_WIDTH - 48, y: 170, above: false}];
        return {height: 208, radius: 17, spots: new Map([[center, {x: MAP_WIDTH / 2, y: 40, above: true}], ...rest.map((id, at) => [id, corners[at]!] as const)])};
    }
    const height = 272;
    return {
        height,
        radius: people.length >= 5 ? 15 : 18,
        spots: new Map([[center, {x: MAP_WIDTH / 2, y: height / 2, above: true}], ...rest.map((id, at) => {
            // 从左上起顺时针；左右两侧比上下宽，名字不出框。
            const angle = -Math.PI * 0.75 + (at / rest.length) * Math.PI * 2;
            const spot: MapSpot = {x: Math.round(MAP_WIDTH / 2 + Math.cos(angle) * 122), y: Math.round(height / 2 + Math.sin(angle) * 94), above: Math.sin(angle) < -0.2};
            return [id, spot] as const;
        })]),
    };
}
