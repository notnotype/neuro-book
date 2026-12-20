/**
 * 转换报告（docs/specs/canon/conversion.md 输出 13）：前后数量的对照，与带推断、要作者核对的每一条。数据与文字分开：
 * `report.json` 给程序读，`report.md` 给作者读。
 */

import {changeLine, changeRank, compareIds, compareRanks, MAIN_LINE, MAX_REQUEST_OBJECTS} from "@notnotype/nb-canon";
import type {Mark, Rank, StoryChange} from "@notnotype/nb-canon";
import {LINE_LIMIT} from "@notnotype/nb-canon/node";

import {MARK_IDS} from "nbook/plugins/plot/shared/declarations";

import {oldChapter} from "./convert";
import type {Converted} from "./convert";
import {lineOf, OLD_KINDS, reservedFields} from "./format2";
import type {OldChange, OldLog, Placement} from "./format2";
import {PLOTLINE} from "./layout";
import {OldLines} from "./old-lines";
import {labelName} from "./project";
import {sentenceOf} from "./sentence";

export interface ReportItem {
    /** 这一条说到的对象。 */
    readonly ids: readonly string[];
    readonly text: string;
}

export interface ReportSection {
    readonly id: string;
    readonly title: string;
    /** 为什么会这样、要看什么。 */
    readonly note: string;
    /** 要作者核对；为 false 的只是说明做了什么。 */
    readonly review: boolean;
    readonly items: readonly ReportItem[];
}

export interface ReportCounts {
    readonly revisions: number;
    readonly before: Readonly<Record<string, number>>;
    readonly after: Readonly<Record<string, number>>;
}

export interface Report {
    readonly schema: 1;
    readonly from: 2;
    readonly to: 3;
    /** 转换目录（备份与报告），相对作品目录；试运行没有。 */
    readonly directory: string | null;
    readonly counts: ReportCounts;
    readonly sections: readonly ReportSection[];
}

const short = (text: string): string => {
    const line = text.trim().replace(/\s+/gu, " ");
    return line === "" ? "（没有文字）" : [...line].length <= 40 ? line : `${[...line].slice(0, 40).join("")}…`;
};

export function buildReport(converted: Converted, log: OldLog, titles: ReadonlyMap<string, string>, directory: string | null): Report {
    const {layout, links, projection, state, table, order, causal} = converted;
    const old = layout.final;
    const named = (id: string): string => {
        const change = old.change.get(id);
        if (change !== undefined) return `${id}「${short(change.text)}」`;
        const entry = old.entry.get(id);
        return entry === undefined ? id : `${id}「${entry.init.name}」`;
    };
    const list = (ids: readonly string[]): string => ids.map(named).join("、");
    const chapterName = (id: string): string => {
        const index = order.index(id);
        const title = titles.get(id);
        return index === undefined ? `已经删除的章（编号 ${id}）` : `第 ${String(index + 1)} 章${title === undefined || title === "" ? "" : `“${title}”`}`;
    };
    const nth = (index: number): string => (index < 0 ? "开篇以前" : chapterName(order.ids[index]!));
    const where = (at: Placement): string => (at.kind === "chapter" ? chapterName(at.chapter) : at.kind === "prehistory" ? "前史" : "未排章");
    const lineName = (id: string): string => (id === MAIN_LINE ? "主线" : `世界线 ${id}“${table.lines.get(id)?.fork.fork.name ?? ""}”`);
    const sections: ReportSection[] = [];
    const section = (id: string, title: string, note: string, review: boolean, items: readonly ReportItem[]) => {
        if (items.length > 0) sections.push({id, title, note, review, items});
    };
    const changes = [...old.change.values()].sort((a, b) => compareIds(a.id, b.id));
    const redirected = (id: string): string => links.target.get(id) ?? id;
    const oldLines = new OldLines(layout);

    if (log.torn > 0) section("torn-tail", "没写完的最后一行", "旧日志末尾有半行没写完（多半是当时断电或强退），旧版打开时也会丢掉它。备份里原样留着。", true, [{ids: [], text: `丢掉了 ${String(log.torn)} 个字节`}]);

    /* 兑现链 */
    section("merged", "计划并进了写成的拍", "新版一拍从设想到写成是同一个对象，没有另外的“计划”。下面的计划并进了兑现它的那一拍，留下写成那条的编号与内容；写成的拍自己有正文讲述时，计划的细纲讲述只带伏笔节点。“没有带过来”的内容只在备份与改动记录里。", true, [...links.merged].sort((a, b) => compareIds(a[0], b[0])).flatMap(([written, plans]) => plans.map((plan) => {
        const {carried, left} = mergedParts(converted, old.change.get(written)!, old.change.get(plan)!, named);
        const [from, to] = [plan, written].map((id) => oldLines.start(lineOf(old.change.get(plan)!.at), id)) as [number | null, number | null];
        // 旧版按计划读，写成以前的几章仍算计划自己的设定变化；并掉以后那几章什么也不算。
        const gap = from !== null && to !== null && Math.max(from, 0) < to && old.change.get(plan)!.patches.length > 0 ? `；按计划读时，原来从${nth(Math.max(from, 0))}末尾起就算它打算的设定变化，现在到${nth(to)}写成了才算` : "";
        return {ids: [plan, written], text: `计划 ${named(plan)} 并进 ${named(written)}${gap}${carried.length === 0 ? "" : `；带过来：${carried.join("、")}`}${left.length === 0 ? "" : `；没有带过来：${left.join("、")}`}`};
    })));
    section("replaced", "被取代的计划", "只留下取代它的新计划；旧计划不再出现，改动记录里还看得到。", true, [...links.replaced].sort((a, b) => compareIds(a[0], b[0])).map(([plan, by]) => ({ids: [plan, by], text: `${named(plan)} 由 ${named(by)} 取代`})));
    section("not-merged", "写了“兑现”或“取代”但没有合并的", "", true, changes.flatMap((change) => (change.status !== "active" || !state.change.has(change.id) ? [] : change.links.flatMap((link) => {
        if (link.kind === "splitFrom" || (link.kind === "fulfills") !== (change.kind === "written")) return [];
        const plan = old.change.get(link.plan);
        if (plan === undefined || (links.merged.get(change.id) ?? []).includes(plan.id) || links.replaced.get(plan.id) === change.id) return [];
        const replacedBy = links.replaced.get(plan.id);
        // 旧版在这条线上看得到兑现、取代它的那一条，就不算它；两条都留着以后它又算进来。
        const again = mains(converted).filter((line) => oldLines.visible(line, plan.id) && oldLines.visible(line, change.id) && state.change.has(plan.id) && table.visible(line, plan.id));
        const why = plan.status === "undone" ? "那条计划已经撤销"
            : replacedBy !== undefined ? `那条计划已经由 ${named(replacedBy)} 取代`
            : lineOf(plan.at) !== lineOf(change.at) ? `两条不在同一条世界线上（计划在${lineName(lineOf(plan.at))}，${link.kind === "fulfills" ? "写成的" : "取代它的"}在${lineName(lineOf(change.at))}），两条都留着${again.length === 0 ? "" : `；按计划读${again.map(lineName).join("、")}时，原来不算的那条计划现在又算进来`}`
            : links.target.has(plan.id) ? `那条计划已经并进先后更晚的 ${named(links.target.get(plan.id)!)}`
            : link.kind === "fulfills" && layout.rankOf(change) === null ? "写成的这一条没有先后（未排章，或所在的章已经删除），旧版不算它兑现了计划，两条都留着"
            : "合并会少掉一条世界线，两条都留着";
        return [{ids: [change.id, plan.id], text: `${named(change.id)} ${link.kind === "fulfills" ? "兑现" : "取代"} ${named(plan.id)}：${why}`}];
    }))));
    section("idea", "转成设想的计划", "它们是某次兑现时拆出来的剩余部分，而那次兑现后来撤销了，或所在的章已经删除，旧版因此不把它们算进任何地方。还要的话改成“定了”。", true, [...links.idea].filter((id) => state.change.has(id)).sort(compareIds).map((id) => ({ids: [id], text: named(id)})));

    /* 因果 */
    section("redirected", "改指的引用", "原来指着并掉的、被取代的计划，现在指着留下的那一拍。", true, redirects(converted, named));
    section("cause-moved", "因为前因在后而挪了先后的拍", "新版里前因一定早于后果。下面的拍连同接在它后面的挪到了前因之后，原来那一章的末尾不再算它们的设定变化。", true, causal.moved.map(({cause, changes: ids}) => ({ids: [cause, ...ids], text: `${list(ids)} 挪到 ${named(cause)} 之后`})));
    section("cause-kept", "前因在后、没有挪的", "挪动会改掉某条世界线的切口、触发处、结束点或它继承的内容，所以照旧留着。之后改到它们时应用会要你先处理。", true, causal.kept.map(({cause, effect}) => ({ids: [effect, cause], text: `${named(effect)} 的前因 ${named(cause)} 排在它后面`})));
    section("cause-dropped", "去掉的前因", "这些前因会让因果绕成圈：“同时”发生的几拍在新版里算一个点，合并计划也会让一拍指着自己。", true, [
        ...causal.dropped.map(({cause, effect}) => ({ids: [effect, cause], text: `${named(effect)} 不再以 ${named(cause)} 为前因`})),
        ...changes.flatMap((change) => (state.change.has(change.id) ? (change.causedBy ?? []).filter((cause) => cause !== change.id && redirected(cause) === change.id).map((cause) => ({ids: [change.id, cause], text: `${named(change.id)} 原来以并进自己的计划 ${named(cause)} 为前因`})) : [])),
    ]);
    section("time-dropped", "去掉的时间说法", "说的是“在并进自己的计划之前或之后”。", true, changes.flatMap((change) => (state.change.has(change.id) ? (change.when ?? []).flatMap((statement) => ((statement.kind === "after" || statement.kind === "before") && redirected(statement.of) === change.id ? [{ids: [change.id, statement.of], text: `${named(change.id)}${statement.quote === undefined ? "" : `：“${statement.quote}”`}`}] : [])) : [])));

    section("time-split", "换了写法的“同时”", "时间的意思没有变，只是写法换了，不用核对。新版把写成“同时”的几拍算在最早那一拍所在的章；下面的拍与它离得远，照搬的话它的设定变化会读不到，或者撤销别的拍以后就读不到，所以换成“不早于”加“不晚于”，先后各算各的。", false, changes.flatMap((change) => (state.change.has(change.id) ? (state.change.get(change.id)!.when ?? []).flatMap((statement) => (statement.kind === "before" && [change.id, statement.of].some((id) => projection.untied.has(id)) && statement.gap !== undefined && "unit" in statement.gap && statement.gap.min === 0 && statement.gap.max === undefined ? [{ids: [change.id, statement.of], text: `${named(change.id)} 与 ${named(statement.of)}${statement.quote === undefined ? "" : `：“${statement.quote}”`}`}] : [])) : [])));

    /* 文字 */
    section("text-cut", "一句话太长、截断了的", "新版一拍有一句最多 200 字的“一句话”与更长的“描述”。一句话取原文的第一句，太长的截断；原文完整地在描述里。", true, changes.flatMap((change) => (state.change.has(change.id) && sentenceOf(change.text).cut ? [{ids: [change.id], text: named(change.id)}] : [])));
    section("text-empty", "原来没有文字的拍", "新版要有一句话，写成了“（没有文字）”。", true, changes.flatMap((change) => (state.change.has(change.id) && change.text.trim() === "" ? [{ids: [change.id], text: change.id}] : [])));

    /* 剧情线 */
    const labels = [...layout.labels].sort((a, b) => compareIds(a[0], b[0])).filter(([id]) => old.entry.has(id));
    section("labels", "剧情线变成了标签", "新版的剧情线是拍上的标签。颜色是自动给的，可以改。", true, labels.map(([id, label]) => {
        const entry = old.entry.get(id)!;
        const parent = entry.parent === null ? undefined : old.entry.get(entry.parent);
        const name = labelName(entry);
        return {ids: [id, label.id], text: `${named(id)} → 标签 ${label.id}“${name}”${entry.deleted === true && entry.type === PLOTLINE ? "（已删除）" : ""}${label.dropEntry ? "" : `；条目另外留着，因为${label.reasons.join("、")}`}${parent !== undefined && layout.labels.has(parent.id) ? `；原来在剧情线“${parent.init.name}”下面，标签没有上下级` : ""}`};
    }));

    /* 先后、出场、核对点 */
    section("chapter-gone", "所在的章已经删除的拍", "旧版里它们不参与任何计算；新版里是“没有先后”的拍。要用的话在因果网里给它排先后。", true, changes.flatMap((change) => (state.change.has(change.id) && change.at.kind === "chapter" && !order.has(change.at.chapter) ? [{ids: [change.id], text: `${named(change.id)}，原来在${chapterName(change.at.chapter)}`}] : [])));
    section("check-dropped", "去掉的核对点", "所在的章已经删除、也没有挂在哪一拍上，旧版从不比较它们。", true, [...old.check.values()].filter((check) => !state.check.has(check.id)).map((check) => ({ids: [check.id], text: `${check.id}：${named(check.at.entry)} 的 ${check.at.path} 应当是 ${String(check.value)}${check.told.quote === undefined ? "" : `（“${short(check.told.quote)}”）`}`})));
    section("appears", "换了写法的出场位置", "新版的出场写成“某一拍之后”。旧版里一直算没出场的：已经有拍改它、提到它的，放在最早的那一拍之前；没有的放在此刻主线的最后一拍之后，从讲到那一拍的那一章末尾起就算出场了。在看不到那一拍的世界线上，条目算从头就有。不对就改。", true, [...old.entry.values()].flatMap((entry) => {
        if (entry.appears === undefined || !state.entry.has(entry.id)) return [];
        const now = state.entry.get(entry.id)!.appears;
        const at = entry.appears;
        const never = at.kind === "unscheduled" || (at.kind === "chapter" && !order.has(at.chapter)) ? "（旧版里一直算没出场）" : "";
        return [{ids: [entry.id], text: `${named(entry.id)}：原来在${where(at)}${never}，现在${now === undefined ? "从头就有" : now.kind === "initial" ? "从最开头" : `在 ${named(now.change)} 之${now.kind === "after" ? "后" : "前"}`}`}];
    }));

    section("basis-dropped", "改成估算的依据", "这些数原来写着由某个核对点推出，而那个核对点去掉了。数没有变。", true, [
        ...[...old.entry.values()].flatMap((entry) => Object.entries(entry.initBasis ?? {}).flatMap(([address, basis]) => (basis.kind === "derived" && old.check.has(basis.check) && !state.check.has(basis.check) && state.entry.has(entry.id) ? [{ids: [entry.id, basis.check], text: `${named(entry.id)} 初值的 ${address}，原来由 ${basis.check} 推出`}] : []))),
        ...changes.flatMap((change) => (state.change.has(change.id) ? change.patches.flatMap((patch) => (patch.basis?.kind === "derived" && old.check.has(patch.basis.check) && !state.check.has(patch.basis.check) ? [{ids: [change.id, patch.basis.check], text: `${named(change.id)} 改的 ${named(patch.at.entry)} ${patch.at.path}，原来由 ${patch.basis.check} 推出`}] : [])) : [])),
    ]);
    section("dangling", "本来就指着不存在的拍的引用", "旧版不查已撤销的变更写了什么，它们在旧日志里就是这样，照原样留着。以后要恢复这些拍，先把引用改掉。", true, changes.flatMap((change) => {
        const missing = [...new Set([...(change.causedBy ?? []), ...(change.when ?? []).flatMap((statement) => (statement.kind === "after" || statement.kind === "before" ? [statement.of] : [])), change.fork?.cut, change.fork?.trigger, change.fork?.endAt].filter((id) => id !== undefined && !old.change.has(id)))] as string[];
        return missing.length === 0 || !state.change.has(change.id) ? [] : [{ids: [change.id], text: `${named(change.id)} 指着 ${missing.join("、")}`}];
    }));
    section("reserved-fields", "去掉的多余字段", "旧版没有这些字段，是别的程序多写进去的；名字与新版的字段相同，留着会被当成新版的意思。原文在备份里。", true, OLD_KINDS.flatMap((kind) => [...old[kind].values()].flatMap((value) => {
        const found = [...reservedFields(kind, value)];
        return found.length === 0 ? [] : [{ids: [value.id], text: `${named(value.id)}：${found.map(([path, item]) => `${path} = ${JSON.stringify(item)}`).join("；")}`}];
    })));

    /* 读数 */
    section("reading", "换了从哪一章起算的拍", "新版的“第 N 章末尾”按讲到哪里换算，不按安放在哪一章。下面的拍现在从另一章的末尾起算进来，会影响那几章读到的设定。旧版把已经写过的章里没兑现的计划推到下一章才算，新版不推。拆出来的计划，旧版要在那条线上看得到拆出它的那次兑现才算，新版继承来的都算。计划只影响“按计划”读到的。", true, readingChanges(converted, oldLines, named, nth, lineName));
    section("reading-start", "在章开头就算进来的拍", "旧版的“第 N 章开头”不含这一章的任何内容；新版是这一章讲到的第一拍之前，排在它前面而没有讲述的拍会先算进来。", false, startChanges(converted, list, chapterName));
    section("child-line", "支线里看不到的计划", "旧版的支线带着分叉以前在父线写下的计划，支线的支线也带着；新版的支线只继承切口以前的拍。要用的话在支线上重新排一拍。", true, mains(converted).flatMap((line) => {
        if (line === MAIN_LINE) return [];
        // 并掉的计划看留下的那一拍：它在切口之后写成时，支线上原来还没兑现的这条计划就跟着没了。
        const gone = changes.filter((change) => change.kind === "plan" && !table.visible(line, redirected(change.id)) && oldLines.open(line, change.id));
        return gone.length === 0 ? [] : [{ids: [line, ...gone.map((change) => change.id)], text: `${lineName(line)}：${gone.map((change) => `${named(change.id)}${links.target.has(change.id) ? `（并进了 ${named(redirected(change.id))}）` : ""}`).join("、")}`}];
    }));
    section("line-planned", "只有计划定义的世界线", "旧版按实际读时没有这条线，线上写成的也不算；新版里线由定了的分叉定义，按实际读、按计划读都有它。", true, mains(converted).flatMap((line) => (oldLines.lines.get(line)?.planned === true ? [{ids: [line, oldLines.lines.get(line)!.fork.id], text: lineName(line)}] : [])));
    section("line-end", "换了结束点的世界线", "原来的结束点是一条并掉的、被取代的计划，留下的那一拍没有先后，或排在这条线别的拍前面，不能当结束点。现在用这条线上原来不晚于结束点的最后一拍。", true, [...projection.lineEnds].filter(([id]) => state.change.has(id)).map(([id, last]) => ({ids: [id, ...(last === null ? [] : [last])], text: `${lineName(old.change.get(id)!.fork!.line)}：原来到 ${named(old.change.get(id)!.fork!.endAt!)}，现在${last === null ? "没有结束点，一直往下" : `到 ${named(last)}`}`})));
    section("line-unbuildable", "建不出来的世界线", "这条线的切口或触发处没有先后（多半是所在的章删了），线上的内容暂时读不到。给切口排上先后就会恢复。", true, [...table.lines.values()].filter((line) => line.unbuildable !== null).map((line) => ({ids: [line.id, line.fork.id], text: `${lineName(line.id)}（${line.unbuildable!}）`})));

    /* 补的讲述 */
    const told = (edge: boolean) => [...state.change.values()].flatMap((change) => change.told.flatMap((telling) => (isAdded(telling.id, old) && (telling.edge !== undefined) === edge ? [{ids: [change.id, telling.id], text: `${named(change.id)}：${chapterName(telling.chapter!)}${telling.edge === undefined ? "" : telling.edge === "start" ? "开头" : "末尾"}`}] : [])));
    section("told-edge", "补上“在某一章写下”的拍", "旧版按拍所在的章算，新版按讲到哪里算。这些拍没有写讲在哪里（多半是在某一章直接改了设定），或讲在别处、单靠它读不到。补上这一条，读到那一章时才算得上它们；在应用里这几条写着“从旧版转换时补上”。", false, told(true));
    section("told-outline", "补上安排在哪一章的计划", "这些计划原来只安放在某一章、没有细纲。新版写成“打算在这一章讲”。", false, told(false));

    const undo = undoDifferences(converted, oldLines, named, nth, lineName);
    section("undo-early", "撤销别的拍以后，可能提前算进来的", UNDO_EARLY, false, undo.early);
    section("undo-split", "撤销一次兑现以后，仍然算着的计划", UNDO_SPLIT, false, undo.split);

    section("not-revertable", "还原不了的改动记录", "这几次改动太大，超过新版一次写入的上限。内容都在，只是不能整次还原；要撤掉其中的东西就逐条改。", true, tooLarge(converted).map(({revision, title, reason}) => ({ids: [revision], text: `${revision}「${title}」：${reason}`})));

    return {schema: 1, from: 2, to: 3, directory, counts: countsOf(converted), sections};
}

export interface TooLarge {
    readonly revision: string;
    readonly title: string;
    readonly reason: string;
    /** 它已经被后面的修订还原掉了，或它自己就是一次还原：再要还原它的机会很小，转换前不拦，只在报告里列。 */
    readonly undone: boolean;
}

/**
 * 转换以后再也不能整次还原的修订：还原是一次写入，受新版一次写多少对象、一行多长的上限约束，旧版没有前一条，合并兑现链又会让一行变长。
 * 还原写下的与这条修订改的是同一批对象的前后两面，大小相当，所以按修订自己量。
 */
export function tooLarge(converted: Converted): TooLarge[] {
    const revisions = converted.segments.flatMap((segment) => segment.revisions);
    // 从最后往前：还原掉的那次还原不算数。
    const undone = new Set<string>();
    for (const revision of [...revisions].reverse()) if (!undone.has(revision.id)) for (const id of revision.reverts ?? []) undone.add(id);
    return revisions.flatMap((revision) => {
        const objects = revision.ops.filter((op) => op.kind !== "chapters").length;
        const bytes = Buffer.byteLength(JSON.stringify({format: 3, ...revision})) + 1;
        const why = [...(objects > MAX_REQUEST_OBJECTS ? [`改了 ${String(objects)} 个对象，上限 ${String(MAX_REQUEST_OBJECTS)}`] : []), ...(bytes > LINE_LIMIT ? [`有 ${String(bytes)} 字节，上限 ${String(LINE_LIMIT)}`] : [])];
        return why.length === 0 ? [] : [{revision: revision.id, title: short(revision.title), reason: why.join("；"), undone: undone.has(revision.id) || revision.reverts !== undefined}];
    });
}

/** 建得出来的世界线，父线在子线之前。 */
const mains = (converted: Converted): string[] => [...converted.mains.keys()].filter((line) => line === MAIN_LINE || converted.table.lines.get(line)?.unbuildable === null).sort((a, b) => converted.table.ancestors(a).length - converted.table.ancestors(b).length);

/** 补上的讲述在旧世界里没有。 */
function isAdded(id: string, old: Converted["layout"]["final"]): boolean {
    let known = KNOWN.get(old);
    if (known === undefined) KNOWN.set(old, (known = new Set([...old.change.values()].flatMap((change) => change.told.map((telling) => telling.id)))));
    return !known.has(id);
}
const KNOWN = new WeakMap<object, Set<string>>();

const plain = (marks: readonly Mark[] | undefined): readonly Mark[] => (marks ?? []).filter((mark) => mark.kind !== MARK_IDS.node);

/** 一条计划并进写成的拍时，带过来的与没带过来的。 */
function mergedParts(converted: Converted, written: OldChange, plan: OldChange, named: (id: string) => string): {readonly carried: string[]; readonly left: string[]} {
    const {links, layout, projection} = converted;
    const after = converted.state.change.get(written.id);
    const carried: string[] = [];
    const left: string[] = [];
    if (after === undefined) return {carried, left};
    const name = (id: string): string => `“${converted.layout.final.entry.get(id)?.init.name ?? id}”`;
    const said = (statements: NonNullable<OldChange["when"]>): string => statements.map((statement) => ("quote" in statement && statement.quote !== undefined ? `“${statement.quote}”` : `${statement.kind}${"of" in statement ? ` ${named(statement.of)}` : ""}${"gap" in statement && statement.gap !== undefined ? ` ${JSON.stringify(statement.gap)}` : ""}`)).join("、");
    const times = plan.when ?? [];
    // 说的是兑现它的那一拍自己的，并过去就成了指着自己，去掉。
    const toSelf = times.filter((statement) => (statement.kind === "after" || statement.kind === "before") && (links.target.get(statement.of) ?? statement.of) === written.id);
    const kept = times.filter((statement) => !toSelf.includes(statement));
    if (written.nature === "narration" && times.length > 0) left.push(`时间（${said(times)}；叙述不能带时间说法）`);
    else if ((written.when ?? []).length > 0 && times.length > 0) left.push(`时间（${said(times)}；写成的自己写了时间）`);
    else {
        if (kept.length > 0) carried.push("时间");
        if (toSelf.length > 0) left.push(`时间（${said(toSelf)}；说的就是写成的这一拍）`);
    }
    const lines = plan.lines.filter((line) => !written.lines.includes(line) && layout.labels.has(line));
    if (lines.length > 0) carried.push(`剧情线${lines.map(name).join("")}`);
    const first = layout.firstLocated(written.told);
    if (first === undefined) {
        if (plan.told.length > 0) carried.push("细纲里的讲述");
    } else {
        const own = new Set(written.told.flatMap((telling) => telling.marks ?? []).map((mark) => mark.foreshadow));
        const nodes = plan.told.filter((telling) => telling.source !== "chapter").flatMap((telling) => telling.marks ?? []).filter((mark) => mark.kind === MARK_IDS.node && typeof mark.foreshadow === "string");
        const moved = nodes.filter((mark) => !own.has(mark.foreshadow) && (after.told.find((telling) => telling.id === first.id)?.marks ?? []).some((other) => other.kind === MARK_IDS.node && other.foreshadow === mark.foreshadow));
        if (moved.length > 0) carried.push(`伏笔${moved.map((mark) => name(mark.foreshadow as string)).join("")}的节点`);
        const quoted = plan.told.filter((telling) => layout.locate(telling) !== null);
        if (quoted.length > 0) carried.push(`正文讲述${quoted.map((telling) => `“${telling.quote!}”`).join("")}`);
        const lost = plan.told.filter((telling) => telling.source === "chapter" && !quoted.includes(telling));
        if (lost.length > 0) left.push(`正文里找不到原句的讲述${lost.map((telling) => `“${telling.quote ?? ""}”`).join("")}`);
        const marks = plan.told.filter((telling) => !quoted.includes(telling)).flatMap((telling) => plain(telling.marks));
        if (marks.length > 0) left.push(`讲述上的标注（${marks.map((mark) => JSON.stringify(mark)).join("、")}）`);
    }
    const causes = (plan.causedBy ?? []).map((cause) => links.target.get(cause) ?? cause).filter((cause) => cause !== written.id);
    const own = new Set((written.causedBy ?? []).map((cause) => links.target.get(cause) ?? cause));
    const more = [...new Set(causes)].filter((cause) => !own.has(cause));
    const fits = more.filter((cause) => projection.causeFits(cause, written.id) && !projection.droppedCauses.has(`${written.id}\u0000${cause}`));
    if (fits.length > 0) carried.push(`前因 ${fits.map(named).join("、")}`);
    const later = more.filter((cause) => !fits.includes(cause));
    if (later.length > 0) left.push(`不早于它的前因 ${later.map(named).join("、")}`);
    if (plan.text.trim() !== written.text.trim() && short(plan.text) !== plan.text.trim()) left.push(`计划的文字（${plan.text.trim().replace(/\s+/gu, " ")}）`);
    const cast = (plan.cast ?? []).filter((member) => !(written.cast ?? []).some((other) => other.who === member.who && other.label === member.label && other.role === member.role && other.as === member.as));
    if (cast.length > 0) left.push(`参与者 ${cast.map((member) => `${member.who === undefined ? `“${member.label ?? ""}”` : name(member.who)}（${[member.role, ...(member.as === undefined ? [] : [`马甲 ${name(member.as)}`])].join("，")}）`).join("、")}`);
    const involves = plan.involves.filter((id) => !written.involves.includes(id));
    if (involves.length > 0) left.push(`涉及 ${involves.map(name).join("、")}`);
    if (plan.patches.length > 0) left.push(`打算的设定变化 ${plan.patches.map((patch) => `${name(patch.at.entry)} ${patch.at.path} ${patch.op} ${JSON.stringify(patch.value) ?? ""}`).join("；")}`);
    if (plain(plan.marks).length > 0) left.push(`拍上的标注（${plain(plan.marks).map((mark) => JSON.stringify(mark)).join("、")}）`);
    return {carried, left};
}

/** 改指了的引用，按引用者列。 */
function redirects(converted: Converted, named: (id: string) => string): ReportItem[] {
    const {layout: {final}, links: {target}, state} = converted;
    const items: ReportItem[] = [];
    const note = (owner: string, label: string, what: string, from: string | undefined) => {
        const to = from === undefined ? undefined : target.get(from);
        if (to !== undefined && to !== owner) items.push({ids: [owner, from!, to], text: `${label}的${what}：${named(from!)} → ${named(to)}`});
    };
    for (const change of final.change.values()) {
        if (!state.change.has(change.id)) continue;
        for (const cause of change.causedBy ?? []) note(change.id, named(change.id), "前因", cause);
        for (const statement of change.when ?? []) if (statement.kind === "after" || statement.kind === "before") note(change.id, named(change.id), "时间说法", statement.of);
        note(change.id, named(change.id), "切口", change.fork?.cut);
        note(change.id, named(change.id), "触发处", change.fork?.trigger);
        if (!converted.projection.lineEnds.has(change.id)) note(change.id, named(change.id), "结束点", change.fork?.endAt);
    }
    for (const check of final.check.values()) if (state.check.has(check.id)) note(check.id, `核对点 ${check.id}`, "挂靠", check.anchor?.change);
    for (const decision of final.decision.values()) for (const about of decision.about) if (about.kind === "change") note(decision.id, `决策 ${decision.id}「${short(decision.text)}」`, "关联", about.id);
    return items;
}

const rankOf = (change: StoryChange): Rank => changeRank(change.id, change.at!);
const counted = (change: StoryChange): boolean => change.at !== undefined && change.certainty !== "idea" && change.status === "active";

/**
 * 一条线各章末尾换算到哪里。子线上与引擎的读法（nb-canon 的 `createResolver`）一致：分叉以前的拍都讲完以后的章，至少到切口之后。“在某一章写下”
 * 那种讲述不算讲过，所以分叉以前的拍只有这种讲述时，从第一章起就到切口了。
 */
function chapterEnds(converted: Converted, line: string): Rank[] {
    const {order, state, table} = converted;
    const main = converted.mains.get(line)!;
    const cuts: StoryChange[] = [];
    for (let at = line; at !== MAIN_LINE; at = table.lines.get(at)!.parent) {
        const cut = state.change.get(table.lines.get(at)!.fork.fork.cut)!;
        // 祖先线的切口排在这条线的切口之后时，不在这条线上。
        if (cuts.every((own) => compareRanks(rankOf(cut), rankOf(own)) <= 0)) cuts.push(cut);
    }
    const reached = cuts.map((cut) => ({through: main.lastChapterThrough(rankOf(cut)), rank: [cut.at!, cut.id, 2, ""] as Rank}));
    return order.ids.map((chapter, index) => reached.reduce((end, {through, rank}) => (index > through && compareRanks(rank, end) > 0 ? rank : end), main.resolve({kind: "chapter", chapter, edge: "end"}) as Rank));
}

/** 从哪一章的末尾起算进来，旧版与新版不同的拍。逐条世界线比；继承来的与父线上变得一样时不重复列。 */
function readingChanges(converted: Converted, oldLines: OldLines, named: (id: string) => string, nth: (index: number) => string, lineName: (id: string) => string): ReportItem[] {
    const {order, state, table} = converted;
    const items: ReportItem[] = [];
    if (order.ids.length === 0) return items;
    const since = (index: number): string => (index < 0 || index >= order.ids.length ? "在各章末尾都读不到" : `从${nth(index)}末尾起`);
    const found = new Map<string, Map<string, string>>();
    for (const line of mains(converted)) {
        const ends = chapterEnds(converted, line);
        const here = new Map<string, string>();
        found.set(line, here);
        const fork = line === MAIN_LINE ? undefined : table.lines.get(line)!.fork;
        const carry = fork?.fork.carry ?? [];
        if (fork !== undefined && carry.length > 0) {
            // 旧版排在切口紧后面，从切口那一章起算；新版要等切口以前的拍都讲完，从下一章起算，或从这条线自己的第一拍起（worldlines 输出 6）。
            const cut = state.change.get(fork.fork.cut)!;
            const was = Math.max(oldLines.start(line, cut.id)!, 0);
            const now = ends.findIndex((end) => compareRanks([cut.at!, cut.id, 2, ""], end) <= 0);
            if (was !== now) items.push({ids: [line, fork.id], text: `${lineName(line)}：从原来的线上带过来的值（${carry.map(({entry, path}) => `${named(entry)} 的 ${path}`).join("、")}）：原来${since(was)}，现在${now < 0 ? "在各章末尾都读不到，线上有了自己的拍才读得到" : since(now)}`});
        }
        for (const change of state.change.values()) {
            if (!counted(change) || !table.visible(line, change.id)) continue;
            const start = oldLines.start(line, change.id);
            if (start === null) continue;
            const counts = oldLines.counts(line, change.id);
            // 前史在旧版从第一章开头起就算进来，按章末尾比时与第一章相同。
            const was = Math.max(start, 0);
            const now = ends.findIndex((end) => compareRanks(rankOf(change), end) < 0);
            if (now === (counts && was < order.ids.length ? was : -1)) continue;
            const text = `${named(change.id)}${change.booked === true ? "" : "（计划）"}：原来${!counts ? "在这条线上不算" : start < 0 ? "从开篇以前起" : since(was)}，现在${since(now)}`;
            here.set(change.id, text);
            if (line !== MAIN_LINE && found.get(table.lines.get(line)!.parent)?.get(change.id) === text) continue;
            items.push({ids: [change.id], text: `${line === MAIN_LINE ? "" : `${lineName(line)}：`}${text}`});
        }
    }
    return items;
}

const UNDO_EARLY = "有的拍在前面的章里就提前讲到了，排的先后却在后面。现在各章照原来的算；撤销别的拍以后，从提前讲到的那一章起就可能把它、连同排在它前面的拍算进来。最后一章末尾不受影响。支线上，撤销分叉以前的拍以后，分叉前的几章还可能提前读到分叉那一刻的设定，这一种没有逐条列。";
const UNDO_SPLIT = "一条计划只写成了一部分时，剩下的会拆成另一条计划。旧版撤销写成的那一拍，拆出来的计划就不再算；新版照样算，不要的话把它也撤销。只影响“按计划”读到的。";

/**
 * 转换以后撤销一拍，读数会与旧版撤销同一拍不同的两处（Spec“边界与兼容”）。转换那一刻两版还一样，所以不在“换了从哪一章起算”里，只能按
 * 现在的讲述与拆分推出可能受影响的章。
 */
function undoDifferences(converted: Converted, oldLines: OldLines, named: (id: string) => string, nth: (index: number) => string, lineName: (id: string) => string): {readonly early: ReportItem[]; readonly split: ReportItem[]} {
    const {order, state, table, layout} = converted;
    const early: ReportItem[] = [];
    const split: ReportItem[] = [];
    const seen = new Map<string, Map<string, string>>();
    for (const line of mains(converted)) {
        const main = converted.mains.get(line)!;
        const prefix = line === MAIN_LINE ? "" : `${lineName(line)}：`;
        const here = new Map<string, string>();
        seen.set(line, here);
        // 继承来的、与父线上说法一样的不重复列。
        const add = (items: ReportItem[], key: string, ids: readonly string[], text: string) => {
            here.set(key, text);
            if (line === MAIN_LINE || seen.get(table.lines.get(line)!.parent)?.get(key) !== text) items.push({ids, text: `${prefix}${text}`});
        };
        const view = [...state.change.values()].filter((change) => counted(change) && table.visible(line, change.id)).sort((a, b) => compareRanks(rankOf(a), rankOf(b)));
        /** 排到这一拍为止，改了设定的拍最晚从哪一章末尾起算。 */
        let latest = -1;
        for (const change of view) {
            if (change.patches.length > 0) latest = Math.max(latest, Math.min(oldLines.start(line, change.id) ?? -1, order.ids.length));
            const told = change.told.flatMap((telling) => {
                const index = telling.edge === undefined && telling.chapter !== undefined && (telling.source === "chapter" || telling.source === "outline") && main.classify(telling.id) !== "main" ? order.index(telling.chapter) : undefined;
                return index === undefined || index >= latest ? [] : [index];
            });
            if (told.length === 0) continue;
            const from = Math.min(...told);
            add(early, `early ${change.id}`, [change.id], `${named(change.id)}${from === latest - 1 ? `：${nth(from)}末尾` : `：${nth(from)}到${nth(latest - 1)}的末尾`}`);
        }
        const ends = chapterEnds(converted, line);
        for (const change of view) {
            if (change.booked === true || change.patches.length === 0) continue;
            const from = ends.findIndex((end) => compareRanks(rankOf(change), end) < 0);
            if (from < 0) continue;
            for (const link of layout.final.change.get(change.id)?.links ?? []) {
                const by = link.kind === "splitFrom" ? state.change.get(link.by) : undefined;
                if (by?.status === "active" && table.visible(line, by.id)) add(split, `split ${change.id} ${by.id}`, [by.id, change.id], `撤销 ${named(by.id)} 以后，${named(change.id)}仍从${nth(from)}末尾起算`);
            }
        }
    }
    return {early, split};
}

/** 各章开头多算进来的、安放在本章的拍。 */
function startChanges(converted: Converted, list: (ids: readonly string[]) => string, chapterName: (id: string) => string): ReportItem[] {
    const {order, mains, state, layout} = converted;
    const main = mains.get(MAIN_LINE)!;
    const byChapter = new Map<number, StoryChange[]>();
    for (const change of state.change.values()) {
        const was = oldChapter(layout, change.id);
        if (!counted(change) || was === null || changeLine(change) !== MAIN_LINE) continue;
        byChapter.set(was, [...(byChapter.get(was) ?? []), change]);
    }
    return order.ids.flatMap((chapter, index) => {
        const start = main.resolve({kind: "chapter", chapter, edge: "start"}) as Rank;
        const ids = (byChapter.get(index) ?? []).filter((change) => compareRanks(rankOf(change), start) < 0).map((change) => change.id);
        return ids.length === 0 ? [] : [{ids, text: `${chapterName(chapter)}：${list(ids)}`}];
    });
}

function countsOf(converted: Converted): ReportCounts {
    const {layout: {final: old}, state} = converted;
    const told = (changes: Iterable<{readonly told: readonly {readonly source: string}[]}>, source: string): number => [...changes].reduce((total, change) => total + change.told.filter((telling) => telling.source === source).length, 0);
    const size = (values: Iterable<unknown>): number => [...values].length;
    return {
        revisions: converted.segments.reduce((total, segment) => total + segment.revisions.length, 0),
        before: {
            entries: old.entry.size, changes: old.change.size,
            written: size([...old.change.values()].filter((change) => change.kind === "written")), plans: size([...old.change.values()].filter((change) => change.kind === "plan")),
            checks: old.check.size, decisions: old.decision.size, suggestions: old.suggestion.size,
            chapterTellings: told(old.change.values(), "chapter"), outlineTellings: told(old.change.values(), "outline"),
        },
        after: {
            entries: state.entry.size, labels: state.record.size, changes: state.change.size,
            booked: size([...state.change.values()].filter((change) => change.booked === true)), unbooked: size([...state.change.values()].filter((change) => change.booked !== true)),
            checks: state.check.size, decisions: state.decision.size, suggestions: state.suggestion.size,
            chapterTellings: told(state.change.values(), "chapter"), outlineTellings: told(state.change.values(), "outline"),
            chapters: converted.order.ids.length,
        },
    };
}

/** 给作者读的报告。 */
export function reportText(report: Report): string {
    const {before, after, revisions} = report.counts;
    const review = report.sections.filter((section) => section.review);
    const undo = [{id: "undo-early", note: UNDO_EARLY}, {id: "undo-split", note: UNDO_SPLIT}];
    const info = report.sections.filter((section) => !section.review && !undo.some(({id}) => id === section.id));
    const write = (section: ReportSection): string[] => [`### ${section.title}（${String(section.items.length)}）`, "", ...(section.note === "" ? [] : [section.note, ""]), ...section.items.map((item) => `- ${item.text}`), ""];
    const row = (name: string, was: number | undefined, now: number | undefined, why = ""): string => `| ${name} | ${was === undefined ? "—" : String(was)} | ${now === undefined ? "—" : String(now)} | ${why} |`;
    return [
        "# 世界转换报告",
        "",
        report.directory === null ? "这是试运行：没有改动任何文件。" : `世界日志已从格式 2 换成格式 3。原来的日志逐字节备份在 \`${report.directory.replaceAll("\\", "/")}/log/\`；确认转换无误以后可以删掉这个目录。`,
        "",
        "## 数量对照",
        "",
        "| | 转换前 | 转换后 | 说明 |",
        "|---|---|---|---|",
        row("改动记录", revisions, revisions, "每一条都留着"),
        row("条目", before.entries, after.entries, before.entries === after.entries ? "" : "少掉的是变成标签的剧情线"),
        row("标签", undefined, after.labels, "由剧情线变来"),
        row("剧情变更（拍）", before.changes, after.changes, before.changes === after.changes ? "" : "少掉的是并掉的、被取代的计划"),
        row("写成的", before.written, after.booked),
        row("计划", before.plans, after.unbooked),
        row("正文讲述", before.chapterTellings, after.chapterTellings),
        row("细纲讲述", before.outlineTellings, after.outlineTellings, before.outlineTellings === after.outlineTellings ? "" : "并掉的计划的细纲讲述不再单列；没有细纲的计划补了一条"),
        row("核对点", before.checks, after.checks),
        row("决策", before.decisions, after.decisions),
        row("正文建议", before.suggestions, after.suggestions),
        row("章", undefined, after.chapters, "取自活页夹，没有改动"),
        "",
        "## 要你核对的",
        "",
        ...(review.length === 0 ? ["没有。", ""] : review.flatMap(write)),
        // 两处不同不管这部作品碰没碰到都写：以后写下的拍也会碰到。
        "## 以后撤销拍时，与旧版不同的两处",
        "",
        ...undo.flatMap(({id, note}) => {
            const items = report.sections.find((section) => section.id === id)?.items ?? [];
            return [`${note}${items.length === 0 ? "这部作品现在没有这样的。" : `这部作品里有 ${String(items.length)} 处：`}`, "", ...items.map((item) => `- ${item.text}`), ...(items.length === 0 ? [] : [""])];
        }),
        ...(info.length === 0 ? [] : ["## 另外做了这些", "", ...info.flatMap(write)]),
    ].join("\n");
}
