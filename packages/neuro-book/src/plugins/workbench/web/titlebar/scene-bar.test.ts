/** 场景顶栏的分档：每一档的两侧要放得下（docs/specs/ui/workbench-shell.md 输出 46）。 */

import {expect, it} from "bun:test";

import {sceneBarTier} from "./scene-bar";

it("还没量到按宽屏画；1440 带字、1024 只留图标、700 横排三景、390 收成一枚下拉", () => {
    expect([0, 1440, 1180, 1179, 1024, 780, 779, 700, 640, 639, 390].map(sceneBarTier)).toEqual(["wide", "wide", "wide", "medium", "medium", "medium", "compact", "compact", "compact", "narrow", "narrow"]);
});
