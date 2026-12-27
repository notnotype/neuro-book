/**
 * “关于 NeuroBook”页的运行环境快照、诊断文本格式与桌面更新适配。
 *
 * - 环境信息只采集提 GitHub Issue 所需的公开运行事实（版本、阶段通道、运行形态、操作系统、界面语言），
 *   绝不拼入 `stateRoot` 等含本机用户名的文件系统路径。
 * - `navigator` 从 `globalThis` 按最小结构读取，保证本模块被后端或无 DOM 类型检查引用时也不依赖 DOM lib。
 */

import {readonly, shallowRef} from "@vue/reactivity";
import type {Ref} from "@vue/reactivity";

import type {ManualUpdateCheckResult, UpdateChoice} from "nbook/shared/desktop-bridge";
import type {DesktopActiveUpdateHint, WindowDesktop} from "nbook/shared/host";
import {PRODUCT_STAGE, PRODUCT_VERSION} from "nbook/shared/product";
import type {ProductStage} from "nbook/shared/product";

export interface AboutNavigatorLike {
    readonly userAgentData?: {readonly platform?: string};
    readonly platform?: string;
    readonly userAgent?: string;
}

export type AboutRuntimeMode = "desktop" | "desktop-portable" | "web-cli";
export type AboutOs = "windows" | "macos" | "linux" | "other";

export interface AboutEnvironment {
    readonly version: string;
    readonly stage: ProductStage;
    readonly runtimeMode: AboutRuntimeMode;
    readonly os: AboutOs;
    readonly locale: string;
}

export interface AboutUpdater {
    /** 桌面壳此刻交来的活跃更新提示；没有时为 null。 */
    readonly hint: Readonly<Ref<DesktopActiveUpdateHint | null>>;
    /** 主动向桌面壳请求检查一次更新。 */
    check(): Promise<ManualUpdateCheckResult>;
    /** 对指定提示提交动作（下载、重试、打开下载页）。 */
    choose(id: number, choice: UpdateChoice): void;
}

/** 从浏览器或宿主上报的平台标识归一操作系统。 */
export function detectAboutOs(navigator?: AboutNavigatorLike): AboutOs {
    const source = navigator ?? (globalThis as {readonly navigator?: AboutNavigatorLike}).navigator;
    const reported = [source?.userAgentData?.platform, source?.platform, source?.userAgent].find((item) => item !== undefined && item !== "") ?? "";
    const lower = reported.toLowerCase();
    if (lower.startsWith("win") || lower.includes("windows")) return "windows";
    if (lower.startsWith("mac") || lower.includes("mac os")) return "macos";
    if (lower.includes("linux")) return "linux";
    return "other";
}

/** 读取此刻窗口的产品版本与运行环境快照。 */
export function readAboutEnvironment(input: {
    readonly desktop: boolean;
    readonly portable?: boolean;
    readonly locale: string;
    readonly version?: string;
    readonly stage?: ProductStage;
    readonly navigator?: AboutNavigatorLike;
}): AboutEnvironment {
    const runtimeMode: AboutRuntimeMode = !input.desktop ? "web-cli" : input.portable === true ? "desktop-portable" : "desktop";
    return {
        version: input.version ?? PRODUCT_VERSION,
        stage: input.stage ?? PRODUCT_STAGE,
        runtimeMode,
        os: detectAboutOs(input.navigator),
        locale: input.locale,
    };
}

const DIAGNOSTIC_MODE_LABELS: Readonly<Record<AboutRuntimeMode, string>> = {
    desktop: "Desktop",
    "desktop-portable": "Desktop (Portable)",
    "web-cli": "Web / CLI",
};

const DIAGNOSTIC_OS_LABELS: Readonly<Record<AboutOs, string>> = {
    windows: "Windows",
    macos: "macOS",
    linux: "Linux",
    other: "Other",
};

/** 生成供用户粘贴到 GitHub Issue 的英文键值诊断摘要（稳定可读、跨语言一致、不含本机隐私路径）。 */
export function formatAboutDiagnostics(environment: AboutEnvironment): string {
    return [
        `NeuroBook: v${environment.version} (${environment.stage})`,
        `Mode: ${DIAGNOSTIC_MODE_LABELS[environment.runtimeMode]}`,
        `OS: ${DIAGNOSTIC_OS_LABELS[environment.os]}`,
        `Locale: ${environment.locale}`,
    ].join("\n");
}

/**
 * 把宿主 `WindowDesktop` 适配为“关于”页的更新端口；在网页 / CLI 模式下（`desktop === null || !desktop.available`）返回 `updater: null`，
 * 页面据此展示无报错的发行页指引。
 */
export function createDesktopAboutUpdater(desktop: WindowDesktop | null): {readonly updater: AboutUpdater | null; dispose(): void} {
    if (desktop === null || !desktop.available) {
        return {updater: null, dispose: () => undefined};
    }
    const hint = shallowRef<DesktopActiveUpdateHint | null>(desktop.currentUpdateHint?.() ?? null);
    const stopHint = desktop.onUpdateHint?.((next) => {
        hint.value = next;
    }) ?? (() => undefined);
    return {
        updater: {
            hint: readonly(hint),
            check: () => (desktop.checkForUpdates !== undefined ? desktop.checkForUpdates() : Promise.resolve({status: "unavailable"})),
            choose: (id, choice) => desktop.chooseUpdate?.(id, choice),
        },
        dispose: () => stopHint(),
    };
}
