/**
 * 首次引导的主题缩略图（web/theme-thumbnails.ts）与内置主题一一对应：加了内置主题没补图、删了主题留着图，这里都会失败。
 * 外观是否过时不在这里核对：产品外观变了按 `scripts/onboarding-thumbnails.ts` 重截。
 */

import {describe, expect, it} from "bun:test";
import {readFile, readdir, stat} from "node:fs/promises";
import {fileURLToPath} from "node:url";

import {descriptor as themeStudy} from "nbook/plugins/theme-study/plugin";
import {WORKBENCH_THEMES_POINT} from "nbook/plugins/workbench/shared/contracts";
import {BUILTIN_THEME_CONTRIBUTIONS} from "nbook/plugins/workbench/shared/themes";

import {FEATURED_THEME_COUNT, THEME_THUMBNAILS} from "./web/theme-thumbnails";

describe("首次引导的主题缩略图", () => {
    it("每个内置主题亮、暗各一张，没有多余的文件", async () => {
        const studyThemes = (themeStudy.contributions ?? []).filter((entry) => entry.capability === WORKBENCH_THEMES_POINT).map((entry) => entry.id);
        const ids = [...BUILTIN_THEME_CONTRIBUTIONS.map((entry) => entry.id), ...studyThemes].sort();
        expect(Object.keys(THEME_THUMBNAILS).sort()).toEqual(ids);
        const expected = ids.flatMap((id) => [`${id}-dark.webp`, `${id}-light.webp`]).sort();
        const files = (await readdir(new URL("./web/assets/thumbnails/", import.meta.url))).sort();
        expect(files).toEqual(expected);
        for (const thumbnails of Object.values(THEME_THUMBNAILS)) {
            for (const url of [thumbnails.light, thumbnails.dark]) expect((await stat(fileURLToPath(url))).size).toBeGreaterThan(1000);
        }
    });

    it("主推的四个排在最前：米黄、缃黄、书房、macOS", () => {
        expect(Object.keys(THEME_THUMBNAILS).slice(0, FEATURED_THEME_COUNT)).toEqual(["nbook", "xiang", "nbook.theme-study.study", "macos"]);
    });

    it("每张都是 640×480，14 张合计不超过 500 KB", async () => {
        const files = await Promise.all(Object.values(THEME_THUMBNAILS).flatMap(({light, dark}) => [light, dark]).map((url) => readFile(fileURLToPath(url))));
        for (const bytes of files) {
            // 有损 WebP（VP8）的帧头：宽高各 14 位，在第 26、28 字节（小端）。
            expect(bytes.toString("latin1", 8, 16)).toBe("WEBPVP8 ");
            expect([bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff]).toEqual([640, 480]);
        }
        expect(files.reduce((sum, bytes) => sum + bytes.length, 0)).toBeLessThan(500 * 1024);
    });
});
