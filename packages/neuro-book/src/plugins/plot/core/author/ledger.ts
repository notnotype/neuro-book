/**
 * 作者用的伏笔账本（docs/specs/plot/foreshadowing.md 输出 9）：每个伏笔的阶段、意图、上次提到、间隔与“久没提”（与诊断 longSilence
 * 同一个算法，`silenceOf`）、下一步打算（还没落到正文的故事讲述上的节点）、没打算怎么收（只算读取位置之后的未写回收节点，
 * 比诊断 noPayoffPlanned 严，见行里的说明）、节点带要的节点；分段与全表条数。旧的 `ledger`（输出 8）给 Agent 用，口径不变。
 *
 * 导出的读取按视图、模式、位置与参数缓存整张结果（`../view-cache.ts`，同知情索引）：同一份读取输入上的再读、下一页与几个分页读
 * 同一个人只做投影（plot/author-ui.md 输出 20 的“再读与下一页 100 毫秒”）。返回的对象共用，调用方不改它。
 */

import type {CanonReadView, Mode, ReadPosition} from "@notnotype/nb-canon/schema";

import {foreshadowIndex, silenceOf, tellingPositionOf} from "../foreshadowing";
import {perViewCache} from "../view-cache";
import type {ForeshadowNodeTarget, ForeshadowRelated, Role} from "../foreshadowing";

export const LEDGER_SEGMENTS = ["unpaid", "silent", "unplanned", "dropped", "all"] as const;
export type LedgerSegment = (typeof LEDGER_SEGMENTS)[number];

export interface AuthorLedgerNode {
    readonly role: Role;
    readonly chapter: string;
    readonly written: boolean;
    readonly note: string | null;
    readonly ownerKind: "change" | "entry";
    readonly ownerId: string;
    readonly tellingId: string;
    readonly markIndex: number;
    readonly source: "node" | "reveal";
    readonly editableTarget: ForeshadowNodeTarget;
}

export interface AuthorLedgerRow {
    readonly id: string;
    readonly name: string;
    readonly kind: string | null;
    readonly importance: string | null;
    readonly stage: string;
    /** 作者把意图标成了放弃。 */
    readonly dropped: boolean;
    /** 悬念答案指向的知识点 id。 */
    readonly answer: string | null;
    /** 敏感物件（`fs.物件`，触发 `objectTouched`）。 */
    readonly objects: readonly string[];
    /** 一般关联设定（`fs.相关`，不触发 `objectTouched`）。 */
    readonly related: readonly ForeshadowRelated[];
    readonly interval: number | null;
    readonly lastMentioned: string | null;
    /** 已埋、没回收时，从上次提到到读取位置所在章的章数与是否超过参考间隔；否则为 null。 */
    readonly silence: {readonly chapters: number; readonly long: boolean} | null;
    /** 读取位置之后、还没落到正文的故事讲述上的最早节点。 */
    readonly next: {readonly role: Role; readonly chapter: string; readonly plan: string} | null;
    /** 本行展示阶段未放弃且未回收，且在读取位置之后不存在未写的 `payoff` 节点（foreshadowing.md 输出 9）。 */
    readonly unplanned: boolean;
    /** 写了的节点（读到这个位置为止）与还没落到正文的节点，节点带用。 */
    readonly nodes: readonly AuthorLedgerNode[];
}

export function authorLedger(view: CanonReadView, mode: Mode, position: ReadPosition, segment: LedgerSegment = "unpaid"): {readonly rows: readonly AuthorLedgerRow[]; readonly counts: Readonly<Record<LedgerSegment, number>>} {
    return tableCache(view, JSON.stringify([mode, position, segment]), () => buildAuthorLedger(view, mode, position, segment));
}
const tableCache = perViewCache<{readonly rows: readonly AuthorLedgerRow[]; readonly counts: Readonly<Record<LedgerSegment, number>>}>();

function buildAuthorLedger(view: CanonReadView, mode: Mode, position: ReadPosition, segment: LedgerSegment): {readonly rows: readonly AuthorLedgerRow[]; readonly counts: Readonly<Record<LedgerSegment, number>>} {
    const index = foreshadowIndex(view, position, mode);
    const until = tellingPositionOf(position);
    const order = new Map(view.chapters.map((chapter, at) => [chapter, at]));
    const now = position.kind === "chapter" ? (order.get(position.chapter) ?? -1) : -1;
    // 章末读完了这一章：之后的从下一章起；章首这一章的还算“之后”。
    const after = (chapter: string) => {
        const at = order.get(chapter) ?? -1;
        return position.kind === "chapter" && position.edge === "end" ? at > now : at >= now;
    };
    const rows = index.foreshadows.map((foreshadow): AuthorLedgerRow => {
        const stage = index.stage(foreshadow.id, until);
        const dropped = foreshadow.intent === "dropped";
        const written = index.nodesRead(foreshadow.id, until);
        const planned = index.planned.filter((node) => node.foreshadow === foreshadow.id);
        const futurePlanned = planned.filter((node) => after(node.chapter)).sort((a, b) => (order.get(a.chapter) ?? 0) - (order.get(b.chapter) ?? 0));
        const silence = silenceOf(view, index, foreshadow, until);
        const next = futurePlanned[0];
        return {
            id: foreshadow.id,
            name: foreshadow.name,
            kind: foreshadow.kind,
            importance: foreshadow.importance,
            stage: stage.stage,
            dropped,
            answer: foreshadow.answer,
            objects: foreshadow.objects,
            related: foreshadow.related,
            interval: foreshadow.interval,
            lastMentioned: written.at(-1)?.occurrence.chapter ?? null,
            silence: silence === null ? null : {chapters: silence.chapters, long: silence.long},
            next: next === undefined ? null : {role: next.role, chapter: next.chapter, plan: next.plan},
            // 待排回收（foreshadowing.md 输出 9）：按本行展示阶段未放弃且未回收（含已埋/呼应/部分回收），
            // 且在读取位置之后不存在还没落到正文的 `payoff` 节点。
            unplanned: !dropped && stage.stage !== "unplanted" && stage.stage !== "paidOff" && !futurePlanned.some((node) => node.role === "payoff"),
            nodes: [
                ...written.map((node): AuthorLedgerNode => ({
                    role: node.role,
                    chapter: node.occurrence.chapter,
                    written: true,
                    note: node.note ?? null,
                    ownerKind: node.ownerKind,
                    ownerId: node.ownerId,
                    tellingId: node.telling,
                    markIndex: node.markIndex,
                    source: node.source,
                    editableTarget: node.editableTarget,
                })),
                ...planned.map((node): AuthorLedgerNode => ({
                    role: node.role,
                    chapter: node.chapter,
                    written: false,
                    note: node.note ?? null,
                    ownerKind: "change",
                    ownerId: node.plan,
                    tellingId: node.telling,
                    markIndex: node.markIndex,
                    source: "node",
                    editableTarget: {ownerKind: "change", ownerId: node.plan, tellingId: node.telling, markIndex: node.markIndex},
                })),
            ],
        };
    });
    const inSegment = (row: AuthorLedgerRow, which: LedgerSegment): boolean => {
        if (which === "unpaid") return row.stage !== "paidOff" && !row.dropped;
        if (which === "silent") return row.silence?.long === true && !row.dropped;
        if (which === "unplanned") return row.unplanned && !row.dropped;
        if (which === "dropped") return row.dropped;
        return true;
    };
    const counts = Object.fromEntries(LEDGER_SEGMENTS.map((which) => [which, rows.filter((row) => inSegment(row, which)).length])) as Record<LedgerSegment, number>;
    return {rows: rows.filter((row) => inSegment(row, segment)), counts};
}
