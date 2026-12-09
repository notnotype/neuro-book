/**
 * 插件页左栏与右栏共用的状态判断与文字（同目录 `components/PluginsPage.md` 的“状态”）：一个插件同时命中几种状态时，标题行与左栏条目
 * 只画一枚主徽标，其余写进第二行；主徽标的顺序是开发者定的（w00038 t03 设计评审决定 1）。
 *
 * 纯函数，不碰 Vue；文字经调用方传入的取文字函数，键按源语言目录核对。
 */

import {compareVersions} from "nbook/plugin-platform/shared/versions";

import type {Origin, PendingChange, PluginListEntry, SourceFailureCode} from "../shared/contracts";
import type {PluginsTextKey, usePluginsText} from "./text";

export type PluginText = ReturnType<typeof usePluginsText>;

/** 主徽标的取值，同时是左栏条目 `data-plugin-status` 的值。 */
export type PluginStatusKind = "pending" | "problem" | "update" | "pinned" | "check-failed" | "incompatible";

/** 判断的顺序就是主徽标的优先级：待生效、问题、可更新、已固定、检查失败、只有不兼容的新版本（封禁在 t04 加在“待生效”之后）。 */
const ORDER: ReadonlyArray<PluginStatusKind> = ["pending", "problem", "update", "pinned", "check-failed", "incompatible"];

export const isUninstalling = (item: PluginListEntry): boolean => item.state === "uninstalling";

/** 重启后生效的版本：有待升级的就是它，否则是已装的版本；检查更新的结果按这个版本作废（服务端同一个口径）。 */
export function targetVersionOf(item: PluginListEntry): string {
    const upgrade = item.pending.find((change) => change.kind === "upgrade");
    return upgrade?.kind === "upgrade" ? upgrade.version : item.version;
}

/** 有比目标版本新的兼容版本：交回它；固定的、卸载中的、没检查过的没有。 */
export function updatableVersion(item: PluginListEntry): string | null {
    if (item.source !== "third-party" || item.pinned === true || isUninstalling(item)) return null;
    const latest = item.update?.latest ?? null;
    return latest !== null && compareVersions(latest, targetVersionOf(item)) > 0 ? latest : null;
}

/** 只有不兼容的新版本也记一条，它没有新的兼容版本可装时才是主徽标（顺序在“可更新”之后）。 */
export function incompatibleVersion(item: PluginListEntry): string | null {
    if (item.source !== "third-party" || item.pinned === true || isUninstalling(item)) return null;
    const newest = item.update?.newestIncompatible ?? null;
    return newest !== null && compareVersions(newest, targetVersionOf(item)) > 0 ? newest : null;
}

/** 本次启动没有登记（安全模式不算问题：那是用户选的）。 */
export const hasNotLoadedProblem = (item: PluginListEntry): boolean => item.notLoaded !== null && item.notLoaded.code !== "safe-mode";

/** 一个插件命中的状态，按主徽标的顺序排好。`problemCount` 是服务端与本窗口的问题合起来的条数。 */
export function statusKindsOf(item: PluginListEntry, problemCount: number): ReadonlyArray<PluginStatusKind> {
    if (item.source !== "third-party") return [];
    const hit: Record<PluginStatusKind, boolean> = {
        "pending": item.pending.length > 0,
        "problem": problemCount > 0 || hasNotLoadedProblem(item),
        "update": updatableVersion(item) !== null,
        "pinned": item.pinned === true,
        "check-failed": item.pinned !== true && !isUninstalling(item) && item.update?.error != null,
        "incompatible": incompatibleVersion(item) !== null,
    };
    return ORDER.filter((kind) => hit[kind]);
}

/** 进“需处理”：有问题，或有可更新的版本（卸载中的不算）。 */
export function needsAttention(item: PluginListEntry, problemCount: number): boolean {
    if (isUninstalling(item)) return false;
    const kinds = statusKindsOf(item, problemCount);
    return kinds.includes("problem") || kinds.includes("update");
}

/** 插件的图标（lucide 类名）：左栏、详情标题与窄页下拉共用。 */
export const pluginIconOf = (item: PluginListEntry): string => (item.source === "builtin" ? "i-lucide-box" : "i-lucide-puzzle");

export type BadgeTone = "neutral" | "accent" | "warning" | "danger";

export interface PrimaryStatus {
    readonly kind: PluginStatusKind;
    readonly text: string;
    readonly tone: BadgeTone;
    readonly variant: "soft" | "outline";
    /** 左栏行尾的图标（lucide 类名）。 */
    readonly icon: string;
}

export interface StatusView {
    readonly kinds: ReadonlyArray<PluginStatusKind>;
    readonly primary: PrimaryStatus | null;
    /** 其余状态的文字，写进详情的第二行；已禁用也在这里（它不是主徽标的候选）。 */
    readonly secondary: ReadonlyArray<string>;
}

/** 换到更低的版本写“降级”，与安装确认框的说法一致。 */
export function pendingText(text: PluginText, change: PendingChange, current: string): string {
    if (change.kind !== "upgrade") return text(`row.pending.${change.kind}`);
    return text(compareVersions(change.version, current) < 0 ? "row.pending.downgrade" : "row.pending.upgrade", {version: change.version});
}

const NOT_LOADED_TEXT = {
    "manifest-invalid": "row.notLoaded.manifest-invalid",
    "entry-missing": "row.notLoaded.entry-missing",
    "unreadable": "row.notLoaded.unreadable",
    "incompatible-engine": "row.notLoaded.incompatible-engine",
    "safe-mode": "row.notLoaded.safe-mode",
    "banned": "row.notLoaded.banned",
} as const;

export const notLoadedText = (text: PluginText, code: keyof typeof NOT_LOADED_TEXT): string => text(NOT_LOADED_TEXT[code]);

/** 一个状态写成一句：主徽标与第二行都用它。 */
function statusText(text: PluginText, item: PluginListEntry, kind: PluginStatusKind, problemCount: number): string {
    switch (kind) {
        case "pending": return pendingText(text, item.pending[0]!, item.version);
        case "problem": return problemCount > 0 ? text("status.problems", {count: problemCount}) : notLoadedText(text, item.notLoaded!.code);
        case "update": return text("status.updatable", {version: updatableVersion(item) ?? ""});
        case "pinned": return text("status.pinned");
        case "check-failed": return text("status.checkFailed");
        case "incompatible": return text("status.incompatibleLine", {version: incompatibleVersion(item) ?? ""});
    }
}

const BADGE: Readonly<Record<PluginStatusKind, {readonly tone: BadgeTone; readonly variant: "soft" | "outline"; readonly icon: string}>> = {
    "pending": {tone: "warning", variant: "soft", icon: "i-lucide-rotate-cw"},
    "problem": {tone: "danger", variant: "soft", icon: "i-lucide-circle-alert"},
    "update": {tone: "accent", variant: "soft", icon: "i-lucide-arrow-up-circle"},
    "pinned": {tone: "neutral", variant: "soft", icon: "i-lucide-pin"},
    "check-failed": {tone: "warning", variant: "soft", icon: "i-lucide-triangle-alert"},
    "incompatible": {tone: "neutral", variant: "outline", icon: "i-lucide-info"},
};

export function statusViewOf(text: PluginText, item: PluginListEntry, problemCount: number): StatusView {
    const kinds = statusKindsOf(item, problemCount);
    const first = kinds[0];
    const primary: PrimaryStatus | null = first === undefined
        ? null
        : {kind: first, text: first === "incompatible" ? text("status.incompatible") : statusText(text, item, first, problemCount), ...BADGE[first]};
    const secondary = [
        // 主徽标只写第一条待生效变化，其余的变化（例如升级加禁用）进第二行。
        ...(first === "pending" ? item.pending.slice(1).map((change) => pendingText(text, change, item.version)) : []),
        ...kinds.slice(1).map((kind) => statusText(text, item, kind, problemCount)),
        ...(item.source === "third-party" && item.state === "disabled" && !item.pending.some((change) => change.kind === "disable" || change.kind === "enable") ? [text("status.disabled")] : []),
    ];
    return {kinds, primary, secondary};
}

/** 代码仓库地址的显示：主机名加路径，去掉末尾斜杠与 `.git`。 */
export function repositoryDisplay(url: string): string {
    try {
        const parsed = new URL(url);
        return `${parsed.host}${parsed.pathname.replace(/\/+$/u, "").replace(/\.git$/iu, "")}`;
    } catch {
        return url;
    }
}

/** 只放行 http 与 https 的仓库链接：清单里的地址是插件作者写的，不能把 `javascript:` 之类放进 `href`。 */
export const safeRepositoryUrl = (url: string): string | null => {
    try {
        const protocol = new URL(url).protocol;
        return protocol === "https:" || protocol === "http:" ? url : null;
    } catch {
        return null;
    }
};

/** 来源写成一句（详情与确认框共用）。拖入的没有路径：写“拖入的文件夹、插件包”。 */
export function originText(text: PluginText, origin: Origin): string {
    switch (origin.kind) {
        case "github": return text("origin.github", {repo: origin.repo, tag: origin.tag});
        case "git": return text(/^[0-9a-f]{40}$/iu.test(origin.ref) ? "origin.gitCommit" : "origin.gitTag", {url: repositoryDisplay(origin.url), ref: origin.ref, commit: origin.commit.slice(0, 7)});
        case "market": return text("origin.market", {market: repositoryDisplay(origin.market)});
        case "local":
            if (origin.path === null) return text(origin.file ? "origin.droppedPackage" : "origin.droppedFolder");
            return text(origin.file ? "origin.package" : "origin.folder", {path: origin.path});
    }
}

export interface ContributionCounts {
    readonly serverCode: boolean;
    readonly browserCode: boolean;
    readonly agentTools: number;
    readonly views: number;
    readonly skills: number;
    readonly profiles: number;
}

/**
 * 贡献摘要一行，例如“服务端代码、3 个 Agent 工具、1 个视图、2 个 Skill”；列表按界面语言连接（`join`）。摘要总是单独成行显示，
 * 所以连接之后把首字母大写：英文的各项在目录里小写，因为它们大多在句中；中文没有大小写，不受影响。
 */
export function contributionsText(text: PluginText, contributes: ContributionCounts, join: (parts: ReadonlyArray<string>) => string): string {
    const parts = [
        ...(contributes.serverCode ? [text("contrib.serverCode")] : []),
        ...(contributes.browserCode ? [text("contrib.browserCode")] : []),
        ...(contributes.agentTools > 0 ? [text("contrib.agentTools", {count: contributes.agentTools})] : []),
        ...(contributes.views > 0 ? [text("contrib.views", {count: contributes.views})] : []),
        ...(contributes.skills > 0 ? [text("contrib.skills", {count: contributes.skills})] : []),
        ...(contributes.profiles > 0 ? [text("contrib.profiles", {count: contributes.profiles})] : []),
    ];
    if (parts.length === 0) return text("contrib.none");
    const joined = join(parts);
    return joined.charAt(0).toUpperCase() + joined.slice(1);
}

/** 取得来源的失败码（`stage`、`stageUpdate` 与检查更新结果里的码）对应的文字键；`rate-limited` 另有带恢复时刻的写法。 */
const SOURCE_FAILURE_KEYS = {
    "source-invalid": "stageErrors.source-invalid",
    "source-not-found": "stageErrors.source-not-found",
    "source-unreachable": "stageErrors.source-unreachable",
    "rate-limited": "stageErrors.rate-limited",
    "no-compatible-version": "stageErrors.no-compatible-version",
    "checksum-mismatch": "stageErrors.checksum-mismatch",
    "package-invalid": "errors.package-invalid",
    "git-unavailable": "stageErrors.git-unavailable",
    "git-failed": "stageErrors.git-failed",
    "source-not-built": "stageErrors.source-not-built",
    "upload-busy": "upload.errors.upload-busy",
    "upload-failed": "upload.errors.upload-failed",
    "market-unreachable": "stageErrors.market-unreachable",
    "index-invalid": "stageErrors.index-invalid",
    "market-missing": "stageErrors.market-missing",
    "source-ambiguous": "stageErrors.source-ambiguous",
    "markets-file-failed": "stageErrors.markets-file-failed",
    "plugin-banned": "errors.plugin-banned",
} as const satisfies Record<SourceFailureCode, PluginsTextKey>;

/** 来源失败码的一句原因；不是来源的失败码（检查结果里的码是字符串）交回 null，由调用方用“没有成功（码）”。`retryAt` 是已格式化的恢复时刻。 */
export function sourceFailureText(text: PluginText, code: string, retryAt: string | null = null): string | null {
    if (code === "rate-limited" && retryAt !== null) return text("stageErrors.rateLimitedUntil", {time: retryAt});
    return Object.hasOwn(SOURCE_FAILURE_KEYS, code) ? text(SOURCE_FAILURE_KEYS[code as SourceFailureCode]) : null;
}
