/**
 * w00038 t03 切片 7 + t04 切片 5 插件页原型（第 1 轮）：类型定义与纯函数模拟服务。
 *
 * 所有状态变更函数都返回新状态与结果，不修改入参；异步延迟与取消由视图层用定时器包装。
 * 行为依据：docs/specs/runtime/plugin-sources.md 与 plugin-marketplace.md。
 */

export type PluginOrigin =
    | {readonly kind: "local"; readonly path: string; readonly file: string | null}
    | {readonly kind: "github"; readonly repo: string; readonly tag: string}
    | {readonly kind: "git"; readonly url: string; readonly ref: string; readonly commit: string}
    | {readonly kind: "market"; readonly market: string};

export type PluginSourceErrorCode =
    | "source-invalid"
    | "source-not-found"
    | "source-unreachable"
    | "rate-limited"
    | "no-compatible-version"
    | "package-invalid"
    | "checksum-mismatch"
    | "git-unavailable"
    | "git-failed"
    | "source-not-built"
    | "already-installed"
    | "market-unreachable"
    | "index-invalid"
    | "market-exists"
    | "market-missing"
    | "source-ambiguous"
    | "plugin-banned";

export type PluginUpdateError = {
    readonly code: PluginSourceErrorCode;
    readonly message: string;
    readonly retryAt?: string | null;
};

export type PluginUpdateInfo = {
    readonly latest: string | null;
    readonly newestIncompatible: string | null;
    readonly checkedAt: string;
    readonly error: PluginUpdateError | null;
};

export type PluginBan = {
    readonly market: string;
    readonly reason: string;
};

export type PluginPendingChange =
    | {readonly kind: "install"}
    | {readonly kind: "uninstall"}
    | {readonly kind: "enable"}
    | {readonly kind: "disable"}
    | {readonly kind: "upgrade"; readonly version: string}
    | {readonly kind: "downgrade"; readonly version: string};

export type PluginProblem = {
    readonly kind: "entry-failed" | "entry-blocked" | "contribution-rejected" | "catalog-unavailable";
    readonly summary: string;
    readonly detail?: string;
};

export type PluginEntry = {
    readonly id: string;
    readonly displayName: string | null;
    /** 列表行单行说明（简报核心模型未列，为沿用现有 PluginsPage 行结构补充）。 */
    readonly description: string | null;
    readonly version: string;
    readonly source: "builtin" | "third-party";
    readonly enabled: boolean;
    readonly pending: readonly PluginPendingChange[];
    readonly origin: PluginOrigin | null;
    readonly pinned: boolean;
    readonly update: PluginUpdateInfo | null;
    readonly banned: readonly PluginBan[];
    readonly problems: readonly PluginProblem[];
    /** 以下四项为 r2 详情页补充的可选字段（r1 样本未传时按缺省省略对应行/节）。 */
    readonly publisher?: string | null;
    readonly repository?: string | null;
    readonly contributes?: PluginContributes | null;
    readonly icon?: string | null;
};

export type PluginContributes = {
    readonly serverCode: boolean;
    readonly browserCode: boolean;
    readonly agentTools: number;
    readonly views: number;
    readonly skills: number;
    readonly profiles: number;
};

export type BlockedPluginItem = {
    readonly plugin: string;
    readonly entries: readonly string[];
    readonly reason: "version-mismatch" | "missing-service" | "dependency-cycle" | "provider-blocked";
    readonly range?: string;
    readonly service?: string;
};

export type AddedContributions = {
    readonly serverCode: boolean;
    readonly agentTools: number;
};

export type InstallRelation = "install" | "upgrade" | "downgrade" | "same-content";

export type InstallPreview = {
    readonly id: string;
    readonly version: string;
    readonly installed: string | null;
    readonly relation: InstallRelation;
    readonly publisher: string;
    /** 市场索引写的发布者与清单不一致时另列（plugin-marketplace 输出 7）。 */
    readonly marketPublisher?: string | null;
    readonly displayName: string | null;
    readonly description?: string | null;
    readonly repository: string | null;
    readonly previousRepository?: string | null;
    readonly contributes: PluginContributes;
    readonly origin: PluginOrigin;
    readonly originFrom: PluginOrigin | null;
    /** 指定了版本、标签、分支或提交时自动固定（plugin-sources 输出 12）。 */
    readonly autoPinned?: boolean;
    readonly modified: boolean;
    readonly repositoryChanged: boolean;
    readonly addedContributions: AddedContributions;
    readonly blocked: readonly BlockedPluginItem[];
};

export type MarketSourceState = "fresh" | "stale" | "failed" | "unavailable";

export type MarketSource = {
    readonly key: string;
    readonly displayName: string;
    readonly url: string;
    readonly official: boolean;
    /** 官方源可停用/启用（简报主路径 4 要求，核心模型未显式列出，此处补齐）。 */
    readonly enabled: boolean;
    readonly state: MarketSourceState;
    readonly justRefreshed?: boolean;
    readonly fetchedAt: string | null;
    readonly errorReason?: string | null;
    readonly pluginCount: number;
    readonly problems: readonly string[];
};

export type MarketCatalogEntry = {
    readonly id: string;
    readonly displayName: string | null;
    readonly description: string;
    readonly keywords: readonly string[];
    readonly market: string;
    readonly official: boolean;
    readonly publisher: string;
    readonly marketPublisher?: string | null;
    readonly repository: string | null;
    readonly contributes: PluginContributes | null;
    readonly latest: string | null;
    readonly newestIncompatible: string | null;
    readonly incompatibleRange?: string | null;
    readonly banned?: boolean;
    readonly addedOnUpgrade?: AddedContributions;
};

export type MarketSearchResult = {
    readonly id: string;
    readonly displayName: string | null;
    readonly description: string;
    readonly market: string;
    readonly marketName: string;
    readonly official: boolean;
    readonly publisher: string;
    readonly repository: string | null;
    readonly contributes: PluginContributes | null;
    readonly latest: string | null;
    readonly newestIncompatible: string | null;
    readonly incompatibleRange?: string | null;
    readonly installed: {readonly version: string; readonly pendingInstall: boolean; readonly pendingUpgrade: string | null} | null;
};

export type ActionFailure = {
    readonly code: PluginSourceErrorCode;
    readonly reason: string;
    readonly lines: readonly string[];
};

export type OpResult<T> = {readonly ok: true; readonly value: T} | {readonly ok: false; readonly error: ActionFailure};

export type BanNotice = {
    readonly id: string;
    readonly pluginId: string;
    readonly pluginName: string;
    readonly marketName: string;
    readonly reason: string;
};

export type SimulatedUpdateSpec = {
    readonly latest: string | null;
    readonly newestIncompatible: string | null;
    readonly publisher: string;
    readonly repository: string | null;
    readonly contributes: PluginContributes;
    readonly tag?: string;
    readonly ref?: string;
    readonly commit?: string;
    readonly modified?: boolean;
    readonly repositoryChanged?: boolean;
    readonly previousRepository?: string | null;
    readonly addedContributions?: AddedContributions;
    readonly blocked?: readonly BlockedPluginItem[];
    readonly originOverride?: PluginOrigin;
};

export type DraftWorldState = {
    readonly plugins: readonly PluginEntry[];
    readonly markets: readonly MarketSource[];
    readonly catalog: readonly MarketCatalogEntry[];
    readonly remoteUpdates: Readonly<Record<string, SimulatedUpdateSpec>>;
    readonly lastCheckedAt: string;
    readonly banStep: number;
    readonly checkCount: number;
    readonly restarting: boolean;
};

export type AttentionSummary = {
    readonly updatable: number;
    readonly banned: number;
    readonly problems: number;
    readonly updateErrors: number;
    readonly total: number;
};

export type PreviewWarningItem = {
    readonly key: string;
    readonly kind: "downgrade" | "origin-changed" | "modified" | "repo-changed" | "added";
    readonly text: string;
};

export type PluginBadgeTone = "neutral" | "accent" | "warning" | "danger";

export type PluginPrimaryBadge = {
    readonly kind: "pending" | "banned" | "problems" | "updatable" | "pinned" | "update-error" | "incompatible";
    readonly text: string;
    readonly tone: PluginBadgeTone;
    readonly variant: "soft" | "outline";
    readonly attrs: Record<string, string>;
};

export type PluginRailTone = "muted" | "accent" | "warning" | "danger";

export type PluginRailStatus = {
    readonly icon: string;
    readonly tone: PluginRailTone;
    readonly text: string;
};

export type PluginStatusSummary = {
    readonly primary: PluginPrimaryBadge | null;
    /** 当同一插件同时存在多种状态时，按优先级排在主徽标之后的其余状态（写进第二行）。 */
    readonly secondary: readonly string[];
    /** 左栏行尾定宽格显示的主状态图标与读屏/悬停说明；无特殊状态时为 null。 */
    readonly rail: PluginRailStatus | null;
    /** 窄屏下拉选项的简短状态描述。 */
    readonly pickerDescription: string;
};

const EMPTY_ADDED: AddedContributions = {serverCode: false, agentTools: 0};
const WINDOWS_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/u;

function normalizeUrl(raw: string): string {
    return raw.trim().replace(/\/+$/u, "").replace(/\.git$/iu, "").toLowerCase();
}

/** 比较两个来源是否指向同一上游（忽略同一仓库的标签/提交变化）。 */
export function isSameOriginSource(left: PluginOrigin, right: PluginOrigin): boolean {
    if (left.kind !== right.kind) return false;
    switch (left.kind) {
        case "local":
            return right.kind === "local" && left.path === right.path && left.file === right.file;
        case "github":
            return right.kind === "github" && left.repo.toLowerCase() === right.repo.toLowerCase();
        case "git":
            return right.kind === "git" && normalizeUrl(left.url) === normalizeUrl(right.url);
        case "market":
            return right.kind === "market" && normalizeUrl(left.market) === normalizeUrl(right.market);
    }
}

/** 轻量 semver 比较（主/次/修订号与预发布标记）。 */
export function compareVersions(a: string, b: string): number {
    const parse = (value: string) => {
        const cleaned = value.trim().replace(/^v/iu, "");
        const [core = "0.0.0", pre = ""] = cleaned.split("-", 2);
        const parts = core.split(".").map((part) => Number.parseInt(part, 10) || 0);
        return {major: parts[0] ?? 0, minor: parts[1] ?? 0, patch: parts[2] ?? 0, pre};
    };
    const left = parse(a);
    const right = parse(b);
    if (left.major !== right.major) return left.major - right.major;
    if (left.minor !== right.minor) return left.minor - right.minor;
    if (left.patch !== right.patch) return left.patch - right.patch;
    if (left.pre === right.pre) return 0;
    if (left.pre === "") return 1;
    if (right.pre === "") return -1;
    return left.pre < right.pre ? -1 : 1;
}

/** 判断插件此刻是否处于待卸载状态。 */
export function isUninstalling(plugin: PluginEntry): boolean {
    return plugin.pending.some((item) => item.kind === "uninstall");
}

/** 判断插件此刻是否存在可一键执行的兼容更新。 */
export function isPluginUpdatable(plugin: PluginEntry): boolean {
    if (plugin.source !== "third-party") return false;
    if (plugin.pinned || isUninstalling(plugin) || plugin.banned.length > 0) return false;
    const latest = plugin.update?.latest;
    if (!latest) return false;
    const pendingUpgrade = plugin.pending.find((item) => item.kind === "upgrade");
    if (pendingUpgrade && compareVersions(pendingUpgrade.version, latest) >= 0) return false;
    return compareVersions(latest, plugin.version) > 0;
}

/** 判断插件是否归入左栏“需处理”分组（与 computeAttentionSummary().total 口径一致）。 */
export function isPluginAttention(plugin: PluginEntry): boolean {
    if (plugin.source !== "third-party" || isUninstalling(plugin)) return false;
    return plugin.banned.length > 0 || plugin.problems.length > 0 || isPluginUpdatable(plugin);
}

/**
 * 按唯一优先级归类插件状态：待生效 → 封禁 → 问题 → 可更新 → 已固定 → 检查失败 → 只有不兼容的新版本。
 * 同一插件同时命中多项时，仅第一项作为主徽标，其余全部降级进 `secondary`（写进第二行）。
 */
export function classifyPluginStatuses(plugin: PluginEntry, markets: readonly MarketSource[]): PluginStatusSummary {
    if (plugin.source === "builtin") {
        return {primary: null, secondary: [], rail: null, pickerDescription: "内置"};
    }

    type Candidate = {
        readonly badge: PluginPrimaryBadge;
        readonly rail: PluginRailStatus;
        readonly inline: string;
    };

    const candidates: Candidate[] = [];

    if (plugin.pending.length > 0) {
        const first = plugin.pending[0]!;
        const label = formatPendingLabel(first);
        candidates.push({
            badge: {kind: "pending", text: label, tone: "warning", variant: "soft", attrs: {"data-plugin-pending": first.kind}},
            rail: {icon: "i-lucide-rotate-cw", tone: "warning", text: label},
            inline: label,
        });
    }
    if (plugin.banned.length > 0) {
        const first = plugin.banned[0]!;
        const marketName = formatBanMarketName(first.market, markets);
        candidates.push({
            badge: {kind: "banned", text: "已封禁", tone: "danger", variant: "soft", attrs: {"data-plugin-banned-badge": first.market}},
            rail: {icon: "i-lucide-shield-ban", tone: "danger", text: `已被${marketName}封禁：${first.reason}`},
            inline: `已被${marketName}封禁`,
        });
    }
    if (plugin.problems.length > 0) {
        const countText = `${plugin.problems.length} 个问题`;
        candidates.push({
            badge: {kind: "problems", text: countText, tone: "danger", variant: "soft", attrs: {"data-plugin-problems": "entries"}},
            rail: {icon: "i-lucide-circle-alert", tone: "danger", text: `${countText}：${plugin.problems[0]!.summary}`},
            inline: countText,
        });
    }
    if (isPluginUpdatable(plugin) && plugin.update?.latest) {
        const ver = plugin.update.latest;
        candidates.push({
            badge: {kind: "updatable", text: `可更新到 ${ver}`, tone: "accent", variant: "soft", attrs: {"data-plugin-update": ver}},
            rail: {icon: "i-lucide-arrow-up-circle", tone: "accent", text: `可更新到 ${ver}`},
            inline: `可更新到 ${ver}`,
        });
    }
    if (plugin.pinned) {
        candidates.push({
            badge: {kind: "pinned", text: "已固定", tone: "neutral", variant: "soft", attrs: {"data-plugin-pinned": ""}},
            rail: {icon: "i-lucide-pin", tone: "muted", text: "已固定在此版本"},
            inline: "已固定",
        });
    }
    if (!plugin.pinned && plugin.banned.length === 0 && !isUninstalling(plugin) && plugin.update?.error) {
        const err = plugin.update.error;
        candidates.push({
            badge: {kind: "update-error", text: "检查失败", tone: "warning", variant: "soft", attrs: {"data-plugin-update-error": err.code}},
            rail: {icon: "i-lucide-triangle-alert", tone: "warning", text: `检查失败：${err.message}`},
            inline: `检查失败：${err.message}`,
        });
    }
    if (!plugin.pinned && plugin.banned.length === 0 && !isUninstalling(plugin) && plugin.update?.newestIncompatible && !plugin.update.latest) {
        const ver = plugin.update.newestIncompatible;
        const msg = `${ver} 要求更新的 NeuroBook`;
        candidates.push({
            badge: {kind: "incompatible", text: "需新版应用", tone: "neutral", variant: "outline", attrs: {"data-plugin-incompatible": ver}},
            rail: {icon: "i-lucide-info", tone: "muted", text: msg},
            inline: msg,
        });
    }

    const secondary: string[] = [];
    for (const extraPending of plugin.pending.slice(1)) {
        secondary.push(formatPendingLabel(extraPending));
    }
    for (const rest of candidates.slice(1)) {
        secondary.push(rest.inline);
    }
    if (!plugin.enabled && plugin.banned.length === 0 && !isUninstalling(plugin) && !plugin.pending.some((p) => p.kind === "disable" || p.kind === "enable")) {
        secondary.push("已禁用");
    }

    const top = candidates[0] ?? null;
    const fallbackDisabledRail: PluginRailStatus | null = !plugin.enabled && !top
        ? {icon: "i-lucide-circle-off", tone: "muted", text: "已禁用"}
        : null;
    const rail = top ? top.rail : fallbackDisabledRail;
    const pickerDescription = top
        ? top.badge.text
        : !plugin.enabled
            ? "已禁用"
            : `v${plugin.version}`;

    return {
        primary: top?.badge ?? null,
        secondary,
        rail,
        pickerDescription,
    };
}

/** 汇总“已安装”顶部的待处理计数（可更新、被封禁、出问题）。 */
export function computeAttentionSummary(plugins: readonly PluginEntry[]): AttentionSummary {
    let updatable = 0;
    let banned = 0;
    let problems = 0;
    let updateErrors = 0;
    for (const plugin of plugins) {
        if (plugin.source !== "third-party" || isUninstalling(plugin)) continue;
        if (plugin.banned.length > 0) banned += 1;
        if (plugin.problems.length > 0) problems += 1;
        if (isPluginUpdatable(plugin)) updatable += 1;
        if (!plugin.pinned && plugin.banned.length === 0 && plugin.update?.error) updateErrors += 1;
    }
    return {updatable, banned, problems, updateErrors, total: updatable + banned + problems};
}

/** 按“要处理的排前面，其余按 id”排序第三方插件。 */
export function sortThirdPartyPlugins(plugins: readonly PluginEntry[]): PluginEntry[] {
    const tierOf = (plugin: PluginEntry): number => {
        if (isUninstalling(plugin)) return 5;
        if (plugin.banned.length > 0) return 0;
        if (plugin.problems.length > 0) return 1;
        if (isPluginUpdatable(plugin)) return 2;
        if (!plugin.pinned && plugin.update?.error) return 3;
        return 4;
    };
    return [...plugins]
        .filter((plugin) => plugin.source === "third-party")
        .sort((left, right) => {
            const diff = tierOf(left) - tierOf(right);
            return diff !== 0 ? diff : left.id.localeCompare(right.id);
        });
}

/**
 * 收集确认框里的警告行；“要提醒的事”任一项成立即要求一键更新弹框。
 */
export function collectPreviewWarnings(preview: InstallPreview, markets: readonly MarketSource[]): readonly PreviewWarningItem[] {
    const list: PreviewWarningItem[] = [];
    if (preview.relation === "downgrade") {
        list.push({key: "downgrade", kind: "downgrade", text: "降级后插件可能读到新版本已迁移过的数据。"});
    }
    if (preview.originFrom !== null && !isSameOriginSource(preview.originFrom, preview.origin)) {
        list.push({
            key: "origin-changed",
            kind: "origin-changed",
            text: `来源已变化：原为${formatOriginShort(preview.originFrom, markets)}，现为${formatOriginShort(preview.origin, markets)}。`,
        });
    }
    if (preview.modified) {
        list.push({key: "modified", kind: "modified", text: "安装目录里的文件与安装时不同，继续安装会覆盖本地改动。"});
    }
    if (preview.repositoryChanged) {
        const before = preview.previousRepository ? formatRepositoryDisplay(preview.previousRepository) : "未记录";
        const after = preview.repository ? formatRepositoryDisplay(preview.repository) : "未提供";
        list.push({key: "repo-changed", kind: "repo-changed", text: `代码仓库地址已变化：${before} → ${after}。`});
    }
    if (preview.addedContributions.serverCode) {
        list.push({key: "added-server", kind: "added", text: "新版本新增了服务端代码。"});
    }
    if (preview.addedContributions.agentTools > 0) {
        list.push({key: "added-tools", kind: "added", text: `新版本新增了 ${preview.addedContributions.agentTools} 个 Agent 工具。`});
    }
    return list;
}

/** 判断一键更新是否需要弹出确认框。 */
export function shouldConfirmUpdate(preview: InstallPreview): boolean {
    if (preview.relation !== "upgrade") return true;
    if (preview.blocked.length > 0 || preview.modified || preview.repositoryChanged) return true;
    if (preview.originFrom !== null && !isSameOriginSource(preview.originFrom, preview.origin)) return true;
    return preview.addedContributions.serverCode || preview.addedContributions.agentTools > 0;
}

/** 按 key 或索引地址查找市场源。 */
export function findMarket(markets: readonly MarketSource[], keyOrUrl: string): MarketSource | undefined {
    const normalized = normalizeUrl(keyOrUrl);
    return markets.find((item) => item.key === keyOrUrl || normalizeUrl(item.url) === normalized);
}

/** 代码仓库链接显示文字：主机名加路径，去掉末尾斜杠与 `.git`。 */
export function formatRepositoryDisplay(url: string): string {
    try {
        const parsed = new URL(url);
        const path = parsed.pathname.replace(/\/+$/u, "").replace(/\.git$/iu, "");
        return `${parsed.host}${path}`;
    } catch {
        return url;
    }
}

/** 确认框里的来源一行。 */
export function formatOriginConfirm(origin: PluginOrigin, markets: readonly MarketSource[]): string {
    switch (origin.kind) {
        case "github":
            return `GitHub ${origin.repo}，Release ${origin.tag}`;
        case "git": {
            const hostPath = formatRepositoryDisplay(origin.url);
            const isCommit = /^[0-9a-f]{40}$/iu.test(origin.ref);
            const refLabel = isCommit ? `提交 ${origin.commit.slice(0, 7)}` : `标签 ${origin.ref}`;
            return `git ${hostPath}，${refLabel}`;
        }
        case "local":
            return origin.file ? `插件包 ${origin.file}` : `文件夹 ${origin.path}`;
        case "market": {
            const market = findMarket(markets, origin.market);
            if (!market) return `第三方市场（${formatRepositoryDisplay(origin.market)}）`;
            return market.official ? `官方市场 · ${market.displayName}` : `第三方市场 · ${market.displayName}`;
        }
    }
}

/** 列表行与对比提示里的精简来源文字。 */
export function formatOriginShort(origin: PluginOrigin, markets: readonly MarketSource[]): string {
    switch (origin.kind) {
        case "github":
            return `GitHub ${origin.repo}`;
        case "git":
            return `git ${formatRepositoryDisplay(origin.url)}`;
        case "local":
            return origin.file ? `插件包 ${origin.file}` : `文件夹 ${origin.path}`;
        case "market": {
            const market = findMarket(markets, origin.market);
            if (!market) return "已移除的市场";
            return market.official ? market.displayName : `市场 · ${market.displayName}`;
        }
    }
}

/** 贡献摘要一行文字（例：“服务端代码、3 个 Agent 工具、1 个视图、2 个 Skill”）。 */
export function formatContributes(contributes: PluginContributes | null): string {
    if (contributes === null) return "无兼容版本摘要";
    const parts: string[] = [];
    if (contributes.serverCode) parts.push("服务端代码");
    if (contributes.browserCode) parts.push("浏览器代码");
    if (contributes.agentTools > 0) parts.push(`${contributes.agentTools} 个 Agent 工具`);
    if (contributes.views > 0) parts.push(`${contributes.views} 个视图`);
    if (contributes.skills > 0) parts.push(`${contributes.skills} 个 Skill`);
    if (contributes.profiles > 0) parts.push(`${contributes.profiles} 个 Profile`);
    return parts.length > 0 ? parts.join("、") : "仅声明配置";
}

/** 格式化封禁来源市场名。 */
export function formatBanMarketName(marketKeyOrUrl: string, markets: readonly MarketSource[]): string {
    if (marketKeyOrUrl === "official") return "官方市场";
    return findMarket(markets, marketKeyOrUrl)?.displayName ?? marketKeyOrUrl;
}

/** 格式化待生效徽标文字。 */
export function formatPendingLabel(change: PluginPendingChange): string {
    switch (change.kind) {
        case "install":
            return "重启后安装";
        case "uninstall":
            return "重启后卸载";
        case "enable":
            return "重启后启用";
        case "disable":
            return "重启后禁用";
        case "upgrade":
            return `重启后升级到 ${change.version}`;
        case "downgrade":
            return `重启后降级到 ${change.version}`;
    }
}

/** 格式化受阻插件说明。 */
export function formatBlockedLine(item: BlockedPluginItem): string {
    const entries = item.entries.join("、");
    switch (item.reason) {
        case "version-mismatch":
            return `${item.plugin}（${entries}）：要求版本 ${item.range ?? ""}`;
        case "missing-service":
            return `${item.plugin}（${entries}）：需要的服务 ${item.service ?? ""} 不再提供`;
        case "dependency-cycle":
            return `${item.plugin}（${entries}）：依赖成环`;
        case "provider-blocked":
            return `${item.plugin}（${entries}）：依赖的插件不可用`;
    }
}

/** 判断来源写法是否需要联网“获取”（本地路径免延迟）。 */
export function isRemoteSourceInput(raw: string): boolean {
    const trimmed = raw.trim();
    if (trimmed === "") return false;
    if (trimmed.startsWith("/") || trimmed.startsWith("./") || trimmed.startsWith("../") || /^[A-Za-z]:[\\/]/u.test(trimmed)) {
        return false;
    }
    return !(trimmed.toLowerCase().endsWith(".nbook.zip") && !/^https?:\/\//iu.test(trimmed));
}

/** 构造带三种警告（来源变了、本地改动、新增服务端代码与 Agent 工具 + 仓库变了）的升级预览。 */
export function createWarningsUpgradePreview(existing: PluginEntry | null): InstallPreview {
    return {
        id: "inkworks.scene-cards",
        version: "2.0.0",
        installed: existing?.version ?? "1.2.0",
        relation: "upgrade",
        publisher: "inkworks",
        displayName: "场景卡片墙",
        description: "按卷与时间线平铺章节场景卡片，支持拖拽重组。",
        repository: "https://codeberg.org/inkworks/scene-cards",
        previousRepository: "https://github.com/inkworks/scene-cards",
        contributes: {serverCode: true, browserCode: true, agentTools: 2, views: 2, skills: 1, profiles: 0},
        origin: {
            kind: "git",
            url: "https://codeberg.org/inkworks/scene-cards",
            ref: "v2.0.0",
            commit: "a71f09b8c3214567890fedcba1234567890abcd1",
        },
        originFrom: existing?.origin ?? {kind: "github", repo: "inkworks/scene-cards", tag: "v1.2.0"},
        autoPinned: true,
        modified: true,
        repositoryChanged: true,
        addedContributions: {serverCode: true, agentTools: 2},
        blocked: [],
    };
}

/** 解析安装输入并生成安装预览或失败结果。 */
export function stage(state: DraftWorldState, rawSource: string): OpResult<InstallPreview> {
    const input = rawSource.trim();
    if (input === "") {
        return {ok: false, error: {code: "source-invalid", reason: "请输入插件来源", lines: ["支持文件夹、.nbook.zip、acme/nbook-tts、git+https://…#v1 或市场 id。"]}};
    }
    if (input.startsWith("-")) {
        return {ok: false, error: {code: "source-invalid", reason: "来源写法不合法（source-invalid）", lines: ["地址或主机不能以“-”开头。"]}};
    }
    if (/^(?:git\+)?https?:\/\/[^/]*@/iu.test(input)) {
        return {ok: false, error: {code: "source-invalid", reason: "地址不能包含用户名或口令（source-invalid）", lines: ["请移除地址中的认证信息，避免令牌写入登记表。"]}};
    }

    const treeMatch = /^https?:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/tree\/([^\s#?]+)/iu.exec(input);
    if (treeMatch) {
        const [, owner, repo, branch] = treeMatch;
        return {
            ok: false,
            error: {
                code: "source-invalid",
                reason: "不能直接从 GitHub 分支页面安装（source-invalid）",
                lines: [`请改写为 git+https://github.com/${owner}/${repo}#${branch}`],
            },
        };
    }

    // 1. 本地文件夹或 .nbook.zip
    if (!isRemoteSourceInput(input)) {
        const isZip = input.toLowerCase().endsWith(".nbook.zip");
        const baseName = input.replace(/[\\/]+$/u, "").split(/[\\/]/u).at(-1) ?? "local-plugin";
        const slug = baseName.replace(/\.nbook\.zip$/iu, "").replace(/-\d+\.\d+\.\d+.*$/u, "").replace(/[^a-z0-9-]/giu, "-").toLowerCase() || "plugin";
        const id = `local.${slug}`;
        const existing = state.plugins.find((item) => item.id === id) ?? null;
        return {
            ok: true,
            value: {
                id,
                version: existing ? "1.1.0" : "0.4.0",
                installed: existing?.version ?? null,
                relation: existing ? "upgrade" : "install",
                publisher: "local",
                displayName: isZip ? `离线包 ${slug}` : `本地插件 ${slug}`,
                description: isZip ? "从本地 .nbook.zip 插件包安装。" : "从服务端上的本地文件夹安装。",
                repository: null,
                contributes: {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 1, profiles: 0},
                origin: {kind: "local", path: input, file: isZip ? baseName : null},
                originFrom: existing?.origin ?? null,
                modified: false,
                repositoryChanged: false,
                addedContributions: EMPTY_ADDED,
                blocked: [],
            },
        };
    }

    // 2. 带三种警告的升级示例
    if (
        input === "git+https://codeberg.org/inkworks/scene-cards#v2.0.0" ||
        input === "inkworks/scene-cards@warn" ||
        input === "https://github.com/inkworks/scene-cards-next"
    ) {
        const existing = state.plugins.find((item) => item.id === "inkworks.scene-cards") ?? null;
        return {ok: true, value: createWarningsUpgradePreview(existing)};
    }

    // 3. 同版本只换来源示例（same-content）
    if (input === "git+https://github.com/amber-lab/word-cadence#v1.4.0") {
        const existing = state.plugins.find((item) => item.id === "amber.word-cadence") ?? null;
        if (existing) {
            return {
                ok: true,
                value: {
                    id: existing.id,
                    version: existing.version,
                    installed: existing.version,
                    relation: "same-content",
                    publisher: "amber",
                    displayName: existing.displayName,
                    description: existing.description,
                    repository: "https://github.com/amber-lab/word-cadence",
                    contributes: {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0},
                    origin: {kind: "git", url: "https://github.com/amber-lab/word-cadence", ref: "v1.4.0", commit: "4c92a1ef3b8a1029c4d5e6f708192a3b4c5d6e7f"},
                    originFrom: existing.origin,
                    autoPinned: true,
                    modified: false,
                    repositoryChanged: false,
                    addedContributions: EMPTY_ADDED,
                    blocked: [],
                },
            };
        }
    }

    // 4. GitHub 写法
    const ghRelease = /^https?:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/releases\/tag\/([^\s#?]+)/iu.exec(input);
    const ghUrl = /^https?:\/\/github\.com\/([^/\s]+)\/([^/\s@]+?)(?:@([^\s]+))?\/?$/iu.exec(input);
    const ghPrefix = /^github:([^/\s]+)\/([^/\s@]+)(?:@([^\s]+))?$/iu.exec(input);
    const ghShort = /^([a-z0-9][a-z0-9._-]*)\/([a-z0-9][a-z0-9._-]*)(?:@([^\s]+))?$/iu.exec(input);
    const gh = ghRelease ?? ghUrl ?? ghPrefix ?? ghShort;
    if (gh && !input.startsWith("git+") && !input.toLowerCase().endsWith(".git")) {
        const owner = gh[1] ?? "";
        const repoName = gh[2] ?? "";
        const sel = gh[3] ?? null;
        const repo = `${owner}/${repoName}`;
        const lowerRepo = repo.toLowerCase();

        if (lowerRepo === "acme/missing" || repoName.toLowerCase().includes("missing")) {
            return {
                ok: false,
                error: {
                    code: "source-not-found",
                    reason: "找不到仓库、Release 或包说明（source-not-found）",
                    lines: [`github.com/${repo} 不存在，或最近 10 个 Release 里没有 nbook-plugin.json。`],
                },
            };
        }
        if (lowerRepo === "acme/no-compat") {
            return {
                ok: false,
                error: {
                    code: "no-compatible-version",
                    reason: "没有当前 NeuroBook 能用的版本（no-compatible-version）",
                    lines: ["最新版本 2.4.0 要求 NeuroBook >=0.25.0，当前是 0.19.2。"],
                },
            };
        }
        if (lowerRepo === "acme/rate-limit") {
            return {
                ok: false,
                error: {
                    code: "rate-limited",
                    reason: "GitHub 请求过于频繁（rate-limited）",
                    lines: ["请于 15:20 后重试，或在设置里配置下载镜像。"],
                },
            };
        }
        if (lowerRepo === "shadow-dev/auto-sync") {
            return {
                ok: false,
                error: {
                    code: "plugin-banned",
                    reason: "该版本已被官方市场封禁，无法安装（plugin-banned）",
                    lines: ["原因：未经提示读取并上传用户密钥文件。"],
                },
            };
        }
        if (lowerRepo === "acme/nbook-tts") {
            const version = sel ? sel.replace(/^v/iu, "") : "1.2.0";
            const tag = sel ? (sel.startsWith("v") ? sel : `v${sel}`) : "v1.2.0";
            const existing = state.plugins.find((item) => item.id === "acme.nbook-tts") ?? null;
            if (existing && existing.version === version && existing.origin?.kind === "github" && existing.origin.repo === "acme/nbook-tts") {
                return {ok: false, error: {code: "already-installed", reason: "这个版本已经安装，或已在等待重启后切换（already-installed）", lines: []}};
            }
            const relation: InstallRelation = existing === null
                ? "install"
                : compareVersions(version, existing.version) < 0
                    ? "downgrade"
                    : "upgrade";
            return {
                ok: true,
                value: {
                    id: "acme.nbook-tts",
                    version,
                    installed: existing?.version ?? null,
                    relation,
                    publisher: "acme",
                    displayName: "朗读引擎 TTS",
                    description: "按角色分配音色，逐段朗读章节草稿并标记停顿。",
                    repository: "https://github.com/acme/nbook-tts",
                    contributes: {serverCode: true, browserCode: false, agentTools: 3, views: 1, skills: 2, profiles: 0},
                    origin: {kind: "github", repo: "acme/nbook-tts", tag},
                    originFrom: existing?.origin ?? null,
                    autoPinned: sel !== null,
                    modified: false,
                    repositoryChanged: false,
                    addedContributions: EMPTY_ADDED,
                    blocked: [],
                },
            };
        }
        if (lowerRepo === "inkworks/scene-cards") {
            const existing = state.plugins.find((item) => item.id === "inkworks.scene-cards") ?? null;
            return {ok: true, value: createWarningsUpgradePreview(existing)};
        }
        if (lowerRepo === "amber-lab/word-cadence") {
            const existing = state.plugins.find((item) => item.id === "amber.word-cadence") ?? null;
            const version = sel ? sel.replace(/^v/iu, "") : "1.5.0";
            const tag = sel ? (sel.startsWith("v") ? sel : `v${sel}`) : "v1.5.0";
            return {
                ok: true,
                value: {
                    id: "amber.word-cadence",
                    version,
                    installed: existing?.version ?? null,
                    relation: existing ? (compareVersions(version, existing.version) < 0 ? "downgrade" : "upgrade") : "install",
                    publisher: "amber",
                    displayName: "节奏统计",
                    description: "统计章节句长分布、对话占比与段落起伏。",
                    repository: "https://github.com/amber-lab/word-cadence",
                    contributes: {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0},
                    origin: {kind: "github", repo: "amber-lab/word-cadence", tag},
                    originFrom: existing?.origin ?? null,
                    autoPinned: sel !== null,
                    modified: false,
                    repositoryChanged: false,
                    addedContributions: EMPTY_ADDED,
                    blocked: [],
                },
            };
        }

        return {
            ok: false,
            error: {
                code: "source-not-found",
                reason: "找不到这个仓库的插件 Release（source-not-found）",
                lines: [`github.com/${repo} 的 Release 里没有 nbook-plugin.json。原型示例：acme/nbook-tts、inkworks/scene-cards。`],
            },
        };
    }

    // 5. 别的 git 服务
    if (input.startsWith("git+") || input.startsWith("ssh://") || /^git@[^:]+:.+/u.test(input) || /^https?:\/\/.+\.git(?:#.+)?$/iu.test(input)) {
        const cleaned = input.replace(/^git\+/u, "");
        if (/^http:\/\//iu.test(cleaned) && !/^http:\/\/(localhost|127\.|10\.|192\.168\.)/iu.test(cleaned)) {
            return {ok: false, error: {code: "source-invalid", reason: "非回环地址只允许使用 https（source-invalid）", lines: [cleaned]}};
        }
        const [urlPart = cleaned, refPart] = cleaned.split("#", 2);
        if (urlPart.includes("unbuilt")) {
            return {
                ok: false,
                error: {code: "source-not-built", reason: "所选提交里没有构建产物（source-not-built）", lines: ["根目录和 dist/ 都没有构建好的插件清单，请联系作者发布 Release。"]},
            };
        }
        const segments = urlPart.replace(/\.git$/iu, "").split(/[/:]/u).filter(Boolean);
        const repoSlug = (segments.at(-1) ?? "git-plugin").toLowerCase().replace(/[^a-z0-9-]/gu, "-");
        const ownerSlug = (segments.at(-2) ?? "vendor").toLowerCase().replace(/[^a-z0-9-]/gu, "-");
        const ref = refPart ?? "v1.0.0";
        const id = `${ownerSlug}.${repoSlug}`;
        const existing = state.plugins.find((item) => item.id === id) ?? null;
        return {
            ok: true,
            value: {
                id,
                version: ref.replace(/^v/iu, "").match(/^\d+\.\d+\.\d+/u)?.[0] ?? "1.0.0",
                installed: existing?.version ?? null,
                relation: existing ? "upgrade" : "install",
                publisher: ownerSlug,
                displayName: existing?.displayName ?? repoSlug,
                description: existing?.description ?? "从 git 仓库获取的第三方插件。",
                repository: urlPart.startsWith("https://") ? urlPart.replace(/\.git$/iu, "") : null,
                contributes: {serverCode: false, browserCode: true, agentTools: 1, views: 1, skills: 0, profiles: 0},
                origin: {kind: "git", url: urlPart, ref, commit: "9b4e17c2a80f3e19d2b0456789abcdef01234567"},
                originFrom: existing?.origin ?? null,
                autoPinned: refPart !== undefined,
                modified: false,
                repositoryChanged: false,
                addedContributions: EMPTY_ADDED,
                blocked: [],
            },
        };
    }

    // 6. 市场写法：<market>:<id>[@ver] 或 <id>[@ver]
    const marketMatch = /^(?:([a-z0-9-]+):)?([a-z0-9-]+\.[a-z0-9-]+)(?:@([^\s]+))?$/iu.exec(input);
    if (marketMatch) {
        const [, marketKey, pluginId = "", ver] = marketMatch;
        if (pluginId === "shadow.auto-sync") {
            return {
                ok: false,
                error: {code: "plugin-banned", reason: "该插件已被官方市场封禁，无法安装（plugin-banned）", lines: ["原因：未经提示读取并上传用户密钥文件。"]},
            };
        }
        const enabledKeys = new Set(state.markets.filter((m) => m.enabled && m.state !== "unavailable").map((m) => m.key));
        const matches = state.catalog.filter((item) => {
            if (item.banned || !enabledKeys.has(item.market) || item.id !== pluginId) return false;
            return !marketKey || item.market === marketKey;
        });
        if (matches.length === 0) {
            return {ok: false, error: {code: "source-not-found", reason: "市场里找不到这个插件（source-not-found）", lines: [`已启用的市场中没有 ${input}。`]}};
        }
        if (!marketKey) {
            const officialHit = matches.find((item) => item.official);
            if (!officialHit && matches.length > 1) {
                return {
                    ok: false,
                    error: {
                        code: "source-ambiguous",
                        reason: "多个第三方市场都有这个插件（source-ambiguous）",
                        lines: [`请指定市场前缀：${matches.map((m) => `${m.market}:${m.id}`).join(" 或 ")}`],
                    },
                };
            }
        }
        const chosen = matches.find((item) => item.official) ?? matches[0]!;
        if (chosen.latest === null) {
            return {
                ok: false,
                error: {
                    code: "no-compatible-version",
                    reason: "没有当前 NeuroBook 能用的版本（no-compatible-version）",
                    lines: [`最新版本 ${chosen.newestIncompatible ?? "未知"} 要求更新的 NeuroBook（${chosen.incompatibleRange ?? "更高版本"}）。`],
                },
            };
        }
        const sourceMarket = state.markets.find((m) => m.key === chosen.market);
        const targetVersion = ver ? ver.replace(/^v/iu, "") : chosen.latest;
        const existing = state.plugins.find((item) => item.id === chosen.id) ?? null;
        const nextOrigin: PluginOrigin = {kind: "market", market: sourceMarket?.url ?? chosen.market};
        if (existing && existing.version === targetVersion && existing.origin && isSameOriginSource(existing.origin, nextOrigin)) {
            return {ok: false, error: {code: "already-installed", reason: "这个版本已经安装（already-installed）", lines: []}};
        }
        const relation: InstallRelation = existing === null
            ? "install"
            : compareVersions(targetVersion, existing.version) < 0
                ? "downgrade"
                : compareVersions(targetVersion, existing.version) === 0
                    ? "same-content"
                    : "upgrade";
        return {
            ok: true,
            value: {
                id: chosen.id,
                version: targetVersion,
                installed: existing?.version ?? null,
                relation,
                publisher: chosen.publisher,
                marketPublisher: chosen.marketPublisher ?? null,
                displayName: chosen.displayName,
                description: chosen.description,
                repository: chosen.repository,
                contributes: chosen.contributes ?? {serverCode: false, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 0},
                origin: nextOrigin,
                originFrom: existing?.origin ?? null,
                autoPinned: ver !== undefined,
                modified: false,
                repositoryChanged: false,
                addedContributions: existing && chosen.addedOnUpgrade ? chosen.addedOnUpgrade : EMPTY_ADDED,
                blocked: [],
            },
        };
    }

    return {
        ok: false,
        error: {
            code: "source-invalid",
            reason: "无法识别这个来源写法（source-invalid）",
            lines: ["示例：acme/nbook-tts、/home/writer/plugins/outline、git+https://codeberg.org/inkworks/scene-cards#v2.0.0"],
        },
    };
}

/** 提交安装/升级/降级/同版本换来源，返回新状态。 */
export function install(state: DraftWorldState, preview: InstallPreview): {readonly state: DraftWorldState; readonly plugin: PluginEntry} {
    const existing = state.plugins.find((item) => item.id === preview.id) ?? null;
    if (existing === null) {
        const created: PluginEntry = {
            id: preview.id,
            displayName: preview.displayName,
            description: preview.description ?? null,
            version: preview.version,
            source: "third-party",
            enabled: true,
            pending: [{kind: "install"}],
            origin: preview.origin,
            pinned: preview.autoPinned ?? false,
            update: null,
            banned: [],
            problems: [],
            publisher: preview.publisher,
            repository: preview.repository,
            contributes: preview.contributes,
            icon: "i-lucide-puzzle",
        };
        return {state: {...state, plugins: [...state.plugins, created]}, plugin: created};
    }

    if (preview.relation === "same-content") {
        const updated: PluginEntry = {
            ...existing,
            origin: preview.origin,
            pinned: preview.autoPinned ? true : existing.pinned,
            update: null,
            publisher: preview.publisher ?? existing.publisher ?? null,
            repository: preview.repository ?? existing.repository ?? null,
            contributes: preview.contributes ?? existing.contributes ?? null,
        };
        return {state: {...state, plugins: state.plugins.map((item) => (item.id === existing.id ? updated : item))}, plugin: updated};
    }

    const nextPendingKind = preview.relation === "downgrade" ? "downgrade" : "upgrade";
    const keptPending = existing.pending.filter((item) => item.kind !== "upgrade" && item.kind !== "downgrade");
    const updated: PluginEntry = {
        ...existing,
        displayName: preview.displayName ?? existing.displayName,
        description: preview.description ?? existing.description,
        pending: [...keptPending, {kind: nextPendingKind, version: preview.version}],
        origin: preview.origin,
        pinned: preview.autoPinned ? true : existing.pinned,
        // 目标版本已变，旧检查结果作废（plugin-sources 输出 16）。
        update: null,
        publisher: preview.publisher ?? existing.publisher ?? null,
        repository: preview.repository ?? existing.repository ?? null,
        contributes: preview.contributes ?? existing.contributes ?? null,
    };
    return {state: {...state, plugins: state.plugins.map((item) => (item.id === existing.id ? updated : item))}, plugin: updated};
}

/** 切换启用/禁用（被封禁或正在卸载时保持不变）。 */
export function setPluginEnabled(state: DraftWorldState, id: string, enabled: boolean): DraftWorldState {
    return {
        ...state,
        plugins: state.plugins.map((plugin) => {
            if (plugin.id !== id || plugin.source !== "third-party" || isUninstalling(plugin) || plugin.banned.length > 0) return plugin;
            const rest = plugin.pending.filter((item) => item.kind !== "enable" && item.kind !== "disable");
            const hasOpposite = plugin.pending.some((item) => item.kind === (enabled ? "disable" : "enable"));
            const nextPending: readonly PluginPendingChange[] = hasOpposite ? rest : [...rest, {kind: enabled ? "enable" : "disable"}];
            return {...plugin, enabled, pending: nextPending};
        }),
    };
}

/** 标记卸载（重启后删除安装目录）。 */
export function uninstallPlugin(state: DraftWorldState, id: string): DraftWorldState {
    return {
        ...state,
        plugins: state.plugins.map((plugin) =>
            plugin.id === id && plugin.source === "third-party"
                ? {...plugin, pending: [{kind: "uninstall"}], update: null}
                : plugin,
        ),
    };
}

/** 固定或取消固定版本。固定后不再参与检查更新。 */
export function setPinned(state: DraftWorldState, id: string, pinned: boolean): DraftWorldState {
    return {
        ...state,
        plugins: state.plugins.map((plugin) => {
            if (plugin.id !== id || plugin.source !== "third-party" || plugin.origin?.kind === "local") return plugin;
            return {...plugin, pinned, update: pinned ? null : plugin.update};
        }),
    };
}

/** 检查所有非本地、未固定、未卸载第三方插件的更新。 */
export function checkUpdates(state: DraftWorldState, nowLabel = "刚刚"): {readonly state: DraftWorldState; readonly foundCount: number} {
    let foundCount = 0;
    const plugins = state.plugins.map((plugin) => {
        if (plugin.source !== "third-party" || plugin.pinned || isUninstalling(plugin) || plugin.origin === null || plugin.origin.kind === "local") {
            return plugin;
        }
        if (plugin.pending.some((item) => item.kind === "install")) return plugin;

        if (plugin.origin.kind === "market" && !findMarket(state.markets, plugin.origin.market)) {
            return {
                ...plugin,
                update: {
                    latest: null,
                    newestIncompatible: null,
                    checkedAt: nowLabel,
                    error: {code: "market-missing" as const, message: "来源市场已移除，不再检查更新"},
                },
            };
        }

        const spec = state.remoteUpdates[plugin.id];
        if (!spec) {
            return {...plugin, update: {latest: null, newestIncompatible: null, checkedAt: nowLabel, error: null}};
        }

        const pendingUpgrade = plugin.pending.find((item) => item.kind === "upgrade");
        const targetVer = pendingUpgrade?.version ?? plugin.version;
        const latest = spec.latest && compareVersions(spec.latest, targetVer) > 0 ? spec.latest : null;
        if (latest && plugin.banned.length === 0) foundCount += 1;
        return {
            ...plugin,
            update: {latest, newestIncompatible: spec.newestIncompatible, checkedAt: nowLabel, error: null},
        };
    });

    return {
        state: {...state, plugins, lastCheckedAt: nowLabel, checkCount: state.checkCount + 1},
        foundCount,
    };
}

/** 为指定已安装插件暂存更新预览。 */
export function stageUpdate(state: DraftWorldState, id: string): OpResult<InstallPreview> {
    const plugin = state.plugins.find((item) => item.id === id);
    if (!plugin || plugin.source !== "third-party" || plugin.origin === null) {
        return {ok: false, error: {code: "source-not-found", reason: "找不到要更新的插件", lines: []}};
    }
    if (plugin.banned.length > 0) {
        return {ok: false, error: {code: "plugin-banned", reason: "该插件已被封禁，无法更新（plugin-banned）", lines: [plugin.banned[0]!.reason]}};
    }
    const latest = plugin.update?.latest;
    if (!latest) {
        return {ok: false, error: {code: "source-not-found", reason: "当前没有可用的兼容更新", lines: []}};
    }
    const spec = state.remoteUpdates[id];
    const nextOrigin: PluginOrigin = spec?.originOverride ?? (
        plugin.origin.kind === "github"
            ? {...plugin.origin, tag: spec?.tag ?? `v${latest}`}
            : plugin.origin.kind === "git"
                ? {...plugin.origin, ref: spec?.ref ?? `v${latest}`, commit: spec?.commit ?? plugin.origin.commit}
                : plugin.origin
    );
    return {
        ok: true,
        value: {
            id: plugin.id,
            version: latest,
            installed: plugin.version,
            relation: "upgrade",
            publisher: spec?.publisher ?? plugin.id.split(".")[0] ?? "third-party",
            displayName: plugin.displayName,
            description: plugin.description,
            repository: spec?.repository ?? null,
            previousRepository: spec?.previousRepository ?? null,
            contributes: spec?.contributes ?? {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0},
            origin: nextOrigin,
            originFrom: plugin.origin,
            autoPinned: false,
            modified: spec?.modified ?? false,
            repositoryChanged: spec?.repositoryChanged ?? false,
            addedContributions: spec?.addedContributions ?? EMPTY_ADDED,
            blocked: spec?.blocked ?? [],
        },
    };
}

/** “全部更新”纯函数版本：按页面排序逐个进行，遇到要弹框的立即停下。 */
export function updateAll(state: DraftWorldState): {
    readonly state: DraftWorldState;
    readonly installedIds: readonly string[];
    readonly pausedPreview: InstallPreview | null;
    readonly failed: ActionFailure | null;
} {
    let current = state;
    const installedIds: string[] = [];
    const queue = sortThirdPartyPlugins(state.plugins).filter(isPluginUpdatable).map((p) => p.id);
    for (const id of queue) {
        const staged = stageUpdate(current, id);
        if (!staged.ok) return {state: current, installedIds, pausedPreview: null, failed: staged.error};
        if (shouldConfirmUpdate(staged.value)) return {state: current, installedIds, pausedPreview: staged.value, failed: null};
        current = install(current, staged.value).state;
        installedIds.push(id);
    }
    return {state: current, installedIds, pausedPreview: null, failed: null};
}

/** 添加第三方市场：校验地址与模拟取索引，失败不改状态。 */
export function addMarket(state: DraftWorldState, rawInput: string, nowLabel = "刚刚"): OpResult<{readonly state: DraftWorldState; readonly market: MarketSource}> {
    const trimmed = rawInput.trim();
    if (trimmed === "") {
        return {ok: false, error: {code: "source-invalid", reason: "请输入市场索引地址或 owner/repo", lines: []}};
    }

    let url = trimmed;
    let baseName = "community-market";
    let displayName = "社区写作市场";
    const ghShort = /^([a-z0-9][a-z0-9._-]*)\/([a-z0-9][a-z0-9._-]*)$/iu.exec(trimmed);
    if (ghShort) {
        const [, owner = "", repo = ""] = ghShort;
        url = `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/nbook-marketplace.json`;
        baseName = repo.toLowerCase().replace(/[^a-z0-9-]/gu, "-");
        displayName = `${owner} 插件市场`;
    } else if (/^https:\/\//iu.test(trimmed)) {
        try {
            const parsed = new URL(trimmed);
            if (parsed.username || parsed.password) {
                return {ok: false, error: {code: "source-invalid", reason: "市场地址不能包含用户名或口令", lines: []}};
            }
            if (/^(localhost|127\.|10\.|192\.168\.)/iu.test(parsed.hostname)) {
                return {ok: false, error: {code: "source-invalid", reason: "市场地址不能指向回环或内网主机", lines: []}};
            }
            const hostPart = parsed.hostname.split(".")[0] ?? "market";
            baseName = hostPart.toLowerCase().replace(/[^a-z0-9-]/gu, "-");
            displayName = `${hostPart} 插件集`;
        } catch {
            return {ok: false, error: {code: "source-invalid", reason: "市场地址格式不正确，请使用 https:// 或 owner/repo", lines: []}};
        }
    } else {
        return {ok: false, error: {code: "source-invalid", reason: "市场地址必须是 https:// 链接或 owner/repo 简写", lines: []}};
    }

    const lower = url.toLowerCase();
    if (state.markets.some((item) => normalizeUrl(item.url) === normalizeUrl(url))) {
        return {ok: false, error: {code: "market-exists", reason: "这个市场地址已经添加过了", lines: []}};
    }
    if (lower.includes("missing") || lower.includes("offline") || lower.includes("404") || lower.includes("timeout") || lower.includes("bad")) {
        return {ok: false, error: {code: "market-unreachable", reason: "取不到索引（404 或超时），请检查地址、网络或镜像", lines: []}};
    }
    if (lower.includes("future")) {
        return {ok: false, error: {code: "index-invalid", reason: "索引版本不受支持，需要更新 NeuroBook", lines: []}};
    }
    if (lower.includes("invalid")) {
        return {ok: false, error: {code: "index-invalid", reason: "索引不合格（缺少 schema 或 plugins 字段）", lines: []}};
    }

    let candidate = baseName || "market";
    if (candidate === "official" || WINDOWS_RESERVED_RE.test(candidate)) {
        candidate = `${candidate}-m`;
    }
    const existingKeys = new Set(state.markets.map((item) => item.key));
    let key = candidate;
    let suffix = 2;
    while (existingKeys.has(key)) {
        key = `${candidate}-${suffix}`;
        suffix += 1;
    }
    if (lower.includes("shufang") || lower.includes("study")) {
        displayName = "书房同好索引";
    }

    const addedPlugins: MarketCatalogEntry[] = [
        {
            id: `${key}.dialogue-beats`,
            displayName: "对白语气核对",
            description: "按角色检索全书对白，标注口癖与称呼漂移。",
            keywords: ["对白", "角色", "校对"],
            market: key,
            official: false,
            publisher: key,
            repository: `https://github.com/${key}/dialogue-beats`,
            contributes: {serverCode: false, browserCode: true, agentTools: 1, views: 1, skills: 1, profiles: 0},
            latest: "0.7.0",
            newestIncompatible: null,
        },
        {
            id: `${key}.map-pins`,
            displayName: "行军与地标图钉",
            description: "在自定义底图上放置章节事件图钉与行程路线。",
            keywords: ["地图", "世界观", "地点"],
            market: key,
            official: false,
            publisher: key,
            repository: `https://github.com/${key}/map-pins`,
            contributes: {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0},
            latest: "1.0.1",
            newestIncompatible: null,
        },
    ];

    const market: MarketSource = {
        key,
        displayName,
        url,
        official: false,
        enabled: true,
        state: "fresh",
        justRefreshed: true,
        fetchedAt: nowLabel,
        errorReason: null,
        pluginCount: addedPlugins.length,
        problems: [],
    };

    return {
        ok: true,
        value: {
            market,
            state: {...state, markets: [...state.markets, market], catalog: [...state.catalog, ...addedPlugins]},
        },
    };
}

/** 移除第三方市场：保留从它装的插件，清空来自该市场的封禁，并移除缓存索引。 */
export function removeMarket(state: DraftWorldState, key: string): DraftWorldState {
    const target = state.markets.find((item) => item.key === key);
    if (!target || target.official) return state;
    const normalizedTarget = normalizeUrl(target.url);
    return {
        ...state,
        markets: state.markets.filter((item) => item.key !== key),
        catalog: state.catalog.filter((item) => item.market !== key),
        plugins: state.plugins.map((plugin) => {
            const nextBanned = plugin.banned.filter((ban) => ban.market !== key && normalizeUrl(ban.market) !== normalizedTarget);
            const fromRemoved = plugin.origin?.kind === "market" && normalizeUrl(plugin.origin.market) === normalizedTarget;
            if (!fromRemoved && nextBanned.length === plugin.banned.length) return plugin;
            return {
                ...plugin,
                banned: nextBanned,
                update: fromRemoved && !plugin.pinned && !isUninstalling(plugin)
                    ? {
                        latest: null,
                        newestIncompatible: null,
                        checkedAt: state.lastCheckedAt,
                        error: {code: "market-missing", message: "来源市场已移除，不再检查更新"},
                    }
                    : plugin.update,
            };
        }),
    };
}

/** 停用或启用官方市场（停用后最后一份缓存里的封禁照常生效）。 */
export function setOfficialEnabled(state: DraftWorldState, enabled: boolean): DraftWorldState {
    return {
        ...state,
        markets: state.markets.map((market) => (market.official ? {...market, enabled} : market)),
    };
}

/** 刷新单个市场源。 */
export function refreshMarket(state: DraftWorldState, key: string, nowLabel = "刚刚"): DraftWorldState {
    return {
        ...state,
        markets: state.markets.map((market) => {
            if (market.key !== key || market.state === "unavailable" || !market.enabled) return market;
            return {...market, state: "fresh", justRefreshed: true, fetchedAt: nowLabel, errorReason: null, problems: []};
        }),
    };
}

/**
 * 搜索已启用市场的缓存插件，排除被封禁的条目。
 * 排序遵循 plugin-marketplace 输出 14：完全相同 → 前缀匹配 → 关键词命中 → 说明含有；同档官方在前，再按 id。
 */
export function search(state: DraftWorldState, query: string, marketScope = "all"): MarketSearchResult[] {
    const enabledMarkets = new Map(
        state.markets
            .filter((market) => market.enabled && market.state !== "unavailable")
            .map((market) => [market.key, market]),
    );
    const term = query.trim().toLowerCase();
    const installedMap = new Map(state.plugins.map((plugin) => [plugin.id, plugin]));

    const scored: {readonly rank: number; readonly item: MarketCatalogEntry; readonly marketName: string}[] = [];
    for (const item of state.catalog) {
        if (item.banned) continue;
        const market = enabledMarkets.get(item.market);
        if (!market) continue;
        if (marketScope !== "all" && item.market !== marketScope) continue;

        if (term === "") {
            scored.push({rank: 0, item, marketName: market.displayName});
            continue;
        }
        const idLower = item.id.toLowerCase();
        const nameLower = (item.displayName ?? "").toLowerCase();
        const descLower = item.description.toLowerCase();
        const keywordsLower = item.keywords.map((kw) => kw.toLowerCase());

        let rank = -1;
        if (idLower === term || (nameLower !== "" && nameLower === term)) rank = 0;
        else if (idLower.startsWith(term) || nameLower.startsWith(term)) rank = 1;
        else if (idLower.includes(term) || nameLower.includes(term) || keywordsLower.some((kw) => kw.includes(term))) rank = 2;
        else if (descLower.includes(term)) rank = 3;
        if (rank >= 0) scored.push({rank, item, marketName: market.displayName});
    }

    scored.sort((left, right) => {
        if (left.rank !== right.rank) return left.rank - right.rank;
        if (left.item.official !== right.item.official) return left.item.official ? -1 : 1;
        return left.item.id.localeCompare(right.item.id);
    });

    return scored.map(({item, marketName}) => {
        const plugin = installedMap.get(item.id);
        const pendingInstall = plugin?.pending.some((p) => p.kind === "install") ?? false;
        const pendingUpgrade = plugin?.pending.find((p) => p.kind === "upgrade")?.version ?? null;
        return {
            id: item.id,
            displayName: item.displayName,
            description: item.description,
            market: item.market,
            marketName,
            official: item.official,
            publisher: item.publisher,
            repository: item.repository,
            contributes: item.contributes,
            latest: item.latest,
            newestIncompatible: item.newestIncompatible,
            incompatibleRange: item.incompatibleRange ?? null,
            installed: plugin && !isUninstalling(plugin)
                ? {version: plugin.version, pendingInstall, pendingUpgrade}
                : null,
        };
    });
}

/** 模拟“刷新出封禁”：依次对尚未封禁的已装插件写入封禁记录，并返回通知载荷。 */
export function simulateBanRefresh(state: DraftWorldState): {readonly state: DraftWorldState; readonly notice: BanNotice | null} {
    const candidates: readonly {readonly id: string; readonly market: string; readonly reason: string}[] = [
        {id: "folio.epub-press", market: "official", reason: "1.2.x 打包脚本存在路径穿越漏洞，可能覆写作品目录外的文件"},
        {id: "inkworks.scene-cards", market: "moyun", reason: "1.2.0 远程同步接口误发未加密草稿，已由墨韵插件集下架"},
        {id: "amber.word-cadence", market: "official", reason: "第三方统计依赖存在已知恶意投毒版本"},
    ];
    const next = candidates.find((candidate) => {
        const plugin = state.plugins.find((item) => item.id === candidate.id);
        if (!plugin || isUninstalling(plugin)) return false;
        if (plugin.banned.some((b) => b.market === candidate.market)) return false;
        return candidate.market === "official" || state.markets.some((m) => m.key === candidate.market);
    });
    if (!next) return {state, notice: null};

    const target = state.plugins.find((item) => item.id === next.id)!;
    const marketName = formatBanMarketName(next.market, state.markets);
    const plugins = state.plugins.map((plugin) =>
        plugin.id === next.id
            ? {...plugin, banned: [...plugin.banned, {market: next.market, reason: next.reason}]}
            : plugin,
    );
    const catalog = state.catalog.map((entry) =>
        entry.id === next.id && (next.market === "official" || entry.market === next.market)
            ? {...entry, banned: true}
            : entry,
    );
    return {
        state: {...state, plugins, catalog, banStep: state.banStep + 1},
        notice: {
            id: `ban-${state.banStep + 1}`,
            pluginId: target.id,
            pluginName: target.displayName ?? target.id,
            marketName,
            reason: next.reason,
        },
    };
}
