/**
 * 第 24 轮因果网图的查找（w00039 t54 第五段）：搜索、筛选、检查、没先后、上下游合成一件事：**一组条件 → 一批拍**。界面怎么显示、
 * 怎么一条条走在 `StoryBeatNet.vue` 与侧栏 `StoryBeatNetSide.vue`；这里只放纯函数，不碰界面。
 *
 * - 条件是查找框里的芯片（{@link FindChip}）加剩下的字（全文）。同一类芯片之间缺省是“或”，作者可以把某一类改成“且”
 *   （{@link FindQuery.allOf}）；不同类之间、芯片与全文之间都是“且”。全文按空格分成几个词，每个词都要出现在一句话、描述、场名、
 *   地点、参与者或标签名里。
 * - 索引（{@link buildFindIndex}）按模型的版本与世界线建一次：每拍一条小写的全文、人物与标签与场与地点到拍的表、状态与问题到拍的
 *   集合。打字时只在它上面做集合运算与子串查找，不重算模型（霜钟录 1531 拍，一次查找几毫秒）。
 * - 时间条件用 nb-time 真算：“第 42 天”“第 40 到 45 天”“2025.4”“2025 年”换成绝对时间的范围（`dateRange`，“第 N 天”按作品的
 *   第 1 天推），命中是这一拍算出的范围与它有交集（nb-time 的 `during`：一定在里面的加可能在里面的）。第六段起两种分开记：
 *   `FindMatch.maybe` 是只“可能在”的那几拍（算出的范围比这一段宽、只是有交集），结果、计数与图上分开写。
 * - 只在当前世界线里找；没结果时 {@link matchFind} 可以对别的世界线的索引再跑一遍，给“换过去”的入口。
 *
 * 另放侧栏的两份清单：大纲（{@link buildOutline}，全书目录）与检查（{@link buildProblemSections}，检查与没先后合在一起）。
 */
import {dateRange, during} from "@notnotype/nb-time";

import type {RulerSegment} from "./story-beat-graph";
import {
    beatLook,
    causalLayers,
    dayOneTick,
    formatBeatRange,
    tellingsOf,
    type Beat,
    type BeatChecks,
    type BeatColumns,
    type BeatIndex,
    type BeatTimes,
    type BeatWorldView,
    type CausalDirection,
    type TimeConflictItem,
} from "./story-beat-model";
import {bt} from "./beat-text";

// ---------------------------------------------------------------------------
// 条件
// ---------------------------------------------------------------------------

export type FindKind = "person" | "tag" | "scene" | "place" | "time" | "status" | "problem" | "range";

/** 芯片在框里的次序：同一类的挨着放，“或”“且”才看得出是在哪几枚之间。 */
export const FIND_KIND_ORDER: readonly FindKind[] = ["range", "person", "tag", "scene", "place", "time", "status", "problem"];

export const FIND_KIND_LABEL: Readonly<Record<FindKind, string>> = {get person() { return bt("people"); }, get tag() { return bt("tag"); }, get scene() { return bt("scene"); }, get place() { return bt("place"); }, get time() { return bt("time"); }, get status() { return bt("status"); }, get problem() { return bt("problem"); }, get range() { return bt("range"); }};

export const FIND_KIND_ICON: Readonly<Record<FindKind, string>> = {
    person: "i-lucide-user",
    tag: "i-lucide-tag",
    scene: "i-lucide-clapperboard",
    place: "i-lucide-map-pin",
    time: "i-lucide-calendar",
    status: "i-lucide-pen-line",
    problem: "i-lucide-triangle-alert",
    range: "i-lucide-git-fork",
};

/** 写没写、讲没讲（由确定度与讲述推出，同卡片上的字）。 */
export type FindStatus = "written" | "unwritten" | "idea" | "untold" | "retold";
export const FIND_STATUS_LABEL: Readonly<Record<FindStatus, string>> = {get written() { return bt("written"); }, get unwritten() { return bt("unwritten"); }, get idea() { return bt("idea"); }, get untold() { return bt("untold"); }, get retold() { return bt("toldTwiceOrMore"); }};
const STATUS_ALIASES: Readonly<Record<FindStatus, readonly string[]>> = {
    written: ["已写", "写了", "written"],
    unwritten: ["未写", "没写", "还没写", "unwritten"],
    idea: ["设想", "idea"],
    untold: ["未讲", "没讲", "暗线", "untold"],
    retold: ["讲 2 次以上", "讲两次", "讲了两次", "讲多次", "重复讲", "retold", "told twice"],
};

/**
 * 检查与没先后合成的五类问题。名字是给作者看的：第三段起的“未接因”“悬尾”“无根”是行话，换成直白的说法，旧名字照样能搜到。
 * `counted` 的三类算进顶栏的数字、在图上挂警示记号；没有起因只列出（故事里本来就有这样的拍），没排先后的拍卡上已经是虚线。
 */
export type FindProblem = "time" | "unlinked" | "dangling" | "unplaced" | "rootless";
export const PROBLEM_ORDER: readonly FindProblem[] = ["time", "unlinked", "dangling", "unplaced", "rootless"];
export const PROBLEM_LABEL: Readonly<Record<FindProblem, string>> = {get time() { return bt("timeConflict"); }, get unlinked() { return bt("isolatedBeat"); }, get dangling() { return bt("writtenNothingFollows"); }, get unplaced() { return bt("noOrder"); }, get rootless() { return bt("noCause"); }};
/** 悬停时的解释（界面上不另加说明文字）。 */
export const PROBLEM_HINT: Readonly<Record<FindProblem, string>> = {
    get time() { return bt("itsTimesDontAgreeWithEach"); },
    get unlinked() { return bt("noCauseNoEffectAndNot"); },
    get dangling() { return bt("aWrittenBeatWithACause"); },
    get unplaced() { return bt("notPlacedBetweenTwoBeatsYet"); },
    get rootless() { return bt("hasAnEffectButNoCause"); },
};
export const PROBLEM_COUNTED: Readonly<Record<FindProblem, boolean>> = {time: true, unlinked: true, dangling: true, unplaced: false, rootless: false};
const PROBLEM_ALIASES: Readonly<Record<FindProblem, readonly string[]>> = {
    time: ["时间打架", "打架", "时间对不上", "time conflict"],
    unlinked: ["孤立的节拍", "孤立的拍", "孤立", "未接因", "没接上", "isolated"],
    dangling: ["写了没下文", "没下文", "悬尾", "nothing follows"],
    unplaced: ["没排先后", "没先后", "no order"],
    rootless: ["没有起因", "无根", "没起因", "no cause"],
};

export type FindChip =
    | {readonly kind: "person" | "tag" | "scene" | "place"; readonly id: string}
    | {readonly kind: "status"; readonly id: FindStatus}
    | {readonly kind: "problem"; readonly id: FindProblem}
    /** `id` 是规范化的写法（“第 42 天”），`lo`、`hi` 是绝对时间的闭区间。 */
    | {readonly kind: "time"; readonly id: string; readonly lo: number; readonly hi: number}
    /** 选中那一拍的上游或下游 N 层（不含它自己）；`id` 是 `拍:方向:层数`。 */
    | {readonly kind: "range"; readonly id: string; readonly beatId: string; readonly dir: CausalDirection; readonly depth: number};

export interface FindQuery {
    readonly chips: readonly FindChip[];
    /** 芯片以外的字：全文条件。 */
    readonly text: string;
    /** 这几类的芯片之间是“且”（缺省“或”）。 */
    readonly allOf: readonly FindKind[];
}

export const EMPTY_QUERY: FindQuery = {chips: [], text: "", allOf: []};

export const chipKey = (chip: FindChip) => `${chip.kind}:${chip.id}`;

export function rangeChip(beatId: string, dir: CausalDirection, depth: number): FindChip {
    return {kind: "range", id: `${beatId}:${dir}:${depth}`, beatId, dir, depth};
}

/** 芯片上的字：类名与值分开给，界面把类名写淡一档。 */
export function chipText(idx: BeatIndex, chip: FindChip): {readonly kind: string; readonly value: string} {
    const kind = FIND_KIND_LABEL[chip.kind];
    switch (chip.kind) {
        case "tag":
            return {kind, value: idx.tagById.get(chip.id)?.name ?? chip.id};
        case "scene":
            return {kind, value: idx.sceneById.get(chip.id)?.title ?? chip.id};
        case "status":
            return {kind, value: FIND_STATUS_LABEL[chip.id]};
        case "problem":
            return {kind, value: PROBLEM_LABEL[chip.id]};
        case "range": {
            const text = idx.beatById.get(chip.beatId)?.text ?? chip.beatId;
            return {kind: chip.dir === "up" ? bt("upstreamLevels", {count: chip.depth}) : bt("downstreamLevels", {count: chip.depth}), value: bt("quoted", {value: text})};
        }
        default:
            return {kind, value: chip.id};
    }
}

/** 加一枚芯片（已有同一枚就不加），按 {@link FIND_KIND_ORDER} 插在同类的最后。 */
export function addChip(query: FindQuery, chip: FindChip): FindQuery {
    if (query.chips.some((c) => chipKey(c) === chipKey(chip))) return query;
    const rank = (c: FindChip) => FIND_KIND_ORDER.indexOf(c.kind);
    const chips = [...query.chips, chip].sort((a, b) => rank(a) - rank(b));
    return {...query, chips};
}

export function removeChip(query: FindQuery, key: string): FindQuery {
    const chips = query.chips.filter((c) => chipKey(c) !== key);
    return {...query, chips, allOf: query.allOf.filter((k) => chips.some((c) => c.kind === k))};
}

export function toggleAllOf(query: FindQuery, kind: FindKind): FindQuery {
    return {...query, allOf: query.allOf.includes(kind) ? query.allOf.filter((k) => k !== kind) : [...query.allOf, kind]};
}

export const isQueryEmpty = (q: FindQuery) => q.chips.length === 0 && q.text.trim() === "";

/** 查询的键：同一组条件同一个键（排版缓存、只留这些的换版用）。 */
export function queryKey(q: FindQuery): string {
    return [...q.chips.map(chipKey), `allOf=${[...q.allOf].sort().join(",")}`, `text=${q.text.trim().toLowerCase().replace(/\s+/gu, " ")}`].join("|");
}

// ---------------------------------------------------------------------------
// 索引
// ---------------------------------------------------------------------------

export interface FindIndex {
    readonly worldId: string;
    readonly view: BeatWorldView;
    readonly times: BeatTimes;
    /** 有先后的按全序，没先后的在最后。 */
    readonly order: readonly string[];
    readonly orderOf: ReadonlyMap<string, number>;
    /** 每拍一条小写的全文：一句话、描述、场名、地点、参与者、标签名，用换行隔开（词不会跨两段命中）。 */
    readonly hay: ReadonlyMap<string, string>;
    readonly byPerson: ReadonlyMap<string, ReadonlySet<string>>;
    readonly byTag: ReadonlyMap<string, ReadonlySet<string>>;
    readonly byScene: ReadonlyMap<string, ReadonlySet<string>>;
    readonly byPlace: ReadonlyMap<string, ReadonlySet<string>>;
    readonly byStatus: ReadonlyMap<FindStatus, ReadonlySet<string>>;
    readonly byProblem: ReadonlyMap<FindProblem, ReadonlySet<string>>;
    /** 每拍的问题（按 {@link PROBLEM_ORDER}）。 */
    readonly problemsOf: ReadonlyMap<string, readonly FindProblem[]>;
    /** 建议用的名单，按拍数多到少。 */
    readonly people: readonly {readonly id: string; readonly count: number}[];
    readonly tags: readonly {readonly id: string; readonly name: string; readonly count: number}[];
    readonly scenes: readonly {readonly id: string; readonly title: string; readonly count: number}[];
    readonly places: readonly {readonly id: string; readonly count: number}[];
    /** 作品的第 1 天（绝对时间）；没有时“第 N 天”这种时间条件不成立。 */
    readonly anchor: number | null;
    /** 时间与上下游条件的结果，按芯片的键缓存（同一份索引里不变）。 */
    readonly cache: Map<string, ReadonlySet<string>>;
}

function bucket(map: Map<string, Set<string>>, key: string, id: string) {
    let set = map.get(key);
    if (!set) map.set(key, (set = new Set()));
    set.add(id);
}

function statusesOf(idx: BeatIndex, b: Beat): FindStatus[] {
    const out: FindStatus[] = [beatLook(idx, b)];
    const n = tellingsOf(idx, b.id).length;
    if (n === 0) out.push("untold");
    if (n >= 2) out.push("retold");
    return out;
}

export function buildFindIndex(idx: BeatIndex, view: BeatWorldView, times: BeatTimes, checks: BeatChecks): FindIndex {
    const beats = [...view.placed, ...view.unplaced];
    const order = beats.map((b) => b.id);
    const hay = new Map<string, string>();
    const byPerson = new Map<string, Set<string>>();
    const byTag = new Map<string, Set<string>>();
    const byScene = new Map<string, Set<string>>();
    const byPlace = new Map<string, Set<string>>();
    const byStatus = new Map<FindStatus, Set<string>>();
    for (const s of Object.keys(FIND_STATUS_LABEL) as FindStatus[]) byStatus.set(s, new Set());
    for (const b of beats) {
        const scene = b.sceneId ? idx.sceneById.get(b.sceneId) : undefined;
        const tagNames = b.tags.map((t) => idx.tagById.get(t)?.name ?? "");
        hay.set(b.id, [b.text, b.description ?? "", scene?.title ?? "", scene?.place ?? "", ...b.participants, ...tagNames].join("\n").toLowerCase());
        for (const p of b.participants) bucket(byPerson, p, b.id);
        for (const t of b.tags) bucket(byTag, t, b.id);
        if (scene) {
            bucket(byScene, scene.id, b.id);
            if (scene.place) bucket(byPlace, scene.place, b.id);
        }
        for (const s of statusesOf(idx, b)) byStatus.get(s)!.add(b.id);
    }
    const byProblem = new Map<FindProblem, Set<string>>([
        ["time", new Set(checks.timeConflicts.flatMap((c) => c.beatIds))],
        ["unlinked", new Set(checks.unlinked)],
        ["dangling", new Set(checks.dangling)],
        ["unplaced", new Set(view.unplaced.map((b) => b.id))],
        ["rootless", new Set(checks.rootless)],
    ]);
    const problemsOf = new Map<string, FindProblem[]>();
    for (const p of PROBLEM_ORDER) for (const id of byProblem.get(p)!) (problemsOf.get(id) ?? problemsOf.set(id, []).get(id)!).push(p);
    const ranked = <T>(map: Map<string, Set<string>>, f: (id: string, count: number) => T) =>
        [...map.entries()].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0], "zh")).map(([id, set]) => f(id, set.size));
    return {
        worldId: view.worldId,
        view,
        times,
        order,
        orderOf: new Map(order.map((id, i) => [id, i])),
        hay,
        byPerson,
        byTag,
        byScene,
        byPlace,
        byStatus,
        byProblem,
        problemsOf,
        people: ranked(byPerson, (id, count) => ({id, count})),
        tags: idx.state.tags.filter((t) => byTag.has(t.id)).map((t) => ({id: t.id, name: t.name, count: byTag.get(t.id)!.size})),
        scenes: ranked(byScene, (id, count) => ({id, title: idx.sceneById.get(id)?.title ?? id, count})),
        places: ranked(byPlace, (id, count) => ({id, count})),
        anchor: dayOneTick(idx),
        cache: new Map(),
    };
}

/** 一枚芯片命中的拍（这条世界线上）。 */
export function chipSet(index: FindIndex, chip: FindChip): ReadonlySet<string> {
    const empty: ReadonlySet<string> = new Set();
    switch (chip.kind) {
        case "person":
            return index.byPerson.get(chip.id) ?? empty;
        case "tag":
            return index.byTag.get(chip.id) ?? empty;
        case "scene":
            return index.byScene.get(chip.id) ?? empty;
        case "place":
            return index.byPlace.get(chip.id) ?? empty;
        case "status":
            return index.byStatus.get(chip.id) ?? empty;
        case "problem":
            return index.byProblem.get(chip.id) ?? empty;
        case "time":
        case "range": {
            const key = chipKey(chip);
            const hit = index.cache.get(key);
            if (hit) return hit;
            let set: Set<string>;
            if (chip.kind === "time") {
                const r = during(index.times.network, chip.lo, chip.hi);
                set = new Set([...r.sure, ...r.maybe].filter((id) => index.orderOf.has(id)));
                index.cache.set(`${key}#sure`, new Set(r.sure.filter((id) => index.orderOf.has(id))));
            } else {
                set = index.view.byId.has(chip.beatId) ? new Set(causalLayers(index.view, chip.beatId, chip.dir, chip.depth).beatIds) : new Set();
                set.delete(chip.beatId);
            }
            index.cache.set(key, set);
            return set;
        }
    }
}

/** 时间芯片里一定在这一段里的拍（`chipSet` 是一定的加可能的）。 */
export function chipSureSet(index: FindIndex, chip: FindChip & {readonly kind: "time"}): ReadonlySet<string> {
    chipSet(index, chip);
    return index.cache.get(`${chipKey(chip)}#sure`) ?? new Set();
}

export interface FindMatch {
    /** 命中的拍，按 {@link FindIndex.order}。 */
    readonly ids: readonly string[];
    readonly set: ReadonlySet<string>;
    /** 命中里只是“可能”在时间条件那一段里的（算出的范围比那一段宽，只是有交集）；没有时间条件时为空。 */
    readonly maybe: ReadonlySet<string>;
    /** 全文的词（小写），列表里高亮用。 */
    readonly words: readonly string[];
}

export const findWords = (text: string) => text.trim().toLowerCase().split(/\s+/u).filter(Boolean);

/** 按条件找：同一类“或”（{@link FindQuery.allOf} 里的类“且”），不同类“且”，再要全文的每个词都出现。没有条件时为空。 */
export function matchFind(index: FindIndex, query: FindQuery): FindMatch {
    const words = findWords(query.text);
    if (query.chips.length === 0 && words.length === 0) return {ids: [], set: new Set(), maybe: new Set(), words};
    const byKind = new Map<FindKind, FindChip[]>();
    for (const c of query.chips) (byKind.get(c.kind) ?? byKind.set(c.kind, []).get(c.kind)!).push(c);
    const tests: ((id: string) => boolean)[] = [];
    // 每一类的候选上界：“或”是几枚的并集，“且”取最小的那枚；从最小的上界起步，不必每次扫全书
    let seed: ReadonlySet<string> | null = null;
    for (const [kind, chips] of byKind) {
        const sets = chips.map((c) => chipSet(index, c));
        const all = query.allOf.includes(kind);
        tests.push(all ? (id) => sets.every((s) => s.has(id)) : (id) => sets.some((s) => s.has(id)));
        const bound = all ? sets.reduce((a, b) => (a.size <= b.size ? a : b)) : sets.length === 1 ? sets[0]! : new Set(sets.flatMap((s) => [...s]));
        if (!seed || bound.size < seed.size) seed = bound;
    }
    for (const w of words) tests.push((id) => index.hay.get(id)!.includes(w));
    const pool: readonly string[] = seed ? [...seed].sort((a, b) => (index.orderOf.get(a) ?? 0) - (index.orderOf.get(b) ?? 0)) : index.order;
    const ids = pool.filter((id) => index.orderOf.has(id) && tests.every((t) => t(id)));
    // 时间条件只靠“可能”满足的：同一类“或”时没有一枚一定命中，“且”时有一枚不是一定命中
    const timeChips = byKind.get("time") as (FindChip & {readonly kind: "time"})[] | undefined;
    const maybe = new Set<string>();
    if (timeChips) {
        const sure = timeChips.map((c) => chipSureSet(index, c));
        const allOf = query.allOf.includes("time");
        for (const id of ids) if (!(allOf ? sure.every((s) => s.has(id)) : sure.some((s) => s.has(id)))) maybe.add(id);
    }
    return {ids, set: new Set(ids), maybe, words};
}

// ---------------------------------------------------------------------------
// 时间条件：字 → nb-time 的范围
// ---------------------------------------------------------------------------

/**
 * 从查找框的字里认出一个时间：“第 42 天”“第 40 到 45 天”“2025.4”“2025.4.19”“2025 年4月”“2025 年”，与英文的“day 42”“day 40 to 45”；`bare` 时单独一个数也当
 * “第 N 天”（打“42”就建议“第 42 天”）。给出芯片与它在字里占的那一段（选了建议以后从框里删掉）。
 */
export function parseFindTime(idx: BeatIndex, anchor: number | null, text: string, bare: boolean): {readonly chip: FindChip; readonly source: string} | null {
    const tpd = idx.compiled.ticksPerDay;
    const day = (n: number) => (anchor === null || n < 1 ? null : {lo: anchor + (n - 1) * tpd, hi: anchor + n * tpd - 1});
    const span = /第\s*(\d+)\s*天?\s*(?:到|至|~|-|—)\s*第?\s*(\d+)\s*天|days?\s+(\d+)\s*(?:to|~|-|–)\s*(?:day\s+)?(\d+)/iu.exec(text);
    if (span) {
        const from = span[1] ?? span[3]!;
        const to = span[2] ?? span[4]!;
        const a = day(Number(from));
        const b = day(Number(to));
        if (a && b && a.lo <= b.hi) return {chip: {kind: "time", id: bt("dayTo", {from, to}), lo: a.lo, hi: b.hi}, source: span[0]};
    }
    const one = /第\s*(\d+)\s*天|\bday\s+(\d+)/iu.exec(text);
    if (one) {
        const n = one[1] ?? one[2]!;
        const r = day(Number(n));
        if (r) return {chip: {kind: "time", id: bt("day", {n}), ...r}, source: one[0]};
    }
    const date = /(\d{3,4})\s*(?:年|[./-])\s*(\d{1,2})\s*(?:月|[./-])?\s*(?:(\d{1,2})\s*日?)?/u.exec(text);
    if (date) {
        const months = idx.compiled.calendar.months;
        const m = months[Number(date[2]) - 1];
        if (m) {
            const parts = {year: Number(date[1]), month: m.id, ...(date[3] ? {day: Number(date[3])} : {})};
            const r = dateRange(idx.compiled, parts);
            if (!("invalid" in r)) return {chip: {kind: "time", id: date[3] ? `${date[1]}.${date[2]}.${date[3]}` : `${date[1]}.${date[2]}`, lo: r.lo, hi: r.hi}, source: date[0]};
        }
    }
    const year = /(\d{3,4})\s*年/u.exec(text);
    if (year) {
        const r = dateRange(idx.compiled, {year: Number(year[1])});
        if (!("invalid" in r)) return {chip: {kind: "time", id: bt("year", {year: year[1]}), lo: r.lo, hi: r.hi}, source: year[0]};
    }
    if (bare) {
        const n = /^\d{1,4}$/u.exec(text.trim());
        const r = n ? day(Number(n[0])) : null;
        if (n && r) return {chip: {kind: "time", id: bt("day", {n: n[0]}), ...r}, source: n[0]};
    }
    return null;
}

// ---------------------------------------------------------------------------
// 打字时的建议
// ---------------------------------------------------------------------------

export interface FindSuggestion {
    readonly key: string;
    readonly chip: FindChip;
    readonly label: string;
    /** 右边的数：这一条单独命中几拍（这条世界线上）。 */
    readonly count: number;
    /** 时间：其中只是“可能”在这一段里的几拍。 */
    readonly maybe?: number;
    /** 选了以后从框里删掉的那一段字。 */
    readonly source: string;
    /** 字正好就是它（“未写”“第 42 天”）：打开建议时先高亮它，回车就选它。 */
    readonly exact: boolean;
}

export interface FindSuggestionGroup {
    readonly kind: FindKind;
    readonly items: readonly FindSuggestion[];
}

const PER_KIND = 3;

/**
 * 打字时的建议，分好类，每类最多三条，带单独的命中数。字按空格分成词，每个词各自找人物、标签、场、地点、状态与问题；整句另认
 * 时间；选中了一拍时“上游”“下游”给范围。框里是空的时给状态与问题（作者最常问的两类，不用记叫法）。已经在框里的芯片不再建议。
 */
export function findSuggestions(idx: BeatIndex, index: FindIndex, query: FindQuery, selectedId: string | null): FindSuggestionGroup[] {
    const have = new Set(query.chips.map(chipKey));
    const groups = new Map<FindKind, FindSuggestion[]>();
    const add = (chip: FindChip, label: string, source: string, exact: boolean) => {
        const key = chipKey(chip);
        if (have.has(key)) return;
        const list = groups.get(chip.kind) ?? groups.set(chip.kind, []).get(chip.kind)!;
        if (list.some((s) => s.key === key) || list.length >= PER_KIND) return;
        const count = chipSet(index, chip).size;
        if (count === 0 && chip.kind !== "time") return;
        const maybe = chip.kind === "time" ? count - chipSureSet(index, chip).size : 0;
        list.push({key, chip, label, count, source, exact, ...(maybe > 0 ? {maybe} : {})});
    };
    const text = query.text.trim();
    const tokens = text.split(/\s+/u).filter(Boolean);
    if (tokens.length === 0) {
        for (const s of ["unwritten", "idea", "untold", "retold"] as const) add({kind: "status", id: s}, FIND_STATUS_LABEL[s], "", false);
        for (const p of PROBLEM_ORDER) add({kind: "problem", id: p}, PROBLEM_LABEL[p], "", false);
    }
    const time = text ? parseFindTime(idx, index.anchor, text, tokens.length === 1) : null;
    if (time) add(time.chip, time.chip.id, time.source, time.source.trim() === text);
    for (const raw of tokens) {
        const t = raw.toLowerCase();
        for (const p of index.people) if (p.id.toLowerCase().includes(t)) add({kind: "person", id: p.id}, p.id, raw, false);
        for (const g of index.tags) if (g.name.toLowerCase().includes(t)) add({kind: "tag", id: g.id}, g.name, raw, false);
        for (const s of index.scenes) if (s.title.toLowerCase().includes(t)) add({kind: "scene", id: s.id}, s.title, raw, false);
        for (const p of index.places) if (p.id.toLowerCase().includes(t)) add({kind: "place", id: p.id}, p.id, raw, false);
        for (const s of Object.keys(STATUS_ALIASES) as FindStatus[]) {
            const hit = STATUS_ALIASES[s].find((a) => a.includes(t));
            if (hit) add({kind: "status", id: s}, FIND_STATUS_LABEL[s], raw, STATUS_ALIASES[s].includes(text.toLowerCase()));
        }
        for (const p of PROBLEM_ORDER) {
            const hit = PROBLEM_ALIASES[p].find((a) => a.includes(t));
            if (hit) add({kind: "problem", id: p}, PROBLEM_LABEL[p], raw, PROBLEM_ALIASES[p].includes(text.toLowerCase()));
        }
        if (selectedId && index.view.byId.has(selectedId) && (raw === "上游" || raw === "下游" || raw === "上" || raw === "下" || t === "upstream" || t === "downstream")) {
            const dir: CausalDirection = raw.startsWith("上") || t === "upstream" ? "up" : "down";
            for (const depth of [1, 2, 3]) {
                const chip = rangeChip(selectedId, dir, depth);
                const t2 = chipText(idx, chip);
                add(chip, `${t2.value} ${t2.kind}`, raw, false);
            }
        }
    }
    if (tokens.length === 0 && selectedId && index.view.byId.has(selectedId)) {
        for (const dir of ["up", "down"] as const) {
            const chip = rangeChip(selectedId, dir, 3);
            const t2 = chipText(idx, chip);
            add(chip, `${t2.value} ${t2.kind}`, "", false);
        }
    }
    const order: FindKind[] = tokens.length === 0 ? ["status", "problem", "range"] : ["time", "status", "problem", "person", "tag", "scene", "place", "range"];
    return order.flatMap((kind) => {
        const items = groups.get(kind);
        return items && items.length > 0 ? [{kind, items}] : [];
    });
}

/** 选了一条建议：加芯片，把它占的那一段字从框里删掉。 */
export function applySuggestion(query: FindQuery, s: FindSuggestion): FindQuery {
    const next = addChip(query, s.chip);
    const text = s.source ? query.text.replace(s.source, " ").replace(/\s+/gu, " ").trim() : query.text;
    return {...next, text};
}

// ---------------------------------------------------------------------------
// 结果：按场分组、写分布
// ---------------------------------------------------------------------------

export interface HitGroup {
    readonly key: string;
    readonly sceneId: string | null;
    /** 组头：场名；没归场的写“没归场”，没先后的写“没排先后”。 */
    readonly title: string;
    readonly place: string;
    /** 这一组的时间（从最早到最晚）；没有时间为空串。 */
    readonly time: string;
    readonly ids: readonly string[];
}

/** 两段时间写成一段（标尺的写法：到天为止）。 */
function spanLabel(idx: BeatIndex, anchor: number | null, lo: number, hi: number): string {
    return Number.isFinite(lo) && Number.isFinite(hi) ? formatBeatRange(idx, lo, hi, anchor, false).ruler : "";
}

function timeSpanOf(idx: BeatIndex, index: FindIndex, ids: readonly string[]): string {
    let lo = Number.POSITIVE_INFINITY;
    let hi = Number.NEGATIVE_INFINITY;
    for (const id of ids) {
        const t = index.times.byBeat.get(id);
        if (t?.lo === undefined || t.hi === undefined || !Number.isFinite(t.lo) || !Number.isFinite(t.hi)) continue;
        lo = Math.min(lo, t.lo);
        hi = Math.max(hi, t.hi);
    }
    return spanLabel(idx, index.anchor, lo, hi);
}

/**
 * 结果按场分组：一场的几拍进它的组（组排在这一场第一条命中的位置）；没归场的连着的几拍一组；没先后的拍最后一组。组里按先后。
 */
export function groupHits(idx: BeatIndex, index: FindIndex, ids: readonly string[]): HitGroup[] {
    const groups: {key: string; sceneId: string | null; title: string; place: string; ids: string[]}[] = [];
    const byScene = new Map<string, (typeof groups)[number]>();
    let loose: (typeof groups)[number] | null = null;
    let unplaced: (typeof groups)[number] | null = null;
    for (const id of ids) {
        const b = index.view.byId.get(id);
        if (!b) continue;
        if (b.at === null) {
            if (!unplaced) groups.push((unplaced = {key: "unplaced", sceneId: null, title: bt("noOrder"), place: "", ids: []}));
            unplaced.ids.push(id);
            continue;
        }
        if (b.sceneId) {
            loose = null;
            let g = byScene.get(b.sceneId);
            if (!g) {
                const scene = idx.sceneById.get(b.sceneId);
                g = {key: `scene:${b.sceneId}`, sceneId: b.sceneId, title: scene?.title ?? b.sceneId, place: scene?.place ?? "", ids: []};
                byScene.set(b.sceneId, g);
                groups.push(g);
            }
            g.ids.push(id);
            continue;
        }
        if (!loose) groups.push((loose = {key: `loose:${id}`, sceneId: null, title: bt("notInAScene"), place: "", ids: []}));
        loose.ids.push(id);
    }
    // 没先后的那一组总在最后
    groups.sort((a, b) => Number(a.key === "unplaced") - Number(b.key === "unplaced"));
    return groups.map((g) => ({...g, time: timeSpanOf(idx, index, g.ids)}));
}

/** 结果顶上的分布：“52 拍 · 14 场 · 第 23 到 66 天”。 */
export function hitSummary(idx: BeatIndex, index: FindIndex, ids: readonly string[], maybe: ReadonlySet<string> = new Set()): string {
    const scenes = new Set(ids.map((id) => index.view.byId.get(id)?.sceneId).filter(Boolean)).size;
    const time = timeSpanOf(idx, index, ids);
    // 有时间条件时一定、可能分开写（第 42 天：一定 3 拍、可能 1 拍）
    const count = maybe.size > 0 ? bt("certainPossible", {value: ids.length - maybe.size, size: maybe.size}) : bt("beats", {count: ids.length});
    return [count, scenes > 0 ? bt("scenes", {count: scenes}) : "", time].filter(Boolean).join(" · ");
}

// ---------------------------------------------------------------------------
// 大纲：全书目录
// ---------------------------------------------------------------------------

export interface OutlineItem {
    readonly key: string;
    readonly kind: "scene" | "beat";
    /** 跳过去时落在哪一拍（一场取第一拍）。 */
    readonly beatId: string;
    /** 图上的节点（块或拍卡），给“视野里的几项”用。 */
    readonly nodeId: string;
    readonly title: string;
    readonly place: string;
    readonly beats: number;
    readonly unwritten: number;
    readonly problems: number;
}

export interface OutlineGroup {
    readonly key: string;
    readonly title: string;
    readonly meta: string;
    readonly items: readonly OutlineItem[];
}

/** 没有时间的书每几列一组。 */
export const OUTLINE_COLUMNS = 20;

/**
 * 大纲：按先后列全书。有时间的书按标尺的时间段分组（一段里没写时间的几列跟着前一段）；没有时间的书（霜钟录）每
 * {@link OUTLINE_COLUMNS} 列一组，组名取组里第一场。组里按列列出场（块）与没归场的拍（拍卡）；没先后的拍最后一组。
 */
export function buildOutline(
    idx: BeatIndex,
    view: BeatWorldView,
    columns: BeatColumns,
    nodeOfBeat: ReadonlyMap<string, string>,
    ruler: readonly RulerSegment[],
    problemsOf: ReadonlyMap<string, readonly FindProblem[]>,
): OutlineGroup[] {
    const counted = (id: string) => (problemsOf.get(id) ?? []).some((p) => PROBLEM_COUNTED[p]);
    const itemOf = (nodeId: string, beatIds: readonly string[]): OutlineItem => {
        const first = view.byId.get(beatIds[0]!)!;
        const scene = first.sceneId && nodeId !== first.id ? idx.sceneById.get(first.sceneId) : undefined;
        return {
            key: nodeId,
            kind: scene ? "scene" : "beat",
            beatId: first.id,
            nodeId,
            title: scene?.title ?? first.text,
            place: scene?.place ?? "",
            beats: beatIds.length,
            unwritten: beatIds.filter((id) => beatLook(idx, view.byId.get(id)!) !== "written").length,
            problems: beatIds.filter(counted).length,
        };
    };
    // 每列里的节点，按节点第一次出现的列
    const nodeBeats = new Map<string, string[]>();
    const colNodes: string[][] = columns.columns.map((c) => {
        const out: string[] = [];
        for (const id of c.beatIds) {
            if (!view.byId.has(id)) continue;
            const nodeId = nodeOfBeat.get(id) ?? id;
            const list = nodeBeats.get(nodeId);
            if (list) list.push(id);
            else {
                nodeBeats.set(nodeId, [id]);
                out.push(nodeId);
            }
        }
        return out;
    });
    const segOfCol = new Map<number, RulerSegment>();
    for (const seg of ruler) for (let c = seg.start; c <= seg.end; c += 1) segOfCol.set(c, seg);
    const groups: {key: string; title: string; nodes: string[]}[] = [];
    let cur: (typeof groups)[number] | null = null;
    colNodes.forEach((nodes, c) => {
        if (ruler.length > 0) {
            const seg = segOfCol.get(c);
            if (seg && (!cur || cur.key !== seg.key)) groups.push((cur = {key: seg.key, title: seg.label, nodes: []}));
            else if (!cur) groups.push((cur = {key: "head", title: bt("start"), nodes: []}));
        } else if (c % OUTLINE_COLUMNS === 0) groups.push((cur = {key: `cols${c}`, title: "", nodes: []}));
        cur!.nodes.push(...nodes);
    });
    const out: OutlineGroup[] = [];
    for (const g of groups) {
        if (g.nodes.length === 0) continue;
        const items = g.nodes.map((n) => itemOf(n, nodeBeats.get(n)!));
        const scenes = items.filter((i) => i.kind === "scene").length;
        const beats = items.reduce((s, i) => s + i.beats, 0);
        const firstScene = items.find((i) => i.kind === "scene") ?? items[0]!;
        out.push({key: g.key, title: g.title || bt("from", {title: firstScene.title}), meta: [scenes > 0 ? bt("scenes", {count: scenes}) : "", bt("beats", {count: beats})].filter(Boolean).join(" · "), items});
    }
    if (view.unplaced.length > 0) {
        out.push({key: "unplaced", title: bt("noOrder"), meta: bt("beats", {count: view.unplaced.length}), items: view.unplaced.map((b) => itemOf(b.id, [b.id]))});
    }
    return out;
}

// ---------------------------------------------------------------------------
// 检查：检查与没先后合成一份清单
// ---------------------------------------------------------------------------

export interface ProblemItem {
    /** `类:拍`（时间打架是 `time:序号`）。 */
    readonly key: string;
    readonly problem: FindProblem;
    /** 跳过去时选中哪一拍。 */
    readonly beatId: string;
    /** 时间打架：涉及的几拍（按先后）与几条说法的原话。 */
    readonly conflict?: TimeConflictItem;
}

export interface ProblemSection {
    readonly problem: FindProblem;
    readonly items: readonly ProblemItem[];
}

export function buildProblemSections(view: BeatWorldView, checks: BeatChecks): ProblemSection[] {
    const single = (problem: FindProblem, ids: readonly string[]) => ids.map((id): ProblemItem => ({key: `${problem}:${id}`, problem, beatId: id}));
    const lists: Record<FindProblem, ProblemItem[]> = {
        time: checks.timeConflicts.map((c, i) => ({key: `time:${i}`, problem: "time", beatId: c.beatIds[0] ?? "", conflict: c})),
        unlinked: single("unlinked", checks.unlinked),
        dangling: single("dangling", checks.dangling),
        unplaced: single("unplaced", view.unplaced.map((b) => b.id)),
        rootless: single("rootless", checks.rootless),
    };
    return PROBLEM_ORDER.map((problem) => ({problem, items: lists[problem]}));
}
