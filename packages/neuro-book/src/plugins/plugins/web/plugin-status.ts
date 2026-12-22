/**
 * 插件页左栏与右栏共用的状态判断与文字（同目录 `components/PluginsPage.md` 的“状态”）：一个插件同时命中几种状态时，标题行与左栏条目
 * 只画一枚主徽标，其余写进第二行；主徽标的顺序是开发者定的（w00038 t03 设计评审决定 1）。
 *
 * 纯函数，不碰 Vue；文字经调用方传入的取文字函数，键按源语言目录核对。
 */

import {compareVersions} from "@notnotype/nb-plugin-format/package";

import type {Origin, PendingChange, PluginListEntry, SourceFailureCode} from "../shared/contracts";
import type {PluginsTextKey, usePluginsText} from "./text";

export type PluginText = ReturnType<typeof usePluginsText>;

/** 主徽标的取值，同时是左栏条目 `data-plugin-status` 的值。 */
export type PluginStatusKind = "pending" | "banned" | "problem" | "update" | "check-failed" | "incompatible";

/** 判断的顺序就是主徽标的优先级：待生效、封禁、问题、可更新、检查失败、只有不兼容的新版本。固定不是状态，只在属性清单里写。 */
const ORDER: ReadonlyArray<PluginStatusKind> = ["pending", "banned", "problem", "update", "check-failed", "incompatible"];

export const isUninstalling = (item: PluginListEntry): boolean => item.state === "uninstalling";

/** 重启后生效的版本：有待升级的就是它，否则是已装的版本；检查更新的结果按这个版本作废（服务端同一个口径）。 */
export function targetVersionOf(item: PluginListEntry): string {
    const upgrade = item.pending.find((change) => change.kind === "upgrade");
    return upgrade?.kind === "upgrade" ? upgrade.version : item.version;
}

/** 命中这个插件的封禁：`banned` 由服务端按市场缓存现算（运行中的插件在重启之前还没有 `notLoaded`）；`notLoaded` 带的是重启后没加载时记下的。 */
export const bansOf = (item: PluginListEntry): ReadonlyArray<{readonly market: string; readonly reason: string}> => item.banned ?? item.notLoaded?.bans ?? [];

/** 市场在界面上的身份：市场源、搜索结果与安装预览里的市场都带这三项。 */
export interface MarketIdentity {
    readonly key: string;
    readonly displayName: string | null;
    readonly official: boolean;
}

/** 第三方市场的名字：索引自称的名字，没有写 key。官方市场的固定名字要经取文字函数，规则在 `marketDisplayName`。 */
export const marketOwnName = (market: Pick<MarketIdentity, "key" | "displayName">): string => market.displayName ?? market.key;

/**
 * 市场在界面上的名字（市场源一行、搜索结果、详情的封禁、封禁通知同一条规则）：官方写“官方市场”，第三方写 `marketOwnName`。
 * 改叫法只改这一处与目录里的 `market.officialName`；封禁通知的文字引用参数只能是字符串，官方那条另有一个键，见 `notices.ts`。
 */
export const marketDisplayName = (text: PluginText, market: MarketIdentity): string => (market.official ? text("market.officialName") : marketOwnName(market));

/** 来源一行里的市场（详情与安装确认框共用）：官方写“官方市场”，第三方写“第三方市场 · 名字”。 */
export const marketOriginText = (text: PluginText, market: MarketIdentity): string => (market.official ? text("market.officialName") : text("market.originThirdParty", {name: marketOwnName(market)}));

/** 目标版本此刻被市场封禁。 */
export const isBanned = (item: PluginListEntry): boolean => bansOf(item).length > 0;

/** 有比目标版本新的兼容版本：交回它；固定的、卸载中的、被封禁的（封禁的版本不再更新）、没检查过的没有。 */
export function updatableVersion(item: PluginListEntry): string | null {
    if (item.source !== "third-party" || item.pinned === true || isUninstalling(item) || isBanned(item)) return null;
    const latest = item.update?.latest ?? null;
    return latest !== null && compareVersions(latest, targetVersionOf(item)) > 0 ? latest : null;
}

/** 只有不兼容的新版本也记一条，它没有新的兼容版本可装时才是主徽标（顺序在“可更新”之后）。 */
export function incompatibleVersion(item: PluginListEntry): string | null {
    if (item.source !== "third-party" || item.pinned === true || isUninstalling(item) || isBanned(item)) return null;
    const newest = item.update?.newestIncompatible ?? null;
    return newest !== null && compareVersions(newest, targetVersionOf(item)) > 0 ? newest : null;
}

/**
 * 本次启动没有登记，且原因要算进“问题”：安全模式不算（那是用户选的），封禁也不算（它有自己的徽标与“封禁”一节，
 * 原因与市场写在那里，不在“问题”里重复一遍）。
 */
export const hasNotLoadedProblem = (item: PluginListEntry): boolean => item.notLoaded !== null && item.notLoaded.code !== "safe-mode" && item.notLoaded.code !== "banned";

/** 一个插件命中的状态，按主徽标的顺序排好。`problemCount` 是服务端与本窗口的问题合起来的条数。 */
export function statusKindsOf(item: PluginListEntry, problemCount: number): ReadonlyArray<PluginStatusKind> {
    // 内置插件不能启停、升级、封禁，只会有问题。
    if (item.source !== "third-party") return problemCount > 0 || hasNotLoadedProblem(item) ? ["problem"] : [];
    const hit: Record<PluginStatusKind, boolean> = {
        "pending": item.pending.length > 0,
        "banned": isBanned(item),
        "problem": problemCount > 0 || hasNotLoadedProblem(item),
        "update": updatableVersion(item) !== null,
        "check-failed": item.pinned !== true && !isUninstalling(item) && !isBanned(item) && item.update?.error != null,
        "incompatible": incompatibleVersion(item) !== null,
    };
    return ORDER.filter((kind) => hit[kind]);
}

/** 进“需处理”：被封禁、有问题，或有可更新的版本（卸载中的不算）。 */
export function needsAttention(item: PluginListEntry, problemCount: number): boolean {
    if (isUninstalling(item)) return false;
    const kinds = statusKindsOf(item, problemCount);
    return kinds.includes("banned") || kinds.includes("problem") || kinds.includes("update");
}

/** 插件的图标（lucide 类名）：左栏、详情标题与窄页下拉共用。 */
export const pluginIconOf = (item: PluginListEntry): string => (item.source === "builtin" ? "i-lucide-box" : "i-lucide-puzzle");

/** 颜色分工：info 只表示可更新；warning 待生效、旧副本与受阻；danger 问题与封禁；accent 只给选中、主按钮与链接。 */
export type BadgeTone = "neutral" | "accent" | "info" | "warning" | "danger";

export interface PrimaryStatus {
    readonly kind: PluginStatusKind;
    readonly text: string;
    /** 左栏悬浮提示与读屏用的完整一句；多数状态与 `text` 相同，封禁要带上原因。 */
    readonly longText: string;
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
    /** 已禁用（不含刚点了启用或禁用、重启后才生效的）：详情头部第二行只写它。 */
    readonly disabled: boolean;
    /** 服务端与本窗口的问题合起来的条数；没登记的原因另算 1。头部徽标、状态区标题、左栏读数都读它。 */
    readonly problemCount: number;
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
function statusText(text: PluginText, item: PluginListEntry, kind: PluginStatusKind, problemCount: number, names: StatusNames): string {
    switch (kind) {
        case "pending": return pendingText(text, item.pending[0]!, item.version);
        case "banned": return text("status.bannedBy", {market: bannedMarketsText(item, names)});
        case "problem": return problemCount > 0 ? text("status.problems", {count: problemCount}) : notLoadedText(text, item.notLoaded!.code);
        case "update": return text("status.updatable", {version: updatableVersion(item) ?? ""});
        case "check-failed": return text("status.checkFailed");
        case "incompatible": return text("status.incompatibleLine", {version: incompatibleVersion(item) ?? ""});
    }
}

const BADGE: Readonly<Record<PluginStatusKind, {readonly tone: BadgeTone; readonly variant: "soft" | "outline"; readonly icon: string}>> = {
    "pending": {tone: "warning", variant: "soft", icon: "i-lucide-rotate-cw"},
    "banned": {tone: "danger", variant: "soft", icon: "i-lucide-shield-ban"},
    "problem": {tone: "danger", variant: "soft", icon: "i-lucide-circle-alert"},
    "update": {tone: "info", variant: "soft", icon: "i-lucide-arrow-up-circle"},
    "check-failed": {tone: "neutral", variant: "soft", icon: "i-lucide-triangle-alert"},
    "incompatible": {tone: "neutral", variant: "outline", icon: "i-lucide-info"},
};

/** 状态文字里要写的外部上下文：市场 key 写成给人看的名字（官方市场、第三方市场的显示名，认不出的原样交回），以及按界面语言连接列表。 */
export interface StatusNames {
    readonly marketNameOf: (key: string) => string;
    readonly join: (items: ReadonlyArray<string>) => string;
}

const PLAIN_NAMES: StatusNames = {marketNameOf: (key) => key, join: (items) => items.join(", ")};

/** 命中的封禁来自哪几个市场（去重后按界面语言连接）。 */
export function bannedMarketsText(item: PluginListEntry, names: StatusNames): string {
    return names.join([...new Set(bansOf(item).map((ban) => names.marketNameOf(ban.market)))]);
}

/** 主徽标的文字比第二行短：不兼容与封禁只写状态，市场与原因在详情里。 */
function primaryText(text: PluginText, item: PluginListEntry, kind: PluginStatusKind, problemCount: number, names: StatusNames): string {
    if (kind === "incompatible") return text("status.incompatible");
    if (kind === "banned") return text("status.banned");
    if (kind === "update") return text("status.updatableShort");
    return statusText(text, item, kind, problemCount, names);
}

/** 左栏悬浮提示：谁封的、为什么（多个市场各写一段）。 */
function bannedLongText(text: PluginText, item: PluginListEntry, names: StatusNames): string {
    return names.join(bansOf(item).map((ban) => text("status.bannedWithReason", {market: names.marketNameOf(ban.market), reason: ban.reason})));
}

export function statusViewOf(text: PluginText, item: PluginListEntry, problemCount: number, names: StatusNames = PLAIN_NAMES): StatusView {
    const kinds = statusKindsOf(item, problemCount);
    const first = kinds[0];
    const primary: PrimaryStatus | null = first === undefined
        ? null
        : {kind: first, text: primaryText(text, item, first, problemCount, names), longText: first === "banned" ? bannedLongText(text, item, names) : statusText(text, item, first, problemCount, names), ...BADGE[first]};
    const disabled = item.source === "third-party" && item.state === "disabled" && !item.pending.some((change) => change.kind === "disable" || change.kind === "enable");
    const secondary = [
        // 主徽标只写第一条待生效变化，其余的变化（例如升级加禁用）进第二行。
        ...(first === "pending" ? item.pending.slice(1).map((change) => pendingText(text, change, item.version)) : []),
        ...kinds.slice(1).map((kind) => statusText(text, item, kind, problemCount, names)),
        ...(disabled ? [text("status.disabled")] : []),
    ];
    return {kinds, primary, secondary, disabled, problemCount: problemCount + (problemCount === 0 && hasNotLoadedProblem(item) ? 1 : 0)};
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

/** 已装插件的来源写成一句：来源是市场时写市场（与安装确认框同一个函数），市场已被移除时退回地址；没有来源记录的交回 null。 */
export function originLineOf(text: PluginText, item: PluginListEntry, originMarket: (url: string) => MarketIdentity | null): string | null {
    const origin = item.origin ?? null;
    if (origin === null) return null;
    const market = origin.kind === "market" ? originMarket(origin.market) : null;
    return market === null ? originText(text, origin) : marketOriginText(text, market);
}

export interface ContributionCounts {
    readonly serverCode: boolean;
    readonly browserCode: boolean;
    readonly agentTools: number;
    readonly views: number;
    readonly skills: number;
    readonly profiles: number;
    /** 旧的包说明与旧市场索引没有它，当作 0。 */
    readonly botPresets?: number;
}

/**
 * 贡献摘要一行，例如“服务端代码、3 个 Agent 工具、1 个视图、2 个 Skill”；列表按界面语言连接（`join`）。摘要总是单独成行显示，
 * 所以连接之后把首字母大写：英文的各项在目录里小写，因为它们大多在句中；中文没有大小写，不受影响。
 */
export function contributionsText(text: PluginText, contributes: ContributionCounts, join: (parts: ReadonlyArray<string>) => string): string {
    const botPresets = contributes.botPresets ?? 0;
    const parts = [
        ...(contributes.serverCode ? [text("contrib.serverCode")] : []),
        ...(contributes.browserCode ? [text("contrib.browserCode")] : []),
        ...(contributes.agentTools > 0 ? [text("contrib.agentTools", {count: contributes.agentTools})] : []),
        ...(contributes.views > 0 ? [text("contrib.views", {count: contributes.views})] : []),
        ...(contributes.skills > 0 ? [text("contrib.skills", {count: contributes.skills})] : []),
        ...(contributes.profiles > 0 ? [text("contrib.profiles", {count: contributes.profiles})] : []),
        ...(botPresets > 0 ? [text("contrib.botPresets", {count: botPresets})] : []),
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
    "index-signature-invalid": "stageErrors.index-signature-invalid",
    "index-expired": "stageErrors.index-expired",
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
