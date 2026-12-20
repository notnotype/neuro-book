/**
 * 一次转换里全书只定一次的表（docs/specs/canon/conversion.md 输出 5、8、9、10）：先后键、讲述在章里第几、剧情线到标签的对应、
 * 补上的讲述的 id。
 *
 * 逐条修订换算时只查这些表、不再改它们，所以同一个对象在哪一条修订里换算都得到同一个键、同一个编号，修订里记下的改动才只有作者
 * 当时真正改的那些。表先按最后的状态定（历史上曾有过的排在后面），因为读者看到的只有最后的状态。
 */

import {compareIds, IdAllocator, keysBetween, TellingLocator} from "@notnotype/nb-canon";
import type {ChapterOrder, Telling} from "@notnotype/nb-canon";

import {RECORD_IDS} from "nbook/plugins/plot/shared/declarations";

import {applyRevision, compareOldRanks, emptyState, oldRank, OldLogProblem} from "./format2";
import type {OldChange, OldEntry, OldLog, OldRank, OldState, Placement} from "./format2";
import {MarkRefs} from "./mark-refs";

/** 剧情线条目的种类（v0.20.1 的内置种类名）。 */
export const PLOTLINE = "剧情线";

export interface LabelPlan {
    readonly id: string;
    /** 剧情线条目最后不再保留；为 false 时另留作普通条目，`reasons` 是原因。历史上有过标签装不下的内容时，到它变成只有名字的那次修订才去掉。 */
    readonly dropEntry: boolean;
    readonly reasons: readonly string[];
    readonly color: string;
}

const slotOf = (id: string, at: Placement): string => `${id}\u0000${JSON.stringify(at.kind === "prehistory" ? [0, at.order] : at.kind === "chapter" ? [1, at.chapter, at.key] : [2])}`;

/** 一条讲述的一种写法：`at` 是正文里的发生点，没有时按所讲的拍的 `rank` 排。 */
interface Noted {
    readonly telling: Telling;
    readonly rank: OldRank | null;
    readonly at: {readonly paragraph: number; readonly offset: number} | null;
}

export class Layout {
    /** 最后一条修订之后的旧世界。 */
    readonly final: OldState = emptyState();
    readonly createdAt = new Map<string, number>();
    /** 剧情变更是哪一次请求写下的：补上的手记讲述要一个锚点。 */
    readonly requestOf = new Map<string, string>();
    readonly labels = new Map<string, LabelPlan>();
    readonly markRefs = new MarkRefs();
    readonly #ids = new IdAllocator();
    readonly #slots = new Map<string, OldRank>();
    readonly #finalKey = new Map<string, string>();
    /** 全书的先后：每个“剧情变更加安放”一格。挪动因果倒置时改它。 */
    #sequence: string[] = [];
    #keys = new Map<string, string>();
    readonly #locator: TellingLocator;
    readonly #located = new Map<string, {readonly paragraph: number; readonly offset: number} | null>();
    /** 编过号与等着编号的讲述，按写法。 */
    readonly #noted = new Map<string, Noted>();
    readonly #numbers = new Map<string, number>();
    #unnumbered = false;
    readonly #added = new Map<string, string>();

    constructor(log: OldLog, readonly order: ChapterOrder, chapterText: (chapter: string) => string | undefined, colors: readonly string[]) {
        this.#locator = new TellingLocator(chapterText, () => order);
        const mentions = new Map<string, Set<string>>();
        const lined = new Set<string>();
        for (const segment of log.segments) for (const [index, revision] of segment.revisions.entries()) {
            let touched: ReturnType<typeof applyRevision>;
            try {
                touched = applyRevision(this.final, revision);
            } catch (error) {
                throw new OldLogProblem("log-invalid", error instanceof Error ? error.message : String(error), segment.name, index + 1);
            }
            this.markRefs.learn(revision, touched.map(({kind, id}) => ({kind, value: (this.final[kind] as ReadonlyMap<string, unknown>).get(id)})));
            // 有的对象只在发号表里出现过（同一次写入里又没了）：它的号也不能再发。
            for (const id of Object.values(revision.idMap ?? {})) this.#ids.observe(id);
            for (const {kind, id} of touched) {
                if (!this.createdAt.has(id)) this.createdAt.set(id, revision.version);
                this.#ids.observe(id);
                const value = (this.final[kind] as ReadonlyMap<string, unknown>).get(id);
                this.#scan(value, kind, id, mentions);
                if (kind !== "change" || value === undefined) continue;
                const change = value as OldChange;
                if (!this.requestOf.has(id)) this.requestOf.set(id, revision.requestId);
                for (const line of change.lines) lined.add(line);
                const rank = oldRank(order, change.at, this.createdAt.get(id)!, id);
                if (rank !== null) this.#slots.set(slotOf(id, change.at), rank);
            }
        }
        for (const change of this.final.change.values()) {
            const slot = slotOf(change.id, change.at);
            if (this.#slots.has(slot)) this.#finalKey.set(change.id, slot);
        }
        this.resetOrder();
        this.#planLabels(lined, mentions, colors);
    }

    /** 记下对象里出现的号（发新号不与它们重复），与哪些条目被哪些对象提到。 */
    #scan(value: unknown, kind: string, id: string, mentions: Map<string, Set<string>>): void {
        const owner = `${kind}:${id}`;
        const walk = (item: unknown, key: string): void => {
            if (typeof item === "string") {
                if (key === "id") this.#ids.observe(item);
                for (const [token] of item.matchAll(/(?<![\p{L}\p{N}_])e\d+(?![\p{L}\p{N}_])/gu)) {
                    if (kind === "entry" && token === id) continue;
                    const owners = mentions.get(token);
                    if (owners === undefined) mentions.set(token, new Set([owner]));
                    else owners.add(owner);
                }
            } else if (Array.isArray(item)) for (const part of item) walk(part, "");
            else if (item !== null && typeof item === "object") for (const [inner, part] of Object.entries(item)) {
                // 拍上的剧情线换成标签引用，不算对条目的引用。
                if (kind === "change" && key === "" && inner === "lines" && item === value) continue;
                walk(inner, "");
                walk(part, inner);
            }
        };
        walk(value, "");
    }

    /* ---------- 先后 ---------- */

    /** 回到旧全序，丢掉挪动过的。 */
    resetOrder(): void {
        this.#sequence = [...this.#slots].sort((a, b) => compareOldRanks(a[1], b[1])).map(([slot]) => slot);
        this.rekey();
    }

    /** 按 `#sequence` 一次生成全书的键。 */
    rekey(): void {
        const keys = keysBetween(null, null, this.#sequence.length);
        if (keys === "order-exhausted") throw new Error("先后键排不下");
        this.#keys = new Map(this.#sequence.map((slot, index) => [slot, keys[index]!]));
    }

    /** 一条剧情变更在这个安放上的先后键；没有位置的是 undefined。 */
    keyOf(change: OldChange): string | undefined {
        return this.#keys.get(slotOf(change.id, change.at));
    }

    rankOf(change: OldChange): OldRank | null {
        return this.#slots.get(slotOf(change.id, change.at)) ?? null;
    }

    /** 最后的状态里每条变更在全书先后里的下标。 */
    positions(): Map<string, number> {
        const index = new Map(this.#sequence.map((slot, position) => [slot, position]));
        return new Map([...this.#finalKey].map(([id, slot]) => [id, index.get(slot)!]));
    }

    /** 把 `ids`（按现在的先后）整体挪到 `anchor` 紧后面。 */
    moveAfter(ids: readonly string[], anchor: string): void {
        const moved = ids.map((id) => this.#finalKey.get(id)!);
        const gone = new Set(moved);
        const rest = this.#sequence.filter((slot) => !gone.has(slot));
        rest.splice(rest.indexOf(this.#finalKey.get(anchor)!) + 1, 0, ...moved);
        this.#sequence = rest;
    }

    /* ---------- 讲述 ---------- */

    locate(telling: Telling): {readonly paragraph: number; readonly offset: number} | null {
        if (telling.source !== "chapter") return null;
        // 正文在一次转换里不变，同一句只找一次。
        const key = JSON.stringify([telling.chapter, telling.quote, telling.nth]);
        let at = this.#located.get(key);
        if (at === undefined) {
            const located = this.#locator.locate(telling);
            this.#located.set(key, (at = located.kind === "found" ? located.occurrence : null));
        }
        return at;
    }

    /** 一条变更自己的讲述里第一处能定位的正文讲述。 */
    firstLocated(told: readonly Telling[]): Telling | undefined {
        return told
            .flatMap((telling) => {
                const at = this.locate(telling);
                return at === null ? [] : [{telling, chapter: this.order.index(telling.chapter!)!, at}];
            })
            .sort((a, b) => a.chapter - b.chapter || a.at.paragraph - b.at.paragraph || a.at.offset - b.at.offset || compareIds(a.telling.id, b.telling.id))[0]?.telling;
    }

    /**
     * 给讲述在各章里编号（输出 9）：在开头写下的、能定位的正文讲述按发生点、其余按所讲的拍的旧全序、在末尾写下的。历史上有过的写法也占
     * 一个号：还原把它带回来时，它落在自己原来的地方，而不是全章末尾，否则别的拍会被当成预叙、从此少算。
     */
    numberTellings(): void {
        this.#numbers.clear();
        this.#unnumbered = false;
        const chapters = new Map<string, ({readonly key: string} & Noted)[]>();
        for (const [key, item] of this.#noted) {
            const list = chapters.get(item.telling.chapter!) ?? [];
            list.push({key, ...item});
            chapters.set(item.telling.chapter!, list);
        }
        for (const list of chapters.values()) {
            const group = ({telling, at}: Noted): number => (telling.edge === "start" ? 0 : telling.edge === "end" ? 3 : at !== null ? 1 : 2);
            list.sort((a, b) => group(a) - group(b)
                || (a.at !== null && b.at !== null ? a.at.paragraph - b.at.paragraph || a.at.offset - b.at.offset : 0)
                || (a.at === null && b.at === null ? (a.rank === null ? (b.rank === null ? 0 : 1) : b.rank === null ? -1 : compareOldRanks(a.rank, b.rank)) : 0)
                || compareIds(a.telling.id, b.telling.id));
            for (const [index, {key}] of list.entries()) this.#numbers.set(key, index + 1);
        }
    }

    /** 一条讲述在它那一章里第几。还没编过号的先记下，等下一次 `numberTellings`；这时给的数不作准，`unnumbered` 是 true。 */
    numberOf(telling: Telling, owner: OldChange): number {
        const at = telling.edge === undefined ? this.locate(telling) : null;
        const rank = at === null ? this.rankOf(owner) : null;
        // 位置由它讲的拍定的讲述，拍挪过就另占一个号：还原那次挪动时连同编号一起回去。
        const key = JSON.stringify([telling.id, telling.chapter, telling.edge, at, rank]);
        const number = this.#numbers.get(key);
        if (number !== undefined) return number;
        this.#noted.set(key, {telling, rank, at});
        this.#unnumbered = true;
        return this.#numbers.size + 1;
    }

    get unnumbered(): boolean {
        return this.#unnumbered;
    }

    /** 补上的讲述的 id：同一条变更、同一种补法总是同一个。 */
    addedTelling(change: string, what: string): string {
        const key = `${change}\u0000${what}`;
        let id = this.#added.get(key);
        if (id === undefined) this.#added.set(key, (id = this.#ids.next("t")));
        return id;
    }

    /** 各种对象发到了几号，按前缀。 */
    lastIds(prefixes: readonly string[]): ReadonlyMap<string, number> {
        const peek = this.#ids.clone();
        return new Map(prefixes.map((prefix) => [prefix, Number(peek.next(prefix).slice(prefix.length)) - 1]));
    }

    /* ---------- 剧情线 ---------- */

    /** 每个剧情线条目（与被当作剧情线引用过的条目）对应一个标签；条目留不留见输出 8。 */
    #planLabels(lined: ReadonlySet<string>, mentions: ReadonlyMap<string, ReadonlySet<string>>, colors: readonly string[]): void {
        const plotlines = [...this.createdAt.keys()].filter((id) => lined.has(id) || this.final.entry.get(id)?.type === PLOTLINE).sort(compareIds);
        const reasons = new Map<string, string[]>(plotlines.map((id) => [id, contentOf(this.final.entry.get(id))]));
        // 只被别的同样不保留的剧情线提到的（上级是它）不算被引用；去掉一条可能让另一条也成了“被引用”，所以转到不再变。
        for (let changed = true; changed;) {
            changed = false;
            for (const id of plotlines) {
                if (reasons.get(id)!.length > 0) continue;
                const owners = [...(mentions.get(id) ?? [])].filter((owner) => !(owner.startsWith("entry:") && reasons.get(owner.slice(6))?.length === 0));
                if (owners.length === 0) continue;
                reasons.set(id, [`被 ${owners.slice(0, 5).map((owner) => owner.split(":")[1]!).join("、")}${owners.length > 5 ? ` 等 ${String(owners.length)} 处` : ""} 引用`]);
                changed = true;
            }
        }
        for (const [index, id] of plotlines.entries()) this.labels.set(id, {id: this.#ids.next("p"), dropEntry: reasons.get(id)!.length === 0, reasons: reasons.get(id)!, color: colors[index % colors.length]!});
    }
}

/** 旧版新建剧情线时自带的模块与它的版式。只有它而且一格没填，才算这个条目没有模块数据；作者加的模块，字段声明、版式本身就是内容。 */
const OWN_MODULE = {type: "nbook.canon.plotline", layout: "<PlotlineCard />"};

/** 一个剧情线条目身上标签装不下的内容；没有时是空列表。 */
export function contentOf(entry: OldEntry | undefined): string[] {
    if (entry === undefined) return [];
    if (entry.type !== PLOTLINE) return [`它的种类是“${entry.type}”`];
    const found: string[] = [];
    if (entry.init.summary !== "") found.push("有简介");
    if (entry.init.aliases.length > 0) found.push("有别名");
    if (entry.init.text.some((block) => block.source.trim() !== "")) found.push("有主文字");
    const filled = (value: unknown): boolean => value !== null && value !== undefined && value !== "" && !(Array.isArray(value) && value.length === 0);
    const own = (data: OldEntry["init"]["data"][string]): boolean => data.type === OWN_MODULE.type && (data.layout ?? OWN_MODULE.layout) === OWN_MODULE.layout && (data.declared ?? []).length === 0;
    if (Object.values(entry.init.data).some((data) => !own(data) || Object.values(data.fields).some(filled))) found.push("有模块数据");
    if (entry.sameAs !== undefined) found.push("有本体");
    if (Object.values(entry.retold ?? {}).some((list) => list.length > 0)) found.push("有讲述");
    return found;
}

export const LABEL_KIND = RECORD_IDS.label;
