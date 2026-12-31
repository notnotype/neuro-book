/**
 * 在正文上画标记（docs/specs/workbench/prose-marks.md）：只有装饰，不改文档，所以不进撤销历史、不影响保存、字数、复制与查找。
 *
 * 这个扩展不知道标记是谁给的、什么时候该重算；`session.ts` 把某一类在某几段上的结果整段换进来，这里负责跟着编辑移动、切成能画的
 * 小片、给手写的样式让位。文档改了而新结果还没来时，旧标记先跟着文字走，最多差一次合并的时间。
 */

import {Extension} from "@tiptap/core";
import type {Editor} from "@tiptap/core";
import type {Node as PMNode} from "@tiptap/pm/model";
import {Plugin, PluginKey} from "@tiptap/pm/state";
import type {EditorState, Transaction} from "@tiptap/pm/state";
import {Decoration, DecorationSet} from "@tiptap/pm/view";

import type {AnnotationChannel, AnnotationTone} from "../../../shared/annotations";
import {SKIPPED_MARKS} from "./blocks";

/** 一段里要画的一截：`from`、`to` 是段内文字的下标。 */
export interface PaintedHit {
    readonly from: number;
    readonly to: number;
    readonly tone: AnnotationTone;
    readonly detail?: string;
    readonly note?: NoteText;
}

/** 行下的一句小字。 */
export interface NoteText {
    readonly text: string;
    readonly short?: string;
    readonly topics: ReadonlyArray<string>;
}

/** 某一类在一段上的全部标记；空数组就是清掉。 */
export interface BlockPaint {
    readonly pos: number;
    readonly hits: ReadonlyArray<PaintedHit>;
}

interface PaintSpec {
    readonly kind: string;
    /** 同一处同一个样子：重画时留着原来的装饰，不重建元素。 */
    readonly look: string;
    readonly fresh: boolean;
    /** 是淡底：选区碰到时要收起。 */
    readonly wash: boolean;
    readonly tone: AnnotationTone;
    /** 一处标记按样式切成几片：这一片是不是它的头一片、最后一片。 */
    readonly start: boolean;
    readonly end: boolean;
    /** 贡献方给这一处的引用；开卡片时原样交回。 */
    readonly detail?: string;
    readonly note?: NoteText;
}

/** 这一类怎么画。`warning` 只对 `note` 有用。 */
export interface PaintStyle {
    readonly channel: AnnotationChannel;
    readonly warning: boolean;
}

type PaintMeta =
    | {readonly type: "paint"; readonly kind: string; readonly style: PaintStyle; readonly blocks: ReadonlyArray<BlockPaint>}
    | {readonly type: "clear"; readonly kind: string | null}
    | {readonly type: "settle"};

const paintKey = new PluginKey<DecorationSet>("markdownAnnotations");
const contextKey = new PluginKey<DecorationSet>("markdownAnnotationContext");

/** 作者手写的字色与底色占着的那种画法，自动标记不再往上画。行下的线不占字色与底色，不用让。 */
const TAKEN_BY: Readonly<Record<AnnotationChannel, string | null>> = {ink: "markdownTextColor", wash: "markdownHighlight", note: null};

function piecesOf(block: PMNode, pos: number, kind: string, {channel, warning}: PaintStyle, hit: PaintedHit, freshAt: (from: number, to: number) => boolean): Decoration[] {
    const start = pos + 1;
    const taken = TAKEN_BY[channel];
    const spans: Array<{readonly from: number; readonly to: number; readonly drawn: boolean; readonly ruby: boolean}> = [];
    block.nodesBetween(hit.from, hit.to, (node, at) => {
        if (!node.isText) return false;
        const names = node.marks.map((mark) => mark.type.name);
        spans.push({from: Math.max(hit.from, at), to: Math.min(hit.to, at + node.nodeSize), drawn: !(taken !== null && names.includes(taken)) && !names.some((name) => SKIPPED_MARKS.has(name)), ruby: names.includes("markdownRuby")});
        return false;
    });
    // 名字里只要有一个字带注音，整个名字的底都从读音下面画起，不一高一低。
    const ruby = channel === "wash" && spans.some((span) => span.ruby);
    return spans.filter((span) => span.drawn && span.from < span.to).map((span) => {
        const from = start + span.from;
        const to = start + span.to;
        const look = [`nb-mark-${channel}`, `nb-mark-${hit.tone}-${channel}`, ...(channel === "wash" && span.from === hit.from ? ["nb-mark-start"] : []), ...(channel === "wash" && span.to === hit.to ? ["nb-mark-end"] : []), ...(ruby ? ["nb-mark-ruby"] : []), ...(warning && channel === "note" ? ["nb-mark-note-warning"] : [])].join(" ");
        const fresh = freshAt(from, to);
        return Decoration.inline(from, to, {class: fresh ? `${look} nb-mark-${channel}-fresh` : look}, {kind, look, fresh, wash: channel === "wash", tone: hit.tone, start: span.from === hit.from, end: span.to === hit.to, ...(hit.detail === undefined ? {} : {detail: hit.detail}), ...(hit.note === undefined ? {} : {note: hit.note})} satisfies PaintSpec);
    });
}

const specOf = (decoration: Decoration): PaintSpec => decoration.spec as PaintSpec;
/** 同一类里几处重叠时（只有行下的小字会），按说的是什么分开。 */
const sameHit = (a: PaintSpec, b: PaintSpec): boolean => a.detail === b.detail && a.note?.text === b.note?.text && a.note?.short === b.note?.short && (a.note?.topics.join("\n") ?? "") === (b.note?.topics.join("\n") ?? "");

function repaint(set: DecorationSet, doc: PMNode, meta: Extract<PaintMeta, {type: "paint"}>): DecorationSet {
    const stale: Decoration[] = [];
    const added: Decoration[] = [];
    for (const {pos, hits} of meta.blocks) {
        const block = doc.nodeAt(pos);
        if (block === null || !block.isTextblock) continue;
        const existing = set.find(pos + 1, pos + 1 + block.content.size, (spec) => (spec as PaintSpec).kind === meta.kind);
        // 原来就盖着这里的（名字长了一个字、对话多打了几个字）不算新标出来的，不再淡入一次。
        const wanted = hits.flatMap((hit) => piecesOf(block, pos, meta.kind, meta.style, hit, (from, to) => !existing.some((item) => item.from < to && item.to > from)));
        const kept = new Set<Decoration>();
        for (const next of wanted) {
            const same = existing.find((item) => !kept.has(item) && item.from === next.from && item.to === next.to && specOf(item).look === specOf(next).look && sameHit(specOf(item), specOf(next)));
            if (same === undefined) added.push(next);
            else kept.add(same);
        }
        stale.push(...existing.filter((item) => !kept.has(item)));
    }
    return (stale.length === 0 ? set : set.remove(stale)).add(doc, added);
}

function settle(set: DecorationSet, doc: PMNode): DecorationSet {
    const fresh = set.find(undefined, undefined, (spec) => (spec as PaintSpec).fresh);
    if (fresh.length === 0) return set;
    // `remove` 会把传进去的数组逐项清空，交副本。
    return set.remove([...fresh]).add(doc, fresh.map((item) => Decoration.inline(item.from, item.to, {class: specOf(item).look}, {...specOf(item), fresh: false} satisfies PaintSpec)));
}

function applyPaint(tr: Transaction, value: DecorationSet): DecorationSet {
    const moved = tr.docChanged ? value.map(tr.mapping, tr.doc) : value;
    const meta = tr.getMeta(paintKey) as PaintMeta | undefined;
    if (meta === undefined) return moved;
    if (meta.type === "settle") return settle(moved, tr.doc);
    if (meta.type === "paint") return repaint(moved, tr.doc, meta);
    if (meta.kind === null) return DecorationSet.empty;
    return moved.remove(moved.find(undefined, undefined, (spec) => (spec as PaintSpec).kind === meta.kind));
}

/** 跟着选区走的两样：光标所在的段底色浓一档；选区碰到的名字收起底色。没有标记时什么都不画。 */
function contextOf(state: EditorState): DecorationSet {
    const painted = paintKey.getState(state);
    if (painted === undefined || painted === DecorationSet.empty) return DecorationSet.empty;
    const out: Decoration[] = [];
    const {$head, from, to, empty} = state.selection;
    if ($head.parent.isTextblock && $head.depth > 0) out.push(Decoration.node($head.before(), $head.after(), {class: "nb-mark-here"}));
    if (!empty) {
        for (const item of painted.find(from, to, (spec) => (spec as PaintSpec).wash)) {
            if (item.from < to && item.to > from) out.push(Decoration.inline(item.from, item.to, {class: "nb-mark-yield"}));
        }
    }
    return DecorationSet.create(state.doc, out);
}

export const MarkdownAnnotations = Extension.create({
    name: "markdownAnnotations",
    addProseMirrorPlugins() {
        return [
            new Plugin<DecorationSet>({
                key: paintKey,
                state: {init: () => DecorationSet.empty, apply: applyPaint},
                props: {decorations: (state) => paintKey.getState(state)},
            }),
            // 排在后面：它的 `apply` 读得到上面那个插件刚算好的状态。
            new Plugin<DecorationSet>({
                key: contextKey,
                state: {
                    init: () => DecorationSet.empty,
                    apply: (tr, value, _before, state) => (tr.docChanged || tr.selectionSet || tr.getMeta(paintKey) !== undefined ? contextOf(state) : value),
                },
                props: {decorations: (state) => contextKey.getState(state)},
            }),
        ];
    },
});

function dispatch(editor: Editor, meta: PaintMeta): void {
    editor.view.dispatch(editor.state.tr.setMeta(paintKey, meta).setMeta("addToHistory", false));
}

export function paintAnnotations(editor: Editor, kind: string, style: PaintStyle, blocks: ReadonlyArray<BlockPaint>): void {
    if (blocks.length > 0) dispatch(editor, {type: "paint", kind, style, blocks});
}

/** 清掉一类；`null` 是全部。本来就没有时不派发事务。 */
export function clearAnnotations(editor: Editor, kind: string | null): void {
    const painted = paintKey.getState(editor.state);
    if (painted === undefined || painted.find(undefined, undefined, (spec) => kind === null || (spec as PaintSpec).kind === kind).length === 0) return;
    dispatch(editor, {type: "clear", kind});
}

/** 淡入放完以后摘掉记号：留着的话，这一段重画元素时会再淡入一次。 */
export function settleAnnotations(editor: Editor): void {
    const painted = paintKey.getState(editor.state);
    if (painted?.find(undefined, undefined, (spec) => (spec as PaintSpec).fresh).length) dispatch(editor, {type: "settle"});
}

/** 一处标记的整个范围。 */
export interface PaintedAnnotation {
    readonly kind: string;
    readonly tone: AnnotationTone;
    readonly from: number;
    readonly to: number;
    readonly detail?: string;
}

/** 盖着这个位置的标记，每处给整个范围：名字里有几个字带注音或加粗时，画上去的是几片。 */
export function annotationsAt(editor: Editor, pos: number): ReadonlyArray<PaintedAnnotation> {
    const painted = paintKey.getState(editor.state);
    const {parent, depth} = editor.state.doc.resolve(pos);
    if (painted === undefined || depth === 0) return [];
    const start = editor.state.doc.resolve(pos).start();
    return painted.find(pos, pos).filter((piece) => piece.from <= pos && pos < piece.to).map((piece) => {
        const spec = specOf(piece);
        const {kind, tone, detail} = spec;
        const pieces = painted.find(start, start + parent.content.size, (other) => (other as PaintSpec).kind === kind && sameHit(other as PaintSpec, spec)).sort((a, b) => a.from - b.from);
        // `find` 每次交回新的对象，按起止认。
        let first = pieces.findIndex((item) => item.from === piece.from && item.to === piece.to);
        let last = first;
        while (first > 0 && !specOf(pieces[first]!).start) first -= 1;
        while (last < pieces.length - 1 && !specOf(pieces[last]!).end) last += 1;
        return {kind, tone, from: pieces[first]!.from, to: pieces[last]!.to, ...(detail === undefined ? {} : {detail})};
    });
}

/** 一处行下的小字：从哪到哪，写什么。 */
export interface PaintedNote extends PaintedAnnotation {
    readonly note: NoteText;
}

/** 画着的全部小字，按正文的先后。一处被样式切成几片时合成一处。 */
export function paintedNotes(editor: Editor): ReadonlyArray<PaintedNote> {
    const pieces = paintKey.getState(editor.state)?.find(undefined, undefined, (spec) => (spec as PaintSpec).note !== undefined).sort((a, b) => a.from - b.from) ?? [];
    const notes: Array<PaintedNote & {to: number}> = [];
    // 还没等到最后一片的那几处。
    const open: Array<{readonly spec: PaintSpec; readonly at: number}> = [];
    for (const piece of pieces) {
        const spec = specOf(piece);
        const known = spec.start ? -1 : open.findIndex((item) => item.spec.kind === spec.kind && sameHit(item.spec, spec));
        const at = known === -1 ? notes.push({kind: spec.kind, tone: spec.tone, from: piece.from, to: piece.to, note: spec.note!, ...(spec.detail === undefined ? {} : {detail: spec.detail})}) - 1 : open[known]!.at;
        notes[at]!.to = piece.to;
        if (known === -1 && !spec.end) open.push({spec, at});
        if (known !== -1 && spec.end) open.splice(known, 1);
    }
    return notes;
}
