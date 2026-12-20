/**
 * 把一份旧日志换成新日志（docs/specs/canon/conversion.md 输出 3 到 13）：先按最后的状态定好全书的表，再逐条修订换算。只在内存里算，
 * 不读写文件。
 *
 * 定表的先后有讲究，后一步用前一步的结果：
 * 1. 旧全序给出先后键，按它换出全部的拍；
 * 2. 在新的拍上去掉会成环的前因，再挪因果倒置的后果（挪动改先后，所以之后重新给键）；
 * 3. 按挪完的先后算各章的开头、末尾，旧版算进来而新版读不到的补讲述；补了仍读不到的是同时组的缘故，拆组以后从第 1 步重来；
 * 4. 最后定出场与核对点指着哪一拍：它们要指挪完以后的先后。
 */

import {
    buildMarkRegistry, buildRecordRegistry, buildRegistry, buildTagRegistry, changeLine, changeRank, ChapterOrder, compareIds, compareOrdinals, compareRanks, diffValues, ID_PREFIX, IdAllocator, idListsOf, lineTable, mainOrder, MAIN_LINE, newReferences, referencesOf, sameJson, timeGroups,
} from "@notnotype/nb-canon";
import type {LineTable, MainOrder, Op, Point, Rank, Reference, ReferenceContext, Revision, StoryChange, WorldData} from "@notnotype/nb-canon";

import {BUILTIN_COMPONENTS} from "nbook/plugins/canon/shared/components";
import {BUILTIN_TAG_DECLARATIONS} from "nbook/plugins/canon/shared/tags";
import {PALETTE_COLORS, PLOT_COMPONENTS, PLOT_MARKS, PLOT_PLUGIN_ID, PLOT_RECORDS} from "nbook/plugins/plot/shared/declarations";

import {applyRevision, compareOldRanks, emptyState, lineOf, oldRank} from "./format2";
import type {OldChange, OldKind, OldLog, OldRevision, OldState, Placement} from "./format2";
import {Layout} from "./layout";
import {emptyNewState, NEW_KINDS, Projection} from "./project";
import type {Links, NewKind, NewState, PointScope} from "./project";

/** 应用内置的登记：转换命令在应用外跑，用户自装插件登记的种类不在，它们的引用照旧修订里存的留着。 */
export const REGISTRIES = {
    registry: buildRegistry([...BUILTIN_COMPONENTS, ...PLOT_COMPONENTS]),
    marks: buildMarkRegistry(PLOT_MARKS.map((declaration) => ({plugin: PLOT_PLUGIN_ID, declaration}))),
    records: buildRecordRegistry(PLOT_RECORDS.map((declaration) => ({plugin: PLOT_PLUGIN_ID, declaration}))),
    tags: buildTagRegistry(BUILTIN_TAG_DECLARATIONS.map(({id, declaration}) => ({plugin: "nbook.canon", declaration: {...declaration, id}}))),
};

export interface ConvertInput {
    readonly log: OldLog;
    /** 活页夹此刻的章序。 */
    readonly chapters: readonly string[];
    readonly chapterText: (chapter: string) => string | undefined;
}

/** 因果倒置的处理（输出 7）。 */
export interface CausalFixes {
    /** 去掉的会成环的前因。 */
    readonly dropped: readonly {readonly cause: string; readonly effect: string}[];
    /** 挪到某个前因之后的拍。 */
    readonly moved: readonly {readonly cause: string; readonly changes: readonly string[]}[];
    /** 挪了会改掉世界线，没挪的倒置。 */
    readonly kept: readonly {readonly cause: string; readonly effect: string}[];
}

export interface Converted {
    readonly segments: readonly {readonly name: string; readonly revisions: readonly Revision[]}[];
    readonly order: ChapterOrder;
    readonly layout: Layout;
    readonly projection: Projection;
    readonly links: Links;
    readonly state: NewState;
    readonly data: WorldData;
    readonly table: LineTable;
    readonly causal: CausalFixes;
    /** 各条线的讲述主序，按线 id。 */
    readonly mains: ReadonlyMap<string, MainOrder>;
}

export function convertLog(input: ConvertInput): Converted {
    const order = new ChapterOrder(input.chapters);
    const layout = new Layout(input.log, order, input.chapterText, PALETTE_COLORS);
    const projection = new Projection(layout);
    for (const segment of input.log.segments) for (const revision of segment.revisions) for (const op of revision.ops) {
        // 连接只会写在新建与整个改写 `links` 的改动里；撤销会带回旧值，所以凡是历史上有过连接的都记下。
        if (op.kind === "chapters" || op.ref.kind !== "change") continue;
        const links = op.kind === "modify" ? op.fields.flatMap((field) => (field.path === "links" ? [field.before, field.after] : [])) : [(op.kind === "create" ? op.after : op.before) as OldChange].map((change) => change.links);
        if (links.some((list) => Array.isArray(list) && list.length > 0)) projection.noteLinks(op.ref.id);
    }
    const number = () => {
        projection.all(layout.final);
        layout.numberTellings();
    };
    let causal: CausalFixes;
    let state: NewState;
    let data: WorldData;
    let table: LineTable;
    let moved: ReadonlySet<string>;
    for (;;) {
        layout.resetOrder();
        projection.droppedCauses.clear();
        projection.coverage.clear();
        number();
        causal = fixCauses(layout, projection, order);
        layout.rekey();
        data = dataOf(projection.all(layout.final), layout);
        table = lineTable(data, order);
        moved = new Set(causal.moved.flatMap((item) => item.changes));
        cover(layout, projection, data, table, order, moved);
        number();
        state = projection.all(layout.final);
        data = dataOf(state, layout);
        // 同时组按组里最早那一拍算在哪一章，离得远的组员补了讲述也并不进主序：把它从组里拆出来，从头再定一遍。
        const tied = [...new Set([...unread(layout, data, table, order, moved), ...loose(data, table, order)])];
        if (tied.length === 0) break;
        for (const id of tied) projection.untied.add(id);
    }
    for (const [fork, last] of lineEnds(layout, state)) projection.lineEnds.set(fork, last);
    const pointFor = pointFinder(layout, table, state, order, moved);
    projection.pointFor = pointFor;
    projection.appearsFor = appearsFinder(layout, data, table, pointFor);
    state = projection.all(layout.final);
    data = dataOf(state, layout);
    table = lineTable(data, order);
    let revisions = convertRevisions(input.log, layout, projection, state);
    if (layout.unnumbered) {
        // 走过一遍历史才知道有过哪些写法。插进它们不改变已有讲述之间的先后，上面按先后定下的都还成立，只是号变了。
        layout.numberTellings();
        state = projection.all(layout.final);
        data = dataOf(state, layout);
        table = lineTable(data, order);
        revisions = convertRevisions(input.log, layout, projection, state);
        if (layout.unnumbered) throw new ConversionBug("两遍换算用到的讲述不同");
    }
    const segments = keepIdsTaken(layout, revisions);
    const mains = new Map([MAIN_LINE, ...table.lines.keys()].map((line) => [line, viewOrder(data, table, order, line)]));
    return {segments, order, layout, projection, links: projection.links(layout.final), state, data, table, causal, mains};
}

function dataOf(state: NewState, layout: Layout): WorldData {
    return {version: 0, entries: state.entry, changes: state.change, checks: state.check, decisions: state.decision, suggestions: state.suggestion, records: state.record, createdAt: layout.createdAt};
}

/**
 * 一条线的视图里的变更。分叉排在自己的切口以前时也在这条线的共同过去里，但引擎在这条线上用“带过来”的内部事件顶替了它（同一个 id，见 nb-canon 的
 * `LineSet`），它的讲述不算，这里照样去掉。
 */
function viewOf(data: WorldData, table: LineTable, line: string): ReadonlyMap<string, StoryChange> {
    const replaced = new Set<string>();
    for (let at = line; at !== MAIN_LINE; at = table.lines.get(at)!.parent) replaced.add(table.lines.get(at)!.fork.id);
    return new Map([...data.changes].filter(([id]) => !replaced.has(id) && table.visible(line, id)));
}

function viewOrder(data: WorldData, table: LineTable, order: ChapterOrder, line: string): MainOrder {
    const view = viewOf(data, table, line);
    return mainOrder(view, order, timeGroups(view));
}

/* ---------- 因果（输出 7） ---------- */

function fixCauses(layout: Layout, projection: Projection, order: ChapterOrder): CausalFixes {
    const {change: changes} = projection.all(layout.final);
    const groups = timeGroups(changes);
    const nodeOf = (id: string): string => groups.groupOf(id) ?? id;
    const dropped = breakCycles(changes, nodeOf, layout.positions());
    for (const {cause, effect} of dropped) projection.droppedCauses.add(`${effect}\u0000${cause}`);

    const gone = new Set(dropped.map(({cause, effect}) => `${effect}\u0000${cause}`));
    const table = lineTable({...dataOf({...emptyNewState(), change: changes}, layout)}, order);
    const edges: {cause: string; effect: string}[] = [];
    const effects = new Map<string, string[]>();
    let position = layout.positions();
    const line = (id: string): string => changeLine(changes.get(id)!);
    for (const change of changes.values()) for (const {change: cause} of change.causedBy ?? []) {
        if (gone.has(`${change.id}\u0000${cause}`) || change.status === "undone" || (changes.get(cause)?.status ?? "undone") === "undone") continue;
        if (!position.has(cause) || !position.has(change.id) || !table.visible(line(change.id), cause) || nodeOf(cause) === nodeOf(change.id)) continue;
        edges.push({cause, effect: change.id});
        effects.set(cause, [...(effects.get(cause) ?? []), change.id]);
    }
    const members = new Map<string, string[]>();
    for (const id of changes.keys()) if (groups.groupOf(id) !== undefined && position.has(id)) members.set(nodeOf(id), [...(members.get(nodeOf(id)) ?? []), id]);
    const forks = [...table.lines.values()].map((entry) => entry.fork.fork);
    const anchors = new Set(forks.flatMap((fork) => [fork.cut, ...(fork.trigger === undefined ? [] : [fork.trigger]), ...(fork.endAt === undefined ? [] : [fork.endAt])]));

    /** 从倒置的后果起，沿后果的方向收齐不晚于前因的下游与它们的同时组。 */
    const groupFor = (cause: string, seeds: readonly string[]): string[] => {
        const limit = position.get(cause)!;
        const found = new Set<string>();
        const stack = [...seeds];
        while (stack.length > 0) {
            const id = stack.pop()!;
            if (found.has(id) || id === cause || position.get(id)! > limit) continue;
            found.add(id);
            stack.push(...(members.get(nodeOf(id)) ?? []), ...(effects.get(id) ?? []));
        }
        return [...found].sort((a, b) => position.get(a)! - position.get(b)!);
    };
    /** 挪过去会不会改掉世界线：切口、触发处、结束点自己动了，或子线从父线继承的拍被挪到了切口之后。 */
    const breaksLine = (ids: readonly string[], cause: string): boolean => ids.some((id) => anchors.has(id) || forks.some((fork) => line(id) !== fork.line && table.visible(fork.line, id) && position.get(cause)! >= position.get(fork.cut)!));

    const moved: {cause: string; changes: string[]}[] = [];
    const stuck = new Set<string>();
    for (;;) {
        let first: string | undefined;
        for (const {cause, effect} of edges) {
            if (stuck.has(cause) || position.get(cause)! < position.get(effect)!) continue;
            if (first === undefined || position.get(cause)! < position.get(first)!) first = cause;
        }
        if (first === undefined) break;
        const cause = first;
        const ids = groupFor(cause, edges.filter((edge) => edge.cause === cause && position.get(edge.effect)! <= position.get(cause)!).map((edge) => edge.effect));
        if (ids.length === 0 || breaksLine(ids, cause)) {
            stuck.add(cause);
            continue;
        }
        layout.moveAfter(ids, cause);
        position = layout.positions();
        moved.push({cause, changes: ids});
    }
    return {dropped, moved, kept: edges.filter(({cause, effect}) => position.get(cause)! >= position.get(effect)!)};
}

/** 去掉成环的前因：同时组缩成一个点，环上优先去掉先后最倒的那条边。旧版只禁止不缩点的环，所以只有“同时”能造出新的环。 */
function breakCycles(changes: ReadonlyMap<string, StoryChange>, nodeOf: (id: string) => string, position: ReadonlyMap<string, number>): {cause: string; effect: string}[] {
    const dropped: {cause: string; effect: string}[] = [];
    const gone = new Set<string>();
    const members = new Map<string, string[]>();
    for (const id of changes.keys()) members.set(nodeOf(id), [...(members.get(nodeOf(id)) ?? []), id]);
    const edgesOf = (node: string) => members.get(node)!.flatMap((effect) => (changes.get(effect)!.causedBy ?? []).map(({change: cause}) => ({cause, effect})).filter((edge) => changes.has(edge.cause) && !gone.has(`${edge.effect}\u0000${edge.cause}`)));
    const done = new Set<string>();
    /** 从一个点起找一个环，返回环上的边；显式的栈，长因果链不会撑爆调用栈。 */
    const findCycle = (root: string): {cause: string; effect: string}[] | null => {
        const path: {readonly node: string; readonly edges: {cause: string; effect: string}[]; next: number}[] = [{node: root, edges: edgesOf(root), next: 0}];
        const depth = new Map([[root, 0]]);
        while (path.length > 0) {
            const top = path.at(-1)!;
            const edge = top.edges[top.next];
            if (edge === undefined) {
                path.pop();
                depth.delete(top.node);
                done.add(top.node);
                continue;
            }
            top.next += 1;
            const node = nodeOf(edge.cause);
            const at = depth.get(node);
            if (at !== undefined) return path.slice(at).map((item) => item.edges[item.next - 1]!);
            if (done.has(node)) continue;
            depth.set(node, path.length);
            path.push({node, edges: edgesOf(node), next: 0});
        }
        return null;
    };
    for (const root of members.keys()) {
        if (done.has(root)) continue;
        for (let cycle = findCycle(root); cycle !== null; cycle = findCycle(root)) {
            const lead = ({cause, effect}: {cause: string; effect: string}): number => (position.get(cause) ?? 0) - (position.get(effect) ?? 0);
            const worst = cycle.reduce((found, edge) => (lead(edge) > lead(found) ? edge : found));
            dropped.push(worst);
            gone.add(`${worst.effect}\u0000${worst.cause}`);
        }
    }
    return dropped;
}

/**
 * 结束点用不了的分叉（输出 6）：它原来指着的计划换成了留下的那一拍，或拍挪了先后以后，结束点可能没有先后，或排到了这条线别的拍前面，
 * 那些拍就成了“线结束以后”的，一句话也改不了。改用旧版不晚于结束点的那些拍里现在排在最后的一拍。
 */
function lineEnds(layout: Layout, state: NewState): Map<string, string | null> {
    const found = new Map<string, string | null>();
    for (const change of state.change.values()) {
        const endAt = layout.final.change.get(change.id)?.fork?.endAt;
        const was = endAt === undefined ? undefined : layout.final.change.get(endAt);
        if (was === undefined) continue;
        // 原来的结束点没有先后（所在的章删了）时旧版不拦任何一拍，这条线上的全算在结束以前。
        const end = layout.rankOf(was);
        const now = state.change.get(change.fork!.endAt!);
        if (end === null && now?.at === undefined) continue;
        const onLine = [...state.change.values()].filter((item) => item.line === change.fork!.line && item.at !== undefined && (end === null || compareOldRanks(layout.rankOf(layout.final.change.get(item.id)!)!, end) <= 0));
        const last = onLine.reduce<StoryChange | undefined>((latest, item) => (latest === undefined || compareRanks(afterRank(item), afterRank(latest)) > 0 ? item : latest), undefined);
        if (now?.at !== undefined && (last === undefined || compareRanks(afterRank(last), afterRank(now)) <= 0)) continue;
        found.set(change.id, last?.id ?? null);
    }
    return found;
}

/* ---------- 各章读得到什么（输出 10） ---------- */

/** 这条拍在旧版从哪一章的末尾起算进来；前史是 -1，没有先后的是 null。 */
export function oldChapter(layout: Layout, id: string): number | null {
    const rank = layout.rankOf(layout.final.change.get(id)!);
    return rank === null ? null : rank[0] === 0 ? -1 : rank[1];
}

/** 某一章的开头或末尾该算进来的拍。 */
interface Wanted {
    readonly chapter: string;
    readonly edge: "start" | "end";
    readonly change: StoryChange;
}

const counts = (change: StoryChange): boolean => change.at !== undefined && change.certainty !== "idea" && change.status === "active";
const afterRank = (change: StoryChange): Rank => [change.at!, change.id, 1, ""];

/**
 * 一条线上，旧版在各章末尾（第一章另加开头）算进来的拍里先后最晚的一条。挪到前因之后的拍（输出 7）从前因算进来的那一章起才算：它讲在
 * 更早的章里，先后却更晚，不补的话会被当成预叙，哪一章都算不进来。
 */
function wanted(layout: Layout, view: ReadonlyMap<string, StoryChange>, order: ChapterOrder, moved: ReadonlySet<string>): Wanted[] {
    const byChapter = sinceChapter(layout, view, moved);
    const found: Wanted[] = [];
    let latest: StoryChange | undefined;
    const raise = (index: number) => {
        for (const change of byChapter.get(index) ?? []) if (latest === undefined || compareRanks(afterRank(change), afterRank(latest)) > 0) latest = change;
    };
    raise(-1);
    for (const [index, chapter] of order.ids.entries()) {
        if (index === 0 && latest !== undefined) found.push({chapter, edge: "start", change: latest});
        raise(index);
        if (latest !== undefined) found.push({chapter, edge: "end", change: latest});
    }
    return found;
}

/** 一条线上的拍，按该从哪一章的末尾起算；-1 是前史，从第一章开头起。 */
function sinceChapter(layout: Layout, view: ReadonlyMap<string, StoryChange>, moved: ReadonlySet<string>): ReadonlyMap<number, readonly StoryChange[]> {
    const byChapter = new Map<number, StoryChange[]>();
    // 挪动是插在前因紧后面，所以往前最近的、没挪过的那一拍就是它跟着的前因。
    let anchor = -1;
    for (const change of [...view.values()].filter((item) => item.at !== undefined).sort((a, b) => compareRanks(afterRank(a), afterRank(b)))) {
        const own = oldChapter(layout, change.id);
        if (own === null) continue;
        if (!moved.has(change.id)) anchor = own;
        if (!counts(change)) continue;
        const chapter = moved.has(change.id) ? Math.max(own, anchor) : own;
        byChapter.set(chapter, [...(byChapter.get(chapter) ?? []), change]);
    }
    return byChapter;
}

/** 建得出来的线，祖先在前。 */
function buildable(table: LineTable): string[] {
    const depth = (line: string): number => table.ancestors(line).length;
    return [MAIN_LINE, ...[...table.lines.keys()].filter((line) => table.lines.get(line)!.exists && table.lines.get(line)!.unbuildable === null).sort((a, b) => depth(a) - depth(b) || compareIds(a, b))];
}

/**
 * 旧版某一章末尾算进来的拍，改了设定、靠自己的讲述到那时读不到的，各补一条这一章的手记讲述。只给先后最晚的一拍补也能让末尾换算到它
 * 之后，但别的就全靠它：作者以后撤销它，它们的设定变化会跟着从所有章里消失，而旧版只少撤销的那一笔。没改设定的拍不影响读数，只在它正好
 * 是最晚的一拍时才补。
 */
function cover(layout: Layout, projection: Projection, data: WorldData, table: LineTable, order: ChapterOrder, moved: ReadonlySet<string>): void {
    for (const line of buildable(table)) {
        const view = viewOf(data, table, line);
        const main = viewOrder(data, table, order, line);
        const steady = steadyTellings(view, order);
        // 祖先线上补过的，这条线继承来的也算。
        for (const [index, changes] of sinceChapter(layout, view, moved)) {
            const chapter = order.ids[Math.max(index, 0)];
            if (chapter === undefined) continue;
            const edge = index < 0 ? "start" : "end";
            // 只认就在这一章、而且与别的讲述都不冲突的：此刻碰巧在主序上的，别的拍一撤销就可能不在了。
            const holds = (change: StoryChange): boolean => (projection.coverage.get(change.id) ?? []).some((item) => item.chapter === chapter && item.edge === edge)
                || change.told.some((telling) => telling.chapter === chapter && (telling.edge === undefined ? edge === "end" && steady.has(telling.id) : telling.edge === edge));
            for (const change of changes) if (change.patches.length > 0 && !holds(change)) projection.coverage.set(change.id, [...(projection.coverage.get(change.id) ?? []), {chapter, edge}]);
        }
        const added = [...view.values()].flatMap((change) => (projection.coverage.get(change.id) ?? []).map((item) => ({chapter: order.index(item.chapter)!, edge: item.edge, rank: afterRank(change)})));
        for (const {chapter, edge, change} of wanted(layout, view, order, moved)) {
            const index = order.index(chapter)!;
            const reached = [main.resolve({kind: "chapter", chapter, edge}) as Rank, ...added.filter((item) => item.chapter < index || (item.chapter === index && (edge === "end" || item.edge === "start"))).map((item) => item.rank)];
            if (reached.some((rank) => compareRanks(afterRank(change), rank) <= 0)) continue;
            projection.coverage.set(change.id, [...(projection.coverage.get(change.id) ?? []), {chapter, edge}]);
            added.push({chapter: index, edge, rank: afterRank(change)});
        }
    }
}

/**
 * 一条线上一定在主序上的正文与细纲讲述：比它讲得早的都不比它晚发生，比它讲得晚的都不比它早发生。主序是最长的一串，与谁都不冲突的总在里面；
 * 撤销别的拍只会让讲述变少，它还在。
 */
function steadyTellings(view: ReadonlyMap<string, StoryChange>, order: ChapterOrder): ReadonlySet<string> {
    const groups = timeGroups(view);
    const told = [...view.values()].filter(counts).flatMap((change) => change.told.flatMap((telling) => {
        const chapter = telling.edge === undefined && (telling.source === "chapter" || telling.source === "outline") && telling.chapter !== undefined ? order.index(telling.chapter) : undefined;
        return chapter === undefined ? [] : [{id: telling.id, chapter, order: telling.order ?? 0, value: groups.ordinal(change.id)!}];
    })).sort((a, b) => a.chapter - b.chapter || a.order - b.order || compareIds(a.id, b.id));
    const steady = new Set<string>();
    let top = told[0]?.value;
    for (const item of told) {
        if (compareOrdinals(item.value, top!) < 0) continue;
        top = item.value;
        steady.add(item.id);
    }
    let bottom = told.at(-1)?.value;
    for (const item of told.reverse()) {
        if (compareOrdinals(item.value, bottom!) > 0) steady.delete(item.id);
        else bottom = item.value;
    }
    return steady;
}

/**
 * 写成“同时”、中间却隔着别的拍的那些里，靠补上的讲述才读得到的：补的讲述按组里最早那一拍算先后，前面讲到隔着的那一拍以后就并不进主序，
 * 要靠更晚的拍带着才算得进来，作者撤销那一拍它就从所有章里消失。组里最早那一拍可以是待定的、设想的：它自己不算进读数，内核照样拿它定这一组
 * 的先后。
 */
function loose(data: WorldData, table: LineTable, order: ChapterOrder): string[] {
    const found = new Set<string>();
    for (const line of buildable(table)) {
        const view = viewOf(data, table, line);
        const groups = timeGroups(view);
        const steady = steadyTellings(view, order);
        const sorted = [...view.values()].filter((change) => change.at !== undefined).sort((a, b) => compareRanks(afterRank(a), afterRank(b)));
        /** 到此为止算进读数的拍数。 */
        let passed = 0;
        /** 组 → 排到它最早那一拍时算进读数的拍数，与这一组自己算进读数的拍数。 */
        const seen = new Map<string, {readonly from: number; own: number}>();
        for (const change of sorted) {
            const group = groups.groupOf(change.id);
            if (group !== undefined) {
                const mine = seen.get(group) ?? {from: passed, own: 0};
                seen.set(group, mine);
                if (counts(change)) {
                    if (passed - mine.from > mine.own && change.patches.length > 0 && !change.told.some((telling) => steady.has(telling.id))) found.add(change.id);
                    mine.own += 1;
                }
            }
            if (counts(change)) passed += 1;
        }
    }
    return [...found];
}

/** 补过讲述以后仍然读不到的拍里，在同时组里的那些。`data` 是补过以后的。 */
function unread(layout: Layout, data: WorldData, table: LineTable, order: ChapterOrder, moved: ReadonlySet<string>): string[] {
    const found = new Set<string>();
    for (const line of buildable(table)) {
        const view = viewOf(data, table, line);
        const main = viewOrder(data, table, order, line);
        const groups = timeGroups(view);
        for (const {chapter, edge, change} of wanted(layout, view, order, moved)) if (groups.groupOf(change.id) !== undefined && compareRanks(afterRank(change), main.resolve({kind: "chapter", chapter, edge}) as Rank) > 0) found.add(change.id);
    }
    return [...found];
}

/* ---------- 出场与核对点（输出 11） ---------- */

/**
 * 按最后的先后找点。换算历史上的某一刻时，那一拍可能还没写下：先退到对象写下时已经有的、最近的一拍，等那一拍写下的那次修订再换过去，
 * 中间别的拍来去都不动它。这样每一次修订里的点都指得到东西，还原中间某一次也不牵连无关的修订。
 */
function latest<T extends {readonly id: string}>(layout: Layout, sorted: readonly T[], below: number, usable: (item: T) => boolean, {version, present}: PointScope): T | undefined {
    let final = true;
    for (let index = below - 1; index >= 0; index -= 1) {
        const item = sorted[index]!;
        if (!usable(item)) continue;
        if (present(item.id) && (final || layout.createdAt.get(item.id)! <= version)) return item;
        final = false;
    }
    return undefined;
}

/** `version` 是同一个键上排第几用的写入版本，缺省是对象写下的那一版。 */
function pointFinder(layout: Layout, table: LineTable, state: NewState, order: ChapterOrder, moved: ReadonlySet<string>): (placement: Placement, id: string, scope: PointScope, version?: number) => Point | null {
    const sorted = [...state.change.values()].flatMap((change) => {
        const rank = layout.rankOf(layout.final.change.get(change.id)!);
        return rank === null || change.at === undefined || moved.has(change.id) || change.certainty === "idea" ? [] : [{id: change.id, rank, line: changeLine(change)}];
    }).sort((a, b) => compareOldRanks(a.rank, b.rank));
    return (placement, id, scope, version = scope.version) => {
        const rank = oldRank(order, placement, version, id);
        if (rank === null) return null;
        const line = lineOf(placement);
        let low = 0;
        let high = sorted.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (compareOldRanks(sorted[middle]!.rank, rank) < 0) low = middle + 1;
            else high = middle;
        }
        const item = latest(layout, sorted, low, ({id: change}) => table.visible(line, change), scope);
        if (item !== undefined) return {kind: "after", change: item.id, ...(item.line === line ? {} : {line})};
        return line === MAIN_LINE ? {kind: "initial"} : {kind: "initial", line};
    };
}

/**
 * 条目的出场。新版按先后键在所有线上查，排在出场以前的拍连改一句话都会被拒收，所以不能把旧版收下的拍挡在前面：
 * - 出场有先后的：旧版只比到章与章内的键，同一个键算已出场，所以只排在键更早的拍之后；
 * - 没有先后的（旧版一直算没出场，也不因此拒收任何一拍）：放在碰过它的最早一拍之前。那一拍在支线上时，主线看不到它，指着它会让条目在
 *   主线上变成从头就有，所以改放在那条支线离开主线的切口之后。没有拍碰过它的放在主线最后一拍之后，照旧藏着。
 */
function appearsFinder(layout: Layout, data: WorldData, table: LineTable, placed: ReturnType<typeof pointFinder>): Projection["appearsFor"] {
    const sorted = [...data.changes.values()].filter(counts).sort((a, b) => compareRanks(afterRank(a), afterRank(b)));
    const main = sorted.filter((change) => changeLine(change) === MAIN_LINE);
    const first = new Map<string, Extract<Point, {change: string}>>();
    const leaving = (line: string): string | undefined => {
        const entry = table.lines.get(line);
        return entry === undefined || entry.parent === MAIN_LINE ? entry?.fork.fork.cut : leaving(entry.parent);
    };
    for (const change of sorted) {
        const cut = changeLine(change) === MAIN_LINE ? undefined : leaving(changeLine(change));
        const touched = [...change.patches.map((patch) => patch.at.entry), ...change.involves, ...(change.cast ?? []).flatMap((member) => [member.who, member.as])];
        for (const entry of touched) if (entry !== undefined && !first.has(entry)) first.set(entry, cut === undefined ? {kind: "before", change: change.id} : {kind: "after", change: cut});
    }
    return (placement, entry, scope) => {
        const point = placed(placement, entry, scope, Number.NEGATIVE_INFINITY);
        if (point !== null) return point;
        const touched = first.get(entry);
        if (touched !== undefined && scope.present(touched.change)) return touched;
        // 那一拍还没写下时也先藏在最后。
        const last = latest(layout, main, main.length, () => true, scope);
        return last === undefined ? {kind: "initial"} : {kind: "after", change: last.id};
    };
}

/* ---------- 逐条修订（输出 3） ---------- */

/**
 * 旧引用里由位置、连接与剧情线带来的那些路径：形状变了，按新对象重新列。`links[].by` 留着：新对象里没有“从哪次兑现拆出来”，少了它，还原那次
 * 兑现时不会连同拆分一起还原，原计划与剩余部分就重复了。
 */
const STRUCTURAL = /^(?:links\[\d+\]\.(?!by$)|lines\[|at\.line$|causedBy\[|when\[|fork\.|appears|place|anchor|about\[|marks\[\d+\]\.labels\[)/u;

function convertRevisions(log: OldLog, layout: Layout, projection: Projection, expected: NewState): {name: string; revisions: Revision[]}[] {
    const state = emptyState();
    const current = emptyNewState();
    /** 剧情变更的 id → 换算结果会随它改变的旧对象：引用它的、与它有连接的。 */
    const dependents = new Map<string, Map<string, {kind: OldKind; id: string}>>();
    let links = projection.links(state);
    const depend = (kind: OldKind, id: string) => {
        const note = (on: string | undefined) => {
            if (on === undefined || on === id) return;
            const found = dependents.get(on) ?? new Map<string, {kind: OldKind; id: string}>();
            found.set(`${kind}:${id}`, {kind, id});
            dependents.set(on, found);
        };
        if (kind === "change") {
            const change = state.change.get(id);
            if (change === undefined) return;
            for (const cause of change.causedBy ?? []) note(cause);
            for (const statement of change.when ?? []) if ("of" in statement) note(statement.of);
            for (const point of [change.fork?.cut, change.fork?.trigger, change.fork?.endAt, projection.lineEnds.get(id) ?? undefined]) note(point);
            for (const link of change.links) if (link.kind === "splitFrom") note(link.by);
            for (const patch of change.patches) if (patch.basis?.kind === "derived") note(patch.basis.check);
        }
        if (kind === "entry") for (const basis of Object.values(state.entry.get(id)?.initBasis ?? {})) if (basis.kind === "derived") note(basis.check);
        if (kind === "check") note(state.check.get(id)?.anchor?.change);
        for (const target of projection.pointTargets(kind, id, state, links)) note(target);
        for (const target of layout.markRefs.targets(kind, (state[kind] as ReadonlyMap<string, unknown>).get(id))) note(target);
        if (kind === "decision") for (const item of state.decision.get(id)?.about ?? []) {
            if (item.kind === "change") note(item.id);
            if (item.kind === "diagnostic" && Array.isArray(item.key.objects)) for (const object of item.key.objects as {id?: unknown}[]) if (typeof object?.id === "string") note(object.id);
        }
    };
    const segments = log.segments.map(({name, revisions}) => ({name, revisions: revisions.map((revision) => {
        const touched = applyRevision(state, revision);
        const before = links;
        links = projection.links(state);
        const again = new Map<string, {kind: OldKind; id: string}>();
        const add = (item: {kind: OldKind; id: string}) => again.set(`${item.kind}:${item.id}`, item);
        const reached = new Set<string>();
        // 计划的前因、时间说法并在兑现它的那一拍上：要重算一条计划，就要连它（以前与现在）并进的那一拍一起算。
        const reach = (item: {kind: OldKind; id: string}) => {
            const key = `${item.kind}:${item.id}`;
            if (reached.has(key)) return;
            reached.add(key);
            add(item);
            // 依据写着“由核对点推出”的，要看那个核对点留不留。
            if (item.kind === "check") spread(item.id);
            if (item.kind === "change") for (const into of [before.target.get(item.id), links.target.get(item.id)]) if (into !== undefined) add({kind: "change", id: into});
        };
        const spread = (id: string) => {
            for (const item of dependents.get(id)?.values() ?? []) reach(item);
        };
        const touchedChanges = new Set<string>();
        for (const item of touched) {
            reach(item);
            spread(item.id);
            if (item.kind === "change") touchedChanges.add(item.id);
        }
        // 引用一条计划的，换算后引用的是它并进的那一拍：那一拍改了，它们也要重算。
        for (const [plan, into] of links.target) if (touchedChanges.has(into)) spread(plan);
        for (const id of changedTargets(before, links)) {
            reach({kind: "change", id});
            spread(id);
        }
        for (const item of again.values()) depend(item.kind, item.id);
        return convertRevision(revision, [...again.values()], state, before, links, projection, current);
    })}));
    // 逐条换算只重算受影响的对象；这里用整份换算核对没有漏算。
    for (const kind of NEW_KINDS) {
        const [a, b] = [current[kind] as ReadonlyMap<string, unknown>, expected[kind] as ReadonlyMap<string, unknown>];
        for (const id of new Set([...a.keys(), ...b.keys()])) if (!sameJson(a.get(id), b.get(id))) throw new ConversionBug(`逐条换算与整份换算的 ${kind} ${id} 不同`);
    }
    return segments;
}

/**
 * 旧版发过的号不再发给别的对象（model.md 输入：id 不复用）。对象都从改动与 `idMap` 里看得到号；看不到的（例如计划在写下它的那次修订里就
 * 并进了别的拍，它的讲述没有单独的对照）把最大的那个号补进最后一次修订的 `idMap`。
 */
function keepIdsTaken(layout: Layout, segments: {name: string; revisions: Revision[]}[]): {name: string; revisions: Revision[]}[] {
    const seen = new IdAllocator();
    const walk = (value: unknown): void => {
        if (Array.isArray(value)) for (const item of value) walk(item);
        else if (value !== null && typeof value === "object") for (const [key, item] of Object.entries(value)) if ((key === "id" || key === "line") && typeof item === "string") seen.observe(item);
        else walk(item);
    };
    const last = segments.findLast((segment) => segment.revisions.length > 0);
    if (last === undefined) return segments;
    for (const segment of segments) for (const revision of segment.revisions) {
        for (const id of Object.values(revision.idMap ?? {})) seen.observe(id);
        walk(revision.ops);
    }
    const missing = [...layout.lastIds(Object.values(ID_PREFIX).filter((prefix) => prefix !== ID_PREFIX.revision))].filter(([prefix, number]) => Number(seen.next(prefix).slice(prefix.length)) <= number);
    if (missing.length === 0) return segments;
    const revision = last.revisions.at(-1)!;
    last.revisions[last.revisions.length - 1] = {...revision, idMap: {...revision.idMap, ...Object.fromEntries(missing.map(([prefix, number]) => [`taken:${prefix}`, `${prefix}${String(number)}`]))}};
    return segments;
}

/** 转换器自己的错：旧世界没动过，把它原样报给开发者。 */
export class ConversionBug extends Error {}

/** 去向、并进来的计划或设想与否变了的拍。 */
function changedTargets(before: Links, after: Links): Set<string> {
    const changed = new Set<string>();
    for (const id of new Set([...before.target.keys(), ...after.target.keys()])) if (before.target.get(id) !== after.target.get(id)) changed.add(id);
    for (const id of new Set([...before.merged.keys(), ...after.merged.keys()])) if (!sameJson(before.merged.get(id) ?? [], after.merged.get(id) ?? [])) changed.add(id);
    for (const id of new Set([...before.idea, ...after.idea])) if (before.idea.has(id) !== after.idea.has(id)) changed.add(id);
    return changed;
}

function convertRevision(revision: OldRevision, again: readonly {readonly kind: OldKind; readonly id: string}[], state: OldState, linksBefore: Links, links: Links, projection: Projection, current: NewState): Revision {
    const ops: Op[] = revision.ops.filter((op) => op.kind === "chapters");
    const context = (entries: ReadonlyMap<string, unknown>): ReferenceContext => ({...REGISTRIES, entry: (id) => entries.get(id) as never});
    const before = context(new Map(current.entry));
    const pairs: {kind: NewKind; before: unknown; after: unknown}[] = [];
    const changed: {kind: NewKind; id: string; before: unknown; after: unknown}[] = [];
    for (const {kind, id} of again) {
        const values = new Map(projection.project(kind, id, state, links).map((item) => [item.kind, item.value]));
        for (const slot of projection.slots(kind, id)) {
            const was = (current[slot.kind] as ReadonlyMap<string, unknown>).get(slot.id);
            const now = values.get(slot.kind);
            if (!sameJson(was, now)) changed.push({...slot, before: was, after: now});
        }
    }
    changed.sort((a, b) => NEW_KINDS.indexOf(a.kind) - NEW_KINDS.indexOf(b.kind) || compareIds(a.id, b.id));
    for (const {kind, id, before: was, after: now} of changed) {
        const ref = {kind, id};
        const table = current[kind] as Map<string, unknown>;
        pairs.push({kind, before: was, after: now});
        if (now === undefined) {
            ops.push({ref, kind: "delete", before: was});
            table.delete(id);
        } else {
            ops.push(was === undefined ? {ref, kind: "create", after: now} : {ref, kind: "modify", fields: diffValues(was, now, idListsOf(kind))});
            table.set(id, now);
        }
    }
    const after = context(current.entry);
    const refs: Pick<Reference, "path" | "target">[] = [];
    const listed = new Set<string>();
    const list = (path: string, target: Reference["target"]) => {
        const key = `${path}\u0000${target.kind}\u0000${target.id}`;
        if (!listed.has(key)) refs.push({path, target});
        listed.add(key);
    };
    for (const pair of pairs) if (pair.after !== undefined) for (const {path, target} of newReferences(pair.before === undefined ? [] : referencesOf(pair.kind, pair.before, before), referencesOf(pair.kind, pair.after, after))) list(path, target);
    const redirect = (id: string): string => links.target.get(id) ?? id;
    // 旧修订存下的引用里有些来自用户自装的插件，这里没有它们的登记，列不出来：照旧的留着。
    const exists = (kind: string, id: string): boolean => kind === "line" || ((current as unknown as Record<string, ReadonlyMap<string, unknown>>)[kind]?.has(id) ?? false);
    for (const {path, target} of revision.refs ?? []) {
        // 又兑现、取代一条已经并掉的计划：记成依赖它并进的那一拍。新对象里没有这层连接，少了它，还原上一次兑现会把计划带回来，与还在的
        // 这一次重复算。
        const earlier = target.kind === "change" && /^links\[\d+\]\.plan$/u.test(path) ? linksBefore.target.get(target.id) : undefined;
        if (earlier !== undefined && current.change.has(earlier)) list(path, {...target, id: earlier});
        if (STRUCTURAL.test(path)) continue;
        const id = target.kind === "change" ? redirect(target.id) : target.id;
        if (exists(target.kind, id)) list(path, {...target, id});
    }
    const {ops: _ops, refs: _refs, impact: {rekeyed: _rekeyed, ...impact}, ...rest} = revision;
    return {...rest, ops, impact: {...impact, broken: [...new Set(impact.broken.map(redirect))], ...(impact.brokenOn === undefined ? {} : {brokenOn: impact.brokenOn.map((item) => ({...item, change: redirect(item.change)}))})}, ...(refs.length === 0 ? {} : {refs})} as Revision;
}
