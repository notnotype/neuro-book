/**
 * 场景右侧视图浮着时停在哪（docs/specs/ui/workbench-shell.md 输出 46 的“右岛与浮窗”“不盖住正文与按钮”）。纯函数：只算呈现，不写摆法。
 *
 * 拖动、缩放过的窗停在记下的地方；没动过的按画布现算，窗口变了跟着变。没动过的窗与没动过、展开着的搭子互不盖住：并排、上下各半或停到左边。
 */

import type {GridExtent} from "@notnotype/nb-layout";
import type {LayoutFloatRect} from "@notnotype/nb-workbench-layout";

import {COMPANION_DEFAULT_WIDTH, COMPANION_MIN_SIZE} from "../../shared/companions";
import type {CompanionSize} from "../../shared/companions";
import type {SceneArrangement} from "./records";

/** 没动过的窗：宽、离画布右缘、离画布顶（让开标签条；禅模式里让开顶条）、最高。 */
const FLOAT_WIDTH = 368;
const FLOAT_MIN_WIDTH = 300;
const FLOAT_END = 16;
const FLOAT_TOP = 56;
const FLOAT_MAX_HEIGHT = 680;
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

export interface SceneFloatInput {
    /** 画布（布局树的区域）。 */
    readonly area: GridExtent;
    readonly placement: SceneArrangement["aux"];
    /** 稿纸从画布左边哪里开始：左岛的宽，没有左岛时是 0。 */
    readonly paperStart: number;
    /** 右下角收着的搭子占的高，没有时是 0。 */
    readonly corner: number;
    /** 搭子此刻浮着、没拖动也没缩放过。 */
    readonly companion: boolean;
    /** 禅模式：稿纸在窗口正中，不为浮窗让位，所以不并排。 */
    readonly zen: boolean;
}

export interface SceneFloatLayout {
    readonly rect: LayoutFloatRect;
    /** 搭子为了让开它此刻按多大画；null 是照自己的。 */
    readonly companionSize: CompanionSize | null;
    /** 稿纸从画布右边让出多宽；窗动过、或不用让时是 0。只算这扇窗与搭子合起来的，搭子单独的由外壳算。 */
    readonly reserve: number;
}

export function layoutSceneFloat({area, placement, paperStart, corner, companion, zen}: SceneFloatInput): SceneFloatLayout {
    const narrow = area.width < SCENE_NARROW_WIDTH;
    const width = narrow ? Math.max(0, area.width - NARROW_MARGIN * 2) : FLOAT_WIDTH;
    const height = (bottom: number): number => Math.max(0, Math.min(FLOAT_MAX_HEIGHT, area.height - FLOAT_TOP - bottom));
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
    // 盖着左岛，收窄到不碰稿纸上的字（稿纸自己有页边）。
    return {rect: {x: NARROW_MARGIN, y: FLOAT_TOP, width: Math.max(FLOAT_MIN_WIDTH, Math.min(width, paperStart - NARROW_MARGIN * 2)), height: height(FLOAT_BOTTOM)}, companionSize: null, reserve: companionReserve};
}

/** 拖浮窗时指针离画布右缘这么近算“停到右侧”（同一条 Spec 的“拖”）。 */
export const SCENE_DOCK_BAND = 72;
