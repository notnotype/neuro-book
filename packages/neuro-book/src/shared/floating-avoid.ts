/**
 * 跨插件浮层避让区注册表：纯 TS、无 DOM 类型依赖（前后端共用目录 `src/shared/`，不违反 `architecture.test.ts`）。
 *
 * 行内写作轻舱、底部收起条等编辑区浮层通过 `setAvoidZone(id, rect)` 发布自身在视口内的占用矩形；
 * 写作搭子悬浮球等角落浮层通过 `subscribeAvoidZones(listener)` 实时感知并在重叠时自动让位。
 */

export interface AvoidRect {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

export type AvoidZoneListener = (zones: ReadonlyArray<AvoidRect>) => void;

const zones = new Map<string, AvoidRect>();
const listeners = new Set<AvoidZoneListener>();

function snapshot(): ReadonlyArray<AvoidRect> {
    return [...zones.values()];
}

function sameRect(left: AvoidRect | undefined, right: AvoidRect | null): boolean {
    if (left === undefined && right === null) return true;
    if (left === undefined || right === null) return false;
    return (
        Math.round(left.left) === Math.round(right.left)
        && Math.round(left.top) === Math.round(right.top)
        && Math.round(left.width) === Math.round(right.width)
        && Math.round(left.height) === Math.round(right.height)
    );
}

function notify(): void {
    const current = snapshot();
    for (const listener of listeners) listener(current);
}

/**
 * 登记或更新一处避让矩形；`rect` 为 `null` 或宽高非正时撤回。
 * 同一像素矩形重复上报时不重复触发订阅者，避免无效重算。
 */
export function setAvoidZone(id: string, rect: AvoidRect | null): void {
    const valid = rect !== null && Number.isFinite(rect.left) && Number.isFinite(rect.top) && rect.width > 0 && rect.height > 0
        ? {left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height)}
        : null;
    if (sameRect(zones.get(id), valid)) return;
    if (valid === null) zones.delete(id);
    else zones.set(id, valid);
    notify();
}

/** 读取此刻全部生效的避让矩形。 */
export function getAvoidZones(): ReadonlyArray<AvoidRect> {
    return snapshot();
}

/** 订阅避让矩形变化；注册时同步交付当前快照，返回取消订阅函数。 */
export function subscribeAvoidZones(listener: AvoidZoneListener): () => void {
    listeners.add(listener);
    listener(snapshot());
    return () => {
        listeners.delete(listener);
    };
}

/** 清空全部登记的避让矩形（仅用于测试清理）。 */
export function clearAvoidZones(): void {
    if (zones.size === 0) return;
    zones.clear();
    notify();
}
