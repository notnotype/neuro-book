<script setup lang="ts">
/**
 * 横向多视角矩阵（w00039 t54 第十一段，承袭旧版定稿横向多视角矩阵并接入新拍/讲述模型）：
 * - 横轴 = 全书讲述顺序（从左到右），一张讲述卡占一列 slot，严格保住全局讲述先后；
 * - 纵轴 = 按视角分行（`allocateBeatLanes` 首次适配区间着色，退役后截断横轨并复用行位）；
 * - 卡片等宽（228px），缺省收起为紧凑卡头，可单卡展开或顶栏全部展开，选态沿用定稿方案 A；
 * - 虚拟化 CSS Grid：未挂章节收成左右两列定宽占位，仅挂载视野内的章与道，200 章长书 DOM 恒定在视窗规模，
 *   同时保留 CSS Grid 自动撑高道行的能力，卡片展开/收起零裁切、零重排抖动；
 * - 跨道相邻卡片之间画圆角阶梯切镜线（SVG 仅覆盖已挂区间，避免超宽图层），穿线激活时自动退暗让位。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch} from "vue";

import {Button, IconButton, Input, Tooltip} from "@notnotype/nb-ui/components";

import StoryBeatArrangeCard from "./StoryBeatArrangeCard.vue";
import {
    beatColumnOccupantAfterChapter,
    beatColumnOccupantAtCard,
    beatColumnOccupantBeforeChapter,
    resolveLaneHeaderAt,
    UNSET_POV_ID,
    type ArrangeDecor,
    type BeatLaneAllocation,
    type BeatLaneColumn,
    type BeatPerspectiveSpan,
    type CardLifecycle,
    type CrossChapterLink,
} from "../../beats/story-beat-arrange-model";
import type {Beat, BeatChapter, BeatIndex, BeatVolume} from "../../beats/story-beat-model";
import type {ArrangeData, TellCard} from "../../beats/story-beat-telling";
import {bt} from "../../beats/beat-text";

const ROW_HEAD_W = 216;
const CARD_W = 228;
const EMPTY_CH_W = 136;
const CUT_GAP_W = 16;
const SAME_GAP_W = 12;
const CH_GAP_W = 18;
const TAIL_W = 116;

const EMPTY_CARDS: readonly TellCard[] = [];
const EMPTY_UNTOLD: readonly Beat[] = [];

type Sel =
    | {readonly kind: "telling"; readonly id: string}
    | {readonly kind: "card"; readonly id: string}
    | {readonly kind: "chapter"; readonly id: string}
    | {readonly kind: "volume"; readonly id: string}
    | {readonly kind: "pool"; readonly id: string}
    | null;

const props = withDefaults(
    defineProps<{
        idx: BeatIndex;
        data: ArrangeData;
        decor: ArrangeDecor;
        lanes: BeatLaneAllocation;
        lifecycles: ReadonlyMap<string, CardLifecycle>;
        continuations: {
            readonly prevByCardKey: ReadonlyMap<string, CrossChapterLink>;
            readonly nextByCardKey: ReadonlyMap<string, CrossChapterLink>;
        };
        sceneUntoldMap: ReadonlyMap<string, readonly Beat[]>;
        expandedUntoldCards: ReadonlySet<string>;
        chapterCounts: ReadonlyMap<string, number>;
        hasAnyTier1: boolean;
        sel: Sel;
        selectedChapterId: string | null;
        kbdMode: boolean;
        canvasTabStop: {readonly kind: "chapter" | "card" | "telling"; readonly id: string} | null;
        holeIds: ReadonlySet<string>;
        liftedIds: ReadonlySet<string>;
        recentIds: ReadonlySet<string>;
        dragActive: boolean;
        dragTargetChapterId: string | null;
        dragTargetPovId: string | null;
        renaming: {readonly kind: "chapter" | "volume"; readonly id: string; readonly fresh: boolean} | null;
        renameText: string;
        lanesExpandedAll: boolean;
        expandedCards: ReadonlySet<string>;
        collapsedCards: ReadonlySet<string>;
        activePovFocusId: string | null;
        pinnedPovId: string | null;
        editingPovId: string | null;
        threadCardKeys: ReadonlySet<string> | null;
        threadHue: string | null;
        scrollX: number;
        scrollY: number;
        viewW: number;
        viewH: number;
        suspendMeasure?: boolean;
        pendingChapterOps?: ReadonlySet<string>;
    }>(),
    {
        suspendMeasure: false,
    },
);

const emit = defineEmits<{
    (event: "select-chapter", chapterId: string): void;
    (event: "select-card", tellingId: string): void;
    (event: "select-row", tellingId: string): void;
    (event: "open-edit", tellingId: string, asCard: boolean): void;
    (event: "context-card", payload: {event: MouseEvent; tellingId: string}): void;
    (event: "context-row", payload: {event: MouseEvent; tellingId: string}): void;
    (event: "chapter-menu", ev: MouseEvent, chapterId: string): void;
    (event: "volume-menu", ev: MouseEvent, volumeId: string): void;
    (event: "col-add", chapterId: string): void;
    (event: "add-chapter", volumeId: string | null): void;
    (event: "start-rename", kind: "chapter" | "volume", id: string): void;
    (event: "update:renameText", text: string): void;
    (event: "rename-key", ev: KeyboardEvent): void;
    (event: "commit-rename"): void;
    (event: "toggle-break", tellingId: string): void;
    (event: "go-elsewhere", tellingId: string): void;
    (event: "jump-link", link: CrossChapterLink): void;
    (event: "toggle-untold", cardKey: string): void;
    (event: "tell-untold", payload: {beatId: string; card: TellCard}): void;
    (event: "toggle-expand", cardKey: string): void;
    (event: "hover-pov", povId: string | null): void;
    (event: "toggle-pin-pov", povId: string): void;
    (event: "edit-pov", povId: string): void;
}>();

const uid = useId();
const arrowId = `sbahl-arrow-${uid}`;
const focusArrowId = `sbahl-farrow-${uid}`;

// ---------------------------------------------------------------------------
// 全书确定性水平槽位表（与是否挂载无关，供滚动、标尺与虚拟窗口计算共用）
// ---------------------------------------------------------------------------

interface CardSlotPlan {
    readonly kind: "card";
    readonly key: string;
    readonly chapter: BeatChapter;
    readonly chapterIndex: number;
    readonly card: TellCard;
    readonly cardIndex: number;
    readonly laneIndex: number;
    readonly x: number;
    readonly width: number;
    readonly firstTellingId: string;
    readonly nextTellingId: string | null;
}

interface EmptySlotPlan {
    readonly kind: "empty";
    readonly key: string;
    readonly chapter: BeatChapter;
    readonly chapterIndex: number;
    readonly x: number;
    readonly width: number;
}

type SlotPlan = CardSlotPlan | EmptySlotPlan;

interface GapPlan {
    readonly key: string;
    readonly x: number;
    readonly width: number;
    readonly isChapterBoundary: boolean;
    readonly boundaryVolumeStart: boolean;
    readonly leftCard: TellCard | null;
    readonly leftLane: number;
    readonly rightCard: TellCard | null;
    readonly rightLane: number;
    readonly isCrossLane: boolean;
    readonly chapter: BeatChapter;
    readonly cards: readonly TellCard[];
    readonly cardIndexForRail: number;
    readonly phase: "mid" | "after";
}

interface ChapterPlan {
    readonly chapter: BeatChapter;
    readonly chapterIndex: number;
    readonly volume: BeatVolume | null;
    readonly isVolStart: boolean;
    /** 相对内容区起点（扣除 ROW_HEAD_W 之后）的水平偏移。 */
    readonly startX: number;
    readonly width: number;
    readonly slots: readonly SlotPlan[];
    readonly internalGaps: readonly GapPlan[];
    /** 紧贴本章左侧的章间分隔缝（第一章为 null）。 */
    readonly leadingGap: GapPlan | null;
}

function laneIndexOfCard(card: TellCard): number {
    const pid = card.perspectiveId && props.idx.perspectiveById.has(card.perspectiveId) ? card.perspectiveId : UNSET_POV_ID;
    return props.lanes.laneByPovId.get(pid) ?? 0;
}

const fullPlan = computed(() => {
    const chapters: ChapterPlan[] = [];
    const byChapter = new Map<string, ChapterPlan>();
    const byCard = new Map<string, {readonly x: number; readonly w: number}>();
    const volById = new Map<string, BeatVolume>();
    for (const g of props.data.groups) {
        if (g.volume) volById.set(g.volume.id, g.volume);
    }

    let x = 0;
    let prevChapter: BeatChapter | null = null;
    let prevCards: readonly TellCard[] = EMPTY_CARDS;
    let prevCard: TellCard | null = null;
    let prevLane = -1;

    props.data.chapters.forEach((ch, chIdx) => {
        const vol = ch.volumeId ? (volById.get(ch.volumeId) ?? null) : null;
        const isVolStart = Boolean(vol && (chIdx === 0 || props.data.chapters[chIdx - 1]!.volumeId !== ch.volumeId));
        const cards = props.data.cards.get(ch.id) ?? EMPTY_CARDS;

        let leadingGap: GapPlan | null = null;
        if (chIdx > 0 && prevChapter) {
            const first = cards[0] ?? null;
            const firstLane = first ? laneIndexOfCard(first) : -1;
            const isCross = Boolean(prevCard && first && prevLane >= 0 && firstLane >= 0 && prevLane !== firstLane);
            leadingGap = {
                key: `ch-gap-${prevChapter.id}-${ch.id}`,
                x,
                width: CH_GAP_W,
                isChapterBoundary: true,
                boundaryVolumeStart: isVolStart,
                leftCard: prevCard,
                leftLane: prevLane,
                rightCard: first,
                rightLane: firstLane,
                isCrossLane: isCross,
                chapter: prevChapter,
                cards: prevCards,
                cardIndexForRail: prevCards.length,
                phase: "after",
            };
            x += CH_GAP_W;
        }

        const startX = x;
        const slots: SlotPlan[] = [];
        const internalGaps: GapPlan[] = [];

        if (cards.length === 0) {
            slots.push({
                kind: "empty",
                key: `empty-${ch.id}`,
                chapter: ch,
                chapterIndex: chIdx,
                x,
                width: EMPTY_CH_W,
            });
            x += EMPTY_CH_W;
            prevCard = null;
            prevLane = -1;
        } else {
            cards.forEach((card, ci) => {
                const lane = laneIndexOfCard(card);
                if (ci > 0) {
                    const p = cards[ci - 1]!;
                    const pLane = laneIndexOfCard(p);
                    const isCross = pLane !== lane;
                    const gw = isCross ? CUT_GAP_W : SAME_GAP_W;
                    internalGaps.push({
                        key: `gap-${p.key}-${card.key}`,
                        x,
                        width: gw,
                        isChapterBoundary: false,
                        boundaryVolumeStart: false,
                        leftCard: p,
                        leftLane: pLane,
                        rightCard: card,
                        rightLane: lane,
                        isCrossLane: isCross,
                        chapter: ch,
                        cards,
                        cardIndexForRail: ci,
                        phase: "mid",
                    });
                    x += gw;
                }
                const nextCard = cards[ci + 1] ?? null;
                slots.push({
                    kind: "card",
                    key: card.key,
                    chapter: ch,
                    chapterIndex: chIdx,
                    card,
                    cardIndex: ci,
                    laneIndex: lane,
                    x,
                    width: CARD_W,
                    firstTellingId: card.rows[0]?.telling.id ?? "",
                    nextTellingId: nextCard?.rows[0]?.telling.id ?? null,
                });
                byCard.set(card.key, {x, w: CARD_W});
                x += CARD_W;
                prevCard = card;
                prevLane = lane;
            });
        }

        const plan: ChapterPlan = {
            chapter: ch,
            chapterIndex: chIdx,
            volume: vol,
            isVolStart,
            startX,
            width: x - startX,
            slots,
            internalGaps,
            leadingGap,
        };
        chapters.push(plan);
        byChapter.set(ch.id, plan);
        prevChapter = ch;
        prevCards = cards;
    });

    const contentWidth = x;
    const totalWidth = Math.max(ROW_HEAD_W + contentWidth + TAIL_W, 480);
    return {chapters, byChapter, byCard, contentWidth, totalWidth};
});

// ---------------------------------------------------------------------------
// 虚拟化窗口：水平只挂视野里的章，纵向在视角道很多时只挂视野里的道
// ---------------------------------------------------------------------------

/** 按 360px 分桶避免平滚时逐像素重算挂载切片。 */
const scrollBucketX = computed(() => Math.floor(Math.max(0, props.scrollX) / 360));
const scrollBucketY = computed(() => Math.floor(Math.max(0, props.scrollY) / 160));

const mountedRange = computed(() => {
    const chs = fullPlan.value.chapters;
    const n = chs.length;
    if (n === 0) return {start: 0, end: -1};
    if (n <= 12) return {start: 0, end: n - 1};

    const anchorX = scrollBucketX.value * 360;
    const buf = Math.max(540, props.viewW * 0.55);
    const visLeft = Math.max(0, anchorX - ROW_HEAD_W - buf);
    const visRight = Math.max(0, anchorX + Math.max(600, props.viewW) - ROW_HEAD_W + buf);

    let start = 0;
    while (start < n - 1 && chs[start]!.startX + chs[start]!.width < visLeft) start += 1;
    let end = start;
    while (end < n - 1 && chs[end]!.startX <= visRight) end += 1;

    // 保住拖动目标或改名章（仅在距离视野不远时微扩，防止把整本书拉满）
    const mustInclude = (chId: string | null) => {
        if (!chId) return;
        const p = fullPlan.value.byChapter.get(chId);
        if (!p) return;
        if (p.chapterIndex < start && start - p.chapterIndex <= 4) start = p.chapterIndex;
        if (p.chapterIndex > end && p.chapterIndex - end <= 4) end = p.chapterIndex;
    };
    mustInclude(props.dragTargetChapterId);
    if (props.renaming?.kind === "chapter") mustInclude(props.renaming.id);

    return {start, end};
});

const mountedChapters = computed<readonly ChapterPlan[]>(() => {
    const {start, end} = mountedRange.value;
    if (end < start) return [];
    return fullPlan.value.chapters.slice(start, end + 1);
});

/** 当前视野最左章的章序，供复轨行头按阅读进度切换视角名。 */
const focusChapterOrder = computed(() => {
    const chs = fullPlan.value.chapters;
    if (chs.length === 0) return 1;
    const contentLeft = Math.max(0, props.scrollX);
    for (const p of chs) {
        if (p.startX + p.width > contentLeft + 24) return p.chapter.order;
    }
    return chs[chs.length - 1]!.chapter.order;
});

/** 可见视角道：道数 > 8 时只挂与已挂章范围重叠的道（及钉选/编辑/拖中/空视角道）；超过 16 道再按纵滚裁切。 */
const visibleLanePlan = computed(() => {
    const all = props.lanes.columns;
    if (all.length <= 8) return {columns: all, topSpacerH: 0, bottomSpacerH: 0};

    const m = mountedChapters.value;
    const firstOrder = m[0]?.chapter.order ?? 1;
    const lastOrder = m[m.length - 1]?.chapter.order ?? firstOrder;

    const keepPovIds = new Set<string>();
    if (props.pinnedPovId) keepPovIds.add(props.pinnedPovId);
    if (props.editingPovId) keepPovIds.add(props.editingPovId);
    if (props.dragTargetPovId) keepPovIds.add(props.dragTargetPovId);
    if (props.sel?.kind === "telling" || props.sel?.kind === "card") {
        const pid = props.data.cardOf.get(props.sel.id)?.perspectiveId;
        if (pid) keepPovIds.add(pid);
    }

    const filtered = all.filter((col) => {
        for (const sp of col.occupants) {
            if (keepPovIds.has(sp.perspective.id)) return true;
            if (sp.cardCount === 0) return true;
            if (sp.debutOrder <= lastOrder && sp.retireOrder >= firstOrder) return true;
        }
        return false;
    });
    const active = filtered.length > 0 ? filtered : all.slice(0, 8);
    if (active.length <= 16) return {columns: active, topSpacerH: 0, bottomSpacerH: 0};

    const estRowH = 96;
    const anchorY = scrollBucketY.value * 160;
    const startRow = Math.max(0, Math.floor((anchorY - 240) / estRowH));
    const count = Math.ceil((Math.max(480, props.viewH) + 480) / estRowH);
    const endRow = Math.min(active.length, startRow + count);
    return {
        columns: active.slice(startRow, endRow),
        topSpacerH: startRow * estRowH,
        bottomSpacerH: Math.max(0, (active.length - endRow) * estRowH),
    };
});

const visibleColumns = computed(() => visibleLanePlan.value.columns);

// ---------------------------------------------------------------------------
// 虚拟化 CSS Grid 列轨道（行头 + 左占位 + 已挂章的 slots/gaps + 右占位 + 尾列）
// ---------------------------------------------------------------------------

interface GridSlotItem {
    readonly plan: SlotPlan;
    readonly gridCol: number;
}

interface GridGapItem {
    readonly plan: GapPlan;
    readonly gridCol: number;
}

interface GridChapterSpan {
    readonly plan: ChapterPlan;
    readonly startCol: number;
    readonly endCol: number;
}

const gridPlan = computed(() => {
    const colWidths: number[] = [ROW_HEAD_W];
    let cursor = 2;

    const m = mountedChapters.value;
    const firstCh = m[0] ?? null;
    const lastCh = m[m.length - 1] ?? null;

    let leftSpacerCol: number | null = null;
    let leftSpacerW = 0;
    if (firstCh) {
        leftSpacerW = firstCh.leadingGap ? firstCh.leadingGap.x : firstCh.startX;
        if (leftSpacerW > 0) {
            leftSpacerCol = cursor++;
            colWidths.push(leftSpacerW);
        }
    }

    const slots: GridSlotItem[] = [];
    const gaps: GridGapItem[] = [];
    const chapterSpans: GridChapterSpan[] = [];

    for (const ch of m) {
        if (ch.leadingGap) {
            const gCol = cursor++;
            colWidths.push(ch.leadingGap.width);
            gaps.push({plan: ch.leadingGap, gridCol: gCol});
        }
        const chStartCol = cursor;
        ch.slots.forEach((slot, si) => {
            if (si > 0) {
                const g = ch.internalGaps[si - 1];
                if (g) {
                    const gCol = cursor++;
                    colWidths.push(g.width);
                    gaps.push({plan: g, gridCol: gCol});
                }
            }
            const sCol = cursor++;
            colWidths.push(slot.width);
            slots.push({plan: slot, gridCol: sCol});
        });
        const chEndCol = cursor;
        chapterSpans.push({plan: ch, startCol: chStartCol, endCol: chEndCol});
    }

    let rightSpacerCol: number | null = null;
    let rightSpacerW = 0;
    if (lastCh) {
        rightSpacerW = Math.max(0, fullPlan.value.contentWidth - (lastCh.startX + lastCh.width));
        if (rightSpacerW > 0) {
            rightSpacerCol = cursor++;
            colWidths.push(rightSpacerW);
        }
    } else if (fullPlan.value.contentWidth > 0) {
        rightSpacerCol = cursor++;
        rightSpacerW = fullPlan.value.contentWidth;
        colWidths.push(rightSpacerW);
    }

    const tailCol = cursor++;
    colWidths.push(TAIL_W);

    const mountedLeftPx = firstCh ? ROW_HEAD_W + (firstCh.leadingGap ? firstCh.leadingGap.x : firstCh.startX) : ROW_HEAD_W;
    const mountedRightPx = lastCh ? ROW_HEAD_W + lastCh.startX + lastCh.width : mountedLeftPx;

    return {
        gridTemplateColumns: colWidths.map((w) => `${w}px`).join(" "),
        totalCols: cursor - 1,
        leftSpacerCol,
        rightSpacerCol,
        tailCol,
        slots,
        gaps,
        chapterSpans,
        mountedLeftPx,
        mountedSpanW: Math.max(0, mountedRightPx - mountedLeftPx),
    };
});

const baseRowOffset = computed(() => (visibleLanePlan.value.topSpacerH > 0 ? 3 : 2));
const totalGridRows = computed(() => baseRowOffset.value + visibleColumns.value.length + (visibleLanePlan.value.bottomSpacerH > 0 ? 1 : 0));

// ---------------------------------------------------------------------------
// 行头、单元格与卡片状态派生
// ---------------------------------------------------------------------------

function headerOf(col: BeatLaneColumn) {
    return resolveLaneHeaderAt(col, focusChapterOrder.value);
}

function spanSubText(col: BeatLaneColumn): string {
    const {span} = headerOf(col);
    if (span.cardCount === 0) {
        return span.perspective.startChapterId ? bt("fromChNotIntroduced", {debutOrder: span.debutOrder}) : bt("notIntroduced");
    }
    const startOrd = span.firstCardOrder ?? span.debutOrder;
    const endOrd = span.lastCardOrder ?? startOrd;
    const chPart = startOrd === endOrd ? bt("chapter", {value: startOrd}) : bt("ch", {startOrd, endOrd});
    return bt("tellings2", {chPart, count: span.tellingCount});
}

function spanHeadBadge(col: BeatLaneColumn): string | null {
    const {span} = headerOf(col);
    if (col.occupants.length > 1) return bt("tracks", {count: col.occupants.length - 1});
    if (span.perspective.retiredChapterId) return bt("retired");
    return null;
}

function laneHoverTitle(col: BeatLaneColumn): string {
    const {span} = headerOf(col);
    if (col.occupants.length > 1) {
        const names = col.occupants.map((sp) => sp.perspective.name).join(" → ");
        return bt("sharedTrack", {names, spanSubText: spanSubText(col)});
    }
    const retired = span.perspective.retiredChapterId ? bt("retired2") : "";
    return `${span.perspective.name} · ${spanSubText(col)}${retired}`;
}

function isRowFocused(col: BeatLaneColumn): boolean {
    if (!props.activePovFocusId) return false;
    return col.occupants.some((sp) => sp.perspective.id === props.activePovFocusId);
}

function isCardExpanded(cardKey: string): boolean {
    if (props.lanesExpandedAll) return !props.collapsedCards.has(cardKey);
    return props.expandedCards.has(cardKey);
}

function slotOccupant(col: BeatLaneColumn, slot: SlotPlan): BeatPerspectiveSpan | null {
    const cards = props.data.cards.get(slot.chapter.id) ?? EMPTY_CARDS;
    if (slot.kind === "empty") {
        return beatColumnOccupantBeforeChapter(col, cards, props.lifecycles, slot.chapter.order);
    }
    return beatColumnOccupantAtCard(col, cards, props.lifecycles, slot.chapter.order, slot.cardIndex, "row");
}

function gapOccupant(col: BeatLaneColumn, gap: GapPlan): BeatPerspectiveSpan | null {
    if (gap.phase === "after") {
        return beatColumnOccupantAfterChapter(col, gap.cards, props.lifecycles, gap.chapter.order);
    }
    return beatColumnOccupantAtCard(col, gap.cards, props.lifecycles, gap.chapter.order, gap.cardIndexForRail, "before");
}

function dropTargetPovForCell(col: BeatLaneColumn, slot: SlotPlan): string {
    const occ = slotOccupant(col, slot);
    if (occ && !occ.isSynthetic) return occ.perspective.id;
    const hdr = headerOf(col).span;
    return hdr.isSynthetic ? "" : hdr.perspective.id;
}

function lifecycleLabel(card: TellCard): string | null {
    const lc = props.lifecycles.get(card.key);
    if (!lc) return null;
    if (lc.isDebut && lc.isRetire) return bt("fromTo");
    if (lc.isDebut && card.perspectiveId) {
        const sp = props.lanes.spanById.get(card.perspectiveId);
        // 只有非开篇首章出场或复轨视角需要标「起」，首章常驻视角不必赘标
        if (sp && (sp.debutOrder > 1 || (props.lanes.columns[sp.laneIndex]?.occupants.length ?? 0) > 1)) return bt("from3");
    }
    if (lc.isRetire) return bt("to5");
    return null;
}

function isPovDimmed(povId: string | null): boolean {
    if (props.threadCardKeys) return false;
    if (!props.activePovFocusId) return false;
    return povId !== props.activePovFocusId;
}

function isCardThreadMatched(cardKey: string): boolean {
    return Boolean(props.threadCardKeys?.has(cardKey));
}

function isCardThreadDimmed(cardKey: string): boolean {
    return Boolean(props.threadCardKeys && !props.threadCardKeys.has(cardKey));
}

function isCardPovDimmed(card: TellCard): boolean {
    if (props.threadCardKeys) return false;
    if (!props.activePovFocusId) return false;
    return card.perspectiveId !== props.activePovFocusId;
}

function isEmptyDropHighlight(col: BeatLaneColumn, slot: SlotPlan): boolean {
    if (!props.dragActive) return false;
    if (props.dragTargetChapterId !== slot.chapter.id) return false;
    const cellPov = dropTargetPovForCell(col, slot);
    if (props.dragTargetPovId === null || cellPov !== props.dragTargetPovId) return false;
    // 若该章该道已经渲染出预览的落位空框卡（is-hole），就不再给空单元格叠第二层虚线框
    if (slot.kind === "card" && slot.laneIndex === col.laneIndex) return false;
    const chCards = props.data.cards.get(slot.chapter.id) ?? EMPTY_CARDS;
    const hasHoleInSameLane = chCards.some(
        (c) => laneIndexOfCard(c) === col.laneIndex && c.rows.some((r) => props.holeIds.has(r.telling.id)),
    );
    return !hasHoleInSameLane;
}

// ---------------------------------------------------------------------------
// 跨道阶梯切镜线 SVG（仅覆盖已挂区间，避免 200 章超宽 SVG 图层）
// ---------------------------------------------------------------------------

const gridEl = ref<HTMLElement | null>(null);
const cutSvgBox = ref({left: 0, w: 0, h: 0});

interface CutLine {
    readonly key: string;
    readonly d: string;
    readonly isCrossChapter: boolean;
    readonly isFocused: boolean;
    readonly isDimmed: boolean;
}

const cutLines = ref<readonly CutLine[]>([]);
let rafId = 0;
let settleTimer: number | null = null;
let resizeObs: ResizeObserver | null = null;
let pendingAfterSuspend = false;

function measureCutsNow() {
    const root = gridEl.value;
    if (!root) {
        cutLines.value = [];
        return;
    }
    const rootRect = root.getBoundingClientRect();
    const gp = gridPlan.value;
    const svgLeft = gp.mountedLeftPx;
    const svgW = Math.max(0, gp.mountedSpanW + 24);
    const svgH = Math.max(0, root.scrollHeight);
    cutSvgBox.value = {left: svgLeft, w: svgW, h: svgH};

    if (svgW <= 0 || svgH <= 0) {
        cutLines.value = [];
        return;
    }

    const cardMap = new Map<string, HTMLElement>();
    for (const el of root.querySelectorAll<HTMLElement>("[data-ba-card]")) {
        const k = el.dataset.baCard;
        if (k) cardMap.set(k, el);
    }

    const selectedCardKey =
        props.sel?.kind === "card" || props.sel?.kind === "telling"
            ? (props.data.cardOf.get(props.sel.id)?.key ?? null)
            : null;
    const focusPov = props.activePovFocusId;
    const threading = Boolean(props.threadCardKeys);

    const next: CutLine[] = [];
    for (const gItem of gp.gaps) {
        const g = gItem.plan;
        if (!g.isCrossLane || !g.leftCard || !g.rightCard) continue;
        const leftEl = cardMap.get(g.leftCard.key);
        const rightEl = cardMap.get(g.rightCard.key);
        if (!leftEl || !rightEl) continue;

        const lr = leftEl.getBoundingClientRect();
        const rr = rightEl.getBoundingClientRect();
        const x1 = lr.right - rootRect.left - svgLeft;
        const x2 = rr.left - rootRect.left - svgLeft;
        if (x2 - x1 < 4) continue;
        const y1 = lr.top - rootRect.top + Math.min(20, lr.height / 2);
        const y2 = rr.top - rootRect.top + Math.min(20, rr.height / 2);
        const mx = (x1 + x2) / 2;
        const r = Math.min(5, Math.abs(x2 - x1) / 2 - 1, Math.abs(y2 - y1) / 2);
        const dir = y2 > y1 ? 1 : -1;
        const d =
            r > 0.5
                ? `M ${x1} ${y1} L ${mx - r} ${y1} Q ${mx} ${y1} ${mx} ${y1 + dir * r} L ${mx} ${y2 - dir * r} Q ${mx} ${y2} ${mx + r} ${y2} L ${x2 - 2} ${y2}`
                : `M ${x1} ${y1} L ${mx} ${y1} L ${mx} ${y2} L ${x2 - 2} ${y2}`;

        const lp = g.leftCard.perspectiveId;
        const rp = g.rightCard.perspectiveId;
        const isFocused =
            !threading &&
            Boolean(
                (focusPov && (lp === focusPov || rp === focusPov)) ||
                    (selectedCardKey && (g.leftCard.key === selectedCardKey || g.rightCard.key === selectedCardKey)),
            );
        const isDimmed = Boolean(threading || (focusPov && lp !== focusPov && rp !== focusPov));
        next.push({key: g.key, d, isCrossChapter: g.isChapterBoundary, isFocused, isDimmed});
    }
    cutLines.value = next;
}

function scheduleCuts() {
    if (props.suspendMeasure) {
        pendingAfterSuspend = true;
        if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
        }
        return;
    }
    pendingAfterSuspend = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (props.suspendMeasure) {
            pendingAfterSuspend = true;
            return;
        }
        measureCutsNow();
    });
}

function scheduleAfterLayout() {
    scheduleCuts();
    if (settleTimer !== null) window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
        settleTimer = null;
        scheduleCuts();
    }, 240);
}

watch(
    () => [
        mountedRange.value.start,
        mountedRange.value.end,
        props.data,
        props.lanes,
        props.lanesExpandedAll,
        props.expandedCards,
        props.collapsedCards,
        props.expandedUntoldCards,
        props.activePovFocusId,
        props.sel,
        props.threadCardKeys,
    ],
    () => {
        void nextTick(scheduleAfterLayout);
    },
);

watch(
    () => props.suspendMeasure,
    (suspended) => {
        if (!suspended && pendingAfterSuspend) {
            pendingAfterSuspend = false;
            scheduleCuts();
        }
    },
);

onMounted(() => {
    void nextTick(scheduleAfterLayout);
    if (gridEl.value && typeof ResizeObserver !== "undefined") {
        resizeObs = new ResizeObserver(() => {
            if (props.suspendMeasure) {
                pendingAfterSuspend = true;
                return;
            }
            scheduleCuts();
        });
        resizeObs.observe(gridEl.value);
    }
});

onBeforeUnmount(() => {
    if (rafId) cancelAnimationFrame(rafId);
    if (settleTimer !== null) window.clearTimeout(settleTimer);
    resizeObs?.disconnect();
});

// ---------------------------------------------------------------------------
// 暴露给宿主 StoryBeatArrange 的标尺/滚动/探测接口
// ---------------------------------------------------------------------------

function chapterBounds(chapterId: string): {readonly x: number; readonly w: number} | null {
    const p = fullPlan.value.byChapter.get(chapterId);
    if (!p) return null;
    return {x: ROW_HEAD_W + p.startX, w: p.width};
}

function cardBounds(cardKey: string): {readonly x: number; readonly w: number} | null {
    const s = fullPlan.value.byCard.get(cardKey);
    if (!s) return null;
    return {x: ROW_HEAD_W + s.x, w: s.w};
}

function totalWidth(): number {
    return fullPlan.value.totalWidth;
}

function visibleChapterRange(): {readonly first: number; readonly last: number; readonly startRatio: number; readonly spanRatio: number} {
    const chs = fullPlan.value.chapters;
    const n = chs.length;
    if (n === 0) return {first: 0, last: 0, startRatio: 0, spanRatio: 1};
    const left = Math.max(0, props.scrollX);
    const right = left + Math.max(1, props.viewW - ROW_HEAD_W);
    let first = -1;
    let last = -1;
    for (const p of chs) {
        if (p.startX + p.width > left + 20 && p.startX < right - 20) {
            if (first < 0) first = p.chapterIndex;
            last = p.chapterIndex;
        }
    }
    if (first < 0) {
        first = 0;
        last = 0;
    }
    const total = Math.max(1, fullPlan.value.totalWidth);
    return {
        first,
        last,
        startRatio: Math.max(0, Math.min(1, props.scrollX / total)),
        spanRatio: Math.max(0.02, Math.min(1, props.viewW / total)),
    };
}

function probeStats() {
    return {
        mountedChapters: mountedChapters.value.length,
        totalChapters: fullPlan.value.chapters.length,
        visibleLanes: visibleColumns.value.length,
        totalLanes: props.lanes.columns.length,
        totalWidth: fullPlan.value.totalWidth,
    };
}

defineExpose({
    chapterBounds,
    cardBounds,
    totalWidth,
    visibleChapterRange,
    remeasureCuts: scheduleCuts,
    probeStats,
});
</script>

<template>
    <div
        ref="gridEl"
        class="sbahl-grid"
        :style="{gridTemplateColumns: gridPlan.gridTemplateColumns}"
        data-ba-hlanes
    >
        <!-- 左上角双向吸顶标题（穿线覆层借 data-ba-lanes-corner 裁出粘性区） -->
        <div class="sbahl-corner" data-ba-lanes-corner>
            <span class="sbahl-corner-label">{{ bt("pov2") }}</span>
            <span class="sbahl-corner-count sbahl-num">{{ bt("lanes", {count: lanes.columns.length}) }}</span>
        </div>

        <!-- 左侧虚拟占位列头 -->
        <div
            v-if="gridPlan.leftSpacerCol !== null"
            class="sbahl-edge-head"
            :style="{gridColumn: gridPlan.leftSpacerCol, gridRow: 1}"
            aria-hidden="true"
        />

        <!-- 顶部已挂章分段头（横向 span 本章所有 slot 与内部缝隙；选中沿用定稿方案 A） -->
        <template v-for="cs in gridPlan.chapterSpans" :key="`head-${cs.plan.chapter.id}`">
            <header
                class="sbahl-ch-head"
                :class="{
                    'is-current': selectedChapterId === cs.plan.chapter.id,
                    'is-head-selected': sel?.kind === 'chapter' && sel.id === cs.plan.chapter.id,
                    'is-kbd': kbdMode && sel?.kind === 'chapter' && sel.id === cs.plan.chapter.id,
                    'is-drop-target': dragTargetChapterId === cs.plan.chapter.id,
                }"
                :style="{gridColumn: `${cs.startCol} / ${cs.endCol}`, gridRow: 1}"
                :data-ba-chapter-head="cs.plan.chapter.id"
                :data-ba-lane-chapter-head="cs.plan.chapter.id"
                role="button"
                :tabindex="canvasTabStop?.kind === 'chapter' && canvasTabStop.id === cs.plan.chapter.id ? 0 : -1"
                :aria-label="`${cs.plan.chapter.label}${cs.plan.chapter.title ? ` ${cs.plan.chapter.title}` : ''}`"
                @click="emit('select-chapter', cs.plan.chapter.id)"
                @contextmenu="emit('chapter-menu', $event, cs.plan.chapter.id)"
            >
                <div v-if="hasAnyTier1" class="sbahl-vol-strip">
                    <div
                        v-if="cs.plan.isVolStart && cs.plan.volume"
                        class="sbahl-vol-tag"
                        :data-ba-volume-head="cs.plan.volume.id"
                        @dblclick.stop="emit('start-rename', 'volume', cs.plan.volume.id)"
                        @contextmenu.stop="emit('volume-menu', $event, cs.plan.volume.id)"
                    >
                        <span class="sbahl-vol-label">{{ cs.plan.volume.label }}</span>
                        <span v-if="renaming?.kind === 'volume' && renaming.id === cs.plan.volume.id" class="sbahl-rename-wrap">
                            <Input
                                :model-value="renameText"
                                size="sm"
                                variant="inline"
                                class="sbahl-rename"
                                :placeholder="bt('volumeTitle')"
                                :aria-label="bt('volumeTitle')"
                                data-ba-rename
                                @update:model-value="(v: string) => emit('update:renameText', v)"
                                @click.stop
                                @keydown="(e: KeyboardEvent) => emit('rename-key', e)"
                                @blur="emit('commit-rename')"
                            />
                        </span>
                        <span v-else-if="cs.plan.volume.title" class="sbahl-vol-title">{{ cs.plan.volume.title }}</span>
                    </div>
                    <span v-else-if="cs.plan.volume" class="sbahl-vol-ghost">{{ cs.plan.volume.label }}</span>
                    <span v-else />
                    <span
                        v-if="decor.chapterWorlds.get(cs.plan.chapter.id)?.showOnHead"
                        class="sbahl-ch-world"
                        :title="bt('isToldFromHereOn', {value: decor.chapterWorlds.get(cs.plan.chapter.id)!.worldName})"
                    >
                        <span class="i-lucide-git-branch sbahl-ch-world-ico" aria-hidden="true" />
                        {{ decor.chapterWorlds.get(cs.plan.chapter.id)!.worldName }}
                    </span>
                </div>

                <div class="sbahl-ch-row">
                    <div class="sbahl-ch-main">
                        <span class="sbahl-ch-badge sbahl-num">{{ cs.plan.chapter.shortLabel }}</span>
                        <span v-if="renaming?.kind === 'chapter' && renaming.id === cs.plan.chapter.id" class="sbahl-rename-wrap">
                            <Input
                                :model-value="renameText"
                                size="sm"
                                variant="inline"
                                class="sbahl-rename"
                                :placeholder="bt('chapterTitle')"
                                :aria-label="bt('chapterTitle')"
                                data-ba-rename
                                @update:model-value="(v: string) => emit('update:renameText', v)"
                                @click.stop
                                @keydown="(e: KeyboardEvent) => emit('rename-key', e)"
                                @blur="emit('commit-rename')"
                            />
                        </span>
                        <span
                            v-else
                            class="sbahl-ch-title"
                            :class="{'is-empty': !cs.plan.chapter.title}"
                            :title="cs.plan.chapter.title || bt('doubleClickToNameTheChapter')"
                            @dblclick.stop="emit('start-rename', 'chapter', cs.plan.chapter.id)"
                            >{{ cs.plan.chapter.title || bt("untitled") }}</span
                        >
                        <template v-if="!(renaming?.kind === 'chapter' && renaming.id === cs.plan.chapter.id)">
                            <span v-if="pendingChapterOps?.has(cs.plan.chapter.id)" class="sbahl-pending-tag" data-ba-ch-pending>{{ bt("editing") }}</span>
                            <span v-if="selectedChapterId === cs.plan.chapter.id" class="sbahl-now-tag">{{ bt("current") }}</span>
                            <span class="sbahl-ch-stat sbahl-num" :data-ba-ch-count="cs.plan.chapter.id">{{ bt("tellings3", {count: chapterCounts.get(cs.plan.chapter.id) ?? 0}) }}</span>
                        </template>
                    </div>
                    <div v-if="!(renaming?.kind === 'chapter' && renaming.id === cs.plan.chapter.id)" class="sbahl-ch-ops" @click.stop>
                        <IconButton
                            size="xs"
                            focus-ring="inset"
                            icon-class="i-lucide-plus"
                            tabindex="-1"
                            :aria-label="bt('tellABeatInThisChapter')"
                            :title="bt('tellABeatIn', {label: cs.plan.chapter.label})"
                            data-ba-nodrag
                            :data-ba-col-add="cs.plan.chapter.id"
                            @click="emit('col-add', cs.plan.chapter.id)"
                        />
                        <IconButton
                            size="xs"
                            focus-ring="inset"
                            icon-class="i-lucide-ellipsis"
                            tabindex="-1"
                            :aria-label="bt('chapterActions')"
                            :title="bt('chapterActions')"
                            data-ba-nodrag
                            :data-ba-ch-more="cs.plan.chapter.id"
                            @click="emit('chapter-menu', $event, cs.plan.chapter.id)"
                        />
                    </div>
                </div>
            </header>
        </template>

        <!-- 章间分隔列头 -->
        <div
            v-for="g in gridPlan.gaps.filter((x) => x.plan.isChapterBoundary)"
            :key="`ghead-${g.plan.key}`"
            class="sbahl-gap-head"
            :class="{'is-vol-divider': g.plan.boundaryVolumeStart}"
            :style="{gridColumn: g.gridCol, gridRow: 1}"
            aria-hidden="true"
        />

        <!-- 右侧虚拟占位列头与尾列头 -->
        <div
            v-if="gridPlan.rightSpacerCol !== null"
            class="sbahl-edge-head"
            :style="{gridColumn: gridPlan.rightSpacerCol, gridRow: 1}"
            aria-hidden="true"
        />
        <div class="sbahl-edge-head" :style="{gridColumn: gridPlan.tailCol, gridRow: 1}" aria-hidden="true" />

        <!-- 顶部纵向虚拟占位行（仅极端 > 16 道时启用） -->
        <div
            v-if="visibleLanePlan.topSpacerH > 0"
            class="sbahl-v-spacer"
            :style="{gridColumn: `1 / ${gridPlan.totalCols + 1}`, gridRow: 2, height: `${visibleLanePlan.topSpacerH}px`}"
            aria-hidden="true"
        />

        <!-- ==================== 按视角分行 ==================== -->
        <template v-for="(col, rowIdx) in visibleColumns" :key="`lane-${col.laneIndex}`">
            <!-- 左侧吸顶视角行头 -->
            <div
                class="sbahl-row-head"
                :class="{
                    'is-focused': isRowFocused(col),
                    'is-pinned': pinnedPovId !== null && pinnedPovId === headerOf(col).span.perspective.id,
                    'is-editing': editingPovId !== null && editingPovId === headerOf(col).span.perspective.id,
                    'is-dimmed': Boolean(activePovFocusId && !isRowFocused(col) && !threadCardKeys),
                    'is-retired': headerOf(col).status === 'retired',
                }"
                :style="{
                    gridColumn: 1,
                    gridRow: baseRowOffset + rowIdx,
                    '--lane-hue': headerOf(col).span.perspective.hue,
                }"
                :data-ba-lane-head="col.laneIndex"
                :data-ba-lane-index="col.laneIndex"
                :data-ba-lane-pov="headerOf(col).span.perspective.id"
                @mouseenter="emit('hover-pov', headerOf(col).span.perspective.id || null)"
                @mouseleave="emit('hover-pov', null)"
                @dblclick="headerOf(col).span.isSynthetic ? undefined : emit('edit-pov', headerOf(col).span.perspective.id)"
            >
                <Button
                    size="sm"
                    variant="ghost"
                    focus-ring="inset"
                    class="sbahl-row-main"
                    :aria-pressed="pinnedPovId !== null && pinnedPovId === headerOf(col).span.perspective.id"
                    :title="laneHoverTitle(col)"
                    @click="headerOf(col).span.isSynthetic ? undefined : emit('toggle-pin-pov', headerOf(col).span.perspective.id)"
                >
                    <span class="sbahl-row-dot" aria-hidden="true" />
                    <span class="sbahl-row-text">
                        <span class="sbahl-row-name-line">
                            <span class="sbahl-row-name">{{ headerOf(col).span.perspective.name }}</span>
                            <span v-if="spanHeadBadge(col)" class="sbahl-row-badge sbahl-num">{{ spanHeadBadge(col) }}</span>
                        </span>
                        <span class="sbahl-row-sub sbahl-num" data-ba-lane-pov-span>{{ spanSubText(col) }}</span>
                    </span>
                </Button>
                <div v-if="!headerOf(col).span.isSynthetic" class="sbahl-row-ops">
                    <Tooltip
                        :text="pinnedPovId === headerOf(col).span.perspective.id ? bt('unpinPov') : bt('pinThisPov')"
                        side="top"
                        :delay="180"
                    >
                        <IconButton
                            size="xs"
                            focus-ring="inset"
                            :icon-class="pinnedPovId === headerOf(col).span.perspective.id ? 'i-lucide-pin-off' : 'i-lucide-pin'"
                            class="sbahl-row-op"
                            :class="{'is-pinned': pinnedPovId === headerOf(col).span.perspective.id}"
                            :aria-pressed="pinnedPovId === headerOf(col).span.perspective.id"
                            :aria-label="pinnedPovId === headerOf(col).span.perspective.id ? bt('unpin', {headerOf: headerOf(col).span.perspective.name}) : bt('pin', {headerOf: headerOf(col).span.perspective.name})"
                            :data-ba-lane-pin="headerOf(col).span.perspective.id"
                            @click.stop="emit('toggle-pin-pov', headerOf(col).span.perspective.id)"
                        />
                    </Tooltip>
                    <Tooltip :text="bt('editPov')" side="top" :delay="180">
                        <IconButton
                            size="xs"
                            focus-ring="inset"
                            icon-class="i-lucide-pencil"
                            class="sbahl-row-op"
                            :aria-label="bt('editPov2', {headerOf: headerOf(col).span.perspective.name})"
                            :data-ba-lane-edit="headerOf(col).span.perspective.id"
                            @click.stop="emit('edit-pov', headerOf(col).span.perspective.id)"
                        />
                    </Tooltip>
                </div>
            </div>

            <!-- 左虚拟占位单元格（维持横道底分隔线） -->
            <div
                v-if="gridPlan.leftSpacerCol !== null"
                class="sbahl-spacer-cell"
                :style="{gridColumn: gridPlan.leftSpacerCol, gridRow: baseRowOffset + rowIdx}"
                aria-hidden="true"
            />

            <!-- 间隙列的水平贯通轨 -->
            <div
                v-for="g in gridPlan.gaps"
                :key="`rail-${col.laneIndex}-${g.plan.key}`"
                class="sbahl-gap-cell"
                :class="{
                    'is-ch-boundary': g.plan.isChapterBoundary,
                    'is-vol-divider': g.plan.boundaryVolumeStart,
                    'is-dimmed': isPovDimmed(gapOccupant(col, g.plan)?.perspective.id ?? null),
                }"
                :style="{
                    gridColumn: g.gridCol,
                    gridRow: baseRowOffset + rowIdx,
                    '--lane-hue': gapOccupant(col, g.plan)?.perspective.hue ?? 'var(--border-color)',
                }"
                aria-hidden="true"
            >
                <span v-if="gapOccupant(col, g.plan)" class="sbahl-rail-line" />
            </div>

            <!-- 槽位单元格（讲述卡或空道格） -->
            <div
                v-for="s in gridPlan.slots"
                :key="`cell-${col.laneIndex}-${s.plan.key}`"
                class="sbahl-cell"
                :class="{
                    'is-has-card': s.plan.kind === 'card' && s.plan.laneIndex === col.laneIndex,
                    'is-empty': s.plan.kind === 'empty',
                    'is-ch-selected': sel?.kind === 'chapter' && sel.id === s.plan.chapter.id,
                    'is-dimmed':
                        s.plan.kind === 'card' && s.plan.laneIndex === col.laneIndex
                            ? false
                            : isPovDimmed(slotOccupant(col, s.plan)?.perspective.id ?? null),
                    'is-drop-cell': isEmptyDropHighlight(col, s.plan),
                }"
                :style="{
                    gridColumn: s.gridCol,
                    gridRow: baseRowOffset + rowIdx,
                    '--lane-hue':
                        (s.plan.kind === 'card' && s.plan.laneIndex === col.laneIndex
                            ? lanes.spanById.get(s.plan.card.perspectiveId || UNSET_POV_ID)?.perspective.hue
                            : slotOccupant(col, s.plan)?.perspective.hue) ?? 'var(--border-color)',
                }"
                :data-ba-lane-slot="s.plan.key"
                :data-ba-lane-index="col.laneIndex"
                :data-ba-lane-chapter="s.plan.chapter.id"
                :data-ba-lane-pov="dropTargetPovForCell(col, s.plan)"
                :data-ba-lane-before="s.plan.kind === 'card' ? (s.plan.firstTellingId || '') : ''"
                :data-ba-lane-after="s.plan.kind === 'card' ? (s.plan.nextTellingId || '') : ''"
            >
                <!-- 经过此格的连续水平轨（本格无卡但视角存活时贯通） -->
                <span
                    v-if="slotOccupant(col, s.plan) && !(s.plan.kind === 'card' && s.plan.laneIndex === col.laneIndex)"
                    class="sbahl-rail-line"
                    aria-hidden="true"
                />

                <!-- 本视角道的讲述卡（严格等宽 228px，缺省收起，点击可单卡展开/收起） -->
                <template v-if="s.plan.kind === 'card' && s.plan.laneIndex === col.laneIndex">
                    <span v-if="!lifecycles.get(s.plan.card.key)?.isDebut" class="sbahl-rail-stub is-left" aria-hidden="true" />
                    <span v-if="!lifecycles.get(s.plan.card.key)?.isRetire" class="sbahl-rail-stub is-right" aria-hidden="true" />
                    <span v-if="lifecycleLabel(s.plan.card)" class="sbahl-lifecycle-tag" aria-hidden="true">{{ lifecycleLabel(s.plan.card) }}</span>
                    <div class="sbahl-card-wrap">
                        <StoryBeatArrangeCard
                            :card="s.plan.card"
                            :decor="decor.cards.get(s.plan.card.key)!"
                            :row-decors="decor.rows"
                            :index-in-chapter="s.plan.cardIndex"
                            :selected-kind="sel?.kind === 'telling' || sel?.kind === 'card' ? sel.kind : null"
                            :selected-id="sel?.kind === 'telling' || sel?.kind === 'card' ? sel.id : null"
                            :kbd-mode="kbdMode"
                            :tab-stop-kind="canvasTabStop?.kind === 'telling' || canvasTabStop?.kind === 'card' ? canvasTabStop.kind : null"
                            :tab-stop-id="canvasTabStop?.kind === 'telling' || canvasTabStop?.kind === 'card' ? canvasTabStop.id : null"
                            :hole-ids="holeIds"
                            :lifted-ids="liftedIds"
                            :recent-ids="recentIds"
                            :prev-link="continuations.prevByCardKey.get(s.plan.card.key) ?? null"
                            :next-link="continuations.nextByCardKey.get(s.plan.card.key) ?? null"
                            :scene-untold="s.plan.card.sceneId ? (sceneUntoldMap.get(s.plan.card.sceneId) ?? EMPTY_UNTOLD) : EMPTY_UNTOLD"
                            :untold-expanded="expandedUntoldCards.has(s.plan.card.key)"
                            in-lane-mode
                            :collapsed="!isCardExpanded(s.plan.card.key)"
                            :hide-pov="col.occupants.length <= 1 && !headerOf(col).span.isSynthetic"
                            :thread-matched="isCardThreadMatched(s.plan.card.key)"
                            :thread-dimmed="isCardThreadDimmed(s.plan.card.key)"
                            :thread-hue="threadHue"
                            :pov-dimmed="isCardPovDimmed(s.plan.card)"
                            @select-card="(id) => emit('select-card', id)"
                            @select-row="(id) => emit('select-row', id)"
                            @open-edit="(id, asCard) => emit('open-edit', id, asCard)"
                            @context-card="(p) => emit('context-card', p)"
                            @context-row="(p) => emit('context-row', p)"
                            @toggle-break="(id) => emit('toggle-break', id)"
                            @go-elsewhere="(id) => emit('go-elsewhere', id)"
                            @jump-link="(l) => emit('jump-link', l)"
                            @toggle-untold="(k) => emit('toggle-untold', k)"
                            @tell-untold="(p) => emit('tell-untold', p)"
                            @toggle-expand="(k) => emit('toggle-expand', k)"
                        />
                    </div>
                </template>
            </div>

            <!-- 右虚拟占位单元格 -->
            <div
                v-if="gridPlan.rightSpacerCol !== null"
                class="sbahl-spacer-cell"
                :style="{gridColumn: gridPlan.rightSpacerCol, gridRow: baseRowOffset + rowIdx}"
                aria-hidden="true"
            />
        </template>

        <!-- 底部纵向虚拟占位行 -->
        <div
            v-if="visibleLanePlan.bottomSpacerH > 0"
            class="sbahl-v-spacer"
            :style="{
                gridColumn: `1 / ${gridPlan.totalCols + 1}`,
                gridRow: baseRowOffset + visibleColumns.length,
                height: `${visibleLanePlan.bottomSpacerH}px`,
            }"
            aria-hidden="true"
        />

        <!-- 右侧末尾「新增章」列 -->
        <div
            class="sbahl-tail-col"
            :style="{gridColumn: gridPlan.tailCol, gridRow: `2 / ${Math.max(3, totalGridRows)}`}"
            data-ba-add
        >
            <Button
                size="sm"
                variant="ghost"
                focus-ring="inset"
                icon-class="i-lucide-plus"
                class="sbahl-tail-btn"
                @click="emit('add-chapter', data.groups.at(-1)?.volume?.id ?? null)"
                >{{ bt("addChapter") }}</Button
            >
        </div>

        <!-- 跨道切镜圆角阶梯线 SVG（仅覆盖已挂章区间） -->
        <svg
            v-if="cutSvgBox.w > 0 && cutSvgBox.h > 0 && cutLines.length > 0"
            class="sbahl-cut-svg"
            :style="{left: `${cutSvgBox.left}px`, width: `${cutSvgBox.w}px`, height: `${cutSvgBox.h}px`}"
            :width="cutSvgBox.w"
            :height="cutSvgBox.h"
            :viewBox="`0 0 ${cutSvgBox.w} ${cutSvgBox.h}`"
            aria-hidden="true"
        >
            <defs>
                <marker :id="arrowId" viewBox="0 0 8 8" refX="6.2" refY="4" markerWidth="5.5" markerHeight="5.5" orient="auto">
                    <path d="M 1.2 1.2 L 6.4 4 L 1.2 6.8 z" fill="var(--text-muted)" />
                </marker>
                <marker :id="focusArrowId" viewBox="0 0 8 8" refX="6.2" refY="4" markerWidth="5.5" markerHeight="5.5" orient="auto">
                    <path d="M 1.2 1.2 L 6.4 4 L 1.2 6.8 z" fill="var(--accent-main)" />
                </marker>
            </defs>
            <g v-for="line in cutLines" :key="line.key" :class="{'is-dim': line.isDimmed}">
                <path :d="line.d" class="sbahl-cut-casing" fill="none" />
                <path
                    :d="line.d"
                    class="sbahl-cut-stroke"
                    :class="{'is-cross-ch': line.isCrossChapter, 'is-focused': line.isFocused}"
                    fill="none"
                    :stroke="line.isFocused ? 'var(--accent-main)' : 'var(--border-strong)'"
                    :marker-end="line.isFocused ? `url(#${focusArrowId})` : `url(#${arrowId})`"
                />
            </g>
        </svg>
    </div>
</template>

<style scoped>
.sbahl-grid {
    position: relative;
    display: grid;
    grid-auto-rows: minmax(86px, auto);
    grid-template-rows: auto;
    width: max-content;
    min-width: 100%;
    padding-bottom: 84px;
}

.sbahl-num {
    font-variant-numeric: tabular-nums;
}

/* 左上角双向吸顶标题 */
.sbahl-corner {
    position: sticky;
    left: 0;
    top: 0;
    z-index: 22;
    grid-column: 1;
    grid-row: 1;
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 6px;
    padding: 8px 12px;
    background-color: var(--bg-main);
    background-image: linear-gradient(
        color-mix(in srgb, var(--bg-panel) 28%, transparent),
        color-mix(in srgb, var(--bg-panel) 28%, transparent)
    );
    border-right: var(--border-w) solid var(--divider);
    border-bottom: var(--border-w) solid var(--divider);
    user-select: none;
}

.sbahl-corner-label {
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
}

.sbahl-corner-count {
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.sbahl-edge-head {
    position: sticky;
    top: 0;
    z-index: 12;
    background-color: var(--bg-main);
    background-image: linear-gradient(
        color-mix(in srgb, var(--bg-panel) 28%, transparent),
        color-mix(in srgb, var(--bg-panel) 28%, transparent)
    );
    border-bottom: var(--border-w) solid var(--divider);
}

/* 顶部章分段头（选中样式 A：2px 同心强调框 + 浅强调底） */
.sbahl-ch-head {
    position: sticky;
    top: 0;
    z-index: 14;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 2px;
    min-width: 0;
    padding: 5px 6px 6px 8px;
    background-color: var(--bg-main);
    background-image: linear-gradient(
        color-mix(in srgb, var(--bg-panel) 28%, transparent),
        color-mix(in srgb, var(--bg-panel) 28%, transparent)
    );
    border-bottom: var(--border-w) solid var(--divider);
    outline: none;
    cursor: pointer;
    user-select: none;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.sbahl-ch-head::after {
    content: "";
    position: absolute;
    inset: 0;
    box-shadow: inset 0 0 0 0 transparent;
    pointer-events: none;
    z-index: 3;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

.sbahl-ch-head:hover {
    background-color: var(--bg-subtle);
}

.sbahl-ch-head.is-current:not(.is-head-selected):not(.is-drop-target) {
    border-bottom-color: var(--border-strong);
}

.sbahl-ch-head.is-head-selected:not(.is-drop-target) {
    background-color: color-mix(in srgb, var(--accent-main) 11%, var(--bg-panel));
    background-image: none;
    border-bottom-color: var(--accent-main);
}

.sbahl-ch-head.is-head-selected:not(.is-drop-target)::after {
    box-shadow: inset 0 0 0 2px var(--accent-main);
}

.sbahl-ch-head.is-head-selected.is-kbd:not(.is-drop-target)::after,
.sbahl-ch-head.is-head-selected:focus-visible::after {
    box-shadow:
        inset 0 0 0 2px var(--accent-main),
        0 0 0 3px color-mix(in srgb, var(--accent-main) 26%, transparent);
}

.sbahl-ch-head.is-drop-target {
    background-color: var(--bg-main);
    background-image: linear-gradient(var(--drop-area-fill), var(--drop-area-fill));
    border-bottom-color: var(--drop-area-border);
}

.sbahl-vol-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    height: 16px;
    min-width: 0;
    white-space: nowrap;
}

.sbahl-vol-tag {
    position: sticky;
    left: 224px;
    display: inline-flex;
    align-items: baseline;
    gap: 5px;
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
}

.sbahl-vol-label {
    font-size: var(--text-2xs);
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
    flex-shrink: 0;
}

.sbahl-vol-title {
    font-family: var(--font-display);
    font-size: var(--text-2xs);
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
}

.sbahl-vol-ghost {
    position: sticky;
    left: 224px;
    font-size: var(--text-2xs);
    color: color-mix(in srgb, var(--text-muted) 58%, transparent);
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
}

.sbahl-ch-world {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    padding: 0 5px;
    height: 16px;
    border-radius: var(--radius-inline);
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
}

.sbahl-ch-world-ico {
    width: 10px;
    height: 10px;
    opacity: 0.78;
}

.sbahl-ch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    min-width: 0;
    min-height: 24px;
}

.sbahl-ch-main {
    position: sticky;
    left: 224px;
    flex: 0 1 auto;
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    max-width: calc(100% - 52px);
}

.sbahl-ch-ops {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
}

.sbahl-ch-badge {
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
    white-space: nowrap;
    flex-shrink: 0;
}

.sbahl-ch-head.is-head-selected .sbahl-ch-badge {
    color: var(--accent-text);
}

.sbahl-ch-title {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
}

.sbahl-ch-title.is-empty {
    font-family: var(--font-ui);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.sbahl-now-tag {
    display: inline-flex;
    align-items: center;
    height: 17px;
    padding: 0 5px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    flex-shrink: 0;
}

.sbahl-pending-tag {
    display: inline-flex;
    align-items: center;
    height: 17px;
    padding: 0 5px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--status-warning) 16%, transparent);
    color: var(--status-warning);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    flex-shrink: 0;
}

.sbahl-ch-head.is-head-selected .sbahl-now-tag {
    background: color-mix(in srgb, var(--accent-main) 14%, transparent);
    color: var(--accent-text);
}

.sbahl-ch-stat {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    white-space: nowrap;
    flex-shrink: 0;
}

.sbahl-rename-wrap {
    display: block;
    flex: 1 1 0;
    min-width: 60px;
    margin-inline: 8px 4px;
}

.sbahl-rename {
    min-width: 0;
}

.sbahl-gap-head {
    position: sticky;
    top: 0;
    z-index: 12;
    background: color-mix(in srgb, var(--bg-main) 96%, var(--bg-panel));
    border-bottom: var(--border-w) solid var(--divider);
}

.sbahl-gap-head::after {
    content: "";
    position: absolute;
    left: 50%;
    top: 10px;
    bottom: 6px;
    width: var(--border-w);
    background: var(--divider);
    transform: translateX(-50%);
}

.sbahl-gap-head.is-vol-divider::after {
    width: 2px;
    background: var(--border-strong);
}

/* 左侧吸顶视角行头 */
.sbahl-row-head {
    position: sticky;
    left: 0;
    z-index: 16;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 2px;
    padding: 8px 4px 8px 8px;
    background-color: var(--bg-main);
    background-image: linear-gradient(
        color-mix(in srgb, var(--bg-panel) 28%, transparent),
        color-mix(in srgb, var(--bg-panel) 28%, transparent)
    );
    border-right: var(--border-w) solid var(--divider);
    border-bottom: var(--border-w) solid var(--divider);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.sbahl-row-head > * {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.sbahl-row-head.is-focused,
.sbahl-row-head.is-editing {
    background-color: var(--bg-panel);
    background-image: linear-gradient(
        color-mix(in srgb, var(--lane-hue) 10%, transparent),
        color-mix(in srgb, var(--lane-hue) 10%, transparent)
    );
}

.sbahl-row-head.is-dimmed > * {
    opacity: 0.46;
}

.sbahl-row-head.is-retired .sbahl-row-name {
    color: var(--text-secondary);
}

.sbahl-row-main {
    flex: 1 1 0;
    min-width: 0;
    height: auto;
    min-height: 36px;
    justify-content: flex-start;
    padding: 3px 4px;
    gap: 7px;
    text-align: left;
}

.sbahl-row-ops {
    display: inline-flex;
    align-items: center;
    gap: 1px;
    flex-shrink: 0;
}

.sbahl-row-op {
    opacity: 0.32;
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout);
}

.sbahl-row-head:hover .sbahl-row-op,
.sbahl-row-op:focus-visible,
.sbahl-row-op.is-pinned {
    opacity: 1;
}

.sbahl-row-op.is-pinned {
    color: var(--accent-text);
    background: var(--accent-bg);
}

.sbahl-row-dot {
    width: 8px;
    height: 8px;
    border-radius: var(--radius-pill);
    background: var(--lane-hue);
    flex-shrink: 0;
}

.sbahl-row-text {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
}

.sbahl-row-name-line {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
}

.sbahl-row-name {
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-main);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
}

.sbahl-row-badge {
    flex-shrink: 0;
    font-size: var(--text-2xs);
    font-weight: var(--weight-normal);
    line-height: 1.3;
    padding: 0 4px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-muted) 11%, transparent);
    color: var(--text-muted);
    white-space: nowrap;
}

.sbahl-row-sub {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: var(--weight-normal);
}

/* 单元格、虚拟占位与水平视角轨 */
.sbahl-spacer-cell {
    border-bottom: var(--border-w) solid var(--divider);
    pointer-events: none;
}

.sbahl-v-spacer {
    pointer-events: none;
}

.sbahl-cell {
    position: relative;
    display: flex;
    align-items: flex-start;
    padding: 12px 0;
    border-bottom: var(--border-w) solid var(--divider);
    min-width: 0;
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout);
}

.sbahl-cell.is-ch-selected {
    background: color-mix(in srgb, var(--accent-main) 2.5%, transparent);
}

.sbahl-cell.is-dimmed {
    opacity: 0.48;
}

.sbahl-cell.is-drop-cell {
    background: var(--drop-area-fill);
    outline: 1.5px dashed var(--drop-area-border);
    outline-offset: -3px;
}

.sbahl-card-wrap {
    position: relative;
    z-index: 2;
    width: 100%;
    min-width: 0;
}

.sbahl-rail-line {
    position: absolute;
    left: 0;
    right: 0;
    top: 32px;
    height: 1.5px;
    background: color-mix(in srgb, var(--lane-hue) 44%, var(--border-color));
    pointer-events: none;
    z-index: 1;
}

.sbahl-rail-stub {
    position: absolute;
    top: 32px;
    width: 10px;
    height: 1.5px;
    background: color-mix(in srgb, var(--lane-hue) 48%, var(--border-color));
    pointer-events: none;
    z-index: 1;
}

.sbahl-rail-stub.is-left {
    left: -6px;
}

.sbahl-rail-stub.is-right {
    right: -6px;
}

.sbahl-lifecycle-tag {
    position: absolute;
    top: 2px;
    left: 2px;
    z-index: 3;
    font-size: 10px;
    line-height: 1.25;
    padding: 0 4px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--lane-hue) 16%, var(--bg-panel));
    color: color-mix(in srgb, var(--lane-hue) 78%, var(--text-main));
    pointer-events: none;
}

.sbahl-gap-cell {
    position: relative;
    border-bottom: var(--border-w) solid var(--divider);
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.sbahl-gap-cell.is-dimmed {
    opacity: 0.22;
}

.sbahl-gap-cell.is-ch-boundary::before {
    content: "";
    position: absolute;
    left: 50%;
    top: 0;
    bottom: 0;
    width: var(--border-w);
    background: var(--divider);
    transform: translateX(-50%);
}

.sbahl-gap-cell.is-vol-divider::before {
    width: 2px;
    background: var(--border-strong);
}

.sbahl-tail-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-start;
    padding: 14px 8px;
    border-bottom: var(--border-w) solid var(--divider);
}

.sbahl-tail-btn {
    width: 100%;
    height: 40px;
    border: 1px dashed var(--border-color);
    border-radius: var(--radius-panel);
    color: var(--text-secondary);
}

/* 跨道阶梯切镜线 SVG */
.sbahl-cut-svg {
    position: absolute;
    top: 0;
    pointer-events: none;
    z-index: 4;
    overflow: visible;
}

.sbahl-cut-svg g {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.sbahl-cut-svg g.is-dim {
    opacity: 0.14;
}

.sbahl-cut-casing {
    stroke: var(--sba-canvas, var(--bg-main));
    stroke-width: 4;
    stroke-linecap: round;
    stroke-linejoin: round;
}

.sbahl-cut-stroke {
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition:
        stroke-width var(--motion-fast) var(--ease-layout),
        stroke var(--motion-fast) var(--ease-layout);
}

.sbahl-cut-stroke.is-cross-ch {
    stroke-dasharray: 4 3;
}

.sbahl-cut-stroke.is-focused {
    stroke-width: 2;
}

@media (prefers-reduced-motion: reduce) {
    .sbahl-ch-head,
    .sbahl-ch-head::after,
    .sbahl-row-head,
    .sbahl-row-head > *,
    .sbahl-row-op,
    .sbahl-cell,
    .sbahl-gap-cell,
    .sbahl-cut-svg g,
    .sbahl-cut-stroke {
        transition: none;
    }
}
</style>
