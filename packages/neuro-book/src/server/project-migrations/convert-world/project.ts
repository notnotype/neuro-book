/**
 * 旧世界某一刻的状态换成新形状（docs/specs/canon/conversion.md 输出 4 到 11）。
 *
 * `Projection` 只看传进来的旧状态与全书只定一次的表（`Layout` 与下面几张公开的表），不记上一次换算的结果：逐条修订换算时，
 * 一条修订的改动就是前后两次换算的差，合并兑现链自然落在当初兑现的那次修订里。
 */

import {compareIds} from "@notnotype/nb-canon";
import type {CausedBy, Check, Decision, Entry, Mark, PluginRecord, Point, StoryChange, Suggestion, Telling} from "@notnotype/nb-canon";

import {MARK_IDS} from "nbook/plugins/plot/shared/declarations";

import {compareOldRanks, lineOf, MAIN} from "./format2";
import type {OldChange, OldCheck, OldEntry, OldKind, OldState, Placement} from "./format2";
import type {Layout} from "./layout";
import {contentOf, LABEL_KIND, PLOTLINE} from "./layout";
import {sentenceOf} from "./sentence";

export interface NewState {
    readonly entry: Map<string, Entry>;
    readonly record: Map<string, PluginRecord>;
    readonly change: Map<string, StoryChange>;
    readonly check: Map<string, Check>;
    readonly decision: Map<string, Decision>;
    readonly suggestion: Map<string, Suggestion>;
}
export type NewKind = keyof NewState;
export const NEW_KINDS: readonly NewKind[] = ["entry", "record", "change", "check", "decision", "suggestion"];

export function emptyNewState(): NewState {
    return {entry: new Map(), record: new Map(), change: new Map(), check: new Map(), decision: new Map(), suggestion: new Map()};
}

/** 兑现链此刻的去向（输出 6）。 */
export interface Links {
    /** 并掉的、被取代的计划 → 留下的那一条（沿链走到底）。 */
    readonly target: ReadonlyMap<string, string>;
    /** 已写的拍 → 并进它的计划。 */
    readonly merged: ReadonlyMap<string, readonly string[]>;
    /** 被取代的计划 → 取代它的计划。 */
    readonly replaced: ReadonlyMap<string, string>;
    /** 拆出它的兑现此刻不算数的计划，转成设想。 */
    readonly idea: ReadonlySet<string>;
}

/** 换算到某一刻时，一拍那时在不在、有没有先后。 */
export type Present = (change: string) => boolean;
/** 找一个点时的两份依据：对象写下的版本，与那一刻有哪些拍。 */
export interface PointScope {
    readonly version: number;
    readonly present: Present;
}

/** 给一条变更补上的、让某一章的开头或末尾读得到它的讲述（输出 10 的最后一条）。 */
export interface Coverage {
    readonly chapter: string;
    readonly edge: "start" | "end";
}

/** 补上的讲述带的话：界面把它显示在讲述那一行，作者认得出不是自己写下的。 */
const ADDED = "从旧版转换时补上：原来算在这一章，按所在的章补记";

const isNode = (mark: Mark): mark is Mark & {foreshadow: string} => mark.kind === MARK_IDS.node && typeof mark.foreshadow === "string";
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export class Projection {
    /** 因为会成环而去掉的前因：`后果\0前因`。 */
    readonly droppedCauses = new Set<string>();
    readonly coverage = new Map<string, Coverage[]>();
    /** 从同时组里拆出来的拍（输出 10）：它与别的拍的“同时”换成“不早于”加“不晚于”，时间不变，先后各算各的。 */
    readonly untied = new Set<string>();
    /** 一个位置换成先后上的点，由最后状态的先后与线视图定；位置没有先后时是 null。还没定时都是初值。 */
    pointFor: (placement: Placement, id: string, scope: PointScope) => Point | null = () => ({kind: "initial"});
    /** 条目的出场放在哪里（输出 11）。 */
    appearsFor: (placement: Placement, entry: string, scope: PointScope) => Point = () => ({kind: "initial"});
    /** 分叉 → 它那条线新的结束点；没有能当结束点的拍时是 null。只列原来的结束点用不了的（输出 6）。 */
    readonly lineEnds = new Map<string, string | null>();
    readonly #linked = new Set<string>();
    /** 最后的状态里被分叉当作切口、触发处、结束点的，与分叉本身：不转设想，否则那条线就没了。 */
    readonly #anchors = new Set<string>();
    /** 悬念的答案知识点 → 那些悬念：已写的拍自己揭示了答案时，不再拿计划的节点顶上（v0.20.1 foreshadowing 输出 3）。 */
    readonly #answers = new Map<string, string[]>();

    constructor(readonly layout: Layout) {
        for (const change of layout.final.change.values()) {
            if (change.fork === undefined) continue;
            for (const id of [change.id, change.fork.cut, change.fork.trigger, change.fork.endAt]) if (id !== undefined) this.#anchors.add(id);
        }
        for (const entry of layout.final.entry.values()) for (const data of Object.values(entry.init.data)) {
            const answer = data.fields["答案"] as {ref?: unknown} | null | undefined;
            if (typeof answer?.ref === "string") this.#answers.set(answer.ref, [...(this.#answers.get(answer.ref) ?? []), entry.id]);
        }
    }

    /** 记下一条有过连接的变更：只有它们要在每条修订上重算去向。 */
    noteLinks(id: string): void {
        this.#linked.add(id);
    }

    links(state: OldState): Links {
        const replaced = new Map<string, string>();
        const fulfilled = new Map<string, string>();
        const idea = new Set<string>();
        for (const id of this.#linked) {
            const change = state.change.get(id);
            if (change === undefined) continue;
            for (const link of change.links) {
                if (link.kind === "splitFrom") {
                    const by = state.change.get(link.by);
                    if (change.kind === "plan" && !(by?.kind === "written" && by.status === "active" && this.layout.rankOf(by) !== null) && !this.#anchors.has(id)) idea.add(id);
                    continue;
                }
                const plan = state.change.get(link.plan);
                if (change.status !== "active" || plan === undefined || plan.kind !== "plan" || plan.status === "undone" || lineOf(plan.at) !== lineOf(change.at)) continue;
                if (link.kind === "replaces" && change.kind === "plan") replaced.set(plan.id, id);
                // 没有先后的（未排章、章已删）旧版不算它兑现了。兑现一条计划分叉的要定义同一条线，否则并掉计划就少了一条线。
                if (link.kind === "fulfills" && change.kind === "written" && this.layout.rankOf(change) !== null && (plan.fork === undefined || plan.fork.line === change.fork?.line)) {
                    const other = fulfilled.get(plan.id);
                    if (other === undefined || this.#later(change, state.change.get(other)!)) fulfilled.set(plan.id, id);
                }
            }
        }
        const merged = new Map<string, string[]>();
        for (const [plan, written] of fulfilled) if (!replaced.has(plan)) merged.set(written, [...(merged.get(written) ?? []), plan]);
        for (const plans of merged.values()) plans.sort(compareIds);
        const next = (id: string): string | undefined => replaced.get(id) ?? fulfilled.get(id);
        const target = new Map<string, string>();
        for (const id of [...replaced.keys(), ...fulfilled.keys()]) {
            // 走过的都记下终点：一条计划改过几百稿时链很长，每次修订又都要重算，从每一稿各走一遍会慢到换算期间丢锁。
            const path = new Set<string>();
            let at = id;
            for (let to = next(at); to !== undefined && !target.has(at) && !path.has(to); to = next(at)) {
                path.add(at);
                at = to;
            }
            const end = target.get(at) ?? at;
            for (const item of path) if (item !== end) target.set(item, end);
        }
        return {target, merged, replaced, idea};
    }

    #later(a: OldChange, b: OldChange): boolean {
        const [left, right] = [this.layout.rankOf(a), this.layout.rankOf(b)];
        return left !== null && (right === null || compareOldRanks(left, right) > 0);
    }

    /** 标注里指着并掉的计划的改指留下的那一拍。 */
    #marked<T extends {readonly marks?: readonly Mark[] | undefined}>(holder: T, links: Links): T {
        if (holder.marks === undefined || links.target.size === 0) return holder;
        const marks = holder.marks.map((mark) => this.layout.markRefs.redirect(mark, links.target));
        return marks.every((mark, index) => mark === holder.marks![index]) ? holder : {...holder, marks};
    }

    /** 一个旧对象在这个状态下换成的新对象（剧情线条目是标签记录与可能留下的条目两个）；不再保留的不在结果里。 */
    project(kind: OldKind, id: string, state: OldState, links: Links): {readonly kind: NewKind; readonly id: string; readonly value: unknown}[] {
        if (kind === "entry") return this.#entry(id, state, links);
        const value = kind === "change" ? this.change(id, state, links)
            : kind === "check" ? this.#check(state.check.get(id), state, links)
            : kind === "decision" ? this.#decision(state.decision.get(id), links)
            : state.suggestion.get(id);
        return value === undefined ? [] : [{kind, id, value}];
    }

    /** 这个旧对象可能换出哪些新对象：比较前后时，没了的也要记。 */
    slots(kind: OldKind, id: string): {readonly kind: NewKind; readonly id: string}[] {
        const label = kind === "entry" ? this.layout.labels.get(id) : undefined;
        return label === undefined ? [{kind, id}] : [{kind, id}, {kind: "record", id: label.id}];
    }

    /** 这个对象的点现在指着哪一拍、最后会指着哪一拍：其中一拍来了、去了都要重算它。 */
    pointTargets(kind: OldKind, id: string, state: OldState, links: Links): string[] {
        const placement = kind === "entry" ? state.entry.get(id)?.appears : kind === "check" ? state.check.get(id)?.place : undefined;
        if (placement === undefined) return [];
        const scope = this.#scope(id, state, links);
        return [scope, {...scope, present: () => true}].flatMap((item) => {
            const point = kind === "entry" ? this.appearsFor(placement, id, item) : this.pointFor(placement, id, item);
            return point === null || point.kind === "initial" ? [] : [point.change];
        });
    }

    #scope(id: string, state: OldState, links: Links): PointScope {
        return {version: this.layout.createdAt.get(id)!, present: (change) => {
            const held = state.change.get(change);
            return held !== undefined && !links.target.has(change) && !links.idea.has(change) && this.layout.keyOf(held) !== undefined;
        }};
    }

    #entry(id: string, state: OldState, links: Links): {readonly kind: NewKind; readonly id: string; readonly value: unknown}[] {
        const old = state.entry.get(id);
        if (old === undefined) return [];
        const label = this.layout.labels.get(id);
        const found: {kind: NewKind; id: string; value: unknown}[] = [];
        if (label !== undefined) {
            const record: PluginRecord = {id: label.id, kind: LABEL_KIND, version: 1, data: {name: labelName(old), color: label.color, hidden: false}, ...(old.deleted === true && old.type === PLOTLINE ? {deleted: true as const} : {})};
            found.push({kind: "record", id: label.id, value: record});
            if (label.dropEntry && contentOf(old).length === 0) return found;
        }
        const {appears, ...rest} = old;
        // 旧版里出场的位置没有先后（未排章、章已删）就一直算没出场；新版没有这种写法，去掉出场会让藏着的条目从第一章露出来。
        const scope = this.#scope(id, state, links);
        const at = appears === undefined ? null : this.appearsFor(appears, id, scope);
        const parent = rest.parent === null || this.layout.labels.get(rest.parent)?.dropEntry !== true ? rest.parent : null;
        const retold = rest.retold === undefined ? {} : {retold: Object.fromEntries(Object.entries(rest.retold).map(([address, list]) => [address, list.map((telling) => this.#marked(telling, links))]))};
        const entry: Entry = {...rest, ...retold, parent, ...(at === null ? {} : {appears: at}), ...(rest.initBasis === undefined ? {} : {initBasis: Object.fromEntries(Object.entries(rest.initBasis).map(([address, basis]) => [address, this.#basis(basis, state, links)]))})};
        found.unshift({kind: "entry", id, value: entry});
        return found;
    }

    /** 依据指着一个不再保留的核对点时，改成估算并写明来由。 */
    #basis<B extends NonNullable<Entry["initBasis"]>[string]>(basis: B, state: OldState, links: Links): B | {kind: "estimate"; note: string} {
        if (basis.kind !== "derived") return basis;
        const check = state.check.get(basis.check);
        return check === undefined || this.#check(check, state, links) !== undefined ? basis : {kind: "estimate", note: "原来由一个核对点推出，那个核对点所在的章已经删除"};
    }

    #check(old: OldCheck | undefined, state: OldState, links: Links): Check | undefined {
        if (old === undefined) return undefined;
        const {place, anchor: oldAnchor, ...rest} = old;
        const anchor = oldAnchor === undefined ? undefined : {...oldAnchor, change: links.target.get(oldAnchor.change) ?? oldAnchor.change};
        const held = anchor === undefined ? undefined : state.change.get(anchor.change);
        const line = lineOf(place);
        // 挂靠与位置各自换：挂靠的那一拍套上时按挂靠核对，撤销了就退回位置。位置所在的章已经删除时，才拿挂靠的那一拍当位置。
        const point: Point | null = this.pointFor(place, old.id, this.#scope(old.id, state, links))
            ?? (anchor !== undefined && held !== undefined && this.layout.keyOf(held) !== undefined ? {kind: anchor.side, change: anchor.change, ...(line === lineOf(held.at) ? {} : {line})} : null);
        return point === null ? undefined : {...rest, told: this.#marked(rest.told, links), place: point, ...(anchor === undefined ? {} : {anchor})};
    }

    #decision(old: Decision | undefined, links: Links): Decision | undefined {
        if (old === undefined) return undefined;
        const seen = new Set<string>();
        const about = old.about.map((item) => {
            if (item.kind === "change") return {...item, id: links.target.get(item.id) ?? item.id};
            const objects = item.kind === "diagnostic" ? item.key.objects : undefined;
            if (item.kind !== "diagnostic" || !Array.isArray(objects)) return item;
            return {...item, key: {...item.key, objects: objects.map((object: {kind?: unknown; id?: unknown}) => (object?.kind === "change" && typeof object.id === "string" ? {...object, id: links.target.get(object.id) ?? object.id} : object))}};
        }).filter((item) => {
            const key = JSON.stringify(item);
            return !seen.has(key) && seen.add(key) !== undefined;
        });
        return {...this.#marked(old, links), about};
    }

    /** 一条剧情变更换成一拍；并掉的、被取代的没有。 */
    change(id: string, state: OldState, links: Links): StoryChange | undefined {
        const old = state.change.get(id);
        if (old === undefined || links.target.has(id)) return undefined;
        const plans = (links.merged.get(id) ?? []).map((plan) => state.change.get(plan)!);
        const {kind, text, at, lines, links: _links, told: _told, causedBy: _causedBy, when: _when, marks, patches, ...rest} = old;
        const {told: allTold, first} = this.#tellings(old, plans);
        const when = this.#statements(old, plans, links, first, new Set(allTold.map((telling) => telling.id)));
        const causedBy = this.causes(old, plans, links).map((change): CausedBy => ({change}));
        const labels = [...new Set([...lines, ...plans.flatMap((plan) => plan.lines)])].flatMap((line) => this.layout.labels.get(line)?.id ?? []);
        const allMarks = [...(this.#marked({marks}, links).marks ?? []), ...(labels.length === 0 ? [] : [{kind: MARK_IDS.labels, version: 1, labels} as Mark])];
        const key = this.layout.keyOf(old);
        const {sentence, description} = sentenceOf(text);
        return {
            ...rest,
            ...(links.idea.has(id) ? {certainty: "idea" as const} : {}),
            ...(kind === "written" ? {booked: true as const} : {}),
            text: sentence,
            ...(description === undefined ? {} : {description}),
            ...(key === undefined ? {} : {at: key}),
            ...(lineOf(at) === MAIN ? {} : {line: lineOf(at)}),
            told: allTold.map((telling) => this.#marked(telling, links)),
            patches: patches.map((patch) => (patch.basis === undefined ? patch : {...patch, basis: this.#basis(patch.basis, state, links)})),
            ...(allMarks.length === 0 ? {} : {marks: allMarks}),
            ...(when.length === 0 ? {} : {when}),
            ...(causedBy.length === 0 ? {} : {causedBy}),
            ...(old.fork === undefined ? {} : {fork: this.#fork(id, old.fork, state, links)}),
        };
    }

    #fork(id: string, old: NonNullable<OldChange["fork"]>, state: OldState, links: Links): NonNullable<StoryChange["fork"]> {
        const {end, endAt, ...fork} = old;
        const redirected = {...fork, cut: links.target.get(fork.cut) ?? fork.cut, ...(fork.trigger === undefined ? {} : {trigger: links.target.get(fork.trigger) ?? fork.trigger})};
        if (endAt === undefined) return {...redirected, ...(end === undefined ? {} : {end})};
        const last = this.lineEnds.get(id);
        if (last === null) return redirected;
        const usable = last !== undefined && state.change.has(last) && !links.target.has(last);
        return {...redirected, ...(end === undefined ? {} : {end}), endAt: usable ? last : links.target.get(endAt) ?? endAt};
    }

    /** 前因（输出 6）：改指并掉的计划，去掉指自己、重复与会成环的；计划的前因里先后更早的并过来。 */
    causes(old: OldChange, plans: readonly OldChange[], links: Links): string[] {
        const found: string[] = [];
        const add = (cause: string) => {
            const to = links.target.get(cause) ?? cause;
            if (to !== old.id && !found.includes(to) && !this.droppedCauses.has(`${old.id}\u0000${to}`)) found.push(to);
        };
        for (const cause of old.causedBy ?? []) add(cause);
        for (const plan of plans) for (const cause of plan.causedBy ?? []) if (this.causeFits(links.target.get(cause) ?? cause, old.id)) add(cause);
        return found;
    }

    /** 计划的前因能不能并给已写的拍：两边都有先后、前因更早。按最后的状态比，历史里先后挪过也得到同一个答案。 */
    causeFits(cause: string, effect: string): boolean {
        const [a, b] = [this.layout.final.change.get(cause), this.layout.final.change.get(effect)];
        if (a === undefined || b === undefined) return false;
        const [left, right] = [this.layout.rankOf(a), this.layout.rankOf(b)];
        return left !== null && right !== null && compareOldRanks(left, right) < 0;
    }

    /** 讲述（输出 6、9、10）：并过来的节点与讲述、补上的讲述，每条给章里第几。`first` 是自己第一处能定位的正文讲述。 */
    #tellings(old: OldChange, plans: readonly OldChange[]): {readonly told: Telling[]; readonly first: Telling | undefined} {
        const first = this.layout.firstLocated(old.told);
        let told: Telling[] = [...old.told];
        if (first === undefined) told.push(...plans.flatMap((plan) => plan.told));
        else {
            const own = new Set(old.told.flatMap((telling) => (telling.marks ?? []).flatMap((mark) => (isNode(mark) ? [mark.foreshadow] : mark.kind === MARK_IDS.reveal && typeof mark.point === "string" ? (this.#answers.get(mark.point) ?? []) : []))));
            const inherited: Mark[] = [];
            for (const mark of plans.flatMap((plan) => plan.told.filter((telling) => telling.source !== "chapter").flatMap((telling) => telling.marks ?? []))) {
                if (isNode(mark) && !own.has(mark.foreshadow) && !inherited.some((other) => same(other, mark))) inherited.push(mark);
            }
            // 计划也可以引着正文：找得到原句的整条带过来，标注还在它自己那一处；旧版兑现以后仍在那里读到它。
            const quoted = plans.flatMap((plan) => plan.told.filter((telling) => this.layout.locate(telling) !== null));
            if (inherited.length > 0) told = told.map((telling) => (telling.id === first.id ? {...telling, marks: [...(telling.marks ?? []), ...inherited]} : telling));
            told.push(...quoted);
        }
        told = this.#supplement(old, told);
        for (const {chapter, edge} of this.coverage.get(old.id) ?? []) if (!told.some((telling) => telling.chapter === chapter && telling.edge === edge)) told.push(this.#edgeTelling(old, chapter, edge));
        return {told: told.map((telling) => (telling.chapter !== undefined && (telling.edge !== undefined || telling.source === "chapter" || telling.source === "outline") ? {...telling, order: this.layout.numberOf(telling, old)} : telling)), first};
    }

    #edgeTelling(old: OldChange, chapter: string, edge: "start" | "end"): Telling {
        return {id: this.layout.addedTelling(old.id, `${edge} ${chapter}`), source: "note", chapter, edge, quote: ADDED, anchor: this.layout.requestOf.get(old.id)!};
    }

    /** 安放在某一章、却没有一条讲在章序里的讲述：照搬会在各章都读不到（输出 10）。 */
    #supplement(old: OldChange, told: Telling[]): Telling[] {
        const {order} = this.layout;
        if (old.at.kind !== "chapter" || !order.has(old.at.chapter)) return told;
        if (told.some((telling) => (telling.source === "chapter" || telling.source === "outline") && telling.chapter !== undefined && order.has(telling.chapter))) return told;
        const {chapter} = old.at;
        if (old.kind === "plan") return [...told, {id: this.layout.addedTelling(old.id, `outline ${chapter}`), source: "outline", chapter, quote: ADDED}];
        const own = told.findIndex((telling) => (telling.source === "ui" || telling.source === "note") && telling.chapter === undefined);
        if (own >= 0) return told.map((telling, index) => (index === own ? {...telling, chapter, edge: "end" as const} : telling));
        return [...told, this.#edgeTelling(old, chapter, "end")];
    }

    /** 时间说法：已写的没有时用计划的；指着并掉的计划的改指，指到自己的去掉；依据是计划的讲述时改指自己的正文讲述。 */
    #statements(old: OldChange, plans: readonly OldChange[], links: Links, first: Telling | undefined, told: ReadonlySet<string>): NonNullable<StoryChange["when"]> {
        const own = old.when ?? [];
        // 叙述只是讲，不能带时间：计划的时间并过来以后，这一拍连一句话都改不了。
        const source = own.length > 0 || old.nature === "narration" ? own : plans.flatMap((plan) => plan.when ?? []);
        return source.flatMap((statement): Statement[] => {
            const basis = own.length === 0 && first !== undefined && statement.basis.kind === "telling" && !told.has(statement.basis.id) ? {kind: "telling" as const, id: first.id} : statement.basis;
            if (statement.kind !== "after" && statement.kind !== "before") return [{...statement, basis}];
            const of = links.target.get(statement.of) ?? statement.of;
            if (of === old.id) return [];
            if (!isSimultaneous(statement) || !(this.untied.has(old.id) || this.untied.has(of))) return [{...statement, of, basis}];
            const gap = {min: 0, unit: statement.gap.unit};
            return [{...statement, kind: "after" as const, of, basis, gap}, {...statement, kind: "before" as const, of, basis, gap}];
        });
    }

    /** 整个状态换一遍。 */
    all(state: OldState): NewState {
        const links = this.links(state);
        const result = emptyNewState();
        for (const kind of ["entry", "change", "check", "decision", "suggestion"] as const) for (const id of state[kind].keys()) {
            for (const item of this.project(kind, id, state, links)) (result[item.kind] as Map<string, unknown>).set(item.id, item.value);
        }
        return result;
    }
}

type Statement = NonNullable<StoryChange["when"]>[number];

/** 写成“同时”的说法（model.md 输出 42）：起点对起点、间隔恰为零的 `after`。 */
export function isSimultaneous(statement: Statement): statement is Statement & {readonly kind: "after"; readonly of: string; readonly gap: {readonly min: 0; readonly max: 0; readonly unit: "minute" | "hour" | "day" | "month" | "year"}} {
    return statement.kind === "after" && statement.edge !== "end" && statement.gap !== undefined && "unit" in statement.gap && statement.gap.min === 0 && statement.gap.max === 0;
}

/** 标签名：1 到 100 个码元。 */
export function labelName(entry: OldEntry): string {
    const name = entry.init.name.trim();
    return name === "" ? "没有名字的剧情线" : name.length <= 100 ? name : cut(name, 99) + "…";
}

/** 截到 `length` 个码元，不拆代理对。 */
export function cut(text: string, length: number): string {
    const end = text.charCodeAt(length - 1) >= 0xd800 && text.charCodeAt(length - 1) <= 0xdbff ? length - 1 : length;
    return text.slice(0, end);
}
