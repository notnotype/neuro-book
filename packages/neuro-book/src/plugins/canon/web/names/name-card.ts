/**
 * 名字小卡片写什么（docs/specs/workbench/prose-marks.md 的“小卡片”）：最醒目的是条目的一句话简介，下面至多三行很轻的，都取这一章开头
 * 的样子。没有的就不写，不拿别的顶上来。
 *
 * 还没揭晓的马甲按它自己写：不写别名（里面常有本名），也不写知情（剧情按本体算，写出来就等于说了它是谁）；本体的卡片上不提它的马甲。
 */

import type {AnnotationCardItem} from "nbook/plugins/markdown/web/contracts";

import {OPEN_ENTRY_COMMAND} from "../../shared/contracts";
import type {CanonOutputs, EntryCaution} from "../../shared/contracts";
import {nameKindOf, NAME_TONES} from "../../shared/name-marks";
import type {NamedEntry} from "./name-index";
import {canonText} from "../../shared/text";

type Read = Pick<CanonOutputs["entry"], "refNames"> & {readonly view: NonNullable<CanonOutputs["entry"]["view"]>};
type Row = AnnotationCardItem["rows"][number];

/** 一章里最多写两个人的称呼，再多一行放不下。 */
const MAX_CALLS = 2;
/** 卡片画得下几行；提醒那一行可能因为行下已经写了而去掉，这时多给一行补上。 */
const MAX_ROWS = 3;

function fieldOf(read: Read, namespace: string, field: string): unknown {
    return read.view.namespaces[namespace]?.fields[field]?.value;
}

/** 一段文字的值；多行的压成一行。 */
function wordsOf(read: Read, namespace: string, field: string): string | null {
    const value = fieldOf(read, namespace, field);
    const words = typeof value === "string" ? value.replace(/\s+/gu, " ").trim() : "";
    return words === "" ? null : words;
}

function nameOf(read: Read, namespace: string, field: string): string | null {
    const target = (fieldOf(read, namespace, field) as {readonly ref?: unknown} | null | undefined)?.ref;
    return typeof target === "string" ? (read.refNames?.[target] ?? null) : null;
}

/** 依次取第一个有值的写成一行；几处同时有值时不拼成一句，那句话没有出处。 */
function firstRow(...rows: ReadonlyArray<readonly [Row["label"], string | null]>): Row[] {
    const found = rows.find(([, value]) => value !== null);
    return found === undefined ? [] : [{label: found[0], text: found[1]!}];
}

/** 他怎么称呼别人。只写这一章开头已经出场的人；和自己是同一个人的不写。 */
function callsOf(read: Read, entry: NamedEntry, all: ReadonlyMap<string, NamedEntry>): Row[] {
    const relations = fieldOf(read, "rel", "关系");
    const calls = (Array.isArray(relations) ? relations as ReadonlyArray<{readonly id?: unknown; readonly 称呼?: unknown}> : []).flatMap((relation) => {
        const other = typeof relation.id === "string" ? all.get(relation.id) : undefined;
        const call = typeof relation.称呼 === "string" ? relation.称呼.trim() : "";
        if (other === undefined || call === "" || other.sameAs === entry.id || other.id === entry.sameAs) return [];
        return [{name: other.name, call}];
    }).slice(0, MAX_CALLS);
    const [one, two] = calls;
    if (one === undefined) return [];
    const text = two === undefined ? canonText("annotations.names.card.call", one) : canonText("annotations.names.card.calls", {...one, otherName: two.name, otherCall: two.call});
    return [{label: canonText("annotations.names.card.callsLabel"), text}];
}

/** 简介常以身份开头（“星瑕的妹妹，只认识“哥哥””）：第一个逗号前够短就当身份，剩下的才是最醒目的那一句，两处不重复。 */
const BRIEF = /^([^，,；;。]{2,12})[，,；;](.+)$/u;

/** 作者起的种类就是条目上的那个词，原样写。没有种类的不写。 */
const kindText = (entry: NamedEntry): string | undefined => (entry.kind.trim() === "" ? undefined : entry.kind.trim());

const openEntry = (id: string): AnnotationCardItem["open"] => ({title: canonText("annotations.names.card.open"), command: OPEN_ENTRY_COMMAND, args: {id}});

export function nameCard(read: Read, entry: NamedEntry, all: ReadonlyMap<string, NamedEntry>, caution: EntryCaution | null): AnnotationCardItem {
    const kind = nameKindOf(entry.kind);
    const masked = entry.sameAs !== undefined;
    const summary = read.view.summary.replace(/\s+/gu, " ").trim();
    const masks = new Set([...all.values()].filter((other) => other.sameAs === entry.id).map((other) => other.name.trim()));
    const aliases = masked ? [] : read.view.aliases.map((alias) => alias.trim()).filter((alias) => alias !== "" && alias !== read.view.name.trim() && !masks.has(alias));
    const rows: Row[] = [
        ...callsOf(read, entry, all),
        ...(caution === null || masked ? [] : [{label: caution.label, text: caution.text, warn: true, ...(caution.topic === undefined ? {} : {topic: caution.topic})}]),
        ...(kind === "person" ? firstRow(
            [canonText("annotations.names.card.state"), wordsOf(read, "character", "现在的状态")],
            [canonText("annotations.names.card.wearing"), wordsOf(read, "look", "现在穿的")],
            [canonText("annotations.names.card.look"), wordsOf(read, "look", "外貌")],
        ) : []),
        ...(kind === "place" ? firstRow([canonText("annotations.names.card.now"), wordsOf(read, "place", "现状")]) : []),
        ...(kind === "organization" ? firstRow([canonText("annotations.names.card.now"), wordsOf(read, "org", "现状")]) : []),
        ...(kind === "item" ? [...firstRow([canonText("annotations.names.card.holder"), nameOf(read, "item", "持有者")], [canonText("annotations.names.card.keptAt"), nameOf(read, "item", "存放地")]), ...firstRow([canonText("annotations.names.card.now"), wordsOf(read, "item", "状态")])] : []),
        ...firstRow([canonText("annotations.names.card.aliases"), aliases.length === 0 ? null : aliases.join(" · ")]),
    ];
    // 名字的颜色已经说了是人物，所以人物只写身份，没有就不写；别的写种类。
    const identity = kind === "person" ? wordsOf(read, "character", "身份") : null;
    const brief = kind === "person" && identity === null ? BRIEF.exec(summary) : null;
    const what = kind === "person" ? identity ?? brief?.[1] : kindText(entry);
    const lead = brief === null ? summary : brief[2]!.trim();
    return {title: read.view.name, tone: NAME_TONES[kind], ...(what === undefined || what === lead ? {} : {kind: what}), ...(lead === "" ? {} : {lead}), rows: rows.slice(0, caution?.topic === undefined ? MAX_ROWS : MAX_ROWS + 1), open: openEntry(entry.id)};
}

/** 同名的几个里的一个：一行只写种类与简介。 */
export function sameNameItem(read: Read, entry: NamedEntry): AnnotationCardItem {
    const summary = read.view.summary.replace(/\s+/gu, " ").trim();
    const what = kindText(entry);
    return {title: read.view.name, tone: NAME_TONES[nameKindOf(entry.kind)], ...(what === undefined ? {} : {kind: what}), ...(summary === "" ? {} : {lead: summary}), rows: [], open: openEntry(entry.id)};
}
