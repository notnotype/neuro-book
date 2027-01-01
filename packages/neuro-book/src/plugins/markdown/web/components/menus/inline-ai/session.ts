/**
 * 正文里一轮 AI 改稿的过程（docs/specs/workbench/inline-ai.md 输出 3 到 9）：圈一处或几处、写要求、稿一个字一个字出来、一处一处对照着收下。
 * 改动怎么算、画在正文哪里、怎么写进文档归 `@notnotype/nb-markdown/editor` 的 `inline-draft`；这里只管先后：发一次生成、按打字的快慢往外放、
 * 记住每一处写过的几版、换文档时存起来、收尾与作废。
 *
 * 编辑器里的草稿会从外面没掉（撤销或磁盘重载动到了盖着的原文），所以这里不自己认为草稿还在：每次事务后看一眼，少了哪一处就作废哪一处，一处都
 * 不剩就停下生成、回到 `idle`。
 */

import {applyInlineDraft, closeInlineDraft, commentTouchedByRanges, decideInlineDraft, draftPlain, findInlineDraftPlace, inlineDraftPlace, inlineDrafts, inlineDraftSource, listComments, markInlineDrafts, openInlineDraft, plainInlineDraft, refOf, resetInlineDraft, resolveCommentInTransaction, reviewInlineDraft, streamInlineDraft} from "@notnotype/nb-markdown/editor";
import type {CommentInfo, CommentRef, InlineDraftLabels, InlineDraftPlace, InlineDraftRejectReason, InlineDraftView} from "@notnotype/nb-markdown/editor";
import {motionMs} from "@notnotype/nb-ui/composables";
import type {Editor} from "@tiptap/core";
import type {Node as PMNode} from "@tiptap/pm/model";
import type {Transaction} from "@tiptap/pm/state";
import type {Mapping} from "@tiptap/pm/transform";
import {computed, onScopeDispose, ref, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import {INLINE_AFTER_CHARS, INLINE_BEFORE_CHARS, INLINE_BETWEEN_CHARS, INLINE_INSTRUCTION_MAX, INLINE_PLACES_MAX, INLINE_SELECTION_MAX} from "nbook/plugins/inline-ai/shared/contracts";
import type {InlineAiService, InlineBeat, InlineChapter, InlineFailure, InlineRequest, InlineResult} from "nbook/plugins/inline-ai/shared/contracts";

import {expandCommentSpans, expandSingleComment} from "./comment-span";
import {typed} from "./typing";

export type InlineTask = InlineRequest["task"];

/** 撤回条留多久。 */
export const UNDO_BAR_MS = 8000;
/** 合同里每条参考、整拍各能多长；超出的截掉，不让一条长说明挡住整次生成。 */
const NOTE_MAX = 400;
const BEAT_MAX = 1000;
const NOTES_MAX = 40;
/** 一个窗口里最多替这么多份文档存着没定的改稿，超过时丢最早的。 */
const PARKED_MAX = 20;

interface Draft {
    readonly text: string;
    /** 撞上模型的输出上限，停在半截。 */
    readonly cut: boolean;
}

/** 批注跨事务跟踪信息：行内批注用稳定的内存 `group`（`key`），块批注用随事务映射的 `commentBlock` 节点起点 `pos`。 */
type CommentTrack =
    | {readonly block: false; readonly group: string}
    | {readonly block: true; readonly pos: number};

const trackOf = (info: CommentInfo): CommentTrack =>
    info.block
        ? {block: true, pos: info.segments[0]!.from}
        : {block: false, group: info.group ?? info.identity};

/**
 * 在最新文档的未处理批注列表里认出 `spot` 对应的那一条：
 * - 同文档事务（`mapping !== null`）：行内批注按稳定 `group` 认；块批注先按 `mapping.mapResult(pos, 1)` 映射后的节点位置认，
 *   再以仍包裹草稿区间且意见一致的块批注兜底。真正被删或标了已处理时返回 undefined。
 * - 换章回来/重载（`mapping === null`）：内存 `key` 与位置可能都变了，先试 `group`，否则按草稿区间包含/重合与内容指纹认。
 */
function matchComment(
    spot: Pick<Spot, "comment" | "commentTrack">,
    activeComments: readonly CommentInfo[],
    draftRange: {readonly from: number; readonly to: number} | undefined,
    mapping: Mapping | null,
): CommentInfo | undefined {
    const track = spot.commentTrack;
    if (track === undefined) return undefined;
    if (!track.block) {
        const byGroup = activeComments.find((info) => !info.block && (info.group ?? info.identity) === track.group);
        if (byGroup !== undefined || mapping !== null) return byGroup;
        const ref = spot.comment;
        if (ref === undefined) return undefined;
        if (draftRange !== undefined) {
            const inside = activeComments.find((info) => !info.block && info.body === ref.body && info.start < draftRange.to && info.end > draftRange.from);
            if (inside !== undefined) return inside;
        }
        return activeComments.find((info) => !info.block && info.body === ref.body && info.quote === ref.quote);
    }
    if (mapping !== null) {
        const mapped = mapping.mapResult(track.pos, 1);
        if (!mapped.deleted) {
            const atPos = activeComments.find((info) => info.block && info.segments[0]?.from === mapped.pos);
            if (atPos !== undefined) return atPos;
        }
    }
    const ref = spot.comment;
    if (draftRange !== undefined) {
        const wrapping = activeComments.find((info) => {
            const seg = info.segments[0];
            return info.block && seg !== undefined && seg.from < draftRange.from && draftRange.to < seg.to && (ref === undefined || info.body === ref.body);
        });
        if (wrapping !== undefined) return wrapping;
    }
    if (mapping === null && ref !== undefined) {
        return activeComments.find((info) => info.block && info.body === ref.body && info.quote === ref.quote);
    }
    return undefined;
}

/** 这一轮管的一处。 */
interface Spot {
    /** 编辑器里的草稿。 */
    readonly id: number;
    /** 正文与改写框里标的号，从 1 起。写要求时按正文里的先后排，开始写以后不再变。 */
    readonly number: number;
    /** 原文开头几个字（批注来的则是原批注标出的字），在改写框里认它。 */
    readonly quote: string;
    /** 这一处自己的修改意见（来自批注）；普通圈选为 undefined。 */
    readonly note?: string;
    /** 批注实际标出的局部字词（当草稿范围扩成了整句时发给模型）；与草稿原文相同时省略。 */
    readonly focus?: string;
    /** 对应的批注指纹；收下时在同一撤销步里把它标为已处理。 */
    readonly comment?: CommentRef;
    /** 对应的批注跨事务跟踪信息（行内按 `group`，块批注按映射位置）。 */
    readonly commentTrack?: CommentTrack;
    readonly drafts: readonly Draft[];
    /** 看着第几版。 */
    readonly at: number;
}

/** 正在写的一次。来字与写完由它自己记着，换到别的文档时照样写下去。几处按先后一处一处地画，前一处画完才画下一处。 */
interface Run {
    readonly controller: AbortController;
    /** 在上一版上接着改的那句话；没写成时放回输入框。 */
    readonly refine: string;
    /** 写的是哪几处，与请求里的次序相同；换文档回来时编辑器里的号变了，找不回来的一处是 -1。 */
    ids: number[];
    readonly latest: string[];
    result: InlineResult | null;
    /** 正画到第几处。 */
    index: number;
    /** 这一处已经画出来几个字（可以是小数，按时间累加）。 */
    shown: number;
    /** 写完时还剩多少没画，据此定最后一段的快慢。 */
    tail: number;
    /** 作者点了一下：有多少画多少，不再一个个来。 */
    rushed: boolean;
}

/** 换走时存下的一份：换回来照原样接着。 */
interface Parked {
    readonly task: InlineTask;
    readonly beat: InlineBeat | null;
    readonly instruction: string;
    readonly refinement: string;
    readonly spots: ReadonlyArray<Spot & {readonly place: InlineDraftPlace; readonly rejected: readonly number[]}>;
    readonly currentId: number | null;
    readonly docked: boolean;
    readonly overflow: number;
    readonly overlapDeferred: number;
    readonly failure: InlineFailure | null;
    readonly plain: boolean;
    readonly run: Run | null;
}

/**
 * 按文档的地址存，整个窗口共用一份：换章会换掉文档的绑定，拆分、移动标签会重建控件，都不该丢掉没定的改稿。只在内存里，刷新页面就没了。
 * 地址里没有作品：换作品是整页重新打开（`navigateDocument`），两本书的同名章节碰不到一起。换作品哪天不再重开页面，这里要加上作品。
 */
const parked = new Map<string, Parked>();

/** 放不回正文里的改稿：原文在别处改过了。 */
export interface LostDraft {
    /** 作者看到的那一版的全文，几处时各占一段；一个字都还没写出来时是写好的要求。`place` 时为空：那一处还没有稿，要求也还在框里。 */
    readonly text: string;
    readonly kind: "draft" | "request" | "place";
    /** 是哪几处（标的号）；这一轮只有一处、或整轮都没了时为空。 */
    readonly numbers: readonly number[];
}

/** 改写框里的一处：标号、原文开头（及可选的批注意见），与此刻到了哪一步。`missing` 是这一轮写完了、唯独它没有稿。 */
export interface InlineSpot {
    readonly id: number;
    readonly number: number;
    readonly quote: string;
    /** 来自批注时的意见；普通圈选为 undefined。 */
    readonly note?: string;
    readonly state: "waiting" | "writing" | "ready" | "missing";
}

/** 刚写进正文的：收下了几处、撤销要退几步；若有批注因没改到标出的字而留着未处理，记下条数供收尾条顺带说明。 */
export interface AppliedDraft {
    readonly kind: "rewrite" | "insert";
    readonly places: number;
    readonly steps: number;
    readonly untouchedComments?: number;
}

/** 刚整轮退回的：退了几处。撤回条留着的这一会儿还能原样找回来。 */
export interface DroppedDraft {
    readonly places: number;
}

/** 认一处用的原文开头：最多这么多字。 */
const QUOTE_CHARS = 9;

export interface OpenInline {
    readonly task: InlineTask;
    readonly instruction?: string;
    readonly beat?: InlineBeat;
    /** 不等作者写要求，直接开始写（起稿菜单、底部的续写）。 */
    readonly start?: boolean;
    /** 从底边小拉手打开时直接停在编辑区底部。 */
    readonly docked?: boolean;
    /** 单条“按批注改写”带来的原批注：发送时扩到整句，收下时标为已处理。 */
    readonly comment?: CommentInfo;
}

export function createInlineAiSession(options: {
    readonly editor: () => Editor | null;
    /** 没装那个插件时为 null，什么都开不了。 */
    readonly service: InlineAiService | null;
    readonly chapter: Readonly<Ref<InlineChapter | null>>;
    readonly labels: () => InlineDraftLabels;
    /** 作者往正在改的原文里打字、被拦下了。 */
    readonly onBlocked: () => void;
    /** 收下前的底线校验（例如试写一遍 Markdown）；返回 false 时拒绝收下并保留草稿。 */
    readonly validate?: (doc: PMNode) => boolean;
}) {
    const {service, chapter} = options;
    const phase = ref<"idle" | InlineDraftView["phase"]>("idle");
    const task = ref<InlineTask>("rewrite");
    const beat = shallowRef<InlineBeat | null>(null);
    const instruction = ref("");
    /** 对照时输入框里写了一半的“接着改”。 */
    const refinement = ref("");
    /** 正在写的这一版是按哪句话写的。 */
    const asking = ref("");
    const spots = shallowRef<readonly Spot[]>([]);
    /** 正看着的那一处：换一版、接着改、收下、退回都是对它说的；正在写时是写到的那一处。 */
    const currentId = ref<number | null>(null);
    /** 改写框落在编辑区底部：圈到第二处、或没选字就打开时，直到这一轮完。 */
    const docked = ref(false);
    const failure = ref<InlineFailure | null>(null);
    /** 收下被底线守卫拦截的原因（未处理批注无处挂靠，或试写 Markdown 失败）；草稿留着，换操作即清。 */
    const acceptBlocked = ref<InlineDraftRejectReason | null>(null);
    /** 又圈了一处，但已经圈满了。 */
    const full = ref(false);
    /** 批注真正超过单次上限时，还有这么多条留到下一批处理。 */
    const overflow = ref(0);
    /** 因原范围与本批已选批注重叠而留到下一批处理的条数。 */
    const overlapDeferred = ref(0);
    /** 编辑器里的几处草稿此刻的样子，按在正文里的先后。 */
    const views = shallowRef<readonly InlineDraftView[]>([]);
    const view = computed(() => views.value.find((item) => item.id === currentId.value) ?? null);
    const tooLong = computed(() => phase.value === "prompt" && views.value.reduce((sum, item) => sum + item.length, 0) > INLINE_SELECTION_MAX);
    /**
     * 刚写进文档的：撤回条据此出现；此后作者再改一个字（或撤回了）就没了，那时撤销退回的已经不是这一次。
     */
    const applied = ref<AppliedDraft | null>(null);
    const dropped = shallowRef<DroppedDraft | null>(null);
    /** 刚整轮退回的那一份，与 `dropped` 同时有、同时没有。 */
    let rejected: {readonly item: Parked; readonly steps: number; readonly places: number; readonly untouchedComments: number} | null = null;
    /** 刚作废的一份，作者拿走文字或关掉之前一直在。 */
    const lost = shallowRef<LostDraft | null>(null);
    /** 开过、接回过几次：换了一处时浮层据此重新定放哪一边。 */
    const opened = ref(0);
    /** 这一份是换文档回来时接上的，不是作者刚打开的：不抢焦点。 */
    const resumed = ref(false);

    let watched: Editor | null = null;
    let running: Run | null = null;
    let frame: number | null = null;
    let painted = 0;
    let undoTimer: ReturnType<typeof setTimeout> | null = null;

    /** 这一轮里收下过几处、写了几步、有几条批注因没动到标出的字而留着未处理：作者中途自己改了正文就从头数，撤回条只退数得清的。 */
    let steps = 0;
    let places = 0;
    let untouchedComments = 0;

    const spot = computed(() => spots.value.find((item) => item.id === currentId.value) ?? null);
    const current = computed(() => spot.value?.drafts[spot.value.at] ?? null);
    const patch = (id: number, change: Partial<Spot>): void => void (spots.value = spots.value.map((item) => (item.id === id ? {...item, ...change} : item)));
    /** 放下正在写的一版，不再往正文里画；`abort` 为假时请求接着跑（换到了别的文档）。 */
    function release(abort: boolean): void {
        if (abort) running?.controller.abort();
        running = null;
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
    }
    function clear(abort: boolean): void {
        release(abort);
        phase.value = "idle";
        views.value = [];
        spots.value = [];
        currentId.value = null;
        docked.value = false;
        full.value = false;
        overflow.value = 0;
        overlapDeferred.value = 0;
        failure.value = null;
        acceptBlocked.value = null;
        beat.value = null;
        instruction.value = "";
        refinement.value = "";
        resumed.value = false;
        steps = 0;
        places = 0;
        untouchedComments = 0;
    }
    function forgetApplied(): void {
        if (undoTimer !== null) clearTimeout(undoTimer);
        undoTimer = null;
        applied.value = null;
        dropped.value = null;
        rejected = null;
    }
    function armUndo(): void {
        if (undoTimer !== null) clearTimeout(undoTimer);
        undoTimer = setTimeout(forgetApplied, UNDO_BAR_MS);
    }

    const onTransaction = ({editor, transaction}: {editor: Editor; transaction: Transaction}): void => {
        // 停手后写法的回填也改文档，但不进撤销历史，不算作者动了正文。退回的几处按原文找回，接着打字不妨碍。
        if (transaction.docChanged && !mine && transaction.getMeta("addToHistory") !== false) {
            applied.value = null;
            steps = 0;
            places = 0;
            untouchedComments = 0;
        }
        if (phase.value === "idle") return;
        views.value = inlineDrafts(editor.state);
        // 本会话自己发起的改文档事务（例如先收下前面一处）也要同步映射剩余块批注的新位置与指纹，避免下一次打字认丢。
        if (mine) {
            if (transaction.docChanged && spots.value.some((item) => item.commentTrack !== undefined)) {
                const activeComments = listComments(editor.state.doc);
                spots.value = spots.value.map((item) => {
                    if (item.commentTrack === undefined) return item;
                    const draftRange = views.value.find((one) => one.id === item.id);
                    const matched = matchComment(item, activeComments, draftRange, transaction.mapping);
                    return matched === undefined ? item : {...item, comment: refOf(matched), commentTrack: trackOf(matched)};
                });
            }
            return;
        }
        const gone = spots.value.filter((item) => !views.value.some((one) => one.id === item.id));
        if (gone.length > 0) {
            lose({gone, all: gone.length === spots.value.length, instruction: instruction.value, refinement: refinement.value, run: running});
            remove(gone.map((item) => item.id));
        }
        // 生成中、写要求或待收时，按稳定身份/映射位置核对批注：真被删掉或手动标了已处理才退出清单，并走“作废了可找回”提示，绝不静默丢稿。
        if (transaction.docChanged && phase.value !== "idle" && spots.value.some((item) => item.commentTrack !== undefined)) {
            const activeComments = listComments(editor.state.doc);
            const droppedSpots: Spot[] = [];
            const updated: Spot[] = [];
            for (const item of spots.value) {
                if (item.commentTrack === undefined) {
                    updated.push(item);
                    continue;
                }
                const draftRange = views.value.find((one) => one.id === item.id);
                const matched = matchComment(item, activeComments, draftRange, transaction.mapping);
                if (matched === undefined) droppedSpots.push(item);
                else updated.push({...item, comment: refOf(matched), commentTrack: trackOf(matched)});
            }
            if (droppedSpots.length > 0) {
                lose({gone: droppedSpots, all: droppedSpots.length === spots.value.length, instruction: instruction.value, refinement: refinement.value, run: running});
                const droppedIds = droppedSpots.map((item) => item.id);
                spots.value = updated;
                act(() => closeInlineDraft(editor, droppedIds));
                remove(droppedIds);
            } else {
                spots.value = updated;
            }
        }
    };
    /** 是这里自己在开、收草稿：少了的几处不是作废。 */
    let mine = false;
    function act<T>(run: () => T): T {
        mine = true;
        try {
            return run();
        } finally {
            mine = false;
        }
    }
    /** 正文里的号跟着这里走：一次只改一处、又浮在旁边时不标。写要求时几处不分主次。 */
    function mark(editor: Editor): void {
        const numbered = docked.value && task.value === "rewrite";
        markInlineDrafts(editor, new Map(numbered ? spots.value.map((item) => [item.id, item.number]) : []), phase.value === "prompt" ? null : currentId.value);
    }
    /** 这几处不在这一轮里了。还有别的就换到后面最近的一处，一处不剩就收尾。 */
    function remove(ids: readonly number[]): void {
        const editor = options.editor();
        const left = spots.value.filter((item) => !ids.includes(item.id));
        if (left.length === 0 || editor === null) {
            clear(true);
            return;
        }
        const here = spots.value.findIndex((item) => item.id === currentId.value);
        const next = spots.value.slice(here).find((item) => !ids.includes(item.id)) ?? left[0]!;
        spots.value = left;
        currentId.value = next.id;
        full.value = false;
        if (phase.value === "prompt") arrange(editor);
        else {
            if (running !== null) advance();
            mark(editor);
        }
    }
    /** 写要求时圈了、去掉了一处：照正文里的先后重新标号。 */
    function arrange(editor: Editor): void {
        views.value = inlineDrafts(editor.state);
        spots.value = views.value.map((item, index) => {
            const known = spots.value.find((one) => one.id === item.id);
            return known === undefined ? {id: item.id, number: index + 1, quote: quoteOf(editor, item), drafts: [], at: 0} : {...known, number: index + 1};
        });
        mark(editor);
    }
    const quoteOf = (editor: Editor, {from, to}: InlineDraftView): string => {
        const said = [...editor.state.doc.textBetween(from, to, " ", " ").trim()];
        return said.length > QUOTE_CHARS ? `${said.slice(0, QUOTE_CHARS).join("")}…` : said.join("");
    };
    /** 记下作废的几处里能拿走的字：正在写的先给已经来了的，再给看着的那一版；一个字都没有、这一轮也没了时给写了一半的要求。 */
    function lose({gone, all, instruction: asked, refinement: asking, run}: {readonly gone: readonly Spot[]; readonly all: boolean; readonly instruction: string; readonly refinement: string; readonly run: Run | null}): void {
        const said = gone.map((item) => draftPlain(run?.latest[run.ids.indexOf(item.id)] ?? "") || draftPlain(item.drafts[item.at]?.text ?? "")).filter((text) => text !== "");
        const request = [asking, run?.refine ?? "", asked].find((item) => item.trim() !== "") ?? "";
        // 前一处的还没拿走：接在它后面，不顶掉。
        const before = lost.value?.kind === "draft" ? [lost.value.text] : [];
        const numbers = all ? [] : [...(lost.value?.numbers ?? []), ...gone.map((item) => item.number)];
        if (said.length > 0) lost.value = {text: [...before, ...said].join("\n\n"), kind: "draft", numbers};
        else if (!all) lost.value = {text: before.join(""), kind: before.length > 0 ? "draft" : "place", numbers};
        else if (before.length === 0) lost.value = request === "" ? null : {text: request, kind: "request", numbers};
    }
    const follow = (editor: Editor | null): void => {
        if (editor === watched) return;
        watched?.off("transaction", onTransaction);
        clear(true);
        forgetApplied();
        watched = editor;
        editor?.on("transaction", onTransaction);
    };
    watch(options.editor, follow, {immediate: true, flush: "sync"});
    onScopeDispose(() => follow(null));

    const labelled = () => ({labels: options.labels(), onBlocked: options.onBlocked});

    /** 从此刻的选区（或光标）开一轮；开不了（选区里没有文字、在代码块里）返回 false。 */
    function open(request: OpenInline): boolean {
        const editor = options.editor();
        if (service === null || editor === null || !editor.isEditable) return false;
        const before = inlineDrafts(editor.state).map((item) => item.id);
        const kind = request.task === "rewrite" ? "rewrite" : "insert";
        const expanded = kind === "rewrite" && request.comment !== undefined ? expandSingleComment(editor.state.doc, request.comment) : null;
        const id = act(() => {
            const added = openInlineDraft(editor, {kind, ...(expanded === null ? {} : {at: {from: expanded.from, to: expanded.to}}), ...labelled()});
            if (added !== null) closeInlineDraft(editor, before);
            return added;
        });
        if (id === null) {
            clear(true);
            act(() => closeInlineDraft(editor, before));
            return false;
        }
        clear(true);
        forgetApplied();
        lost.value = null;
        phase.value = "prompt";
        task.value = request.task;
        beat.value = request.beat ?? null;
        instruction.value = request.instruction ?? "";
        docked.value = request.docked === true || kind === "insert";
        currentId.value = id;
        if (expanded !== null) {
            spots.value = [{
                id,
                number: 1,
                quote: expanded.quote,
                ...(expanded.focus === "" ? {} : {focus: expanded.focus}),
                comment: refOf(expanded.comment),
                commentTrack: trackOf(expanded.comment),
                drafts: [],
                at: 0,
            }];
        }
        arrange(editor);
        opened.value += 1;
        if (request.start === true) generate();
        return true;
    }

    /** 把本章未处理的批注（最多 `INLINE_PLACES_MAX` 条）一起载入底部行内编辑器，每处带上整句与自己的意见；超出的记在 `overflow`。 */
    function openComments(comments: readonly CommentInfo[]): boolean {
        const editor = options.editor();
        if (service === null || editor === null || !editor.isEditable) return false;
        const plan = expandCommentSpans(editor.state.doc, comments, INLINE_PLACES_MAX);
        if (plan.items.length === 0) return false;
        const before = inlineDrafts(editor.state).map((item) => item.id);
        const created: Spot[] = [];
        let extraSkipped = 0;
        act(() => {
            closeInlineDraft(editor, before);
            for (const item of plan.items) {
                const id = openInlineDraft(editor, {kind: "rewrite", at: {from: item.from, to: item.to}, ...labelled()});
                if (id === null) {
                    extraSkipped += 1;
                    continue;
                }
                created.push({
                    id,
                    number: created.length + 1,
                    quote: item.quote,
                    note: item.comment.body.trim(),
                    ...(item.focus === "" ? {} : {focus: item.focus}),
                    comment: refOf(item.comment),
                    commentTrack: trackOf(item.comment),
                    drafts: [],
                    at: 0,
                });
            }
        });
        if (created.length === 0) return false;
        clear(true);
        forgetApplied();
        lost.value = null;
        phase.value = "prompt";
        task.value = "rewrite";
        beat.value = null;
        instruction.value = "";
        docked.value = true;
        overflow.value = plan.overflow + extraSkipped;
        overlapDeferred.value = plan.overlapDeferred;
        spots.value = created;
        currentId.value = created[0]!.id;
        arrange(editor);
        opened.value += 1;
        return true;
    }

    /** 写要求时再圈一处：这一句话也管它。盖着同一个字的换成这一处；原本在“接着写”时换成改写并保留写了一半的话。圈满了、选区里没有字时返回 false。 */
    function circle(): boolean {
        const editor = options.editor();
        if (editor === null || phase.value !== "prompt" || (task.value !== "rewrite" && task.value !== "continue")) return false;
        if (task.value === "continue") return open({task: "rewrite", instruction: instruction.value, docked: true});
        const {from, to} = editor.state.selection;
        // 盖着的几处会被换掉，不占数。
        full.value = views.value.filter((item) => item.to <= from || item.from >= to).length >= INLINE_PLACES_MAX;
        if (full.value) return false;
        const id = act(() => openInlineDraft(editor, {kind: "rewrite", ...labelled()}));
        if (id === null) return false;
        currentId.value = id;
        arrange(editor);
        // 圈小了一点、换了几个字，还是只有一处：框照旧浮在旁边，跟到新圈的那里。
        if (!docked.value && spots.value.length === 1) opened.value += 1;
        else docked.value = true;
        mark(editor);
        return true;
    }

    /** 画出这一处的第 `index` 版。 */
    function show(editor: Editor, id: number, index: number): void {
        const draft = spots.value.find((item) => item.id === id)!.drafts[index]!;
        patch(id, {at: index});
        reviewInlineDraft(editor, id, draft.text, {cut: draft.cut});
    }
    /** 这一轮写完、停下以后：有稿的几处一处一处定，一处都没有就回到写要求。 */
    function toReview(editor: Editor, id: number | undefined): void {
        const some = spots.value.some((item) => item.drafts.length > 0);
        phase.value = some ? "review" : "prompt";
        currentId.value = spots.value.find((item) => item.id === id)?.id ?? spots.value[0]?.id ?? null;
        mark(editor);
    }
    /** 没写成、停下了：没画完的几处有写好的版本就回到它，没有就等着再写。这次写的那句话还在输入框里。 */
    function settle(editor: Editor, run: Run): void {
        refinement.value = run.refine;
        for (const id of run.ids.slice(run.index)) {
            const item = spots.value.find((one) => one.id === id);
            if (item === undefined) continue;
            if (item.drafts.length > 0) show(editor, id, item.at);
            else resetInlineDraft(editor, id);
        }
        toReview(editor, run.ids.length === 1 ? run.ids[0] : undefined);
    }

    /**
     * 写一次。写要求时圈着的几处一起写；对照时只写正看着的那一处：`refine` 是在此刻这一版上接着改的要求，不给就按原来的要求再写一版（已有一版
     * 时让模型写得不一样）。
     */
    function generate(refine = ""): void {
        const editor = options.editor();
        if (service === null || editor === null || running !== null || tooLong.value) return;
        const ids = phase.value === "prompt" ? spots.value.map((item) => item.id) : spots.value.filter((item) => item.id === currentId.value).map((item) => item.id);
        const source = inlineDraftSource(editor.state, ids, {before: INLINE_BEFORE_CHARS, between: INLINE_BETWEEN_CHARS, after: INLINE_AFTER_CHARS});
        if (source === null) return;
        const run: Run = {controller: new AbortController(), refine, ids, latest: ids.map(() => ""), result: null, index: 0, shown: 0, tail: 0, rushed: false};
        running = run;
        asking.value = refine === "" ? instruction.value : refine;
        failure.value = null;
        acceptBlocked.value = null;
        full.value = false;
        phase.value = "streaming";
        const previous = ids.length === 1 ? spots.value.find((item) => item.id === ids[0]) : undefined;
        // 本章参考永远全带，界面上不给关。
        const notes = (items: readonly string[] = []): string[] => items.slice(0, NOTES_MAX).map((item) => item.slice(0, NOTE_MAX));
        const selectedSpots = ids.map((id) => spots.value.find((item) => item.id === id));
        const request: InlineRequest = {
            task: task.value,
            instruction: (refine === "" ? instruction.value : refine).trim().slice(0, INLINE_INSTRUCTION_MAX),
            places: source.places.map((place, index) => {
                const item = selectedSpots[index];
                // 首轮生成与“再说一句，接着改”都带着这一处原本的批注意见，免得接着改时忘了原本为什么要改。
                const note = item?.note !== undefined && item.note !== "" ? item.note.slice(0, INLINE_INSTRUCTION_MAX) : undefined;
                const focus = item?.focus !== undefined && item.focus !== "" && item.focus !== place.selection ? item.focus.slice(0, INLINE_SELECTION_MAX) : undefined;
                return {
                    ...place,
                    ...(note === undefined ? {} : {note}),
                    ...(focus === undefined ? {} : {focus}),
                };
            }),
            after: source.after,
            beat: beat.value?.detail.slice(0, BEAT_MAX) ?? "",
            beats: notes(chapter.value?.beats.value.map((item) => item.detail)),
            knowing: notes(chapter.value?.knowing.value.map((item) => item.text)),
            foreshadows: notes(chapter.value?.foreshadows.value),
            previous: (previous?.drafts[previous.at]?.text ?? "").slice(0, INLINE_SELECTION_MAX * 3),
            refine: refine !== "",
        };
        plainInlineDraft(editor, false);
        begin(editor, run);
        void service.generate(request, {
            signal: run.controller.signal,
            onText: (place, text) => {
                run.latest[place] = text;
                if (running === run) paintSoon();
            },
        }).then((result) => {
            run.result = result;
            if (result.outcome === "text") result.texts.forEach((draft, index) => void (run.latest[index] = draft?.text ?? ""));
            run.tail = run.latest.slice(run.index).reduce((sum, text) => sum + text.length, 0) - run.shown;
            if (running === run) advance();
        });
    }
    /** 开始画 `run.index` 这一处。 */
    function begin(editor: Editor, run: Run): void {
        run.shown = 0;
        const id = run.ids[run.index];
        if (id === undefined || !spots.value.some((item) => item.id === id)) return;
        currentId.value = id;
        streamInlineDraft(editor, id, "");
        mark(editor);
    }

    /** 减弱动效时不一个个出字：写完直接给结果。没有样式的环境里时长读出来也是零。 */
    const still = (editor: Editor): boolean => motionMs(editor.view.dom, "--motion-move") === 0;
    function paintSoon(): void {
        if (frame !== null) return;
        painted = performance.now();
        frame = requestAnimationFrame(paint);
    }
    function paint(now: number): void {
        frame = null;
        const run = running;
        const editor = options.editor();
        if (run === null || editor === null) return;
        const latest = run.latest[run.index]!;
        const rest = latest.length - run.shown;
        const by = run.rushed ? rest : typed(now - painted, rest, run.result === null ? null : run.tail);
        painted = now;
        const before = Math.floor(run.shown);
        run.shown = Math.min(latest.length, run.shown + by);
        const upTo = Math.floor(run.shown);
        if (upTo > before && !still(editor)) streamInlineDraft(editor, run.ids[run.index]!, latest.slice(0, upTo));
        advance();
    }
    /** 这一处还有没画的就排下一帧；画完了、它也写完了（后一处来字了，或整篇到齐）就定下来，接着画下一处；都画完就到对照。 */
    function advance(): void {
        const run = running;
        const editor = options.editor();
        if (run === null || editor === null) return;
        const {result} = run;
        if (result !== null && result.outcome !== "text") {
            release(false);
            if (result.outcome === "failed") failure.value = result.reason;
            settle(editor, run);
            return;
        }
        while (run.index < run.ids.length) {
            const at = run.index;
            const id = run.ids[at]!;
            const latest = run.latest[at]!;
            if (spots.value.some((item) => item.id === id)) {
                const whole = result !== null || run.latest.slice(at + 1).some((text) => text !== "");
                if (!whole || !(run.rushed || run.shown >= latest.length || still(editor))) {
                    if (run.shown < latest.length) frame ??= requestAnimationFrame(paint);
                    return;
                }
                // 后一处来字了、这一处还空着：模型跳过了它，不是要删掉它。
                const written = latest.trim() === "" ? null : {text: latest, cut: false};
                const draft = result === null ? written : result.texts[at] ?? null;
                if (draft === null) resetInlineDraft(editor, id);
                else push(editor, id, draft);
            }
            run.index += 1;
            begin(editor, run);
        }
        release(false);
        // 边写边来的字可能漏过一截、漏过一处，最后交回来的才是全文。
        result?.texts.forEach((draft, index) => {
            const item = spots.value.find((one) => one.id === run.ids[index]);
            const last = item?.drafts.at(-1);
            if (item === undefined || draft === null || last?.text === draft.text) return;
            patch(item.id, {drafts: item.drafts.slice(0, -1)});
            push(editor, item.id, draft);
        });
        refinement.value = "";
        toReview(editor, run.ids.length === 1 ? run.ids[0] : undefined);
    }
    function push(editor: Editor, id: number, draft: Draft): void {
        const drafts = [...spots.value.find((item) => item.id === id)!.drafts, draft];
        patch(id, {drafts});
        show(editor, id, drafts.length - 1);
    }

    /** 不看打字了：来了多少立刻全画出来，写完就到对照。 */
    function rush(): void {
        if (running === null) return;
        running.rushed = true;
        if (running.result !== null) advance();
        else paintSoon();
    }

    /** 停下正在写的，丢掉已经来的半截；前面画完的几处留着。模型已经写完、只是还没画完时不丢：直接给结果。 */
    function stop(): void {
        const editor = options.editor();
        if (running === null || editor === null) return;
        if (running.result?.outcome === "text") {
            rush();
            return;
        }
        const run = running;
        release(true);
        settle(editor, run);
    }

    function step(by: number): void {
        const editor = options.editor();
        const item = spot.value;
        if (editor === null || item === null || phase.value !== "review" || item.drafts[item.at + by] === undefined) return;
        failure.value = null;
        acceptBlocked.value = null;
        show(editor, item.id, item.at + by);
    }

    /** 换到这一处；正在写时不换。写要求时也允许定位看上下文。 */
    function pick(id: number): void {
        const editor = options.editor();
        if (editor === null || (phase.value !== "review" && phase.value !== "prompt") || !spots.value.some((item) => item.id === id)) return;
        acceptBlocked.value = null;
        currentId.value = id;
        mark(editor);
    }
    /** 换到后面（`by` 为负是前面）最近的一处，到头接着从另一头来。 */
    function move(by: 1 | -1): void {
        const at = spots.value.findIndex((item) => item.id === currentId.value);
        const next = spots.value.at((at + by) % spots.value.length);
        if (next !== undefined) pick(next.id);
    }

    /** 改一处改动的取舍；`accepted` 为假是保留原文。它所在的那一处成了正看着的。 */
    function decide(id: number, hunk: number, accepted: boolean): void {
        const editor = options.editor();
        if (editor === null) return;
        acceptBlocked.value = null;
        decideInlineDraft(editor, id, hunk, accepted);
        pick(id);
    }
    function setPlain(plain: boolean): void {
        const editor = options.editor();
        if (editor !== null && phase.value === "review") plainInlineDraft(editor, plain);
    }

    /** 整轮不要了：没收下的几处回到打开之前的样子。前面收下过的留着，撤回条照出。 */
    function close(): void {
        const editor = options.editor();
        if (phase.value === "idle" || editor === null) return;
        const done: AppliedDraft = {kind: task.value === "rewrite" ? "rewrite" : "insert", places, steps, ...(untouchedComments > 0 ? {untouchedComments} : {})};
        const ids = spots.value.map((item) => item.id);
        clear(true);
        closeInlineDraft(editor, ids);
        if (done.steps > 0) finish(done);
    }
    function finish(done: AppliedDraft): void {
        applied.value = done;
        armUndo();
    }
    /** 这一处不要了（写要求时是不圈它了）；是最后一处时等于 `close`。 */
    function drop(id: number): void {
        const editor = options.editor();
        if (editor === null || phase.value === "idle" || phase.value === "streaming") return;
        if (spots.value.every((item) => item.id === id)) {
            close();
            return;
        }
        act(() => closeInlineDraft(editor, [id]));
        remove([id]);
    }

    /** 此刻这一轮的样子，够原样接回来；还开着的几处都找不到时为 null。 */
    function snapshot(editor: Editor): Parked | null {
        const kept = spots.value.flatMap((item) => {
            const place = inlineDraftPlace(editor.state, item.id);
            return place === null ? [] : [{...item, place, rejected: views.value.find((one) => one.id === item.id)?.hunks.filter((hunk) => !hunk.accepted).map((hunk) => hunk.id) ?? []}];
        });
        return kept.length === 0 ? null : {
            task: task.value,
            beat: beat.value,
            instruction: instruction.value,
            refinement: refinement.value,
            spots: kept,
            currentId: currentId.value,
            docked: docked.value,
            overflow: overflow.value,
            overlapDeferred: overlapDeferred.value,
            failure: failure.value,
            plain: view.value?.plain ?? false,
            run: running,
        };
    }
    /** 作者换到别的文档：这一份存在 `key`（文档的地址）下，正在写的照样写。返回存了没有。 */
    function park(key: string): boolean {
        const editor = options.editor();
        const item = editor === null || phase.value === "idle" ? null : snapshot(editor);
        if (editor === null || item === null) return false;
        parked.delete(key);
        parked.set(key, item);
        if (parked.size > PARKED_MAX) {
            const [oldest, {run}] = parked.entries().next().value!;
            run?.controller.abort();
            parked.delete(oldest);
        }
        clear(false);
        closeInlineDraft(editor, item.spots.map(({id}) => id));
        return true;
    }
    /** 剩下的几处全退回。撤回条留着的这一会儿能经 `restore` 找回来；前面收下过的仍能撤回。 */
    function dropAll(): void {
        const editor = options.editor();
        const item = editor === null || phase.value !== "review" ? null : snapshot(editor);
        const before = {steps, places, untouchedComments};
        close();
        if (item === null) return;
        rejected = {item, ...before};
        dropped.value = {places: item.spots.length};
        armUndo();
    }
    function restore(): void {
        const editor = options.editor();
        const back = rejected;
        if (editor === null || back === null || dropped.value === null || phase.value !== "idle") return;
        // 退回以后又动过正文：前面收下的几步已经数不清，撤回条不再管它们。
        const counted = applied.value !== null;
        forgetApplied();
        if (connect(editor, back.item) === "lost" || !counted) return;
        steps = back.steps;
        places = back.places;
        untouchedComments = back.untouchedComments;
    }

    /**
     * 回到存过一份的文档：在原处接着。有几处的原文找不到了就作废那几处；一处都找不到时返回 `"lost"`，存的那份留着，改回来还能接上。
     */
    function resume(key: string): "none" | "resumed" | "lost" {
        const editor = options.editor();
        const item = parked.get(key);
        if (item === undefined || editor === null || phase.value !== "idle") return "none";
        const outcome = connect(editor, item);
        if (outcome === "resumed") parked.delete(key);
        return outcome;
    }
    function connect(editor: Editor, item: Parked): "resumed" | "lost" {
        const activeComments = listComments(editor.state.doc);
        const back: Array<{readonly spot: Parked["spots"][number]; readonly id: number; readonly matched: CommentInfo | undefined}> = [];
        for (const spot of item.spots) {
            const at = findInlineDraftPlace(editor.state.doc, spot.place);
            if (at === null) continue;
            // 换章回来或文档重载时重新核对批注并刷新指纹与位置/内存组键；若离开期间该批注已被删掉或标已处理，归入作废可找回。
            const matched = spot.commentTrack === undefined ? undefined : matchComment(spot, activeComments, at, null);
            if (spot.commentTrack !== undefined && matched === undefined) continue;
            const id = openInlineDraft(editor, {kind: spot.place.kind, at, ...labelled()});
            if (id !== null) back.push({spot, id, matched});
        }
        const gone = item.spots.filter((spot) => !back.some((one) => one.spot === spot));
        lost.value = null;
        if (gone.length > 0) lose({gone, all: back.length === 0, instruction: item.instruction, refinement: item.refinement, run: item.run});
        if (back.length === 0) return "lost";
        forgetApplied();
        const idOf = (old: number | null): number => back.find((one) => one.spot.id === old)?.id ?? -1;
        task.value = item.task;
        beat.value = item.beat;
        instruction.value = item.instruction;
        refinement.value = item.refinement;
        failure.value = item.failure;
        docked.value = item.docked;
        overflow.value = item.overflow;
        overlapDeferred.value = item.overlapDeferred;
        spots.value = back.map(({spot, id, matched}) => ({
            id,
            number: spot.number,
            quote: spot.quote,
            ...(spot.note === undefined ? {} : {note: spot.note}),
            ...(spot.focus === undefined ? {} : {focus: spot.focus}),
            ...(matched !== undefined ? {comment: refOf(matched), commentTrack: trackOf(matched)} : spot.comment === undefined ? {} : {comment: spot.comment, ...(spot.commentTrack === undefined ? {} : {commentTrack: spot.commentTrack})}),
            drafts: spot.drafts,
            at: spot.at,
        }));
        currentId.value = back.find((one) => one.spot.id === item.currentId)?.id ?? back[0]!.id;
        resumed.value = true;
        opened.value += 1;
        for (const {spot, id} of back) {
            if (spot.drafts.length === 0) continue;
            show(editor, id, spot.at);
            for (const hunk of spot.rejected) decideInlineDraft(editor, id, hunk, false);
        }
        plainInlineDraft(editor, item.plain);
        if (item.run !== null) {
            running = item.run;
            running.ids = running.ids.map(idOf);
            asking.value = running.refine === "" ? item.instruction : running.refine;
            phase.value = "streaming";
            const id = running.ids[running.index]!;
            // 不在的时候来的字不重打一遍。
            running.shown = running.latest[running.index]!.length;
            if (id >= 0) streamInlineDraft(editor, id, still(editor) ? "" : running.latest[running.index]!);
            advance();
        } else phase.value = item.spots.some((spot) => spot.drafts.length > 0) ? "review" : "prompt";
        views.value = inlineDrafts(editor.state);
        mark(editor);
        return "resumed";
    }

    /**
     * 收下：正看着的一处，或（`all`）剩下的每一处，每次是撤销里单独的一步；有对应批注的在同一事务里标成已处理，一次 Ctrl+Z 一起退。
     * 一处改动都没留时不写，返回 false。还有没定的就换到下一处。
     */
    function accept(all = false): boolean {
        const editor = options.editor();
        if (editor === null || phase.value !== "review") return false;
        const ids = spots.value.filter((item) => all || item.id === currentId.value).map((item) => item.id);
        const kept = views.value.filter((item) => ids.includes(item.id) && (item.kind === "insert" || item.hunks.some((hunk) => hunk.accepted))).length;
        const commentById = new Map<number, CommentRef>();
        for (const item of spots.value) if (ids.includes(item.id) && item.comment !== undefined) commentById.set(item.id, item.comment);
        acceptBlocked.value = null;
        let keptComments = 0;
        const appliedNow = act(() => applyInlineDraft(editor, ids, {
            ...(commentById.size === 0 ? {} : {
                after: (tr, {ids: wrote, before, mapping, touched}) => {
                    for (const id of wrote) {
                        const target = commentById.get(id);
                        if (target === undefined) continue;
                        // 只有批注原本标出的那几个字真的收下了改动，才把这条批注标成已处理；只改了同句别处的留着未处理。
                        if (commentTouchedByRanges(before, target, touched.get(id) ?? [])) {
                            resolveCommentInTransaction(tr, before, target, mapping);
                        } else {
                            keptComments += 1;
                        }
                    }
                },
            }),
            ...(options.validate === undefined ? {} : {validate: options.validate}),
            onRejected: (reason) => {
                acceptBlocked.value = reason;
            },
        }));
        if (!appliedNow) return false;
        steps += 1;
        places += kept;
        untouchedComments += keptComments;
        const done: AppliedDraft = {kind: task.value === "rewrite" ? "rewrite" : "insert", places, steps, ...(untouchedComments > 0 ? {untouchedComments} : {})};
        remove(ids);
        if (spots.value.length === 0) finish(done);
        return true;
    }

    function undo(): void {
        const editor = options.editor();
        const done = applied.value;
        if (editor === null || done === null) return;
        // 同时退回过几处的，那几处还能找回来。
        if (dropped.value === null) forgetApplied();
        else applied.value = null;
        for (let step = 0; step < done.steps; step += 1) editor.commands.undo();
    }

    return {
        phase,
        task,
        beat,
        instruction,
        refinement,
        asking,
        failure,
        acceptBlocked,
        tooLong,
        full,
        overflow,
        overlapDeferred,
        docked,
        views,
        view,
        currentId,
        /** 这一轮还没定的几处。 */
        spots: computed<readonly InlineSpot[]>(() => spots.value.map(({id, number, quote, note, drafts}) => {
            const drawn = views.value.find((item) => item.id === id)?.phase;
            return {id, number, quote, ...(note === undefined ? {} : {note}), state: drawn === "streaming" ? "writing" : drafts.length > 0 ? "ready" : phase.value === "review" ? "missing" : "waiting"};
        })),
        applied,
        current,
        opened,
        resumed,
        version: computed(() => (spot.value?.at ?? 0) + 1),
        versions: computed(() => spot.value?.drafts.length ?? 0),
        open,
        openComments,
        circle,
        generate,
        rush,
        stop,
        step,
        pick,
        move,
        drop,
        decide,
        setPlain,
        close,
        park,
        resume,
        accept,
        undo,
        dropped,
        dropAll,
        restore,
        dismissUndo: forgetApplied,
        lost,
        dismissLost: (): void => {
            lost.value = null;
        },
        /** 指针停在撤回条上时不收，移开后重新计时。 */
        holdUndo: (hold: boolean): void => {
            if (applied.value === null && dropped.value === null) return;
            if (hold && undoTimer !== null) {
                clearTimeout(undoTimer);
                undoTimer = null;
            } else if (!hold) armUndo();
        },
    };
}

export type InlineAiSession = ReturnType<typeof createInlineAiSession>;
