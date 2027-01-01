/** 场景顶栏按宽度分档与 6 景平铺判定的边界测试（docs/specs/ui/workbench-shell.md 输出 46）。 */

import {describe, expect, it} from "bun:test";

import {SCENE_BAR_INLINE_MIN_WIDTH, sceneBarTier, scenesFitInline} from "./scene-bar";

describe("sceneBarTier", () => {
    it("0 按宽屏画；宽 ≥1240、中 1020–1239、紧凑 720–1019、窄 <720，不随场景动作数变动", () => {
        expect([0, 1440, 1240, 1239, 1080, 1020, 1019, 960, 920, 720, 719, 390].map((width) => sceneBarTier(width))).toEqual([
            "wide", "wide", "wide",
            "medium", "medium", "medium",
            "compact", "compact", "compact", "compact",
            "narrow", "narrow",
        ]);
        expect(SCENE_BAR_INLINE_MIN_WIDTH).toBe(1020);
    });
});

describe("scenesFitInline", () => {
    it("6 景（含扮演）在 ≥1020px 必定全展，不足 1020px 整体收为下拉（不再单藏第 6 景）", () => {
        expect(scenesFitInline(0, 6)).toBe(true);
        expect(scenesFitInline(1440, 6)).toBe(true);
        expect(scenesFitInline(1180, 6)).toBe(true);
        expect(scenesFitInline(1080, 6)).toBe(true);
        expect(scenesFitInline(1020, 6)).toBe(true);
        expect(scenesFitInline(1019, 6)).toBe(false);
        expect(scenesFitInline(960, 6)).toBe(false);
        expect(scenesFitInline(920, 6)).toBe(false);
        expect(scenesFitInline(390, 6)).toBe(false);
    });

    it("超出 6 景的自定义场景能全展则全展，放不下时整体收为下拉", () => {
        expect(scenesFitInline(1440, 8)).toBe(true);
        expect(scenesFitInline(1080, 8)).toBe(true);
        expect(scenesFitInline(1020, 12)).toBe(false);
        expect(scenesFitInline(1440, 0)).toBe(false);
    });
});
