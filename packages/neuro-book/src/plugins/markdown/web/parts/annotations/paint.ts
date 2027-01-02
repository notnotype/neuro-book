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
import {trackPaintRange} from "./paint-range";
import type {PaintRange} from "./paint-range";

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
    /** 可能铺着底：选区碰到时要收起。 */
    readonly wash: boolean;
    /** 自己占一层元素：底是背景图的几种落在同一个元素上会互相盖掉。 */
    readonly nested: boolean;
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

/** 全部标记的两份画法，处处一起改。 */
interface Painted {
    /** 精细的：引号有圆头，折行的断口淡下去。 */
    readonly fine: DecorationSet;
    /** 省元素的：和精细的只差折行的断口不淡下去，中间的字少一层元素。长章里离视口远的段落用它。 */
    readonly plain: DecorationSet;
}

const NOTHING: Painted = {fine: DecorationSet.empty, plain: DecorationSet.empty};

const paintKey = new PluginKey<Painted>("markdownAnnotations");
const contextKey = new PluginKey<PaintContext>("markdownAnnotationContext");

const OWN_INK = "markdownTextColor";
const OWN_WASH = "markdownHighlight";
/** 作者手写的字色与底色占着的那种画法，自动标记不再往上画。行下的线不占字色与底色，不用让；画法会换的两种见 `piecesOf`。 */
const TAKEN_BY: Readonly<Record<AnnotationChannel, string | null>> = {ink: OWN_INK, wash: OWN_WASH, note: null, speech: null, name: null};
/** 从链接、行内代码中间穿过去也照样画的：一句话的底色不该在链接那里断开。 */
const covers = (channel: AnnotationChannel): boolean => channel === "speech";

/** 一处标记切成的一片；`start`、`end` 是它挨不挨着这一处的头尾。 */
interface Span {
    readonly from: number;
    readonly to: number;
    readonly names: ReadonlyArray<string>;
    readonly start: boolean;
    readonly end: boolean;
}

/**
 * 一处标记画成哪几片。样式一变（粗体、注音）就要另起一片，对话的首尾两个引号也各是一片：引号有半边是空的，底色从墨迹那一侧起。
 *
 * 画法会换的两种（`speech`、`name`）只写清“是什么”，铺底还是换字色全由样式变量定，所以作者换画法时不用重画，字也不会动一下。手写的
 * 字色、底色两样都记在类名上，轮到哪一样就让哪一样。
 */
function piecesOf(block: PMNode, pos: number, kind: string, {channel, warning}: PaintStyle, hit: PaintedHit, freshAt: (from: number, to: number) => boolean): Decoration[] {
    const start = pos + 1;
    const taken = TAKEN_BY[channel];
    const cuts = channel === "speech" ? [hit.from + 1, hit.to - 1] : [];
    const spans: Span[] = [];
    let ruby = false;
    block.nodesBetween(hit.from, hit.to, (node, at) => {
        if (!node.isText) return false;
        const names = node.marks.map((mark) => mark.type.name);
        const [from, to] = [Math.max(hit.from, at), Math.min(hit.to, at + node.nodeSize)];
        // 名字里只要有一个字带注音，整个名字的底都从读音下面画起，不一高一低。
        ruby ||= from < to && names.includes("markdownRuby");
        if ((taken !== null && names.includes(taken)) || (!covers(channel) && names.some((name) => SKIPPED_MARKS.has(name)))) return false;
        const edges = [from, ...cuts.filter((cut) => cut > from && cut < to), to];
        for (const [index, edge] of edges.slice(0, -1).entries()) {
            const next = edges[index + 1]!;
            if (edge < next) spans.push({from: edge, to: next, names, start: edge === hit.from, end: next === hit.to});
        }
        return false;
    });
    const draw = (span: Span, look: ReadonlyArray<string>, nested: boolean): Decoration => {
        const [from, to] = [start + span.from, start + span.to];
        const fresh = freshAt(from, to);
        const line = look.join(" ");
        const spec: PaintSpec = {kind, look: line, fresh, wash: channel !== "note" && channel !== "ink", nested, tone: hit.tone, start: span.start, end: span.end, ...(hit.detail === undefined ? {} : {detail: hit.detail}), ...(hit.note === undefined ? {} : {note: hit.note})};
        return decorate(from, to, spec);
    };
    return spans.flatMap((span) => {
        const washed = ruby && channel !== "note" && channel !== "ink" ? ["nb-mark-ruby"] : [];
        // 颜色的类名带着画法：名字与行下的线常落在同一个元素上，各要各的颜色。
        const look = [`nb-mark-${channel}`, ...(channel === "speech" ? [] : [`nb-mark-${hit.tone}-${channel}`]), ...washed];
        const own = [...(span.names.includes(OWN_INK) || (covers(channel) && span.names.some((name) => SKIPPED_MARKS.has(name))) ? ["nb-mark-own-ink"] : []), ...(span.names.includes(OWN_WASH) ? ["nb-mark-own-wash"] : [])];
        if (channel === "speech") {
            if (span.start) return [draw(span, [...look, "nb-mark-speech-open", ...own], false)];
            if (span.end) return [draw(span, [...look, "nb-mark-speech-close", ...own], false)];
            // 里外两层合起来才是一片匀的底：里层在每一处折行的断口淡下去，外层把不是折行的那两头补回来（`annotations.css`）。
            return [draw(span, [...look, "nb-mark-speech-body", ...own], true), draw(span, [...look, "nb-mark-speech-fold", ...own], true)];
        }
        if (channel === "note") return [draw(span, [...look, ...(warning ? ["nb-mark-note-warning"] : [])], false)];
        if (channel === "ink") return [draw(span, look, false)];
        return [draw(span, [...look, ...(span.start ? ["nb-mark-start"] : []), ...(span.end ? ["nb-mark-end"] : []), ...(channel === "name" ? own : [])], channel === "name")];
    });
}

const decorate = (from: number, to: number, spec: PaintSpec): Decoration =>
    Decoration.inline(
        from,
        to,
        {
            class: spec.fresh ? `${spec.look} nb-mark-fresh` : spec.look,
            ...(spec.nested ? {nodeName: "span"} : {}),
            // 正文设定词附带条目 id 串，供侧栏“设定”页签在点击设定词时双向高亮对应词条（不修改文档内容）。
            ...(spec.detail !== undefined && spec.look.includes("nb-mark-name") ? {"data-nb-mark-detail": spec.detail} : {}),
        },
        spec,
    );

/** 同一片的省元素画法：引号照旧（底要一直盖住它们），中间的字从两层并成一层，名字也不另占一层，和对话落在同一个元素上。 */
function plainly(item: Decoration): ReadonlyArray<Decoration> {
    const spec = specOf(item);
    if (spec.look.includes("nb-mark-speech-body")) return [];
    return [spec.nested ? decorate(item.from, item.to, {...spec, look: spec.look.replace("nb-mark-speech-fold", "nb-mark-speech-plain"), nested: false}) : item];
}

const specOf = (decoration: Decoration): PaintSpec => decoration.spec as PaintSpec;
/** 同一类里几处重叠时（只有行下的小字会），按说的是什么分开。 */
const sameHit = (a: PaintSpec, b: PaintSpec): boolean => a.detail === b.detail && a.note?.text === b.note?.text && a.note?.short === b.note?.short && (a.note?.topics.join("\n") ?? "") === (b.note?.topics.join("\n") ?? "");

function repaint({fine, plain}: Painted, doc: PMNode, meta: Extract<PaintMeta, {type: "paint"}>): Painted {
    const stale: Decoration[] = [];
    const added: Decoration[] = [];
    for (const {pos, hits} of meta.blocks) {
        const block = doc.nodeAt(pos);
        if (block === null || !block.isTextblock) continue;
        const existing = fine.find(pos + 1, pos + 1 + block.content.size, (spec) => (spec as PaintSpec).kind === meta.kind);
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
    return swap({fine, plain}, doc, stale, added);
}

/** 拿掉几片、换上几片，两份一起。`remove` 会把传进去的数组逐项清空，交副本。 */
const swap = ({fine, plain}: Painted, doc: PMNode, stale: ReadonlyArray<Decoration>, added: ReadonlyArray<Decoration>): Painted => ({
    fine: (stale.length === 0 ? fine : fine.remove([...stale])).add(doc, [...added]),
    plain: (stale.length === 0 ? plain : plain.remove(stale.flatMap(plainly))).add(doc, added.flatMap(plainly)),
});

function settle(painted: Painted, doc: PMNode): Painted {
    const fresh = painted.fine.find(undefined, undefined, (spec) => (spec as PaintSpec).fresh);
    return fresh.length === 0 ? painted : swap(painted, doc, fresh, fresh.map((item) => decorate(item.from, item.to, {...specOf(item), fresh: false})));
}

function applyPaint(tr: Transaction, value: Painted): Painted {
    const moved = tr.docChanged ? {fine: value.fine.map(tr.mapping, tr.doc), plain: value.plain.map(tr.mapping, tr.doc)} : value;
    const meta = tr.getMeta(paintKey) as PaintMeta | undefined;
    if (meta === undefined) return moved;
    if (meta.type === "settle") return settle(moved, tr.doc);
    if (meta.type === "paint") return repaint(moved, tr.doc, meta);
    if (meta.kind === null) return NOTHING;
    const mine = (set: DecorationSet): DecorationSet => set.remove(set.find(undefined, undefined, (spec) => (spec as PaintSpec).kind === meta.kind));
    return {fine: mine(moved.fine), plain: mine(moved.plain)};
}

/** 选区碰到的几处标记的全部小片。一处切成几片时按整处算：只收起碰到的那一片，一句话的底色会缺一块。 */
function touched(painted: DecorationSet, {doc, selection: {from, to}}: EditorState): ReadonlyArray<Decoration> {
    const [first, last] = [doc.resolve(from), doc.resolve(to)];
    const pieces = painted.find(first.depth === 0 ? from : first.start(), last.depth === 0 ? to : last.end(), (spec) => (spec as PaintSpec).wash).sort((a, b) => a.from - b.from);
    const open = new Map<string, Decoration[]>();
    const whole: Decoration[][] = [];
    for (const piece of pieces) {
        const spec = specOf(piece);
        const before = open.get(spec.kind);
        if (spec.start || before === undefined) {
            // 一处的头一片也可能有里外两层（没有引号的半句话），起止一样的归在一处。
            const same = before?.[0]?.from === piece.from ? before : undefined;
            if (same !== undefined) same.push(piece);
            else {
                const fresh = [piece];
                open.set(spec.kind, fresh);
                whole.push(fresh);
            }
        } else before.push(piece);
    }
    return whole.filter((hit) => hit.some((piece) => piece.from < to && piece.to > from)).flat();
}

/** 从全部标记里得出此刻画成什么样。 */
interface PaintContext {
    /** 长章里画得精细的一截（`paint-range.ts`）；`null` 是整篇。 */
    readonly range: PaintRange | null;
    /** 这一截是精细的、别处省元素。打字时跟着正文移，只换重标的那几段：每次重拼的话，编辑内核要把附近几屏逐段比一遍。 */
    readonly mixed: DecorationSet;
    /** 真正交出去的：`mixed` 里选区碰到的几处收起了底色。 */
    readonly shown: DecorationSet;
    /** 光标所在的段，底色是足色。没有标记时不画。 */
    readonly here: DecorationSet;
}

const BLANK: PaintContext = {range: null, mixed: DecorationSet.empty, shown: DecorationSet.empty, here: DecorationSet.empty};

const mix = ({fine, plain}: Painted, doc: PMNode, range: PaintRange | null): DecorationSet =>
    range === null ? fine : plain.remove(plain.find(range.from, range.to)).add(doc, fine.find(range.from, range.to));

/** 换掉重标的那几段，别的段原样留着。 */
function remix(mixed: DecorationSet, painted: Painted, doc: PMNode, range: PaintRange | null, blocks: ReadonlyArray<BlockPaint>): DecorationSet {
    if (range === null) return painted.fine;
    const spans = blocks.flatMap(({pos}) => {
        const block = doc.nodeAt(pos);
        return block === null ? [] : [{from: pos + 1, to: pos + 1 + block.content.size, near: pos >= range.from && pos < range.to}];
    });
    return mixed.remove(spans.flatMap(({from, to}) => mixed.find(from, to))).add(doc, spans.flatMap(({from, to, near}) => (near ? painted.fine : painted.plain).find(from, to)));
}

function applyContext(tr: Transaction, value: PaintContext, state: EditorState): PaintContext {
    const moved = tr.getMeta(contextKey) as {readonly range: PaintRange | null} | undefined;
    const meta = tr.getMeta(paintKey) as PaintMeta | undefined;
    if (moved === undefined && meta === undefined && !tr.docChanged && !tr.selectionSet) return value;
    const painted = paintKey.getState(state) ?? NOTHING;
    const range = moved !== undefined ? moved.range : value.range === null || !tr.docChanged ? value.range : {from: tr.mapping.map(value.range.from, -1), to: tr.mapping.map(value.range.to, 1)};
    if (painted === NOTHING) return {...BLANK, range};
    const {doc} = state;
    const carried = (): DecorationSet => (range === null ? painted.fine : tr.docChanged ? value.mixed.map(tr.mapping, doc) : value.mixed);
    const mixed = moved !== undefined || meta?.type === "clear" || meta?.type === "settle" ? mix(painted, doc, range) : meta?.type === "paint" ? remix(carried(), painted, doc, range, meta.blocks) : carried();
    const {$head, empty} = state.selection;
    const here = $head.parent.isTextblock && $head.depth > 0 ? DecorationSet.create(doc, [Decoration.node($head.before(), $head.after(), {class: "nb-mark-here"})]) : DecorationSet.empty;
    const yielding = empty ? [] : touched(mixed, state);
    if (yielding.length === 0) return {range, mixed, shown: mixed, here};
    // 类名写在那一片自己身上，不另盖一个装饰：名词把一句对话切开以后，编辑内核排里外几层的先后会变，另盖的那个可能落到里层，
    // 名词底下就留着一块对话的底色。`remove` 会把传进去的数组逐项清空，交副本。
    const quiet = yielding.map((item) => decorate(item.from, item.to, {...specOf(item), look: `${specOf(item).look} nb-mark-yield`}));
    return {range, mixed, shown: mixed.remove([...yielding]).add(doc, quiet), here};
}

export const MarkdownAnnotations = Extension.create({
    name: "markdownAnnotations",
    addProseMirrorPlugins() {
        return [
            new Plugin<Painted>({
                key: paintKey,
                state: {init: () => NOTHING, apply: applyPaint},
                props: {decorations: (state) => contextKey.getState(state)?.shown},
            }),
            // 排在后面：它的 `apply` 读得到上面那个插件刚算好的状态。
            new Plugin<PaintContext>({
                key: contextKey,
                state: {
                    init: () => BLANK,
                    apply: (tr, value, _before, state) => applyContext(tr, value, state),
                },
                props: {decorations: (state) => contextKey.getState(state)?.here},
                view: (view) => ({
                    destroy: trackPaintRange(view, () => contextKey.getState(view.state)?.range ?? null, (range) => view.dispatch(view.state.tr.setMeta(contextKey, {range}).setMeta("addToHistory", false))),
                }),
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
    const painted = paintKey.getState(editor.state)?.fine;
    if (painted === undefined || painted.find(undefined, undefined, (spec) => kind === null || (spec as PaintSpec).kind === kind).length === 0) return;
    dispatch(editor, {type: "clear", kind});
}

/** 淡入放完以后摘掉记号：留着的话，这一段重画元素时会再淡入一次。 */
export function settleAnnotations(editor: Editor): void {
    const painted = paintKey.getState(editor.state)?.fine;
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
    const painted = paintKey.getState(editor.state)?.fine;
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
    const pieces = paintKey.getState(editor.state)?.fine.find(undefined, undefined, (spec) => (spec as PaintSpec).note !== undefined).sort((a, b) => a.from - b.from) ?? [];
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
