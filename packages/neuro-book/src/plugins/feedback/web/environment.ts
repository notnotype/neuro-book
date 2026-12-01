/**
 * “附上应用版本与环境”的几项（docs/specs/feedback/protocol.md 答卷表的 `environment`；surveys.md 输出 8）：窗口在打开对话框时取一次，
 * 勾上后原样进原文，提交后随原文存下，之后的重发不再重取（输出 9）。
 *
 * 取法与服务端入口判邀请条件的本机条件（`backend/plugin.ts` 的 `localFacts`）同源：版本与渠道是同一组产品常量，界面语言是同一个
 * 设置项。系统与运行形态窗口拿不到服务端的 `process.platform`，按窗口自己看得到的取：系统看浏览器报的平台，运行形态看窗口在不在
 * 桌面壳里。两边在同一台机器上，结果相同；浏览器报不出平台时写 `other`。
 *
 * 这个文件在后端的类型检查范围里，没有 DOM 类型：`navigator` 从 `globalThis` 取，只写用到的成员。
 */

import type {Environment} from "@notnotype/nb-site-feedback-contract/constants";

import {PRODUCT_STAGE, PRODUCT_VERSION} from "nbook/shared/product";

interface NavigatorLike {
    readonly userAgentData?: {readonly platform?: string};
    readonly platform?: string;
    readonly userAgent?: string;
}

/** 浏览器报的平台到 protocol 的系统取值。先看 `userAgentData.platform`（Chromium），再看已不推荐、但各家都有的 `platform`，最后看 UA。 */
export function osOfPlatform(navigator: NavigatorLike | undefined): Environment["os"] {
    const reported = [navigator?.userAgentData?.platform, navigator?.platform, navigator?.userAgent].find((value) => value !== undefined && value !== "") ?? "";
    const value = reported.toLowerCase();
    if (value.startsWith("win") || value.includes("windows")) return "windows";
    if (value.startsWith("mac") || value.includes("mac os")) return "macos";
    // Android 的 UA 也写 Linux，但它跑不了这个应用的服务端；照样记 linux 不会把别的系统认错。
    if (value.includes("linux")) return "linux";
    return "other";
}

/** 此刻窗口的环境。`desktop`：窗口在桌面壳里；`locale`：显示语言（`displayLocale`）。 */
export function windowEnvironment(input: {readonly desktop: boolean; readonly locale: string; readonly navigator?: NavigatorLike}): Environment {
    const navigator = input.navigator ?? (globalThis as {readonly navigator?: NavigatorLike}).navigator;
    return {
        appVersion: PRODUCT_VERSION,
        channel: PRODUCT_STAGE,
        form: input.desktop ? "desktop" : "cli",
        os: osOfPlatform(navigator),
        locale: input.locale === "zh-CN" || input.locale === "en-US" ? input.locale : "other",
    };
}
