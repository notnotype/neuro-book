/** 场景顶栏的分档与全展/整收下拉判定（docs/specs/ui/workbench-shell.md 输出 46）。 */

import {describe, expect, it} from "bun:test";

import {SCENE_BAR_INLINE_MIN_WIDTH, sceneBarTier, scenesFitInline} from "./scene-bar";

describe("sceneBarTier", () => {
    it("还没量到按宽屏画；≥ 1240 宽屏带字、1020–1239 中等宽动作纯图标、720–1019 紧凑整收下拉、< 720 最窄进作品菜单", () => {
        expect([0, 1440, 1240, 1239, 1080, 1020, 1019, 960, 920, 720, 719, 390].map((width) => sceneBarTier(width))).toEqual([
            "wide", "wide", "wide",
            "medium", "medium", "medium",
            "compact", "compact", "compact", "compact",
            "narrow", "narrow",
        ]);
    });

    it("动作多于两枚时，要更宽才带字：带字的动作放不下会截成半个词", () => {
        expect([1240, 1359].map((width) => sceneBarTier(width, 3))).toEqual(["medium", "medium"]);
        expect([0, 1360, 1440].map((width) => sceneBarTier(width, 3))).toEqual(["wide", "wide", "wide"]);
        expect([1240, 1019, 390].map((width) => sceneBarTier(width, 1))).toEqual(["wide", "compact", "narrow"]);
    });
});

describe("scenesFitInline", () => {
    it("≥ 1020px 时 6 景（含扮演）完整展开平铺，绝不单藏 1 个；< 1020px 整体收为下拉", () => {
        expect(SCENE_BAR_INLINE_MIN_WIDTH).toBe(1020);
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

    it("插件追加自定义场景超过 6 个时，宽够全部平铺，放不下整体收为下拉", () => {
        expect(scenesFitInline(1440, 8)).toBe(true);
        expect(scenesFitInline(1080, 8)).toBe(true);
        expect(scenesFitInline(1020, 10)).toBe(false);
        expect(scenesFitInline(1440, 0)).toBe(false);
    });
});
