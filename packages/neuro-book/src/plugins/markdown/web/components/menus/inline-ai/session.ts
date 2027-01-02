/**
 * 稿纸上的那个框在一份文档里的过程（docs/specs/workbench/inline-ai.md“一句话怎么从发出到画成草稿”与输出 3 到 9）：引用几处、说一句、稿一个字
 * 一个字出来、一处一处对照着收下；写着的时候还能补充、能排下一句。话与稿在对话里（`InlineTalk`），改动怎么算、画在正文哪里、怎么写进文档归
 * `@notnotype/nb-markdown/editor` 的 `inline-draft`；这里管的是哪句话对着正文里的哪几处，以及先后：按打字的快慢往外放、记住每一处写过的几版、
 * 换文档时存起来、收尾与作废。
 *
 * 编辑器里的草稿会从外面没掉（撤销或磁盘重载动到了盖着的原文），所以这里不自己认为草稿还在：每次事务后看一眼，少了哪一处就作废哪一处。
 */

import {applyInlineDraft, closeInlineDraft, commentTouchedByRanges, decideInlineDraft, draftPlain, findInlineDraftPlace, hoverInlineDraft, inlineDraftPlace, inlineDrafts, inlineDraftSource, listComments, markInlineDrafts, openInlineDraft, plainInlineDraft, refOf, resetInlineDraft, resolveCommentInTransaction, reviewInlineDraft, streamInlineDraft} from "@notnotype/nb-markdown/editor";
import type {CommentInfo, CommentRef, InlineDraftLabels, InlineDraftPlace, InlineDraftRejectReason, InlineDraftView} from "@notnotype/nb-markdown/editor";
import {motionMs} from "@notnotype/nb-ui/composables";
import type {Editor} from "@tiptap/core";
import type {Node as PMNode} from "@tiptap/pm/model";
import {TextSelection} from "@tiptap/pm/state";
import type {Transaction} from "@tiptap/pm/state";
import type {Mapping} from "@tiptap/pm/transform";
import {computed, onScopeDispose, ref, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import {INLINE_AFTER_CHARS, INLINE_BEFORE_CHARS, INLINE_BETWEEN_CHARS, INLINE_INSTRUCTION_MAX, INLINE_PLACES_MAX, INLINE_REFERENCE_EXCERPT_MAX, INLINE_REFERENCES_MAX, INLINE_SELECTION_MAX, INLINE_SKILL_INSTRUCTIONS_MAX, INLINE_SKILLS_MAX} from "nbook/plugins/inline-ai/shared/contracts";
import type {InlineAiService, InlineBeat, InlineChapter, InlineDelivery, InlineFailure, InlineReference, InlineRequest, InlineSaid, InlineSkillRef, InlineTalk} from "nbook/plugins/inline-ai/shared/contracts";

import {expandCommentSpans, expandSingleComment} from "./comment-span";
import {isEditTask} from "./entries";
import {keepDraft, keptDraft, releaseDrafts} from "./keep";
import {typed} from "./typing";

export type InlineTask = InlineRequest["task"];

export interface InlineSendExtra {
    readonly references?: readonly InlineReference[];
    readonly skills?: readonly InlineSkillRef[];
}

/** 撤回条留多久。 */
export const UNDO_BAR_MS = 8000;
/** 合同里每条参考、整拍各能多长；超出的截掉，不让一条长说明挡住整次生成。 */
const NOTE_MAX = 400;
const BEAT_MAX = 1000;
const NOTES_MAX = 40;
/** 一个窗口里最多替这么多份文档存着没定的改稿，超过时丢最早的。 */
const PARKED_MAX = 20;

export interface Draft {
    readonly text: string;
    /** 撞上模型的输出上限，停在半截。 */
    readonly cut: boolean;
}

/** 批注跨事务跟踪信息：行内批注用稳定的内存 `group`（`key`），块批注用随事务映射的 `commentBlock` 节点起点 `pos`。 */
export type CommentTrack =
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

/** 正文里的一处：作者这句话引用着的，或已经说过、等着稿、等着收的。 */
interface Spot {
    /** 编辑器里的草稿。 */
    readonly id: number;
    /** 对话里认它的号，换文档、刷新以后不变。 */
    readonly key: string;
    /** 正文与框里标的号，从 1 起。还没说出口时按正文里的先后排，说过以后不再变。 */
    readonly number: number;
    /** 原文开头几个字（批注来的则是原批注标出的字）；接着写的那一处为空。 */
    readonly quote: string;
    /** 这一处自己的修改意见（来自批注）；普通圈选为 undefined。 */
    readonly note?: string;
    /** 批注实际标出的局部字词（当草稿范围扩成了整句时发给模型）；与草稿原文相同时省略。 */
    readonly focus?: string;
    /** 对应的批注指纹；收下时在同一撤销步里把它标为已处理。 */
    readonly comment?: CommentRef;
    /** 对应的批注跨事务跟踪信息（行内按 `group`，块批注按映射位置）。 */
    readonly commentTrack?: CommentTrack;
    /** 第一次说它时的那句话与任务：换一版照它再写。还没说出口为 null。 */
    readonly asked: {readonly text: string; readonly task: InlineTask; readonly beat: InlineBeat | null} | null;
    /**
     * 接着写的那一处打开时要做的事（续写、承接或按拍写）；圈着字的几处没有。停下、没写成以后它重新算引用着的，再发时照它定任务，
     * 不看框上一句说的是什么。
     */
    readonly write?: {readonly task: "continue" | "bridge" | "beat"; readonly beat: InlineBeat | null};
    readonly drafts: readonly Draft[];
    /** 看着第几版。 */
    readonly at: number;
}

/**
 * 说出口的一句话，直到它的稿都画完。稿从对话（`InlineTalk.said`）里来，换到别的文档时那边照样收着，回来再读。几处按先后一处一处地画，
 * 前一处画完才画下一处；几句话也按先后画。
 */
interface Run {
    readonly message: {readonly id: string; readonly address: string | null; readonly request: InlineRequest};
    readonly delivery: InlineDelivery;
    /** 管的是哪几处，与请求里的次序相同；没了的一处是 -1。 */
    readonly ids: readonly number[];
    /** 说的是前一句话正在写的那几处，不是它自己引用的：不说它了，那几处还归前一句话。 */
    readonly shared: boolean;
    /** 对话里见过它了：之后不见了才是被取走，不是还没送到。 */
    readonly seen: boolean;
    /** `waiting` 是排着或留着。 */
    readonly state: "sending" | "waiting" | "writing";
    readonly latest: readonly string[];
    readonly result: InlineResult | null;
    /** 正画到第几处。 */
    readonly index: number;
    /** 这一处已经画出来几个字（可以是小数，按时间累加）。 */
    readonly shown: number;
    /**
     * 最近一次长了字的是第几处；还没来字为 -1。模型一次只写一处，所以停下那一刻别的有字的几处都写完了（它可能不按先后写），只有这一处是半截。
     */
    readonly last: number;
    /** 写完时还剩多少没画，据此定最后一段的快慢。 */
    readonly tail: number;
    /** 作者点了一下：有多少画多少，不再一个个来。 */
    readonly rushed: boolean;
    /** 当前这一处已经在正文里开了笔。 */
    readonly begun: boolean;
    /** 画好、加进版本里的几处。 */
    readonly drawn: ReadonlySet<number>;
}
type InlineResult =
    | {readonly outcome: "text"; readonly texts: ReadonlyArray<Draft | null>}
    | {readonly outcome: "reply"; readonly text: string}
    | {readonly outcome: "failed"; readonly reason: InlineFailure}
    | {readonly outcome: "aborted"};
type Live = {-readonly [Key in keyof Run]: Run[Key]} & {ids: number[]; latest: string[]; drawn: Set<number>};

type KeptSpot = Spot & {readonly place: InlineDraftPlace; readonly rejected: readonly number[]};
/** 换走时存下的一份：换回来照原样接着。 */
interface Parked {
    readonly task: InlineTask;
    readonly beat: InlineBeat | null;
    readonly instruction: string;
    readonly spots: readonly KeptSpot[];
    readonly currentId: number | null;
    readonly docked: boolean;
    readonly overflow: number;
    readonly overlapDeferred: number;
    readonly failure: InlineFailure | null;
    readonly plain: boolean;
    readonly runs: readonly Live[];
}

/**
 * 按文档的地址存，整个窗口共用一份：换章会换掉文档的绑定，拆分、移动标签会重建控件，都不该丢掉没定的改稿。地址里没有作品：换作品是整页重新打开
 * （`navigateDocument`），两本书的同名章节碰不到一起。换作品哪天不再重开页面，这里要加上作品。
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

/**
 * 框里的一处。`cited` 是还没说出口、这句话引用着的；`queued` 是说了、话还排着；`waiting`、`writing` 是这一次正在写的；`ready` 等着收；
 * `missing` 是写完了、唯独它没有稿。
 */
export interface InlineSpot {
    readonly id: number;
    readonly number: number;
    readonly quote: string;
    /** 来自批注时的意见；普通圈选为 undefined。 */
    readonly note?: string;
    readonly state: "cited" | "queued" | "waiting" | "writing" | "ready" | "missing";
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
/** 一处的号用这些字母数字：去掉容易看混的，模型照抄时少错。 */
const KEY_CHARS = "abcdefghkmnpqrstuvwxyz23456789";
const newKey = (): string => [...crypto.getRandomValues(new Uint8Array(4))].map((byte) => KEY_CHARS[byte % KEY_CHARS.length]).join("");

/** 上一句话以来作者收了、退了哪几处，跟着下一句告诉模型。同一场对话的几个编辑器共用。 */
const outcomes = new WeakMap<InlineTalk, InlineRequest["outcomes"]>();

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
    /** 正在编辑的文档的地址，跟着每句话走。 */
    readonly address: () => string | null;
    readonly labels: () => InlineDraftLabels;
    /** 作者往正在改的原文里打字、被拦下了。 */
    readonly onBlocked: () => void;
    /** 收下前的底线校验（例如试写一遍 Markdown）；返回 false 时拒绝收下并保留草稿。 */
    readonly validate?: (doc: PMNode) => boolean;
}) {
    const {service, chapter} = options;
    const talk = service?.talk ?? null;
    const phase = ref<"idle" | InlineDraftView["phase"]>("idle");
    /** 正在写的这句话要做的事：有引用着的字是改写，没有是接着写。 */
    const task = ref<InlineTask>("rewrite");
    const beat = shallowRef<InlineBeat | null>(null);
    /** 输入框里的字，从选字的小框到底部的框、从写要求到等收都是它。 */
    const instruction = ref("");
    const spots = shallowRef<readonly Spot[]>([]);
    /** 说出口、稿还没画完的几句话，按先后。 */
    const runs = shallowRef<readonly Live[]>([]);
    /** 正看着的那一处：换一版、接着改、收下、退回都是对它说的。正在写时跟着写到的那一处走，作者点了等收的一处就停在那里。 */
    const currentId = ref<number | null>(null);
    /** 框落在编辑区底部：圈到第二处、或没选字就打开时，直到这一轮完。 */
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
    const isCited = (item: Spot): boolean => item.asked === null;
    const cited = computed(() => spots.value.filter(isCited));
    const tooLong = computed(() => views.value.reduce((sum, item) => sum + (cited.value.some((spot) => spot.id === item.id) ? item.length : 0), 0) > INLINE_SELECTION_MAX);
    /** 圈着字的一处（改写），不是接着写的那一处。看编辑器里的草稿：批注来的一处也可能没有原文开头。 */
    const rewriting = (item: Spot, drafts: readonly InlineDraftView[] = views.value): boolean => drafts.find((one) => one.id === item.id)?.kind !== "insert";
    /**
     * 引用着的圈字处超过一句话的上限：圈的时候已经挡着（`circle`），只有排着的话取出来改、别的窗口取走了它时，那几处回到引用里才会超。
     * 引用都留着，只是发不出去，框里说明去掉几处再发。
     */
    const tooMany = computed(() => cited.value.filter((item) => rewriting(item)).length > INLINE_PLACES_MAX);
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
    /** 当前会话里最近发出的纯对话消息 id（`chat` 模式不改正文，仅在舱内抽屉展示回复与思考）。 */
    const activeChatId = ref<string | null>(null);
    /** 当前正在运行的请求开始时刻（用于流式思考实时读秒）。 */
    const runStartedAt = ref<number | null>(null);
    /** 最近一次参与改稿的请求 id（用于在对照态继续查看本次思考过程或 `<summary>` 修改说明）。 */
    const lastEditRunId = ref<string | null>(null);

    let watched: Editor | null = null;
    let frame: number | null = null;
    let painted = 0;
    let undoTimer: ReturnType<typeof setTimeout> | null = null;
    /** 正在写时作者自己点了等收的一处：不再跟着写到的那一处跑。 */
    let pinned = false;

    /** 这一轮里收下过几处、写了几步、有几条批注因没动到标出的字而留着未处理：作者中途自己改了正文就从头数，撤回条只退数得清的。 */
    let steps = 0;
    let places = 0;
    let untouchedComments = 0;

    const spot = computed(() => spots.value.find((item) => item.id === currentId.value) ?? null);
    const current = computed(() => spot.value?.drafts[spot.value.at] ?? null);
    const patch = (id: number, change: Partial<Spot>): void => void (spots.value = spots.value.map((item) => (item.id === id ? {...item, ...change} : item)));
    /** 改了某一句话的进度，让读它的界面重算。 */
    const touch = (): void => void (runs.value = [...runs.value]);
    /** 正在写、或刚说出口的那一句；排着的不算。 */
    const active = (): Live | null => runs.value.find((run) => run.state !== "waiting") ?? null;
    const queued = (item: Spot): boolean => item.drafts.length === 0 && runs.value.some((run) => run.state === "waiting" && run.ids.includes(item.id)) && !(active()?.ids.includes(item.id) ?? false);

    function clear(): void {
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
        const editor = options.editor();
        if (editor !== null) hoverInlineDraft(editor, null);
        runs.value = [];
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
        resumed.value = false;
        runStartedAt.value = null;
        pinned = false;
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
            lose({gone, all: gone.length === spots.value.length});
            remove(gone.map((item) => item.id));
        }
        // 生成中、写要求或待收时，按稳定身份/映射位置核对批注：真被删掉或手动标了已处理才退出清单，并走“作废了可找回”提示，绝不静默丢稿。
        if (transaction.docChanged && spots.value.some((item) => item.commentTrack !== undefined)) {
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
                lose({gone: droppedSpots, all: droppedSpots.length === spots.value.length});
                const droppedIds = droppedSpots.map((item) => item.id);
                spots.value = [...updated, ...droppedSpots].sort((a, b) => a.number - b.number);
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
        const outer = mine;
        mine = true;
        try {
            return run();
        } finally {
            mine = outer;
        }
    }
    /** 正文里的号跟着这里走：一次只改一处、又浮在旁边时不标，接着写的那一处也不标。还在写要求时几处不分主次。 */
    function mark(editor: Editor): void {
        const numbered = docked.value ? spots.value.filter((item) => item.quote !== "") : [];
        markInlineDrafts(editor, new Map(numbered.map((item) => [item.id, item.number])), phase.value === "prompt" ? null : currentId.value);
    }
    /** 照手头的几处与几句话算出框该是哪一副样子。 */
    function settlePhase(editor: Editor): void {
        if (spots.value.length === 0 && runs.value.length === 0) {
            clear();
            return;
        }
        phase.value = active() !== null ? "streaming" : spots.value.some((item) => item.drafts.length > 0) ? "review" : "prompt";
        if (!spots.value.some((item) => item.id === currentId.value)) currentId.value = (spots.value.find((item) => item.drafts.length > 0) ?? spots.value[0])?.id ?? null;
        mark(editor);
    }
    /**
     * 这几处不在了。还有别的就换到后面最近的一处，一处不剩就收尾。还排着的话里去掉它们；一句话管的几处都没了，就把它从排队里撤回来，
     * 打的字放回输入框。
     */
    function remove(ids: readonly number[]): void {
        const editor = options.editor();
        const here = spots.value.findIndex((item) => item.id === currentId.value);
        const next = spots.value.slice(here).find((item) => !ids.includes(item.id)) ?? spots.value.find((item) => !ids.includes(item.id));
        const left = spots.value.filter((item) => !ids.includes(item.id));
        for (const run of runs.value) {
            if (!run.ids.some((id) => ids.includes(id))) continue;
            run.ids = run.ids.map((id) => (ids.includes(id) ? -1 : id));
            if (run.state !== "waiting") continue;
            if (run.ids.every((id) => id < 0)) {
                runs.value = runs.value.filter((item) => item !== run);
                void talk?.take(run.message.id);
                if (left.length > 0) giveBack([run.message.request.instruction]);
            } else {
                const request = {...run.message.request, places: run.message.request.places.filter((_, index) => run.ids[index]! >= 0)};
                void talk?.revise({...run.message, request});
            }
        }
        // 正在写的那句话管的几处都没了：写出来也没地方放，停下省着花。
        const writing = active();
        if (writing !== null && writing.ids.every((id) => id < 0)) {
            runs.value = runs.value.filter((item) => item !== writing);
            if (writing.state === "writing") void talk?.stop();
        }
        if (left.length === 0 || editor === null) {
            clear();
            return;
        }
        spots.value = left;
        currentId.value = next?.id ?? null;
        full.value = false;
        if (cited.value.length > 0) arrange(editor);
        settlePhase(editor);
        advance();
    }
    /** 圈了、去掉了一处：还没说出口的几处照正文里的先后重新标号，接在说过的后面。 */
    function arrange(editor: Editor): void {
        views.value = inlineDrafts(editor.state);
        const settled = spots.value.filter((item) => !isCited(item) && views.value.some((one) => one.id === item.id));
        let last = Math.max(0, ...settled.map((item) => item.number));
        const fresh = views.value.filter((item) => !settled.some((one) => one.id === item.id)).map((item): Spot => {
            const known = spots.value.find((one) => one.id === item.id);
            // 号只给圈着的字：接着写的那一处没有原文可指。它记下打开时要续写、承接还是按一拍写。
            const number = item.kind === "insert" ? 0 : (last += 1);
            const writeTask = task.value === "beat" ? "beat" as const : task.value === "bridge" ? "bridge" as const : "continue" as const;
            const write = item.kind === "insert" ? {task: writeTask, beat: beat.value} : undefined;
            return known === undefined ? {id: item.id, key: newKey(), number, quote: quoteOf(editor, item), asked: null, ...(write === undefined ? {} : {write}), drafts: [], at: 0} : {...known, number};
        });
        spots.value = [...settled, ...fresh];
        mark(editor);
    }
    const quoteOf = (editor: Editor, {from, to, kind}: InlineDraftView): string => {
        if (kind === "insert") return "";
        const said = [...editor.state.doc.textBetween(from, to, " ", " ").trim()];
        return said.length > QUOTE_CHARS ? `${said.slice(0, QUOTE_CHARS).join("")}…` : said.join("");
    };
    /** 记下作废的几处里能拿走的字：正在写的先给已经来了的，再给看着的那一版；一个字都没有、这一轮也没了时给写了一半的要求。 */
    function lose({gone, all, item}: {readonly gone: readonly Spot[]; readonly all: boolean; /** 换文档回来时接不上的那一份；不给时是手头的。 */ readonly item?: Parked}): void {
        const live = item?.runs ?? runs.value;
        const coming = (id: number): string => live.map((run) => run.latest[run.ids.indexOf(id)] ?? "").findLast((text) => text !== "") ?? "";
        const said = gone.map((one) => draftPlain(coming(one.id)) || draftPlain(one.drafts[one.at]?.text ?? "")).filter((text) => text !== "");
        const request = [item?.instruction ?? instruction.value, ...live.map((run) => run.message.request.instruction)].find((text) => text.trim() !== "") ?? "";
        // 前一处的还没拿走：接在它后面，不顶掉。
        const before = lost.value?.kind === "draft" ? [lost.value.text] : [];
        const numbers = all ? [] : [...(lost.value?.numbers ?? []), ...gone.map((one) => one.number)];
        if (said.length > 0) lost.value = {text: [...before, ...said].join("\n\n"), kind: "draft", numbers};
        else if (!all) lost.value = {text: before.join(""), kind: before.length > 0 ? "draft" : "place", numbers};
        else if (before.length === 0) lost.value = request === "" ? null : {text: request, kind: "request", numbers};
    }
    const follow = (editor: Editor | null): void => {
        if (editor === watched) return;
        watched?.off("transaction", onTransaction);
        clear();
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
        if (talk === null || editor === null || !editor.isEditable) return false;
        const before = inlineDrafts(editor.state).map((item) => item.id);
        const kind = isEditTask(request.task) ? "rewrite" : "insert";
        const expanded = kind === "rewrite" && request.comment !== undefined ? expandSingleComment(editor.state.doc, request.comment) : null;
        const id = act(() => {
            const added = openInlineDraft(editor, {kind, ...(expanded === null ? {} : {at: {from: expanded.from, to: expanded.to}}), ...labelled()});
            if (added !== null) closeInlineDraft(editor, before);
            return added;
        });
        if (id === null) {
            clear();
            act(() => closeInlineDraft(editor, before));
            return false;
        }
        clear();
        forgetApplied();
        lost.value = null;
        phase.value = "prompt";
        task.value = request.task;
        beat.value = request.beat ?? null;
        instruction.value = request.instruction ?? "";
        docked.value = request.docked === true || kind === "insert" || request.task === "chat";
        currentId.value = id;
        if (expanded !== null) {
            spots.value = [{
                id,
                key: newKey(),
                number: 1,
                quote: expanded.quote,
                ...(expanded.focus === "" ? {} : {focus: expanded.focus}),
                comment: refOf(expanded.comment),
                commentTrack: trackOf(expanded.comment),
                asked: null,
                drafts: [],
                at: 0,
            }];
        }
        arrange(editor);
        opened.value += 1;
        if (request.start === true) send();
        return true;
    }

    /** 把本章未处理的批注（最多 `INLINE_PLACES_MAX` 条）一起引用进来，每处带上整句与自己的意见；超出的记在 `overflow`。 */
    function openComments(comments: readonly CommentInfo[]): boolean {
        const editor = options.editor();
        if (talk === null || editor === null || !editor.isEditable) return false;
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
                    key: newKey(),
                    number: created.length + 1,
                    quote: item.quote,
                    note: item.comment.body.trim(),
                    ...(item.focus === "" ? {} : {focus: item.focus}),
                    comment: refOf(item.comment),
                    commentTrack: trackOf(item.comment),
                    asked: null,
                    drafts: [],
                    at: 0,
                });
            }
        });
        if (created.length === 0) return false;
        clear();
        forgetApplied();
        lost.value = null;
        phase.value = "prompt";
        task.value = "rewrite";
        docked.value = true;
        overflow.value = plan.overflow + extraSkipped;
        overlapDeferred.value = plan.overlapDeferred;
        spots.value = created;
        currentId.value = created[0]!.id;
        arrange(editor);
        opened.value += 1;
        return true;
    }

    /**
     * 再引用一处：下一句话管它。盖着还没说出口的一处时换成这一处；盖着已经说过的（在改、排着、等收）不另圈，只换到那一处。原本在“接着写”、话
     * 还没说时换成改写，写了一半的话留着。圈满了、选区里没有字时返回 false。
     */
    function circle(): boolean {
        const editor = options.editor();
        if (editor === null || phase.value === "idle") return false;
        if (phase.value === "prompt" && runs.value.length === 0 && (task.value === "continue" || task.value === "bridge" || task.value === "chat")) return open({task: "rewrite", instruction: instruction.value, docked: true});
        if (phase.value === "prompt" && task.value === "beat") return false;
        const {from, to} = editor.state.selection;
        const over = views.value.filter((item) => item.to > from && item.from < to);
        const busy = over.find((item) => !cited.value.some((one) => one.id === item.id));
        if (busy !== undefined) {
            pick(busy.id);
            return false;
        }
        // 一句话最多 INLINE_PLACES_MAX 处圈着的字。盖着的几处会被换掉，不占数；正在写、还没有稿的几处也占数：停下或没写成时它们回到引用里，
        // 与新圈的并成下一句话。接着写的那一处另成一句（`send`），不占数。
        const drafts = inlineDrafts(editor.state);
        const coming = new Set(runs.value.filter((run) => run.state !== "waiting").flatMap((run) => run.ids));
        const back = spots.value.filter((item) => coming.has(item.id) && item.drafts.length === 0 && rewriting(item, drafts)).length;
        full.value = cited.value.filter((item) => !over.some((one) => one.id === item.id) && rewriting(item, drafts)).length + back >= INLINE_PLACES_MAX;
        if (full.value) return false;
        const id = act(() => openInlineDraft(editor, {kind: "rewrite", ...labelled()}));
        if (id === null) return false;
        if (phase.value === "prompt") currentId.value = id;
        task.value = "rewrite";
        arrange(editor);
        // 圈小了一点、换了几个字，还是只有一处：框照旧浮在旁边，跟到新圈的那里。
        if (!docked.value && spots.value.length === 1) opened.value += 1;
        else docked.value = true;
        mark(editor);
        return true;
    }

    // ── 说话 ──

    /** 本章参考永远全带，界面上不给关。 */
    const notes = (items: readonly string[] = []): string[] => items.slice(0, NOTES_MAX).map((item) => item.slice(0, NOTE_MAX));
    const short = (quote: string): string => quote.slice(0, 60);

    /** 规范化并裁剪前端传入的 `@` 引用与 `$` 技能上下文，遵守合同上限。 */
    function sanitizeExtra(extra?: InlineSendExtra): Pick<InlineRequest, "references" | "skills"> {
        const refs = (extra?.references ?? [])
            .filter((item) => item.label.trim() !== "" && item.excerpt.trim() !== "")
            .slice(0, INLINE_REFERENCES_MAX)
            .map((item) => ({
                label: item.label.trim().slice(0, 160),
                ...(item.address === undefined ? {} : {address: item.address.slice(0, 2000)}),
                excerpt: item.excerpt.slice(0, INLINE_REFERENCE_EXCERPT_MAX),
            }));
        const skills = (extra?.skills ?? [])
            .filter((item) => item.id.trim() !== "" && item.name.trim() !== "" && item.instructions.trim() !== "")
            .slice(0, INLINE_SKILLS_MAX)
            .map((item) => ({
                id: item.id.trim().slice(0, 160),
                name: item.name.trim().slice(0, 160),
                instructions: item.instructions.slice(0, INLINE_SKILL_INSTRUCTIONS_MAX),
            }));
        return {
            ...(refs.length > 0 ? {references: refs} : {}),
            ...(skills.length > 0 ? {skills} : {}),
        };
    }

    /** 舱内纯对话问答：不改动正文草稿，把当前关注片段或本章上下文随问句发给对话服务，流式回复进抽屉。 */
    function sayChat(text: string, next: boolean, extra?: InlineSendExtra): boolean {
        const editor = options.editor();
        if (talk === null || editor === null || text.trim() === "") return false;
        const drafts = inlineDrafts(editor.state);
        const rewriteIds = cited.value.filter((item) => rewriting(item, drafts)).map((item) => item.id);
        let places: InlineRequest["places"] = [];
        let after = "";
        if (rewriteIds.length > 0) {
            const source = inlineDraftSource(editor.state, rewriteIds, {before: INLINE_BEFORE_CHARS, between: INLINE_BETWEEN_CHARS, after: INLINE_AFTER_CHARS});
            if (source !== null) {
                places = source.places.map((place, index) => {
                    const item = spots.value.find((one) => one.id === rewriteIds[index]);
                    return {
                        key: item?.key ?? newKey(),
                        quote: short(item?.quote ?? place.selection),
                        ...place,
                        ...(item?.note === undefined || item.note === "" ? {} : {note: item.note.slice(0, INLINE_INSTRUCTION_MAX)}),
                    };
                });
                after = source.after;
            }
        } else {
            const docSize = editor.state.doc.content.size;
            const anchor = Math.max(0, Math.min(editor.state.selection.from, docSize));
            const windowStart = Math.max(0, anchor - INLINE_BEFORE_CHARS);
            const windowEnd = Math.min(docSize, anchor + INLINE_AFTER_CHARS);
            const beforeText = editor.state.doc.textBetween(windowStart, anchor, "\n", "\n").slice(-INLINE_BEFORE_CHARS);
            const afterText = editor.state.doc.textBetween(anchor, windowEnd, "\n", "\n").slice(0, INLINE_AFTER_CHARS);
            if (beforeText.trim() !== "") {
                places = [{key: newKey(), quote: "", selection: "", before: beforeText}];
            }
            after = afterText;
        }
        const messageId = crypto.randomUUID();
        const request: InlineRequest = {
            task: "chat",
            instruction: text.trim().slice(0, INLINE_INSTRUCTION_MAX),
            places,
            after,
            beat: "",
            beats: notes(chapter.value?.beats.value.map((item) => item.detail)),
            knowing: notes(chapter.value?.knowing.value.map((item) => item.text)),
            foreshadows: notes(chapter.value?.foreshadows.value),
            ...sanitizeExtra(extra),
            previous: "",
            refine: false,
            outcomes: [],
        };
        const busy = talk.running.value || runs.value.length > 0;
        const delivery: InlineDelivery = !busy ? "prompt" : next ? "followup" : "steer";
        activeChatId.value = messageId;
        lastEditRunId.value = null;
        runStartedAt.value = performance.now();
        instruction.value = "";
        failure.value = null;
        void talk.say({id: messageId, address: options.address(), request}, delivery).then((result) => {
            if (!result.ok) failure.value = result.reason;
        });
        return true;
    }

    /** 无选区执行审改全章（`rewrite`/`polish`/`expand`/`shorten`）：自动选取光标附近的非空正文段作为候选改写处（上限 10 处、4000 字）。 */
    function selectNearbyParagraphsForAudit(editor: Editor): boolean {
        const blocks: Array<{readonly from: number; readonly to: number; readonly text: string}> = [];
        editor.state.doc.forEach((node, offset) => {
            if (!node.isTextblock || node.type.spec.code === true) return;
            const from = offset + 1;
            const to = offset + node.nodeSize - 1;
            const content = editor.state.doc.textBetween(from, to, " ", " ").trim();
            if (content !== "") blocks.push({from, to, text: content});
        });
        if (blocks.length === 0) return false;
        const cursor = editor.state.selection.from;
        let center = blocks.findIndex((block) => block.to >= cursor);
        if (center < 0) center = blocks.length - 1;
        const picked: typeof blocks = [];
        let chars = 0;
        for (let step = 0; picked.length < INLINE_PLACES_MAX && (center - step >= 0 || center + step < blocks.length); step += 1) {
            const candidates = step === 0 ? [blocks[center]!] : [blocks[center + step], blocks[center - step]].filter((item): item is (typeof blocks)[number] => item !== undefined);
            for (const cand of candidates) {
                if (picked.length >= INLINE_PLACES_MAX) break;
                if (chars + cand.text.length > INLINE_SELECTION_MAX) continue;
                picked.push(cand);
                chars += cand.text.length;
            }
        }
        if (picked.length === 0) return false;
        picked.sort((a, b) => a.from - b.from);
        const beforeIds = inlineDrafts(editor.state).map((item) => item.id);
        const created: Spot[] = [];
        act(() => {
            closeInlineDraft(editor, beforeIds);
            for (const block of picked) {
                const id = openInlineDraft(editor, {kind: "rewrite", at: {from: block.from, to: block.to}, ...labelled()});
                if (id === null) continue;
                const words = [...block.text];
                const quote = words.length > QUOTE_CHARS ? `${words.slice(0, QUOTE_CHARS).join("")}…` : block.text;
                created.push({id, key: newKey(), number: created.length + 1, quote, asked: null, drafts: [], at: 0});
            }
        });
        if (created.length === 0) return false;
        spots.value = created;
        currentId.value = created[0]!.id;
        docked.value = true;
        arrange(editor);
        return true;
    }

    /**
     * 把输入框里的话说出去。管的是哪几处：有刚引用的就是它们；没有时，正在写就是正在写的那几处（补充），等收就是正看着的那一处。没什么可说时返回
     * false。`next` 是排到下一轮（Ctrl+回车）；对话闲着时两种送法一样。
     */
    function send(next = false, extra?: InlineSendExtra): boolean {
        const editor = options.editor();
        if (talk === null || editor === null || tooLong.value || tooMany.value) return false;
        const text = instruction.value;
        if (task.value === "chat") return sayChat(text, next, extra);
        if (cited.value.length > 0) {
            const drafts = inlineDrafts(editor.state);
            const hasRewrites = cited.value.some((item) => rewriting(item, drafts));
            if (isEditTask(task.value) && !hasRewrites && text.trim() !== "") {
                // 无选区审改全章：自动把光标附近的非空段落圈成候选改写处，空文档无段落可改时直接中止，不误落续写。
                if (!selectNearbyParagraphsForAudit(editor)) return false;
            }
            const [first, ...rest] = plan(editor, cited.value, text);
            if (first === undefined || !say(first.ids, first.asked, {next, refine: false, extra})) return false;
            // 后面几句（接着写的那一处）排在它后面，同一句要求。
            for (const one of rest) say(one.ids, one.asked, {next: true, refine: false, extra});
            return true;
        }
        if (text.trim() === "") return false;
        const writing = active();
        if (writing !== null) return say(writing.ids.filter((id) => id >= 0), {text, task: writing.message.request.task, beat: null}, {next, refine: true, again: next ? "with-source" : "short", extra});
        const item = spot.value;
        if (item === null || item.asked === null) return false;
        const nextTask = isEditTask(task.value) ? task.value : item.asked.task;
        return say([item.id], {text, task: nextTask, beat: null}, {next, refine: true, extra});
    }
    /** 正看着的那一处照原来的要求另写一版。 */
    function again(): void {
        const item = spot.value;
        if (item?.asked != null) say([item.id], item.asked, {next: false, refine: false, keep: true});
    }

    /**
     * 引用着的几处分成几句话，任务照每一处自己的种类定：圈着字的几处合成一句改写（保留所选的改写/润色/扩写/缩写任务），原文全带上；
     * 接着写的那一处另成一句，照它打开时或下拉选中的续写/承接/按拍任务写。
     */
    function plan(editor: Editor, items: readonly Spot[], text: string): Array<{readonly ids: number[]; readonly asked: NonNullable<Spot["asked"]>}> {
        const drafts = inlineDrafts(editor.state);
        const rewrites = items.filter((item) => rewriting(item, drafts)).map((item) => item.id);
        const editTask: InlineTask = isEditTask(task.value) ? task.value : "rewrite";
        const insertTask = (item: Spot): "continue" | "bridge" | "beat" => {
            if (task.value === "bridge" || task.value === "continue" || task.value === "beat") return task.value;
            return item.write?.task ?? "continue";
        };
        return [
            ...(rewrites.length === 0 ? [] : [{ids: rewrites, asked: {text, task: editTask, beat: null}}]),
            ...items.filter((item) => !rewriting(item, drafts)).map((item) => ({ids: [item.id], asked: {text, task: insertTask(item), beat: item.write?.beat ?? beat.value}})),
        ];
    }

    /**
     * 说的就是正在写的那几处时，原文还要不要带：补充说明在同一轮里接着答，模型看得到，只带号（`short`）；稍后发送到了下一轮，前一句话只剩简述，
     * 原文带上（`with-source`）。
     */
    type Again = "short" | "with-source";

    /** 把一句话写成请求；圈着的几处在正文里都找不到了为 null。`ids` 按正文的先后交回。 */
    function requestOf(editor: Editor, wanted: readonly number[], asked: NonNullable<Spot["asked"]>, refine: boolean, again: Again | null, extra?: InlineSendExtra): {readonly ids: number[]; readonly request: Omit<InlineRequest, "outcomes">} | null {
        const order = new Map(inlineDrafts(editor.state).map((item, index) => [item.id, index]));
        const ids = wanted.filter((id) => order.has(id)).sort((a, b) => order.get(a)! - order.get(b)!);
        const source = inlineDraftSource(editor.state, ids, {before: INLINE_BEFORE_CHARS, between: INLINE_BETWEEN_CHARS, after: INLINE_AFTER_CHARS});
        if (source === null) return null;
        const picked = ids.map((id) => spots.value.find((item) => item.id === id)!);
        const only = picked.length === 1 ? picked[0]! : null;
        const same = again !== null;
        return {ids, request: {
            task: asked.task,
            instruction: asked.text.trim().slice(0, INLINE_INSTRUCTION_MAX),
            places: source.places.map((place, index) => {
                const {key, quote, note, focus} = picked[index]!;
                if (same) return {key, quote: short(quote), again: true as const, selection: again === "short" ? "" : place.selection, before: ""};
                // 首轮生成与“再说一句，接着改”都带着这一处原本的批注意见，免得接着改时忘了原本为什么要改。
                return {
                    key,
                    quote: short(quote),
                    ...place,
                    ...(note === undefined || note === "" ? {} : {note: note.slice(0, INLINE_INSTRUCTION_MAX)}),
                    ...(focus === undefined || focus === "" || focus === place.selection ? {} : {focus: focus.slice(0, INLINE_SELECTION_MAX)}),
                };
            }),
            after: same ? "" : source.after,
            beat: same ? "" : asked.beat?.detail.slice(0, BEAT_MAX) ?? "",
            beats: same ? [] : notes(chapter.value?.beats.value.map((item) => item.detail)),
            knowing: same ? [] : notes(chapter.value?.knowing.value.map((item) => item.text)),
            foreshadows: same ? [] : notes(chapter.value?.foreshadows.value),
            ...sanitizeExtra(extra),
            previous: same ? "" : (only?.drafts[only.at]?.text ?? "").slice(0, INLINE_SELECTION_MAX * 3),
            refine,
        }};
    }
    function say(wanted: readonly number[], asked: NonNullable<Spot["asked"]>, how: {readonly next: boolean; readonly refine: boolean; /** 就是正在写的那几处。 */ readonly again?: Again; /** 不是从输入框说的，框里的字留着。 */ readonly keep?: boolean; readonly extra?: InlineSendExtra}): boolean {
        const editor = options.editor();
        if (talk === null || editor === null || wanted.length === 0) return false;
        const made = requestOf(editor, wanted, asked, how.refine, how.again ?? null, how.extra);
        if (made === null) return false;
        const {ids} = made;
        const request: InlineRequest = {...made.request, outcomes: outcomes.get(talk) ?? []};
        outcomes.delete(talk);
        const busy = talk.running.value || runs.value.length > 0;
        const delivery: InlineDelivery = !busy ? "prompt" : how.next ? "followup" : "steer";
        const messageId = crypto.randomUUID();
        const run: Live = {
            message: {id: messageId, address: options.address(), request}, delivery, ids, shared: how.again !== undefined, seen: false, state: delivery === "prompt" ? "sending" : "waiting",
            latest: ids.map(() => ""), result: null, index: 0, shown: 0, last: -1, tail: 0, rushed: false, begun: false, drawn: new Set(),
        };
        runs.value = [...runs.value, run];
        lastEditRunId.value = messageId;
        if (delivery === "prompt") runStartedAt.value = performance.now();
        for (const id of ids) if (spots.value.find((item) => item.id === id)?.asked === null) patch(id, {asked});
        if (how.keep !== true) instruction.value = "";
        beat.value = null;
        failure.value = null;
        acceptBlocked.value = null;
        full.value = false;
        overflow.value = 0;
        overlapDeferred.value = 0;
        if (delivery === "prompt") pinned = false;
        plainInlineDraft(editor, false);
        settlePhase(editor);
        remember(editor);
        void talk.say(run.message, delivery).then((result) => {
            if (result.ok || !runs.value.includes(run)) return;
            run.state = "writing";
            run.result = {outcome: "failed", reason: result.reason};
            advance();
        });
        advance();
        return true;
    }
    /** 没说成、取出来的话放回输入框；框里已有的不丢，接在后面。 */
    function giveBack(texts: readonly string[]): void {
        const back = texts.filter((text) => text.trim() !== "");
        if (back.length > 0) instruction.value = [instruction.value, ...back].filter((text) => text.trim() !== "").join("\n").slice(0, INLINE_INSTRUCTION_MAX);
    }
    /** 这句话不算说过了：没有稿的几处重新算作引用着的，可以再说一遍。接着写的那一处记着它原来要做的事，框上的任务照此刻引用着的几处重定。 */
    function unsay(run: Live): void {
        runs.value = runs.value.filter((item) => item !== run);
        for (const id of run.ids) {
            const item = spots.value.find((one) => one.id === id);
            if (item !== undefined && item.drafts.length === 0 && !runs.value.some((other) => other.ids.includes(id))) {
                // 刷新后接回来的一处没有 `write`，从它说过的那句话里认。
                const askedTask = item.asked?.task;
                const write = item.write ?? (askedTask === "continue" || askedTask === "bridge" || askedTask === "beat" ? {task: askedTask, beat: item.asked!.beat} : undefined);
                patch(id, {asked: null, ...(write === undefined ? {} : {write})});
            }
        }
        retask();
    }
    /** 框上写的是改写还是接着写，照引用着的几处定：有圈着字的就是改写，只有接着写的那一处时照它要做的。没有引用着的时不动。 */
    function retask(): void {
        const editor = options.editor();
        if (editor === null || cited.value.length === 0) return;
        const drafts = inlineDrafts(editor.state);
        const insert = cited.value.find((item) => !rewriting(item, drafts));
        if (insert === undefined || cited.value.some((item) => rewriting(item, drafts))) {
            if (!isEditTask(task.value)) task.value = "rewrite";
            return;
        }
        task.value = insert.write?.task ?? "continue";
        beat.value = insert.write?.beat ?? null;
    }
    /** 正由这里从排队里拿走的几句：对话里先不见了，不当成别的窗口取走的。 */
    const taking = new Set<string>();
    async function takeOut(id: string): Promise<boolean> {
        if (talk === null) return false;
        taking.add(id);
        const done = await talk.take(id).finally(() => taking.delete(id));
        // 对话那边先到的那次变化跳过了它；没拿成时照它现在的样子接上。
        if (!done) sync();
        return done;
    }
    /** 从排队里取出一句，改了再发：字放回输入框，管的几处重新引用着。取走得晚了（已经在写）返回 false。 */
    async function takeBack(id: string): Promise<boolean> {
        const text = talk?.said.value.find((item) => item.id === id)?.text ?? "";
        if (!(await takeOut(id))) return false;
        giveBack([text]);
        const run = runs.value.find((item) => item.message.id === id);
        const editor = options.editor();
        if (run === undefined || editor === null) return true;
        unsay(run);
        arrange(editor);
        settlePhase(editor);
        remember(editor);
        return true;
    }
    /** 不说这一句了：为它引用的几处也放开。补充说明管的本来就是前一句话的几处，那几处留着。 */
    async function discard(id: string): Promise<void> {
        if (!(await takeOut(id))) return;
        const run = runs.value.find((item) => item.message.id === id);
        const editor = options.editor();
        if (run === undefined || editor === null) return;
        unsay(run);
        arrange(editor);
        const orphans = run.shared ? [] : run.ids.filter((one) => spots.value.some((item) => item.id === one && item.drafts.length === 0) && !runs.value.some((other) => other.ids.includes(one)));
        act(() => closeInlineDraft(editor, orphans));
        remove(orphans);
        remember(editor);
    }

    // ── 稿来了 ──

    /** 对话变了：把几句话各自到了哪一步、来了多少字接过来。 */
    function sync(): void {
        if (talk === null || runs.value.length === 0) return;
        for (const run of runs.value) {
            const said = talk.said.value.find((item) => item.id === run.message.id);
            if (said === undefined) {
                // 在别的窗口里被取走了：不当作说过。
                if (run.seen && run.state === "waiting" && !taking.has(run.message.id)) unsay(run);
                continue;
            }
            run.seen = true;
            const latest = run.message.request.places.map(({key}) => said.places.find((place) => place.key === key)?.text ?? "");
            const grown = latest.findLastIndex((text, at) => text.length > (run.latest[at] ?? "").length);
            if (grown >= 0) run.last = grown;
            run.latest = latest;
            const hasAnyPlace = latest.some((text) => text.trim() !== "");
            const hasReply = said.reply !== null && said.reply.trim() !== "";
            // 非 chat 档位下模型经 `<reply>` 通道直接回答作者：立即绑定到舱内回复区实时流式展示，不写正文。
            if (!hasAnyPlace && hasReply) {
                activeChatId.value = run.message.id;
            }
            if (said.state === "queued" || said.state === "held") {
                run.state = "waiting";
                continue;
            }
            run.state = "writing";
            if (run.result !== null || said.state === "writing") continue;
            if (said.state === "done") {
                const placeTexts = run.message.request.places.map(({key}) => {
                    const place = said.places.find((item) => item.key === key);
                    return place === undefined || place.text === null ? null : {text: place.text, cut: place.cut};
                });
                if (placeTexts.every((item) => item === null) && hasReply) {
                    run.result = {outcome: "reply", text: said.reply!};
                    activeChatId.value = run.message.id;
                } else {
                    run.result = {outcome: "text", texts: placeTexts};
                }
            } else {
                run.result = said.state === "stopped" ? {outcome: "aborted"} : {outcome: "failed", reason: said.failure ?? "provider"};
            }
            run.tail = run.latest.slice(run.index).reduce((sum, text) => sum + text.length, 0) - run.shown;
        }
        touch();
        const editor = options.editor();
        if (editor === null || phase.value === "idle") return;
        settlePhase(editor);
        if (active()?.result != null) advance();
        else {
            begin(editor);
            paintSoon();
        }
    }
    if (talk !== null) watch(talk.said, sync, {flush: "sync"});

    /** 画出这一处的第 `index` 版。 */
    function show(editor: Editor, id: number, index: number): void {
        const draft = spots.value.find((item) => item.id === id)!.drafts[index]!;
        patch(id, {at: index});
        reviewInlineDraft(editor, id, draft.text, {cut: draft.cut});
    }
    /**
     * 没写成、停下了：没画完的几处里已经写完的照样成一版；半截的有写好的版本就回到它，没有就重新算作引用着的。那句话放回输入框。
     * 写完没有：服务端交来的结果里只留写完的（收尾标签到了）；在这里先停的还没有结果，最后长字的那一处是半截，别的有字的都写完了——
     * 模型不按先后写时，排在正画着的那一处后面的也可能早写完了。
     */
    function settle(editor: Editor, run: Live): void {
        run.ids.forEach((id, at) => {
            const item = spots.value.find((one) => one.id === id);
            if (at < run.index || item === undefined) return;
            const text = run.latest[at] ?? "";
            if (text.trim() !== "" && (run.result !== null || at !== run.last)) {
                push(editor, id, {text, cut: false});
                run.drawn.add(at);
            } else if (item.drafts.length > 0) show(editor, id, item.at);
            else resetInlineDraft(editor, id);
        });
        giveBack([run.message.request.instruction]);
        unsay(run);
        restate(editor);
        arrange(editor);
        if (run.ids.length === 1) currentId.value = run.ids[0]!;
        else currentId.value = spots.value[0]?.id ?? null;
        pinned = false;
        settlePhase(editor);
        remember(editor);
    }
    /** 前一句没写成：排着的补充说明原来只带了号，模型看不到那几处的原文了，改成带上原文的一句。 */
    function restate(editor: Editor): void {
        for (const run of runs.value) {
            if (run.state !== "waiting" || !run.shared) continue;
            const {instruction: text, task: kind, outcomes: kept} = run.message.request;
            const made = requestOf(editor, run.ids.filter((id) => id >= 0), {text, task: kind, beat: null}, run.ids.some((id) => (spots.value.find((item) => item.id === id)?.drafts.length ?? 0) > 0), null);
            if (made === null) continue;
            run.ids = made.ids;
            run.message = {...run.message, request: {...made.request, outcomes: kept}};
            run.latest = made.ids.map(() => "");
            void talk?.revise(run.message);
        }
        touch();
    }
    /** 轮到的那一句、轮到的那一处，在正文里开笔。 */
    function begin(editor: Editor): void {
        const run = active();
        if (run === null || run.begun) return;
        const id = run.ids[run.index];
        if (id === undefined || !spots.value.some((item) => item.id === id)) return;
        // 插入类草稿在思考阶段或尚未吐出任何正文字前不在正文提前撑出空行绿光标，避免纯 `<reply>` 问答惊扰正文。
        const target = views.value.find((item) => item.id === id);
        if (target?.kind === "insert" && (run.latest[run.index] ?? "") === "" && run.result === null) return;
        run.begun = true;
        run.shown = 0;
        if (!pinned) currentId.value = id;
        streamInlineDraft(editor, id, "");
        mark(editor);
    }

    /** 减弱动效时不一个个出字：写完直接给结果。没有样式的环境里时长读出来也是零。 */
    const still = (editor: Editor): boolean => motionMs(editor.view.dom, "--motion-move") === 0;
    function paintSoon(): void {
        if (frame !== null || active() === null) return;
        painted = performance.now();
        frame = requestAnimationFrame(paint);
    }
    function paint(now: number): void {
        frame = null;
        const run = active();
        const editor = options.editor();
        if (run === null || editor === null) return;
        begin(editor);
        const latest = run.latest[run.index] ?? "";
        const rest = Math.max(0, latest.length - run.shown);
        const by = run.rushed ? rest : typed(now - painted, rest, run.result === null ? null : run.tail);
        painted = now;
        const before = Math.floor(run.shown);
        run.shown = Math.min(latest.length, run.shown + by);
        const upTo = Math.floor(run.shown);
        if (upTo > before && !still(editor) && run.begun) streamInlineDraft(editor, run.ids[run.index]!, latest.slice(0, upTo));
        advance();
    }
    /** 这一处还有没画的就排下一帧；画完了、它也写完了（后一处来字了，或整篇到齐）就定下来，接着画下一处；都画完就看下一句话。 */
    function advance(): void {
        const run = active();
        const editor = options.editor();
        if (run === null || editor === null || run.state !== "writing") return;
        const {result} = run;
        if (result !== null && result.outcome === "reply") {
            // 纯 `<reply>` 回复：0 处正文改动，恢复各处草稿为原态、不触发空改稿对照态，回复留于轻舱供阅读和继续追问。
            for (const id of run.ids) {
                if (spots.value.some((item) => item.id === id)) back(editor, id);
            }
            unsay(run);
            arrange(editor);
            pinned = false;
            settlePhase(editor);
            remember(editor);
            advance();
            return;
        }
        if (result !== null && result.outcome !== "text") {
            if (result.outcome === "failed") failure.value = result.reason;
            settle(editor, run);
            advance();
            return;
        }
        while (run.index < run.ids.length) {
            begin(editor);
            const at = run.index;
            const id = run.ids[at]!;
            const latest = run.latest[at] ?? "";
            if (spots.value.some((item) => item.id === id)) {
                const whole = result !== null || run.latest.slice(at + 1).some((text) => text !== "");
                if (!whole || !(run.rushed || run.shown >= latest.length || still(editor))) {
                    if (run.shown < latest.length) frame ??= requestAnimationFrame(paint);
                    return;
                }
                // 后一处来字了、这一处还空着：模型跳过了它，不是要删掉它。
                const written = latest.trim() === "" ? null : {text: latest, cut: false};
                const draft = result === null ? written : result.texts[at] ?? null;
                if (draft === null) back(editor, id);
                else {
                    push(editor, id, draft);
                    run.drawn.add(at);
                }
            }
            run.index += 1;
            run.begun = false;
        }
        // 边写边来的字可能漏过一截、漏过一处，最后交回来的才是全文。
        if (result === null) return;
        result.texts.forEach((draft, index) => {
            const item = spots.value.find((one) => one.id === run.ids[index]);
            const last = item?.drafts.at(-1);
            if (item === undefined || draft === null || last?.text === draft.text) return;
            if (run.drawn.has(index)) patch(item.id, {drafts: item.drafts.slice(0, -1)});
            push(editor, item.id, draft);
        });
        runs.value = runs.value.filter((item) => item !== run);
        if (!pinned) currentId.value = run.ids.find((id) => spots.value.some((item) => item.id === id)) ?? currentId.value;
        settlePhase(editor);
        remember(editor);
        advance();
    }
    /** 这一次没写出它：有前一版就回到前一版。 */
    function back(editor: Editor, id: number): void {
        const item = spots.value.find((one) => one.id === id)!;
        if (item.drafts.length > 0) show(editor, id, item.at);
        else resetInlineDraft(editor, id);
    }
    function push(editor: Editor, id: number, draft: Draft): void {
        const {drafts: known} = spots.value.find((item) => item.id === id)!;
        // 几句补充并在一次回答里、都管着它：稿是同一份，不当成两版。
        const drafts = known.at(-1)?.text === draft.text ? known : [...known, draft];
        patch(id, {drafts});
        show(editor, id, drafts.length - 1);
    }

    /** 不看打字了：来了多少立刻全画出来，写完就到对照。 */
    function rush(): void {
        const run = active();
        if (run === null) return;
        run.rushed = true;
        if (run.result !== null) advance();
        else paintSoon();
    }

    /** 停下正在写的，丢掉已经来的半截；前面画完的几处留着，排着的话留着等继续。模型已经写完、只是还没画完时不丢：直接给结果。 */
    function stop(): void {
        const editor = options.editor();
        const run = active();
        if (editor === null) return;
        if (run === null) {
            // 正在写的是别处的（另一章、另一个窗口）。
            if (talk?.running.value === true) void talk.stop();
            return;
        }
        if (run.result?.outcome === "text") {
            rush();
            return;
        }
        if (run.result?.outcome === "reply") {
            advance();
            return;
        }
        void talk?.stop();
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
        // 同一次回答里的几句话一起停。
        for (const item of runs.value.filter((one) => one.state !== "waiting")) settle(editor, item);
    }

    function step(by: number): void {
        const editor = options.editor();
        const item = spot.value;
        if (editor === null || item === null || !decidable(item) || item.drafts[item.at + by] === undefined) return;
        failure.value = null;
        acceptBlocked.value = null;
        show(editor, item.id, item.at + by);
        remember(editor);
    }
    /** 有稿、此刻又不在改它：能收能退。 */
    const decidable = (item: Spot): boolean => item.drafts.length > 0 && !(active()?.ids.slice(active()!.index).includes(item.id) ?? false);

    /** 换到这一处。正在写时只能换到等收的；写要求时也能定位看上下文。 */
    function pick(id: number): void {
        const editor = options.editor();
        const item = spots.value.find((one) => one.id === id);
        if (editor === null || item === undefined || (phase.value === "streaming" && !decidable(item))) return;
        acceptBlocked.value = null;
        pinned = phase.value === "streaming";
        currentId.value = id;
        mark(editor);
    }
    /** 在等着收（或没写出来）的几处之间换，到头接着从另一头来。 */
    function move(by: 1 | -1): void {
        const ready = spots.value.filter((item) => (phase.value === "streaming" ? decidable(item) : !isCited(item) && !queued(item)));
        const at = ready.findIndex((item) => item.id === currentId.value);
        const next = at < 0 ? ready[0] : ready.at((at + by) % ready.length);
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
        if (editor !== null && phase.value !== "prompt") plainInlineDraft(editor, plain);
    }

    /** 作者对这几处稿的决定，留给下一句话带给模型。 */
    function note(items: readonly Spot[], keptOf: (item: Spot) => "all" | "some" | "none"): void {
        if (talk === null) return;
        const added = items.filter((item) => item.drafts.length > 0).map((item) => ({quote: short(item.quote), kept: keptOf(item)}));
        if (added.length > 0) outcomes.set(talk, [...(outcomes.get(talk) ?? []), ...added].slice(-NOTES_MAX));
    }

    /** 整轮不要了：没收下的几处回到打开之前的样子，正在写的停下，排着的撤回。前面收下过的留着，撤回条照出。 */
    function close(): void {
        const editor = options.editor();
        if (phase.value === "idle" || editor === null) return;
        const done: AppliedDraft = {kind: view.value?.kind ?? "rewrite", places, steps, ...(untouchedComments > 0 ? {untouchedComments} : {})};
        const ids = spots.value.map((item) => item.id);
        if (active() !== null) void talk?.stop();
        for (const run of runs.value) if (run.state === "waiting") void talk?.take(run.message.id);
        note(spots.value, () => "none");
        clear();
        act(() => closeInlineDraft(editor, ids));
        remember(editor);
        if (done.steps > 0) finish(done);
    }
    /** 编辑器要没了（关掉工作台、换了控件）：说过的几处记着，下次打开接着来；正在写的照样写。 */
    function detach(): void {
        const editor = options.editor();
        if (phase.value !== "idle" && editor !== null) remember(editor);
        releaseDrafts(owner);
        if (phase.value === "idle" || editor === null) return;
        const ids = spots.value.map((item) => item.id);
        clear();
        act(() => closeInlineDraft(editor, ids));
    }
    function finish(done: AppliedDraft): void {
        applied.value = done;
        armUndo();
    }
    /** 改一处自己的意见；只管这一句话，正文里的批注不动。清空就是它没有单独的意见，跟着总的要求走。 */
    function setNote(id: number, value: string): void {
        if (spots.value.some((item) => item.id === id && isCited(item))) patch(id, {note: value.slice(0, INLINE_INSTRUCTION_MAX)});
    }
    /** 这一处不要了（还没说出口时是不引用它了）；是最后一处时等于 `close`。正在写的一处不能单独去掉。 */
    function drop(id: number): void {
        const editor = options.editor();
        const item = spots.value.find((one) => one.id === id);
        if (editor === null || item === undefined || (active()?.ids.includes(id) === true && !decidable(item))) return;
        if (spots.value.length === 1 && runs.value.length === 0) {
            close();
            return;
        }
        note([item], () => "none");
        act(() => closeInlineDraft(editor, [id]));
        remove([id]);
        remember(editor);
    }

    // ── 存起来、接回来 ──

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
            spots: kept,
            currentId: currentId.value,
            docked: docked.value,
            overflow: overflow.value,
            overlapDeferred: overlapDeferred.value,
            failure: failure.value,
            plain: view.value?.plain ?? false,
            runs: runs.value,
        };
    }
    /** 记下的那几份归这一栏管（`keep.ts`）。 */
    const owner = {};
    /** 刷新页面后接得回来：说过的、等着收的几处每次变了都记一份（`keep.ts`）。 */
    function remember(editor: Editor): void {
        const address = options.address();
        if (talk === null || address === null) return;
        const item = phase.value === "idle" ? null : snapshot(editor);
        keepDraft(address, item === null ? null : {
            instruction: item.instruction,
            // 停下以后前一句不算说过了，排着的补充说明还管着那几处。
            spots: item.spots.filter((one) => one.asked !== null || item.runs.some((run) => run.ids.includes(one.id))).map(({id, key, number, quote, note, focus, comment, commentTrack, asked, drafts, at, place, rejected: refused}) => ({id, key, number, quote, asked: asked === null ? null : {text: asked.text, task: asked.task}, drafts, at, place, rejected: refused, ...(note === undefined ? {} : {note}), ...(focus === undefined ? {} : {focus}), ...(comment === undefined ? {} : {comment}), ...(commentTrack === undefined ? {} : {commentTrack})})),
            runs: item.runs.map(({message, delivery, ids, shared}) => ({message, delivery, ids, shared})),
        }, owner);
    }
    /** 作者换到别的文档：这一份存在 `key`（文档的地址）下，正在写的照样写。返回存了没有。 */
    function park(key: string): boolean {
        const editor = options.editor();
        const item = editor === null || phase.value === "idle" ? null : snapshot(editor);
        if (editor === null || item === null) return false;
        remember(editor);
        parked.delete(key);
        parked.set(key, item);
        if (parked.size > PARKED_MAX) parked.delete(parked.keys().next().value!);
        clear();
        act(() => closeInlineDraft(editor, item.spots.map(({id}) => id)));
        return true;
    }
    /** 等着收的几处全退回。撤回条留着的这一会儿能经 `restore` 找回来；前面收下过的仍能撤回。 */
    function dropAll(): void {
        const editor = options.editor();
        if (editor === null) return;
        const item = phase.value === "review" && runs.value.length === 0 ? snapshot(editor) : null;
        if (item === null) {
            // 还有话在写、在排：只退等着收的，别的照旧。
            for (const one of spots.value.filter(decidable)) drop(one.id);
            return;
        }
        const before = {steps, places, untouchedComments};
        close();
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
        if (talk !== null) outcomes.delete(talk);
        if (connect(editor, back.item) === "lost" || !counted) return;
        steps = back.steps;
        places = back.places;
        untouchedComments = back.untouchedComments;
    }

    /**
     * 回到存过一份的文档：在原处接着。有几处的原文找不到了就作废那几处；一处都找不到时返回 `"lost"`，存的那份留着，改回来还能接上。没有存过、
     * 但刷新之前在这份文档里说过话时，从记下的那一份接。
     */
    function resume(key: string): "none" | "resumed" | "lost" {
        const editor = options.editor();
        if (editor === null || phase.value !== "idle") return "none";
        const item = parked.get(key) ?? recall(key);
        if (item === null) return "none";
        const outcome = connect(editor, item);
        if (outcome === "resumed") parked.delete(key);
        return outcome;
    }
    function recall(key: string): Parked | null {
        const kept = keptDraft(key, owner);
        if (kept === null || kept.spots.length === 0) return null;
        return {
            task: "rewrite", beat: null, instruction: kept.instruction, currentId: null, docked: true, overflow: 0, overlapDeferred: 0, failure: null, plain: false,
            spots: kept.spots.map((item) => ({...item, asked: item.asked === null ? null : {...item.asked, beat: null}})),
            runs: kept.runs.map((run) => ({...run, ids: [...run.ids], seen: false, state: "writing", latest: run.ids.map(() => ""), result: null, index: 0, shown: 0, last: -1, tail: 0, rushed: true, begun: false, drawn: new Set()})),
        };
    }
    function connect(editor: Editor, item: Parked): "resumed" | "lost" {
        const activeComments = listComments(editor.state.doc);
        const back: Array<{readonly spot: KeptSpot; readonly id: number; readonly matched: CommentInfo | undefined}> = [];
        act(() => {
            for (const one of item.spots) {
                const at = findInlineDraftPlace(editor.state.doc, one.place);
                if (at === null) continue;
                // 换章回来或文档重载时重新核对批注并刷新指纹与位置/内存组键；若离开期间该批注已被删掉或标已处理，归入作废可找回。
                const matched = one.commentTrack === undefined ? undefined : matchComment(one, activeComments, at, null);
                if (one.commentTrack !== undefined && matched === undefined) continue;
                const id = openInlineDraft(editor, {kind: one.place.kind, at, ...labelled()});
                if (id !== null) back.push({spot: one, id, matched});
            }
        });
        const gone = item.spots.filter((one) => !back.some((other) => other.spot === one));
        lost.value = null;
        if (gone.length > 0) lose({gone, all: back.length === 0, item});
        if (back.length === 0) return "lost";
        forgetApplied();
        const idOf = (old: number | null): number => back.find((one) => one.spot.id === old)?.id ?? -1;
        task.value = item.task;
        beat.value = item.beat;
        instruction.value = item.instruction;
        failure.value = item.failure;
        docked.value = item.docked;
        overflow.value = item.overflow;
        overlapDeferred.value = item.overlapDeferred;
        spots.value = back.map(({spot: {place: _place, rejected: _rejected, ...one}, id, matched}) => ({...one, id, ...(matched === undefined ? {} : {comment: refOf(matched), commentTrack: trackOf(matched)})}));
        currentId.value = back.find((one) => one.spot.id === item.currentId)?.id ?? back[0]!.id;
        resumed.value = true;
        opened.value += 1;
        phase.value = "prompt";
        for (const {spot: one, id} of back) {
            if (one.drafts.length === 0) continue;
            show(editor, id, one.at);
            for (const hunk of one.rejected) decideInlineDraft(editor, id, hunk, false);
        }
        plainInlineDraft(editor, item.plain);
        views.value = inlineDrafts(editor.state);
        runs.value = item.runs.map((run) => ({...run, ids: run.ids.map(idOf), begun: false}));
        // 先把不在的时候来的接过来；那些字不重打一遍。
        sync();
        for (const run of runs.value) if (run.result === null) run.shown = run.latest[run.index]?.length ?? 0;
        const writing = active();
        if (writing !== null && writing.begun && !still(editor)) streamInlineDraft(editor, writing.ids[writing.index]!, writing.latest[writing.index]!.slice(0, Math.floor(writing.shown)));
        views.value = inlineDrafts(editor.state);
        settlePhase(editor);
        return "resumed";
    }

    /**
     * 收下：正看着的一处，或（`all`）等着收的每一处，每次是撤销里单独的一步；有对应批注的在同一事务里标成已处理，一次 Ctrl+Z 一起退。
     * 一处改动都没留时不写，返回 false。还有没定的就换到下一处。
     */
    function accept(all = false): boolean {
        const editor = options.editor();
        if (editor === null) return false;
        const wanted = spots.value.filter((item) => decidable(item) && (all || item.id === currentId.value));
        const ids = wanted.map((item) => item.id);
        if (ids.length === 0) return false;
        const shown = views.value.filter((item) => ids.includes(item.id));
        const kept = shown.filter((item) => item.kind === "insert" || item.hunks.some((hunk) => hunk.accepted)).length;
        const kind = shown[0]?.kind ?? "rewrite";
        const commentById = new Map<number, CommentRef>();
        for (const item of wanted) if (item.comment !== undefined) commentById.set(item.id, item.comment);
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
        note(wanted, (item) => {
            const hunks = shown.find((one) => one.id === item.id)?.hunks ?? [];
            return hunks.every((hunk) => hunk.accepted) ? "all" : hunks.some((hunk) => hunk.accepted) ? "some" : "none";
        });
        steps += 1;
        places += kept;
        untouchedComments += keptComments;
        const done: AppliedDraft = {kind, places, steps, ...(untouchedComments > 0 ? {untouchedComments} : {})};
        remove(ids);
        remember(editor);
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

    /** 悬停进度珠或总览行时高亮对应正文，移出时传入 null 清除；不动文档与撤销历史。 */
    function hover(id: number | null): void {
        const editor = options.editor();
        if (editor !== null) hoverInlineDraft(editor, id);
    }
    /** 切换任务类型（7 种任务下拉）。 */
    function setTask(next: InlineTask): void {
        task.value = next;
    }
    /** 将单处选区轻浮条落到底部停靠轻舱。 */
    function setDocked(value: boolean): void {
        docked.value = value;
        const editor = options.editor();
        if (editor !== null && phase.value !== "idle") mark(editor);
    }
    /** 单处选区轻浮条「存为批注」：将当前圈中选区与输入内容写入正文批注，返回是否成功。 */
    function saveAsComment(body?: string): boolean {
        const editor = options.editor();
        const target = view.value;
        if (editor === null || target === null || target.kind !== "rewrite") return false;
        const note = (body ?? instruction.value).trim();
        const {from, to} = target;
        if (from >= to) return false;
        close();
        const {doc} = editor.state;
        const clampedFrom = Math.max(0, Math.min(from, doc.content.size));
        const clampedTo = Math.max(clampedFrom, Math.min(to, doc.content.size));
        editor.view.dispatch(editor.state.tr.setSelection(TextSelection.between(doc.resolve(clampedFrom), doc.resolve(clampedTo))));
        return editor.commands.addComment(note);
    }

    const activeChat = computed<InlineSaid | null>(() => {
        if (talk === null) return null;
        if (activeChatId.value !== null) {
            const found = talk.said.value.find((item) => item.id === activeChatId.value);
            if (found !== undefined) return found;
        }
        return talk.said.value.findLast((item) => item.task === "chat" || (item.reply !== null && item.reply.trim() !== "" && item.places.every((place) => place.text === null))) ?? null;
    });
    const activeThinking = computed<InlineSaid | null>(() => {
        if (talk === null) return null;
        const writingNow = talk.said.value.findLast((item) => item.state === "writing");
        if (writingNow !== undefined) return writingNow;
        const runningId = active()?.message.id ?? lastEditRunId.value ?? activeChatId.value;
        if (runningId !== null) {
            const found = talk.said.value.find((item) => item.id === runningId);
            if (found !== undefined) return found;
        }
        return talk.said.value.findLast((item) => (item.thinking !== null && item.thinking !== "") || (item.reply !== null && item.reply !== "")) ?? null;
    });
    /** 当前流式请求是否已经开始吐出正文草稿或纯回复字（用于思考结束后平滑收折默认滚动思考窗）。 */
    const streamingOutputReady = computed<boolean>(() => {
        if (talk === null) return false;
        const writingNow = talk.said.value.findLast((item) => item.state === "writing");
        if (writingNow === undefined) return false;
        if (writingNow.reply !== null && writingNow.reply.trim() !== "") return true;
        return writingNow.places.some((place) => place.text !== null && place.text.trim() !== "");
    });

    const stateOf = (item: Spot): InlineSpot["state"] => {
        if (isCited(item)) return "cited";
        const run = active();
        if (run !== null && run.ids.slice(run.index).includes(item.id)) return run.ids[run.index] === item.id ? "writing" : "waiting";
        if (item.drafts.length > 0) return "ready";
        return queued(item) ? "queued" : "missing";
    };
    return {
        phase,
        task,
        beat,
        instruction,
        failure,
        acceptBlocked,
        tooLong,
        tooMany,
        full,
        overflow,
        overlapDeferred,
        docked,
        views,
        view,
        currentId,
        talk,
        activeChat,
        activeThinking,
        streamingOutputReady,
        runStartedAt,
        /** 正在写的那句话；没有为 null。 */
        asking: computed(() => active()?.message.request.instruction ?? null),
        /** 手头的几处，按号。 */
        spots: computed<readonly InlineSpot[]>(() => spots.value.map((item) => ({id: item.id, number: item.number, quote: item.quote, ...(item.note === undefined ? {} : {note: item.note}), state: stateOf(item)}))),
        /** 一句话（按它在对话里的 id）管的几处的号。 */
        numbersOf: (id: string): number[] => runs.value.find((run) => run.message.id === id)?.ids.flatMap((one) => spots.value.find((item) => item.id === one)?.number ?? []) ?? [],
        applied,
        current,
        opened,
        resumed,
        version: computed(() => (spot.value?.at ?? 0) + 1),
        versions: computed(() => spot.value?.drafts.length ?? 0),
        open,
        openComments,
        circle,
        send,
        again,
        takeBack,
        discard,
        rush,
        stop,
        step,
        pick,
        move,
        drop,
        decide,
        setPlain,
        setNote,
        hover,
        setTask,
        setDocked,
        saveAsComment,
        clearChat: (): void => {
            activeChatId.value = null;
        },
        close,
        detach,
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
