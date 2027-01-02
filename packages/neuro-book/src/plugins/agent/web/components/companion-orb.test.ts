/** 星璃悬浮球（Floating Orb）几何、吸附、持久化与自动让位单元测试。 */
import {describe, expect, it} from "bun:test";

import {
    clampOrbPoint,
    computeOrbBounds,
    DEFAULT_ORB_PLACEMENT,
    loadOrbPlacement,
    ORB_EDGE,
    ORB_STORAGE_KEY,
    overlapsAvoidZone,
    resolveOrbPosition,
    saveOrbPlacement,
    snapOrbPlacement,
} from "./companion-orb";

function memoryStorage(initial: Record<string, string> = {}) {
    const map = new Map(Object.entries(initial));
    return {
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => void map.set(key, value),
        raw: map,
    };
}

const SIZE = {width: 50, height: 50};
const VIEWPORT = {width: 1280, height: 800};

describe("companion-orb 持久化", () => {
    it("空存储与坏数据回到默认右下角，合法落位可往返读写并钳制 yRatio", () => {
        expect(loadOrbPlacement(null)).toEqual(DEFAULT_ORB_PLACEMENT);
        expect(loadOrbPlacement(memoryStorage())).toEqual(DEFAULT_ORB_PLACEMENT);
        expect(loadOrbPlacement(memoryStorage({[ORB_STORAGE_KEY]: "{bad-json"}))).toEqual(DEFAULT_ORB_PLACEMENT);
        expect(loadOrbPlacement(memoryStorage({[ORB_STORAGE_KEY]: JSON.stringify({side: "top", yRatio: 0.5})}))).toEqual(DEFAULT_ORB_PLACEMENT);

        const storage = memoryStorage();
        saveOrbPlacement({side: "left", yRatio: 0.35}, storage);
        expect(loadOrbPlacement(storage)).toEqual({side: "left", yRatio: 0.35});

        saveOrbPlacement({side: "right", yRatio: 1.8}, storage);
        expect(loadOrbPlacement(storage)).toEqual({side: "right", yRatio: 1});
    });
});

describe("companion-orb 边界与贴边吸附", () => {
    it("按左右栏、顶栏标签栏与底栏内距计算舞台安全范围，窄屏不逃出视口", () => {
        const bounds = computeOrbBounds(VIEWPORT, SIZE, {left: 260, right: 360, top: 90, bottom: 28});
        expect(bounds).toEqual({
            minX: 260 + ORB_EDGE,
            maxX: 1280 - 360 - 50 - ORB_EDGE,
            minY: 90 + ORB_EDGE,
            maxY: 800 - 28 - 50 - ORB_EDGE,
        });

        // 极窄视口：不产生 minX > maxX 或负数坐标
        const narrow = computeOrbBounds({width: 320, height: 400}, SIZE, {left: 260, right: 200, top: 90, bottom: 28});
        expect(narrow.minX).toBeGreaterThanOrEqual(ORB_EDGE);
        expect(narrow.maxX).toBeLessThanOrEqual(320 - 50 - ORB_EDGE);
        expect(narrow.minX).toBeLessThanOrEqual(narrow.maxX);
    });

    it("松手时吸附到最近的左/右边缘并保留垂直比例", () => {
        const bounds = computeOrbBounds(VIEWPORT, SIZE, {left: 260, right: 360, top: 90, bottom: 28});
        const clamped = clampOrbPoint(10, 2000, bounds);
        expect(clamped).toEqual({x: bounds.minX, y: bounds.maxY});

        const leftSnap = snapOrbPlacement(bounds.minX + 40, bounds.minY + (bounds.maxY - bounds.minY) / 2, SIZE, bounds);
        expect(leftSnap.side).toBe("left");
        expect(leftSnap.yRatio).toBeCloseTo(0.5, 2);

        const rightSnap = snapOrbPlacement(bounds.maxX - 30, bounds.maxY, SIZE, bounds);
        expect(rightSnap).toEqual({side: "right", yRatio: 1});
    });
});

describe("companion-orb 避让与自动让位", () => {
    // 双侧栏开启、中间编辑区宽 660px（260..920）
    const bounds = computeOrbBounds(VIEWPORT, SIZE, {left: 260, right: 360, top: 90, bottom: 28});

    it("底部轻舱展开重叠时沿当前边平滑上移至轻舱顶缘上方 14px，零重叠；收起成居中底条后回到右下角原位", () => {
        const cabin = {left: 274, top: 610, width: 632, height: 148};
        const yielded = resolveOrbPosition(DEFAULT_ORB_PLACEMENT, SIZE, bounds, [cabin]);
        expect(yielded.yielded).toBe(true);
        expect(yielded.side).toBe("right");
        expect(yielded.x).toBe(bounds.maxX);
        expect(yielded.y).toBe(cabin.top - 14 - SIZE.height);
        expect(overlapsAvoidZone(yielded.x, yielded.y, SIZE, cabin, 12)).toBe(false);

        // 轻舱收起为居中 260px 底条：离编辑区右缘足够远，不再重叠，悬浮球回到原位
        const dockBar = {left: 460, top: 720, width: 260, height: 38};
        const returned = resolveOrbPosition(DEFAULT_ORB_PLACEMENT, SIZE, bounds, [dockBar]);
        expect(returned.yielded).toBe(false);
        expect(returned.x).toBe(bounds.maxX);
        expect(returned.y).toBe(bounds.maxY);
        expect(returned.bottomCorner).toBe(true);
    });

    it("上方空间不足时滑向无遮挡的另一侧边，绝不逃出可视区", () => {
        // 避让区盖住右侧上方与底部，但左侧空着
        const tallRightObstacle = {left: bounds.maxX - 80, top: bounds.minY, width: 140, height: bounds.maxY - bounds.minY + SIZE.height};
        const resolved = resolveOrbPosition(DEFAULT_ORB_PLACEMENT, SIZE, bounds, [tallRightObstacle]);
        expect(resolved.yielded).toBe(true);
        expect(resolved.side).toBe("left");
        expect(resolved.x).toBe(bounds.minX);
        expect(overlapsAvoidZone(resolved.x, resolved.y, SIZE, tallRightObstacle, 12)).toBe(false);
    });

    it("用户在让位期间手动拖到左侧中段后，轻舱收起时尊重用户新落位不弹回右下角", () => {
        const cabin = {left: 274, top: 610, width: 632, height: 148};
        const userMoved = {side: "left" as const, yRatio: 0.35};
        const duringCabin = resolveOrbPosition(userMoved, SIZE, bounds, [cabin]);
        expect(duringCabin.side).toBe("left");
        expect(duringCabin.yielded).toBe(false);

        const afterCollapse = resolveOrbPosition(userMoved, SIZE, bounds, []);
        expect(afterCollapse).toEqual(duringCabin);
    });
});
