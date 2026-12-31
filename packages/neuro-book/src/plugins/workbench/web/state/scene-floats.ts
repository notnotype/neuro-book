/**
 * 场景右侧视图浮着时停在哪（docs/specs/ui/workbench-shell.md 输出 46 的“右岛与浮窗”“不盖住正文与按钮”）。纯函数：只算呈现，不写摆法。
 *
 * 拖动、缩放过的窗停在记下的地方；没动过的按画布现算，窗口变了跟着变。没动过的窗与没动过、展开着的搭子互不盖住：并排、上下各半或停到左边。
 */

import type {GridExtent} from "@notnotype/nb-layout";
import type {LayoutFloatRect} from "@notnotype/nb-workbench-layout";

import {COMPANION_DEFAULT_WIDTH, COMPANION_MIN_SIZE} from "../../shared/companions";
import type {CompanionSize} from "../../shared/companions";
import type {ScenePartPlacement} from "./records";

/** 没动过的窗：宽、离画布右缘、离画布顶（让开标签条；禅模式里让开顶条）、最高。 */
const FLOAT_WIDTH = 368;
const FLOAT_MIN_WIDTH = 300;
const FLOAT_END = 16;
const FLOAT_TOP = 56;
const FLOAT_MAX_HEIGHT = 680;
/** 分出来的一面内容少，自己一扇时不用那么高，拖到稿纸上也少盖几行。 */
const PART_MAX_HEIGHT = 420;
const tallestOf = (from: string | null | undefined): number => (from == null ? FLOAT_MAX_HEIGHT : PART_MAX_HEIGHT);
/** 和搭子上下分时至少要这么高：放得下头、章名与一两条。 */
const FLOAT_MIN_HEIGHT = 240;
const FLOAT_BOTTOM = 16;
/** 两扇窗之间、窗与稿纸之间的空。 */
const FLOAT_GAP = 12;
/** 搭子的浮窗离窗口右边、底边多远：`FloatingShell` 的 `floatRight`、`floatBottom` 缺省。 */
const COMPANION_END = 22;
const COMPANION_BOTTOM = 18;
/** 两扇窗并排时稿纸至少还剩这么宽。 */
const PAPER_MIN_WIDTH = 480;
/** 窄于它就没有地方放右岛：右侧视图一律浮着，左右各留 `NARROW_MARGIN`，不再是固定宽。 */
export const SCENE_NARROW_WIDTH = 640;
const NARROW_MARGIN = 8;

const SCENE_FLOAT_PREFIX = "scene-float:";
/** 场景浮着的右侧视图那扇窗的面板 id：只在投影里有，不写进布局文档；跟着视图定，收起再开还是同一扇。 */
export const sceneFloatPanelId = (viewId: string): string => `${SCENE_FLOAT_PREFIX}${viewId}`;
export const isSceneFloatPanel = (panel: string): boolean => panel.startsWith(SCENE_FLOAT_PREFIX);
/** 场景的浮窗里是哪个视图；不是场景的浮窗时为 null。 */
export const sceneFloatViewOf = (panel: string): string | null => (isSceneFloatPanel(panel) ? panel.slice(SCENE_FLOAT_PREFIX.length) : null);

type FloatPlacement = Pick<ScenePartPlacement, "position" | "size">;

export interface SceneFloatRoom {
    /** 画布（布局树的区域），不算右岛占的。 */
    readonly area: GridExtent;
    /** 稿纸从画布左边哪里开始：左岛的宽，没有左岛时是 0。 */
    readonly paperStart: number;
    /** 右下角收着的搭子占的高，没有时是 0。 */
    readonly corner: number;
    /** 搭子此刻浮着、没拖动也没缩放过。 */
    readonly companion: boolean;
    /** 禅模式：稿纸在窗口正中，不为浮窗让位，所以不并排。 */
    readonly zen: boolean;
}

export interface SceneFloatInput extends SceneFloatRoom {
    readonly placement: FloatPlacement;
    /** 从哪个主视图分出来的；主视图自己是 null 或不写。 */
    readonly from?: string | null;
}

export interface SceneFloatLayout {
    readonly rect: LayoutFloatRect;
    /** 搭子为了让开它此刻按多大画；null 是照自己的。 */
    readonly companionSize: CompanionSize | null;
    /** 稿纸从画布右边让出多宽；窗动过、或不用让时是 0。只算这扇窗与搭子合起来的，搭子单独的由外壳算。 */
    readonly reserve: number;
}

export function layoutSceneFloat({area, placement, from, paperStart, corner, companion, zen}: SceneFloatInput): SceneFloatLayout {
    const tallest = tallestOf(from);
    const narrow = area.width < SCENE_NARROW_WIDTH;
    const width = narrow ? Math.max(0, area.width - NARROW_MARGIN * 2) : FLOAT_WIDTH;
    const height = (bottom: number): number => Math.max(0, Math.min(tallest, area.height - FLOAT_TOP - bottom));
    if (placement.position !== null) {
        const size = placement.size ?? {width, height: height(FLOAT_BOTTOM)};
        return {rect: {...placement.position, ...size}, companionSize: null, reserve: 0};
    }
    const end = narrow ? NARROW_MARGIN : FLOAT_END;
    const alone = {x: area.width - end - width, y: FLOAT_TOP, width, height: height(Math.max(FLOAT_BOTTOM, corner))};
    if (!companion || narrow) return {rect: alone, companionSize: null, reserve: width + end + FLOAT_GAP};

    const companionReserve = COMPANION_DEFAULT_WIDTH + COMPANION_END + FLOAT_GAP;
    const beside = area.width - companionReserve - width;
    if (!zen && beside - FLOAT_GAP - paperStart >= PAPER_MIN_WIDTH) {
        return {rect: {...alone, x: beside, height: height(FLOAT_BOTTOM)}, companionSize: null, reserve: area.width - beside + FLOAT_GAP};
    }
    const column = area.height - FLOAT_TOP - COMPANION_BOTTOM - FLOAT_GAP;
    const below = Math.max(COMPANION_MIN_SIZE.height, Math.ceil(column / 2));
    if (column - below >= FLOAT_MIN_HEIGHT) {
        // 右缘与搭子对齐：上下两扇是一列。
        return {rect: {x: area.width - COMPANION_END - COMPANION_DEFAULT_WIDTH, y: FLOAT_TOP, width: COMPANION_DEFAULT_WIDTH, height: column - below}, companionSize: {width: COMPANION_DEFAULT_WIDTH, height: below}, reserve: companionReserve};
    }
    return {rect: besideTree({area, paperStart}, tallest), companionSize: null, reserve: companionReserve};
}

/** 停在左边：盖着左岛，收窄到不碰稿纸上的字（稿纸自己有页边）。 */
function besideTree({area, paperStart}: Pick<SceneFloatRoom, "area" | "paperStart">, tallest: number): LayoutFloatRect {
    const width = Math.max(FLOAT_MIN_WIDTH, Math.min(FLOAT_WIDTH, paperStart - NARROW_MARGIN * 2));
    return {x: NARROW_MARGIN, y: FLOAT_TOP, width, height: Math.max(0, Math.min(tallest, area.height - FLOAT_TOP - FLOAT_BOTTOM))};
}

export interface SceneFloatLayouts extends Pick<SceneFloatLayout, "companionSize" | "reserve"> {
    /** 键是视图 id。 */
    readonly rects: Readonly<Record<string, LayoutFloatRect>>;
}

const overlaps = (a: LayoutFloatRect, b: LayoutFloatRect): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * 场景的几扇浮窗一起排，主视图在前（至多两扇）。动过的在记下的地方；没动过的第一扇照 `layoutSceneFloat`，第二扇和它在右边排成一列，
 * 右边放不下（列太矮、展开的搭子占着、或会盖住前一扇）时停到左边；前一扇已经在左边时两扇在左边排成一列。
 */
export function layoutSceneFloats(windows: ReadonlyArray<{readonly viewId: string; readonly from?: string | null; readonly placement: FloatPlacement}>, room: SceneFloatRoom): SceneFloatLayouts {
    const rects: Record<string, LayoutFloatRect> = {};
    let companionSize: CompanionSize | null = null;
    let reserve = 0;
    let first: string | null = null;
    for (const {viewId, from, placement} of [...windows].sort((left, right) => Number(left.placement.position === null) - Number(right.placement.position === null))) {
        const alone = layoutSceneFloat({...room, placement, from});
        if (placement.position !== null) {
            rects[viewId] = alone.rect;
            continue;
        }
        if (first === null && !Object.values(rects).some((rect) => overlaps(rect, alone.rect))) {
            first = viewId;
            rects[viewId] = alone.rect;
            companionSize = alone.companionSize;
            reserve = alone.reserve;
            continue;
        }
        // 前一扇停在哪一边，就先看那一边够不够分成上下两半。右边有展开的搭子时它已经占了一半；左边再没有别处可去，矮一些也分。
        const above = first === null ? undefined : rects[first];
        const onLeft = above?.x === NARROW_MARGIN;
        const half = Math.floor((room.area.height - FLOAT_TOP - Math.max(FLOAT_BOTTOM, onLeft ? 0 : room.corner) - FLOAT_GAP) / 2);
        if (first !== null && above !== undefined && (onLeft || (!room.companion && half >= FLOAT_MIN_HEIGHT))) {
            const height = Math.min(FLOAT_MAX_HEIGHT, half);
            rects[first] = {...above, height};
            rects[viewId] = {...above, y: FLOAT_TOP + height + FLOAT_GAP, height: Math.min(tallestOf(from), height)};
        } else {
            rects[viewId] = besideTree(room, tallestOf(from));
        }
    }
    return {rects, companionSize, reserve};
}

/** 稿面上要露着的一条（相对画布）：正在写的那一行。 */
export interface SceneClearBand {
    readonly top: number;
    readonly bottom: number;
}

export interface CompanionSpotInput {
    /** 画布，不算右岛占的。 */
    readonly area: GridExtent;
    readonly paperStart: number;
    /** 作者缩放过的大小；没有时按缺省，放不下就收矮。 */
    readonly size: CompanionSize | null;
    /** 已经摆着的浮窗。 */
    readonly taken: ReadonlyArray<LayoutFloatRect>;
    readonly clear: SceneClearBand | null;
}

/** 搭子最高到这里；盖住标签条时离画布顶留的空。 */
const COMPANION_HEIGHT = 640;
const COMPANION_TOP = 12;
/** 稿纸左边的页边：窗伸进来这么多还碰不到字。 */
const PAPER_MARGIN = 40;

/**
 * 没拖动过的搭子停在哪：稿纸不给它让位时（开着右岛、或稿面上有分出来的窗）用。先是画布右下角，也就是右岛的左边；不盖住已有的窗与正在写的那一行，
 * 放不下就收矮、挪到那几扇窗的左边、最后停到左岛上面。作者缩放过的不收矮，哪里都放不下时回到右下角。
 */
export function spotForCompanion({area, paperStart, size, taken, clear}: CompanionSpotInput): LayoutFloatRect {
    const width = Math.min(size?.width ?? COMPANION_DEFAULT_WIDTH, Math.max(0, area.width - NARROW_MARGIN * 2));
    const bottom = area.height - COMPANION_BOTTOM;
    const wanted = Math.min(size?.height ?? COMPANION_HEIGHT, Math.max(0, bottom - COMPANION_TOP));
    const least = size === null ? Math.min(COMPANION_MIN_SIZE.height, wanted) : wanted;
    const corner = area.width - COMPANION_END - width;
    const beside = Math.min(area.width, ...taken.map((rect) => rect.x)) - FLOAT_GAP - width;
    const onTree = size === null ? Math.max(COMPANION_MIN_SIZE.width, Math.min(width, paperStart - NARROW_MARGIN * 2)) : width;
    const fit = (x: number, span: number, avoid: ReadonlyArray<LayoutFloatRect>, top: number = FLOAT_TOP): LayoutFloatRect | null => {
        const blocked = [
            ...avoid.filter((rect) => rect.x < x + span + FLOAT_GAP && x < rect.x + rect.width + FLOAT_GAP).map((rect) => [rect.y, rect.y + rect.height] as const),
            ...(clear === null || x + span <= paperStart + PAPER_MARGIN ? [] : [[clear.top, clear.bottom] as const]),
        ].sort((a, b) => b[1] - a[1]);
        // 从下往上找第一段够高的空。
        let floor = bottom;
        for (const [from, to] of [...blocked, [-Infinity, top - FLOAT_GAP] as const]) {
            const room = floor - Math.max(top, to + FLOAT_GAP);
            if (room >= least) return {x, y: floor - Math.min(wanted, room), width: span, height: Math.min(wanted, room)};
            floor = Math.min(floor, from - FLOAT_GAP);
        }
        return null;
    };
    return fit(corner, width, taken)
        ?? (beside >= paperStart ? fit(beside, width, taken) : null)
        // 标签条下面放不下时才盖住标签条。
        ?? fit(corner, width, taken, COMPANION_TOP)
        ?? (NARROW_MARGIN + onTree <= paperStart + PAPER_MARGIN ? fit(NARROW_MARGIN, onTree, taken, COMPANION_TOP) : null)
        ?? fit(corner, width, [], COMPANION_TOP)
        ?? {x: corner, y: bottom - wanted, width, height: wanted};
}

/** 拖浮窗时指针离画布右缘这么近算“停到右侧”（同一条 Spec 的“拖”）。 */
export const SCENE_DOCK_BAND = 72;
