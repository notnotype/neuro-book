/**
 * 窗口取的环境里的“系统”（docs/specs/feedback/surveys.md 输出 8）：按浏览器报的平台认，先 `userAgentData.platform`、再
 * `platform`、最后 UA；前面的报了空串时往后找，都报不出时写 `other`。各家浏览器的取值照实际报出的写。
 */

import {describe, expect, it} from "bun:test";

import {osOfPlatform} from "./environment";

const WINDOWS_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const LINUX_UA = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";

describe("osOfPlatform", () => {
    it.each([
        ["Chromium 的 userAgentData：Windows", {userAgentData: {platform: "Windows"}}, "windows"],
        ["Chromium 的 userAgentData：macOS", {userAgentData: {platform: "macOS"}}, "macos"],
        ["Chromium 的 userAgentData：Linux", {userAgentData: {platform: "Linux"}}, "linux"],
        ["platform：Win32", {platform: "Win32"}, "windows"],
        ["platform：MacIntel", {platform: "MacIntel"}, "macos"],
        ["platform：Linux x86_64", {platform: "Linux x86_64"}, "linux"],
        ["只有 UA：Windows", {userAgent: WINDOWS_UA}, "windows"],
        ["只有 UA：macOS", {userAgent: MAC_UA}, "macos"],
        ["只有 UA：Linux", {userAgent: LINUX_UA}, "linux"],
        ["userAgentData 优先于 platform 与 UA", {userAgentData: {platform: "macOS"}, platform: "Win32", userAgent: LINUX_UA}, "macos"],
        ["userAgentData 报空串时看 platform", {userAgentData: {platform: ""}, platform: "Linux x86_64", userAgent: WINDOWS_UA}, "linux"],
        ["platform 报空串时看 UA", {platform: "", userAgent: MAC_UA}, "macos"],
        ["认不出的平台", {platform: "FreeBSD amd64"}, "other"],
        ["什么都没报", {}, "other"],
        ["没有 navigator", undefined, "other"],
    ] as const)("%s", (_case, navigator, os) => {
        expect(osOfPlatform(navigator)).toBe(os);
    });
});
