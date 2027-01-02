/**
 * 星璃悬浮球（Floating Orb）的纯几何、贴边吸附、碰撞自动让位与本地持久化逻辑。
 *
 * 与 `WritingCompanion.vue` 分离：所有坐标计算与持久化均可脱离真实浏览器布局确定性单测。
 */

import type {AvoidRect} from "nbook/shared/floating-avoid";

export type OrbSide = "left" | "right";

export interface OrbPlacement {
    readonly side: OrbSide;
    /** 在安全垂直范围内的相对比例（0 = 顶缘，1 = 底缘）。 */
    readonly yRatio: number;
}

export interface OrbSize {
    readonly width: number;
    readonly height: number;
}

export interface OrbInsets {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
}

export interface OrbViewport {
    readonly width: number;
    readonly height: number;
}

export interface OrbBounds {
    readonly minX: number;
    readonly maxX: number;
    readonly minY: number;
    readonly maxY: number;
}

export interface OrbResolvedPosition {
    readonly x: number;
    readonly y: number;
    readonly side: OrbSide;
    /** 是否因与避让区重叠而自动让位。 */
    readonly yielded: boolean;
    /** 是否仍停在默认右下角附近（供工作台判断右下角通知/浮钮是否需要让位）。 */
    readonly bottomCorner: boolean;
}

export type OrbStorage = Pick<Storage, "getItem" | "setItem">;

/** 悬浮球本地持久化键名（独立 key，仅保存吸附边与相对垂直比例）。 */
export const ORB_STORAGE_KEY = "nbook.agent.companion-orb.v1";

/** 悬浮球贴边安全距（与 `FloatingShell` 的 `collapsedOffset` 一致，默认右下角 0 偏移）。 */
export const ORB_EDGE = 18;
/** 区分点击与拖拽的指针移动阈值（px）。 */
export const ORB_DRAG_THRESHOLD = 5;
/** 碰撞判定时给悬浮球四周附加的缓冲距（px）。 */
export const ORB_AVOID_BUFFER = 12;
/** 自动让位时悬浮球与轻舱边缘保持的安全间距（px）。 */
export const ORB_YIELD_GAP = 14;
/** 尚未量到真实 DOM 尺寸时的默认圆框直径（px）。 */
export const ORB_FALLBACK_SIZE = 50;

export const DEFAULT_ORB_PLACEMENT: OrbPlacement = {side: "right", yRatio: 1};

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
const clamp01 = (value: number): number => clamp(value, 0, 1);

/** 从本地存储读取用户上次拖定的落位；读不到或数据非法时回到默认右下角。 */
export function loadOrbPlacement(storage: OrbStorage | null): OrbPlacement {
    if (storage === null) return DEFAULT_ORB_PLACEMENT;
    try {
        const raw = storage.getItem(ORB_STORAGE_KEY);
        if (raw === null || raw === "") return DEFAULT_ORB_PLACEMENT;
        const parsed = JSON.parse(raw) as unknown;
        if (typeof parsed !== "object" || parsed === null) return DEFAULT_ORB_PLACEMENT;
        const side = (parsed as {side?: unknown}).side;
        const yRatio = (parsed as {yRatio?: unknown}).yRatio;
        if ((side !== "left" && side !== "right") || typeof yRatio !== "number" || !Number.isFinite(yRatio)) {
            return DEFAULT_ORB_PLACEMENT;
        }
        return {side, yRatio: clamp01(yRatio)};
    } catch {
        return DEFAULT_ORB_PLACEMENT;
    }
}

/** 将用户手动拖定的吸附边与垂直比例写入本地存储。 */
export function saveOrbPlacement(placement: OrbPlacement, storage: OrbStorage | null): void {
    if (storage === null) return;
    try {
        const payload: OrbPlacement = {
            side: placement.side,
            yRatio: Math.round(clamp01(placement.yRatio) * 10000) / 10000,
        };
        storage.setItem(ORB_STORAGE_KEY, JSON.stringify(payload));
    } catch {
        // 隐私模式或配额受限时静默退化为内存态，不影响拖拽体验。
    }
}

/**
 * 计算悬浮球在当前视口与宿主编辑区/舞台安全内距下的合法左上角坐标范围。
 * 窄屏下左右或上下挤在一起时仍严格钳制在视口安全距内，绝不逃出可视区。
 */
export function computeOrbBounds(viewport: OrbViewport, size: OrbSize, insets: OrbInsets, edge = ORB_EDGE): OrbBounds {
    const vpW = Math.max(size.width + edge * 2, viewport.width);
    const vpH = Math.max(size.height + edge * 2, viewport.height);
    const vpMinX = edge;
    const vpMaxX = Math.max(vpMinX, vpW - size.width - edge);
    const vpMinY = edge;
    const vpMaxY = Math.max(vpMinY, vpH - size.height - edge);

    const rawMinX = Math.max(vpMinX, Math.max(0, insets.left) + edge);
    const rawMaxX = Math.min(vpMaxX, vpW - Math.max(0, insets.right) - size.width - edge);
    const minX = rawMinX <= rawMaxX ? Math.round(rawMinX) : Math.round(clamp(rawMaxX, vpMinX, vpMaxX));
    const maxX = rawMinX <= rawMaxX ? Math.round(rawMaxX) : minX;

    const rawMinY = Math.max(vpMinY, Math.max(0, insets.top) + edge);
    const rawMaxY = Math.min(vpMaxY, vpH - Math.max(0, insets.bottom) - size.height - edge);
    const minY = rawMinY <= rawMaxY ? Math.round(rawMinY) : Math.round(clamp(rawMaxY, vpMinY, vpMaxY));
    const maxY = rawMinY <= rawMaxY ? Math.round(rawMaxY) : minY;

    return {minX, maxX, minY, maxY};
}

/** 拖动过程中将圆框坐标实时钳制在宿主舞台安全边界内。 */
export function clampOrbPoint(x: number, y: number, bounds: OrbBounds): {readonly x: number; readonly y: number} {
    return {
        x: Math.round(clamp(x, bounds.minX, bounds.maxX)),
        y: Math.round(clamp(y, bounds.minY, bounds.maxY)),
    };
}

/** 松手后吸附到最近的左/右边缘，并计算相对安全垂直范围的 `yRatio`。 */
export function snapOrbPlacement(x: number, y: number, size: OrbSize, bounds: OrbBounds): OrbPlacement {
    const clamped = clampOrbPoint(x, y, bounds);
    const midX = (bounds.minX + bounds.maxX) / 2;
    const side: OrbSide = clamped.x <= midX ? "left" : "right";
    const spanY = bounds.maxY - bounds.minY;
    const yRatio = spanY > 0 ? clamp01((clamped.y - bounds.minY) / spanY) : 1;
    // size 保留在签名里，确保后续按中心点扩展时不破坏调用方。
    void size;
    return {side, yRatio};
}

/** 判断圆框（附带 `buffer` 缓冲距）是否与避让矩形重叠。 */
export function overlapsAvoidZone(x: number, y: number, size: OrbSize, zone: AvoidRect, buffer = ORB_AVOID_BUFFER): boolean {
    if (zone.width <= 0 || zone.height <= 0) return false;
    return (
        x < zone.left + zone.width + buffer
        && x + size.width > zone.left - buffer
        && y < zone.top + zone.height + buffer
        && y + size.height > zone.top - buffer
    );
}

function hitsAny(x: number, y: number, size: OrbSize, zones: ReadonlyArray<AvoidRect>, buffer: number): boolean {
    return zones.some((zone) => overlapsAvoidZone(x, y, size, zone, buffer));
}

function trySlideUp(x: number, startY: number, size: OrbSize, bounds: OrbBounds, zones: ReadonlyArray<AvoidRect>, buffer: number, gap: number): number | null {
    let candidate = startY;
    for (let step = 0; step < zones.length + 2; step += 1) {
        const hit = zones.filter((zone) => overlapsAvoidZone(x, candidate, size, zone, buffer));
        if (hit.length === 0) return candidate >= bounds.minY && candidate <= bounds.maxY ? Math.round(candidate) : null;
        const minTop = Math.min(...hit.map((zone) => zone.top));
        const next = Math.round(minTop - gap - size.height);
        if (next >= candidate || next < bounds.minY) return null;
        candidate = next;
    }
    return null;
}

function trySlideDown(x: number, startY: number, size: OrbSize, bounds: OrbBounds, zones: ReadonlyArray<AvoidRect>, buffer: number, gap: number): number | null {
    let candidate = startY;
    for (let step = 0; step < zones.length + 2; step += 1) {
        const hit = zones.filter((zone) => overlapsAvoidZone(x, candidate, size, zone, buffer));
        if (hit.length === 0) return candidate >= bounds.minY && candidate <= bounds.maxY ? Math.round(candidate) : null;
        const maxBottom = Math.max(...hit.map((zone) => zone.top + zone.height));
        const next = Math.round(maxBottom + gap);
        if (next <= candidate || next > bounds.maxY) return null;
        candidate = next;
    }
    return null;
}

/**
 * 计算悬浮球最终渲染位置：
 * 1. 先按用户的 `placement`（吸附边 + `yRatio`）算出理想落位；
 * 2. 若与任何避让区（含 12px 缓冲距）不重叠，直接停在用户原位；
 * 3. 若重叠，优先沿当前吸附边向上滑至避让区顶缘上方 14px 安全处；
 * 4. 若上方空间不足，依次尝试沿当前边向下、或滑向无遮挡的另一侧边（同高 / 上方 / 下方）；
 * 5. 极端矮窄窗口下退化到零重叠最近角或当前边顶角，始终保证绝不逃出可视区。
 */
export function resolveOrbPosition(
    placement: OrbPlacement,
    size: OrbSize,
    bounds: OrbBounds,
    avoidZones: ReadonlyArray<AvoidRect>,
    options: {readonly buffer?: number; readonly yieldGap?: number} = {},
): OrbResolvedPosition {
    const buffer = options.buffer ?? ORB_AVOID_BUFFER;
    const yieldGap = options.yieldGap ?? ORB_YIELD_GAP;
    const activeZones = avoidZones.filter((zone) => zone.width > 0 && zone.height > 0);

    const restX = placement.side === "left" ? bounds.minX : bounds.maxX;
    const restY = Math.round(bounds.minY + clamp01(placement.yRatio) * Math.max(0, bounds.maxY - bounds.minY));
    const isBottomCorner = (side: OrbSide, y: number): boolean => side === "right" && bounds.maxY - y <= 24;

    if (activeZones.length === 0 || !hitsAny(restX, restY, size, activeZones, buffer)) {
        return {
            x: restX,
            y: restY,
            side: placement.side,
            yielded: false,
            bottomCorner: isBottomCorner(placement.side, restY),
        };
    }

    // 1. 优先沿当前吸附边向上平滑让位至轻舱顶缘上方 yieldGap（14px）。
    const upSame = trySlideUp(restX, restY, size, bounds, activeZones, buffer, yieldGap);
    if (upSame !== null) {
        return {x: restX, y: upSame, side: placement.side, yielded: true, bottomCorner: isBottomCorner(placement.side, upSame)};
    }

    // 2. 尝试沿当前边向下（例如避让区悬停在顶部或中部）。
    const downSame = trySlideDown(restX, restY, size, bounds, activeZones, buffer, yieldGap);
    if (downSame !== null) {
        return {x: restX, y: downSame, side: placement.side, yielded: true, bottomCorner: isBottomCorner(placement.side, downSame)};
    }

    // 3. 上方与下方空间均不足：滑向无遮挡的另一侧边。
    const otherSide: OrbSide = placement.side === "left" ? "right" : "left";
    const otherX = otherSide === "left" ? bounds.minX : bounds.maxX;
    if (otherX !== restX) {
        if (!hitsAny(otherX, restY, size, activeZones, buffer)) {
            return {x: otherX, y: restY, side: otherSide, yielded: true, bottomCorner: isBottomCorner(otherSide, restY)};
        }
        const upOther = trySlideUp(otherX, restY, size, bounds, activeZones, buffer, yieldGap);
        if (upOther !== null) {
            return {x: otherX, y: upOther, side: otherSide, yielded: true, bottomCorner: isBottomCorner(otherSide, upOther)};
        }
        const downOther = trySlideDown(otherX, restY, size, bounds, activeZones, buffer, yieldGap);
        if (downOther !== null) {
            return {x: otherX, y: downOther, side: otherSide, yielded: true, bottomCorner: isBottomCorner(otherSide, downOther)};
        }
    }

    // 4. 退让：放宽缓冲到 0px，寻找严格不重叠的最近候补位（优先当前边上移）。
    const tightUp = trySlideUp(restX, restY, size, bounds, activeZones, 0, 4);
    if (tightUp !== null) {
        return {x: restX, y: tightUp, side: placement.side, yielded: true, bottomCorner: isBottomCorner(placement.side, tightUp)};
    }
    const corners: ReadonlyArray<{readonly x: number; readonly y: number; readonly side: OrbSide}> = [
        {x: restX, y: bounds.minY, side: placement.side},
        {x: otherX, y: bounds.minY, side: otherSide},
        {x: otherX, y: bounds.maxY, side: otherSide},
        {x: restX, y: bounds.maxY, side: placement.side},
    ];
    for (const corner of corners) {
        if (!hitsAny(corner.x, corner.y, size, activeZones, 0)) {
            return {x: corner.x, y: corner.y, side: corner.side, yielded: true, bottomCorner: isBottomCorner(corner.side, corner.y)};
        }
    }

    // 5. 兜底：停在当前边顶角，确保不逃出安全可视区。
    return {x: restX, y: bounds.minY, side: placement.side, yielded: true, bottomCorner: false};
}
