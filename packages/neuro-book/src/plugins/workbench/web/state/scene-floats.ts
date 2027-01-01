/**
 * 场景右侧视图浮着时停在哪（docs/specs/ui/workbench-shell.md 输出 46 的“右岛与浮窗”“不盖住正文与按钮”）。纯函数：只算呈现，不写摆法。
 *
 * 拖动、缩放过的窗停在记下的地方；没动过的按画布现算，窗口变了跟着变。主视图没动过时与没动过、展开着的搭子互不盖住：并排、上下各半或停到左边，稿纸
 * 给它让位。从它里面分出来的几面盖在稿纸上，稿纸不让：浮出来时从右侧往左错开，躲开正在写的那一行（`spotForPart`），之后就停在那里。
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
/** 分出来的一面没拉过大小时跟着内容长，最高到这里：盖在稿纸上，少盖几行。 */
export const PART_MAX_HEIGHT = 420;
const PART_MIN_HEIGHT = 96;
/** 几面一起浮出来时，后一扇往左、往下错开多少。 */
const PART_STEP = {x: 28, y: 48};
/** 窗头这么高：后浮出来的一扇在上面，不能压到前面哪一扇的这一条，不然那扇就拖不动了。 */
const PART_HEAD = 44;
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

type FloatPlacement = Pick<ScenePartPlacement, "position" | "size" | "card">;
/** 一栏至少按这么宽算卡片，右岛还没量到时不会得出零宽的窗。 */
const COLUMN_MIN_WIDTH = 200;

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
    /** 主视图停在右岛时里面多宽（收着时按再打开的宽）；没有右栏时没有。主视图自己浮着时不看它，看那扇窗。 */
    readonly column?: number | null;
    /** 底部面板开着时不往左侧目录上挪：放不下就留在右侧叠在面板上面。 */
    readonly avoidSidebar?: boolean;
}

export interface SceneFloatInput extends SceneFloatRoom {
    readonly placement: FloatPlacement;
}

export interface SceneFloatLayout {
    readonly rect: LayoutFloatRect;
    /** 搭子为了让开它此刻按多大画；null 是照自己的。 */
    readonly companionSize: CompanionSize | null;
    /** 稿纸从画布右边让出多宽；窗动过、或不用让时是 0。只算这扇窗与搭子合起来的，搭子单独的由外壳算。 */
    readonly reserve: number;
}

/** 主视图那一扇。 */
export function layoutSceneFloat(input: SceneFloatInput): SceneFloatLayout {
    const {area, placement, paperStart, corner, companion, zen} = input;
    const narrow = area.width < SCENE_NARROW_WIDTH;
    const width = narrow ? Math.max(0, area.width - NARROW_MARGIN * 2) : FLOAT_WIDTH;
    const height = (bottom: number): number => Math.max(0, Math.min(FLOAT_MAX_HEIGHT, area.height - FLOAT_TOP - bottom));
    if (placement.position !== null) {
        const size = {width: placement.size?.width ?? width, height: placement.size?.height ?? height(FLOAT_BOTTOM)};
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
    if (input.avoidSidebar === true) {
        const rightHeight = Math.max(FLOAT_MIN_HEIGHT, Math.min(FLOAT_MAX_HEIGHT, column - COMPANION_MIN_SIZE.height));
        return {rect: {x: area.width - COMPANION_END - COMPANION_DEFAULT_WIDTH, y: FLOAT_TOP, width: COMPANION_DEFAULT_WIDTH, height: rightHeight}, companionSize: {width: COMPANION_DEFAULT_WIDTH, height: COMPANION_MIN_SIZE.height}, reserve: companionReserve};
    }
    return {rect: besideTree({area, paperStart}), companionSize: null, reserve: companionReserve};
}

/** 停在左边：盖着左岛，收窄到不碰稿纸上的字（稿纸自己有页边）。 */
function besideTree({area, paperStart}: Pick<SceneFloatRoom, "area" | "paperStart">): LayoutFloatRect {
    const width = Math.max(FLOAT_MIN_WIDTH, Math.min(FLOAT_WIDTH, paperStart - NARROW_MARGIN * 2));
    return {x: NARROW_MARGIN, y: FLOAT_TOP, width, height: Math.max(0, Math.min(FLOAT_MAX_HEIGHT, area.height - FLOAT_TOP - FLOAT_BOTTOM))};
}

/** 稿面上要露着的一条（相对画布）：正在写的那一行。 */
export interface SceneClearBand {
    readonly top: number;
    readonly bottom: number;
}

export interface ScenePartSpotInput {
    readonly area: GridExtent;
    /** 内容自己多高（含窗头）；不知道时为 null，按最高的算。 */
    readonly fit: number | null;
    /** 已经分出来的几面：和它们错开，露得出头就行。 */
    readonly taken: ReadonlyArray<LayoutFloatRect>;
    /** 一点都不压的窗：浮着的主视图、展开的搭子。 */
    readonly avoid: ReadonlyArray<LayoutFloatRect>;
    readonly clear: SceneClearBand | null;
    /** 它叠着时多宽；不知道时没有。 */
    readonly width?: number | null;
}

/** 没拉过大小的一面多高：跟着内容，不高过上限，也不长到 `room` 外面。`card` 是用手拿出来的那张卡多高，窗照它来。 */
const partHeight = (fit: number | null, room: number, card?: number): number =>
    Math.max(Math.min(PART_MIN_HEIGHT, card ?? PART_MIN_HEIGHT, room), Math.min(fit ?? card ?? PART_MAX_HEIGHT, Math.max(PART_MAX_HEIGHT, card ?? 0), room));

/** 拿起来的卡能有多大：窗整扇要放得进画布，上下留一点；放不下才矮一些。 */
export const heldCardSize = (card: GridExtent, canvas: GridExtent): GridExtent => ({width: Math.min(card.width, canvas.width), height: Math.min(card.height, Math.max(0, canvas.height - NARROW_MARGIN * 2))});

/** 窄窗口里两列摆不开时，新的一扇最多搭住别人的头这么宽一截。 */
const PART_HEAD_LAP = 0.25;

/** 收矮以后至少还有这么高：放得下窗头与两三行。 */
const PART_SQUEEZED_HEIGHT = 200;

/**
 * 分出来的一面不是拖出来的（从菜单里浮出来）时停在哪：贴着画布右缘（右岛开着时就是岛的左边），右边被主视图或搭子占着就到它们左边；
 * 和别的几面错开，每一扇的头都露着；这一列错开不下了就到左边另起一列。不盖住正在写的那一行。哪里都放不下整扇窗时停到最宽裕的一段、
 * 收矮，那时 `size` 才有值。
 */
export function spotForPart({area, fit, taken, avoid, clear, width: wanted}: ScenePartSpotInput): Pick<ScenePartPlacement, "position" | "size"> {
    const width = Math.min(wanted ?? FLOAT_WIDTH, Math.max(0, area.width - NARROW_MARGIN * 2));
    const [top, bottom] = [FLOAT_TOP, area.height - FLOAT_BOTTOM];
    const height = partHeight(fit, Math.max(0, bottom - top));
    /** 已经排着的那一摞的左边：另起的一列。 */
    const beyond = Math.min(...taken.map((rect) => rect.x)) - FLOAT_GAP - width;
    const columns = [...new Set([area.width - FLOAT_END - width, ...avoid.map((rect) => rect.x - FLOAT_GAP - width), beyond, NARROW_MARGIN])].filter((x) => Number.isFinite(x) && x >= NARROW_MARGIN);
    const STEPS = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    const starts = columns.flatMap((x) => STEPS.map((step) => ({
        x: Math.max(NARROW_MARGIN, x - step * PART_STEP.x), y: Math.max(0, Math.min(top + step * PART_STEP.y, bottom - height)), width, height,
    })));
    /** 停在这里，已经排着的每扇窗的头各被压住多宽（占窗宽的几分之几）。没定下大小的窗跟着内容长，按长到最高算。 */
    const covered = (a: LayoutFloatRect): ReadonlyArray<number> => {
        const reach = a.y + (a.height === height ? PART_MAX_HEIGHT : a.height);
        return taken.filter((b) => a.y < b.y + PART_HEAD && b.y < reach)
            .map((b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) / b.width);
    };
    const total = (at: LayoutFloatRect): number => covered(at).reduce((sum, part) => sum + part, 0);
    /** 这一列里没被占着的几段。 */
    const gaps = (x: number): ReadonlyArray<readonly [number, number]> => {
        const blocked = [
            ...avoid.filter((rect) => rect.x < x + width + FLOAT_GAP && x < rect.x + rect.width + FLOAT_GAP).map((rect) => [rect.y, rect.y + rect.height] as const),
            ...(clear === null ? [] : [[clear.top, clear.bottom] as const]),
        ].sort((a, b) => a[0] - b[0]);
        let from = top;
        const free: Array<readonly [number, number]> = [];
        for (const [start, end] of blocked) {
            free.push([from, start - FLOAT_GAP]);
            from = Math.max(from, end + FLOAT_GAP);
        }
        return [...free, [from, bottom] as const];
    };
    const whole = starts.flatMap((at) => gaps(at.x)
        .filter(([from, to]) => to - from >= height)
        .map(([from, to]) => ({...at, y: Math.max(from, Math.min(at.y, to - height))}))
        .sort((a, b) => Math.abs(a.y - at.y) - Math.abs(b.y - at.y))
        .slice(0, 1));
    const squeezed = starts.flatMap((at) => gaps(at.x)
        .flatMap(([from, to]) => STEPS.map((step) => from + step * PART_STEP.y)
            .filter((y) => to - y >= Math.min(PART_SQUEEZED_HEIGHT, height))
            .map((y) => ({...at, y, height: Math.min(height, to - y)}))))
        .sort((a, b) => b.height - a.height);
    const roomy = [...whole, ...squeezed];
    // 先找一个头都不压的；没有就容许搭上边上一小截，头还认得出、拖得动；到处都太窄（窗口很矮）才挑压得最少的。
    const spot = [...roomy, ...starts].find((at) => total(at) === 0)
        ?? roomy.find((at) => covered(at).every((part) => part <= PART_HEAD_LAP))
        ?? roomy.reduce<LayoutFloatRect | undefined>((best, at) => (best === undefined || total(at) < total(best) ? at : best), undefined)
        ?? starts.at(-1)!;
    return {position: {x: spot.x, y: spot.y}, ...(spot.height === height ? {} : {size: {height: spot.height}})};
}

export interface SceneFloatLayouts extends Pick<SceneFloatLayout, "companionSize" | "reserve"> {
    /** 键是视图 id。 */
    readonly rects: Readonly<Record<string, LayoutFloatRect>>;
}

export interface SceneFloatWindow {
    readonly viewId: string;
    /** 从哪个主视图分出来的；主视图自己是 null。 */
    readonly from: string | null;
    readonly placement: FloatPlacement;
    /** 内容自己多高（含窗头）；视图没说时为 null。 */
    readonly fit?: number | null;
    /** 叠在主视图里时左右各缩进多少；没声明时没有。 */
    readonly inset?: number | undefined;
}

/** 分出来的一面叠着时多宽：浮窗没拉过宽时就是这么宽，几扇一起浮着也一样。不知道那一栏多宽、或没声明缩进时为 null。 */
export function stackedWidth(inset: number | undefined, column: number | null | undefined): number | null {
    return inset === undefined || column == null ? null : Math.max(COLUMN_MIN_WIDTH, column - inset * 2);
}

/**
 * 场景的几扇浮窗一起排。只有主视图让稿纸让位；分出来的几面整扇留在画布里：记下的地方放不下（窗口变小了）时往回挪、收矮，
 * 记着的不改，窗口变大又回到原处。`canvas` 是整块画布，`room.area` 不算右岛占的：窗可以拖到岛上面。
 */
export function layoutSceneFloats(windows: ReadonlyArray<SceneFloatWindow>, room: SceneFloatRoom, canvas: GridExtent = room.area): SceneFloatLayouts {
    const rects: Record<string, LayoutFloatRect> = {};
    let shared: Pick<SceneFloatLayout, "companionSize" | "reserve"> = {companionSize: null, reserve: 0};
    for (const {viewId, placement} of windows.filter(({from}) => from === null)) {
        const {rect, ...rest} = layoutSceneFloat({...room, placement});
        rects[viewId] = rect;
        shared = rest;
    }
    const avoid = Object.values(rects);
    const column = avoid[0]?.width ?? room.column;
    const parts = windows.filter(({from}) => from !== null);
    for (const {viewId, placement, fit = null, inset} of [...parts].sort((left, right) => Number(left.placement.position === null) - Number(right.placement.position === null))) {
        const {card} = placement;
        const natural = stackedWidth(inset, column) ?? card?.width ?? FLOAT_WIDTH;
        const {position, size} = placement.position === null ? spotForPart({area: room.area, fit, taken: Object.values(rects), avoid, clear: null, width: natural}) : placement;
        // 照卡片大小开的窗常常顶到画布底，留一条边。
        const edge = card !== undefined && size === undefined ? NARROW_MARGIN : 0;
        const [width, height] = [Math.min(size?.width ?? natural, canvas.width), size === undefined ? partHeight(fit, heldCardSize({width: 0, height: canvas.height}, canvas).height, card?.height) : Math.min(size.height, canvas.height)];
        rects[viewId] = {x: Math.max(0, Math.min(position!.x, canvas.width - width)), y: Math.max(0, Math.min(position!.y, canvas.height - height - edge)), width, height};
    }
    return {rects, ...shared};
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
    /** 底部面板开着时不往左侧目录上挪：留在右侧叠在面板上面。 */
    readonly avoidSidebar?: boolean;
}

/** 搭子最高到这里；盖住标签条时离画布顶留的空。 */
const COMPANION_HEIGHT = 640;
const COMPANION_TOP = 12;
/** 稿纸左边的页边：窗伸进来这么多还碰不到字。 */
const PAPER_MARGIN = 40;

/** 缺省的右下角：稿纸给搭子让位时它停在这里。 */
export function companionCorner(area: GridExtent, size: CompanionSize | null): LayoutFloatRect {
    const width = Math.min(size?.width ?? COMPANION_DEFAULT_WIDTH, Math.max(0, area.width - NARROW_MARGIN * 2));
    const height = Math.min(size?.height ?? COMPANION_HEIGHT, Math.max(0, area.height - COMPANION_BOTTOM - COMPANION_TOP));
    return {x: area.width - COMPANION_END - width, y: area.height - COMPANION_BOTTOM - height, width, height};
}

/**
 * 没拖动过的搭子停在哪：稿纸不给它让位时（开着右岛、或稿面上有分出来的窗）用。先是画布右下角，也就是右岛的左边；不盖住已有的窗与正在写的那一行，
 * 放不下就收矮、挪到那几扇窗的左边、最后停到左岛上面。作者缩放过的不收矮，哪里都放不下时回到右下角。
 */
export function spotForCompanion({area, paperStart, size, taken, clear, avoidSidebar = false}: CompanionSpotInput): LayoutFloatRect {
    const home = companionCorner(area, size);
    const {x: corner, width, height: wanted} = home;
    const bottom = area.height - COMPANION_BOTTOM;
    const least = size === null ? Math.min(COMPANION_MIN_SIZE.height, wanted) : wanted;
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
        ?? (!avoidSidebar && NARROW_MARGIN + onTree <= paperStart + PAPER_MARGIN ? fit(NARROW_MARGIN, onTree, taken, COMPANION_TOP) : null)
        ?? fit(corner, width, [], COMPANION_TOP)
        ?? home;
}

/** 拖浮窗时指针离画布右缘这么近算“停到右侧”（同一条 Spec 的“拖”）。 */
export const SCENE_DOCK_BAND = 72;
