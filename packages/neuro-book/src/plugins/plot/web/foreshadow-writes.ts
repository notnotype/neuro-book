/**
 * 伏笔脉络轴的写入（docs/specs/plot/author-ui.md 输出 11；foreshadowing.md 输出 9）：新建与删除伏笔、改属性、给伏笔加节点、改与删
 * 节点。界面（抽屉、待排浮笺、新建窗口）只收集作者的意图，写法都在这里，所有写入经窗口 `world.write` 协调层（`CanonReads.write`）。
 *
 * - 属性只写改过的字段；引用键控列表（`物件`、`相关`）一律用 `listAdd` / `listRemove`，整表 `set` 会因标签不符被拒。
 * - 改、删节点前重读节点所在的拍并核对基线（那个位置上仍是这条伏笔的节点标注），对不上返回 `baseline-conflict`。
 * - 节点挂在一拍的一条故事讲述上：挂已有的拍时可选它的讲述或在选的章上补一条细纲讲述；不选拍时新建一拍带一条细纲讲述。
 */

import type {ChapterItem, EntryOp, Mark, ReadPosition, StoryChange, StoryChangeDraft, TellingDraft} from "@notnotype/nb-canon/schema";

import {MAIN_LINE} from "nbook/plugins/canon/shared/contracts";
import type {CanonResult} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorLedgerNode, AuthorLedgerRow} from "../core/author/ledger";
import type {ForeshadowRelated, Role} from "../core/foreshadowing";
import {COMPONENT_IDS, ENTRY_TYPES, MARK_IDS} from "../shared/declarations";
import type {PlotAuthorClient} from "./author";
import type {usePlotText} from "./text";
import {cloneJson, rebuildAndPublish} from "./write-queue";

type PlotText = ReturnType<typeof usePlotText>;

export const FORESHADOW_KINDS = ["setupPayoff", "mystery", "prophecy", "motif"] as const;
export const FORESHADOW_IMPORTANCE = ["main", "side", "minor"] as const;
export const FORESHADOW_ROLES = ["plant", "echo", "mislead", "partial", "payoff"] as const;

/** 答案、敏感物件、一般关联的候选条目（打开抽屉时懒读）。 */
export interface EntryOption {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
}

/** 抽屉“伏笔属性”一页的草稿；与行比较得出要写的操作。 */
export interface ForeshadowDraft {
    readonly name: string;
    readonly kind: string;
    readonly importance: string;
    readonly dropped: boolean;
    /** 参考间隔；null 是不设。 */
    readonly interval: number | null;
    readonly answer: string | null;
    readonly objects: readonly string[];
    readonly related: readonly ForeshadowRelated[];
}

export function draftOf(row: AuthorLedgerRow, name: string): ForeshadowDraft {
    return {
        name,
        kind: row.kind ?? "setupPayoff",
        importance: row.importance ?? "side",
        dropped: row.dropped,
        interval: row.interval,
        answer: row.answer,
        objects: [...row.objects],
        related: row.related.map((item) => ({id: item.id, note: item.note})),
    };
}

/** 草稿相对行改了什么，写成条目操作；没有改动时是空表。 */
export function foreshadowOps(row: AuthorLedgerRow, currentName: string, draft: ForeshadowDraft): EntryOp[] {
    const ops: EntryOp[] = [];
    const at = (path: string) => ({entry: row.id, path});
    const name = draft.name.trim();
    if (name !== "" && name !== currentName) ops.push({op: "set", at: at("entry.name"), value: name});
    if (draft.kind !== (row.kind ?? "setupPayoff")) ops.push({op: "set", at: at("fs.种类"), value: draft.kind});
    if (draft.importance !== (row.importance ?? "side")) ops.push({op: "set", at: at("fs.重要程度"), value: draft.importance});
    if (draft.dropped !== row.dropped) ops.push({op: "set", at: at("fs.意图"), value: draft.dropped ? "dropped" : "active"});
    if (draft.interval !== row.interval) ops.push({op: "set", at: at("fs.参考间隔"), value: draft.interval});
    if (draft.answer !== row.answer) ops.push({op: "set", at: at("fs.答案"), value: draft.answer === null ? null : {ref: draft.answer}});
    const objects = new Set(draft.objects);
    const before = new Set(row.objects);
    for (const id of row.objects) if (!objects.has(id)) ops.push({op: "listRemove", at: at(`fs.物件[${id}]`)});
    for (const id of draft.objects) if (!before.has(id)) ops.push({op: "listAdd", at: at("fs.物件"), element: {id}});
    const related = new Map(draft.related.map((item) => [item.id, item.note]));
    const relatedBefore = new Map(row.related.map((item) => [item.id, item.note]));
    for (const item of row.related) if (!related.has(item.id)) ops.push({op: "listRemove", at: at(`fs.相关[${item.id}]`)});
    for (const item of draft.related) {
        if (!relatedBefore.has(item.id)) ops.push({op: "listAdd", at: at("fs.相关"), element: item.note === null ? {id: item.id} : {id: item.id, 说明: item.note}});
        else if (relatedBefore.get(item.id) !== item.note) ops.push({op: "set", at: at(`fs.相关[${item.id}].说明`), value: item.note});
    }
    return ops;
}

/** 新建伏笔要填的。 */
export interface NewForeshadow {
    readonly name: string;
    readonly kind: string;
    readonly importance: string;
}

/** 新节点挂在哪：`beat` 为 null 时新建一拍；`telling` 为 null 时在 `chapter` 上补一条细纲讲述。 */
export interface NodePlacement {
    readonly beat: string | null;
    readonly telling: string | null;
    /** 章 id；新建一拍或补细纲讲述时必填。 */
    readonly chapter: string;
    readonly role: Role;
    readonly note: string;
}

export interface NodeEdit {
    /** 章 id；只有还没写、挂在细纲讲述上的直接节点能换章，其余传原来的章。 */
    readonly chapter: string;
    readonly role: Role;
    readonly note: string;
}

export interface ForeshadowWriteContext {
    readonly reads: CanonReads;
    readonly client: PlotAuthorClient;
    readonly text: PlotText;
    /** 当前读取位置与线：新建条目与新拍写在这里。 */
    readonly position: () => ReadPosition;
    readonly line: () => string;
    readonly nameOf: (id: string) => string;
}

type StoredTelling = StoryChange["told"][number] & {id?: string; marks?: Mark[]; chapter?: string; source?: string; anchor?: string};

const roleLabel = (text: PlotText, role: Role) => text(`ledger.role.${role}`).trim();

/** 节点在一行里的身份：同一条讲述上的同一个标注。 */
export const nodeKey = (node: AuthorLedgerNode): string => `${node.source}|${node.ownerKind}|${node.ownerId}|${node.tellingId}|${String(node.markIndex)}`;

/** 只有挂在拍上（`change`）、来自节点标注的节点能就地改；悬念答案派生的到源上改。 */
export const nodeEditable = (node: AuthorLedgerNode): boolean => node.source === "node" && node.editableTarget.ownerKind === "change";

/** 还没写、挂在细纲讲述上的直接节点能换章（已写进正文的跟着正文走）。 */
export const nodeMovable = (node: AuthorLedgerNode): boolean => nodeEditable(node) && !node.written;

/** 写入入口；每个方法返回 canon 的写入结果，失败交界面写原因。 */
export function foreshadowWrites(context: ForeshadowWriteContext) {
    const {reads, client, text} = context;

    const sameNode = (row: AuthorLedgerRow, node: AuthorLedgerNode) => (latest: StoryChange): boolean => {
        const loc = node.editableTarget;
        const telling = (latest.told as StoredTelling[]).find((item) => item.id === loc.tellingId);
        const mark = telling?.marks?.[loc.markIndex];
        return mark !== undefined && mark.kind === MARK_IDS.node && mark.foreshadow === row.id;
    };

    const markOf = (row: Pick<AuthorLedgerRow, "id">, role: Role, note: string): Mark => ({kind: MARK_IDS.node, version: 1, foreshadow: row.id, role, ...(note === "" ? {} : {note})});

    /** 新建伏笔；成功时给出新条目的 id。 */
    async function create(input: NewForeshadow): Promise<CanonResult<{readonly id: string; readonly version: number}>> {
        const name = input.name.trim();
        const res = await reads.write("editEntries", {
            input: {
                requestId: `fs-create-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                title: text("ledger.createdTitle", {name}),
                intent: "creative",
                position: context.position(),
                ops: [{
                    op: "create",
                    id: "tmp:fs",
                    entry: {
                        name,
                        kind: ENTRY_TYPES.foreshadow,
                        parent: null,
                        components: [{type: COMPONENT_IDS.foreshadow, fields: {种类: input.kind, 重要程度: input.importance, 意图: "active", 答案: null, 物件: [], 相关: [], 参考间隔: null}}],
                    },
                }],
            },
        });
        if (!res.ok) return res;
        const id = res.value.ids["tmp:fs"];
        return id === undefined ? {ok: false, failure: {code: "write-failed", detail: "created entry id missing"}} : {ok: true, value: {id, version: res.value.version}};
    }

    /** 改属性；没有改动时直接成功。`baseVersion` 是打开编辑时读到的版本（不只建条目的写入都要它），没有时取读取层已知的版本。 */
    async function edit(row: AuthorLedgerRow, draft: ForeshadowDraft, baseVersion: number | null): Promise<CanonResult<unknown>> {
        const ops = foreshadowOps(row, context.nameOf(row.id), draft);
        if (ops.length === 0) return {ok: true, value: null};
        const base = baseVersion ?? reads.version.value;
        if (base === null) return {ok: false, failure: {code: "no-project"}};
        return reads.write("editEntries", {
            input: {
                requestId: `fs-edit-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                title: text("ledger.updatedTitle", {name: context.nameOf(row.id)}),
                baseVersion: base,
                intent: "creative",
                position: context.position(),
                ops,
            },
        });
    }

    /** 删伏笔（条目进回收，能在条目页恢复）；挂在拍上的节点标注留在原处，读取时不再算这条伏笔。 */
    async function remove(row: AuthorLedgerRow, baseVersion: number | null): Promise<CanonResult<unknown>> {
        const base = baseVersion ?? reads.version.value;
        if (base === null) return {ok: false, failure: {code: "no-project"}};
        return reads.write("editEntries", {
            input: {
                requestId: `fs-delete-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                title: text("ledger.deletedTitle", {name: context.nameOf(row.id)}),
                baseVersion: base,
                intent: "creative",
                position: context.position(),
                ops: [{op: "delete", entry: row.id}],
            },
        });
    }

    /** 加一个节点。`baseVersion` 不给时取读取层已知的世界版本。 */
    async function addNode(row: {readonly id: string; readonly name?: string}, placement: NodePlacement, baseVersion?: number): Promise<CanonResult<unknown>> {
        const note = placement.note.trim();
        const mark = markOf(row, placement.role, note);
        // 刚建的伏笔还不在名字表里，调用方给名字。
        const name = row.name ?? context.nameOf(row.id);
        const title = text("ledger.nodeAddedTitle", {name, role: roleLabel(text, placement.role)});
        const anchor = note !== "" ? note : `${name}：${roleLabel(text, placement.role)}`;
        if (placement.beat !== null) {
            const telling = placement.telling;
            return rebuildAndPublish<StoryChange>({
                reads,
                client,
                ref: {kind: "change", id: placement.beat},
                title,
                apply: (latest) => {
                    const next = cloneJson(latest) as StoryChange & {told: TellingDraft[]};
                    const at = telling === null ? -1 : next.told.findIndex((item) => item.id === telling);
                    if (at >= 0) {
                        const prev = next.told[at]!;
                        next.told[at] = {...prev, marks: [...(prev.marks ?? []), mark]};
                    } else {
                        next.told.push({source: "outline", chapter: placement.chapter, anchor, marks: [mark]});
                    }
                    return {after: next};
                },
            });
        }
        const base = baseVersion ?? reads.version.value;
        if (base === null) return {ok: false, failure: {code: "no-project"}};
        const line = context.line();
        const draft: StoryChangeDraft = {
            id: "tmp:fs-node",
            text: anchor,
            ...(line !== MAIN_LINE ? {line} : {}),
            told: [{source: "outline", chapter: placement.chapter, anchor, marks: [mark]}],
            involves: [row.id],
            patches: [],
            status: "active",
            by: {kind: "author"},
        };
        return reads.write("publish", {
            request: {
                requestId: `fs-add-node-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "creative",
                baseVersion: base,
                title,
                puts: [{ref: {kind: "change", id: "tmp:fs-node"}, after: draft}],
            },
        });
    }

    /** 改一个直接节点的角色、提示，能换章的换章。 */
    async function editNode(row: AuthorLedgerRow, node: AuthorLedgerNode, change: NodeEdit): Promise<CanonResult<unknown>> {
        if (!nodeEditable(node)) return {ok: false, failure: {code: "node-not-editable"}};
        const loc = node.editableTarget;
        return rebuildAndPublish<StoryChange>({
            reads,
            client,
            ref: {kind: "change", id: loc.ownerId},
            title: text("ledger.nodeUpdatedTitle", {name: context.nameOf(row.id)}),
            checkBaseline: sameNode(row, node),
            apply: (latest) => {
                const next = cloneJson(latest) as StoryChange & {told: StoredTelling[]};
                const at = next.told.findIndex((item) => item.id === loc.tellingId);
                const telling = next.told[at]!;
                const note = change.note.trim();
                const marks = [...(telling.marks ?? [])];
                marks[loc.markIndex] = markOf(row, change.role, note);
                if (nodeMovable(node) && telling.source === "outline" && change.chapter !== "" && telling.chapter !== change.chapter) {
                    const moved: StoredTelling = {...telling, chapter: change.chapter, anchor: note !== "" ? note : (telling.anchor ?? next.text), marks};
                    // 换了章的讲述不再沿用原章里的先后。
                    delete (moved as {order?: number}).order;
                    next.told[at] = moved;
                } else {
                    next.told[at] = {...telling, marks};
                }
                return {after: next};
            },
        });
    }

    async function removeNode(row: AuthorLedgerRow, node: AuthorLedgerNode): Promise<CanonResult<unknown>> {
        if (!nodeEditable(node)) return {ok: false, failure: {code: "node-not-editable"}};
        const loc = node.editableTarget;
        return rebuildAndPublish<StoryChange>({
            reads,
            client,
            ref: {kind: "change", id: loc.ownerId},
            title: text("ledger.nodeDeletedTitle", {name: context.nameOf(row.id)}),
            checkBaseline: sameNode(row, node),
            apply: (latest) => {
                const next = cloneJson(latest) as StoryChange & {told: StoredTelling[]};
                const at = next.told.findIndex((item) => item.id === loc.tellingId);
                const telling = next.told[at]!;
                next.told[at] = {...telling, marks: (telling.marks ?? []).filter((_, index) => index !== loc.markIndex)};
                return {after: next};
            },
        });
    }

    /** 可挂节点的拍：生效、定了的拍（加节点时懒读）。 */
    async function beats(): Promise<readonly StoryChange[]> {
        const res = await client.canonRead("changes", {filter: {status: "active", certainty: "settled"}, limit: 200});
        return res.ok ? res.value.items.map((item) => item.change) : [];
    }

    return {create, edit, remove, addNode, editNode, removeNode, beats};
}

export type ForeshadowWriter = ReturnType<typeof foreshadowWrites>;

/** 章序号到章 id（NumberInput 给的是序号）。 */
export function chapterIdAt(chapters: readonly ChapterItem[], index: number): string {
    return chapters.find((chapter) => chapter.index === index)?.id ?? "";
}
