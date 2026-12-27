/**
 * 100% 声明驱动（零平台硬编码）的指标、榜单标签、默认列选择与安全导出格式化纯函数
 * （docs/specs/radar/dashboard-ui.md 输出 1、4、8、9）。
 *
 * 所有平台名称、榜单名称、指标列标题、单位、数值格式（含 `percentScale`、`precisionKind`、枚举标签与安全派生列）
 * 均完全由服务端返回的 `MetricDescriptor[]`、`RadarBoardDescriptor[]` 与持久化 `StoredLiteralSnapshot` 驱动。
 */

import {
    CONTRACT_V1_MAIN_GENRE_LABELS,
    CONTRACT_V1_MAIN_GENRES,
    resolveRadarTextLiteral,
} from "@notnotype/nb-radar/contracts";
import type {
    ContractV1MainGenre,
    FlexibleChannelCapability,
    MetricDescriptor,
    MetricValue,
    RadarBoardDescriptor,
    RadarPlatformStatusItem,
    RadarText,
    StoredLiteralSnapshot,
} from "@notnotype/nb-radar/contracts";

export const BUILTIN_RADAR_PLUGIN_ID = "nbook.radar";

export function isExtensionPlatform(item: Pick<RadarPlatformStatusItem, "ownerPluginId">): boolean {
    return item.ownerPluginId !== BUILTIN_RADAR_PLUGIN_ID;
}

export function supportsCapability(cap: FlexibleChannelCapability): boolean {
    if (typeof cap === "string") {
        return cap === "full" || cap === "partial" || cap === "cdp-only" || cap === "auth-cdp-only";
    }
    return supportsCapability(cap.direct) || supportsCapability(cap.cdp);
}

export function resolveRadarLabel(
    text: RadarText | undefined,
    locale: string,
    fallback: string,
): string {
    if (text === undefined) return fallback;
    const resolved = resolveRadarTextLiteral(text, locale).trim();
    return resolved !== "" ? resolved : fallback;
}

export function resolvePlatformDisplayName(
    platformId: string,
    platforms: readonly RadarPlatformStatusItem[],
    literalSnapshot: StoredLiteralSnapshot | null,
): string {
    const found = platforms.find((p) => p.platform === platformId);
    if (found && found.displayName.trim() !== "") return found.displayName;
    if (literalSnapshot && literalSnapshot.platformDisplayName.trim() !== "") {
        return literalSnapshot.platformDisplayName;
    }
    return platformId;
}

export function resolveBoardDisplayName(
    boardId: string,
    boards: readonly RadarBoardDescriptor[],
    literalSnapshot: StoredLiteralSnapshot | null,
    locale: string,
): string {
    const board = boards.find((b) => b.boardId === boardId);
    if (board !== undefined) {
        return resolveRadarLabel(board.displayName, locale, boardId);
    }
    const snap = literalSnapshot?.boardLabels[boardId];
    return snap && snap.trim() !== "" ? snap : boardId;
}

export function resolveMetricLabel(
    key: string,
    metrics: readonly MetricDescriptor[],
    literalSnapshot: StoredLiteralSnapshot | null,
    locale: string,
): {readonly label: string; readonly unit: string} {
    const desc = metrics.find((m) => m.key === key);
    if (desc !== undefined) {
        return {
            label: resolveRadarLabel(desc.label, locale, key),
            unit: desc.unit ?? "",
        };
    }
    const snap = literalSnapshot?.metricLabels[key];
    if (snap !== undefined) {
        return {label: snap.label || key, unit: snap.unit || ""};
    }
    return {label: key, unit: ""};
}

export function isMetricSortable(desc: MetricDescriptor | undefined): boolean {
    if (desc === undefined) return false;
    if (desc.valueKind === "text" || desc.valueKind === "boolean") return false;
    if (desc.allowedOps !== undefined) {
        return desc.allowedOps.includes("sort");
    }
    return desc.valueKind === undefined || desc.valueKind === "number";
}

/**
 * 主表默认动态指标列选择器（radar.dashboard-ui 输出 4）：
 * 默认至多展示 2 个核心指标列 + 1 个 `derivedRatio` 安全派生密度列，其余全部收进 `列显示 (+N)` 浮层。
 */
export function selectDefaultVisibleMetricKeys(
    metrics: readonly MetricDescriptor[],
    primaryMetricKey: string | null,
): string[] {
    if (metrics.length === 0) return [];
    const coreCandidates = metrics.filter((m) => m.derivedRatio === undefined);
    const derivedCandidates = metrics.filter((m) => m.derivedRatio !== undefined);

    const pickedCore: string[] = [];
    if (primaryMetricKey !== null && coreCandidates.some((m) => m.key === primaryMetricKey)) {
        pickedCore.push(primaryMetricKey);
    }
    for (const m of coreCandidates) {
        if (pickedCore.length >= 2) break;
        if (m.primary && !pickedCore.includes(m.key)) {
            pickedCore.push(m.key);
        }
    }
    for (const m of coreCandidates) {
        if (pickedCore.length >= 2) break;
        if (!pickedCore.includes(m.key) && (m.allowedOps?.includes("median") === true || m.valueKind !== "number")) {
            pickedCore.push(m.key);
        }
    }
    if (pickedCore.length === 0 && coreCandidates[0] !== undefined) {
        pickedCore.push(coreCandidates[0].key);
    }

    const pickedDerived = derivedCandidates.length > 0 ? [derivedCandidates[0]!.key] : [];
    return [...pickedCore, ...pickedDerived];
}

function formatCompactNumber(num: number, locale: string): string {
    const abs = Math.abs(num);
    const sign = num < 0 ? "-" : "";
    const isZh = locale.toLowerCase().startsWith("zh");
    if (isZh) {
        if (abs >= 100_000_000) {
            return `${sign}${(abs / 100_000_000).toFixed(2).replace(/\.?0+$/u, "")}亿`;
        }
        if (abs >= 10_000) {
            const digits = abs >= 1_000_000 ? 1 : 1;
            return `${sign}${(abs / 10_000).toFixed(digits).replace(/\.0$/u, "")}万`;
        }
        return `${sign}${Math.round(abs).toLocaleString("en-US")}`;
    }
    if (abs >= 1_000_000) {
        return `${sign}${(abs / 1_000_000).toFixed(1).replace(/\.0$/u, "")}M`;
    }
    if (abs >= 1_000) {
        return `${sign}${(abs / 1_000).toFixed(1).replace(/\.0$/u, "")}K`;
    }
    return `${sign}${Math.round(abs).toLocaleString("en-US")}`;
}

export function formatMetricValue(
    value: MetricValue | undefined,
    descriptor: MetricDescriptor | undefined,
    options?: {
        readonly locale?: string;
        readonly literalSnapshot?: StoredLiteralSnapshot | null;
        readonly metricKey?: string;
        readonly withUnit?: boolean;
        readonly dash?: string;
    },
): string {
    const locale = options?.locale ?? "zh-CN";
    const dash = options?.dash ?? "—";
    if (value === null || value === undefined || (typeof value === "number" && !Number.isFinite(value))) {
        return dash;
    }

    const snapEntry = options?.metricKey !== undefined
        ? options.literalSnapshot?.metricLabels[options.metricKey]
        : descriptor !== undefined
            ? options?.literalSnapshot?.metricLabels[descriptor.key]
            : undefined;

    if (typeof value === "boolean") {
        return locale.toLowerCase().startsWith("zh") ? (value ? "是" : "否") : (value ? "Yes" : "No");
    }

    if (typeof value === "string") {
        if (descriptor?.enumLabels?.[value] !== undefined) {
            return resolveRadarLabel(descriptor.enumLabels[value], locale, value);
        }
        if (snapEntry?.enumLabels?.[value] !== undefined) {
            return snapEntry.enumLabels[value]!;
        }
        return value.trim() !== "" ? value : dash;
    }

    // numeric formatting driven strictly by MetricDescriptor
    const format = descriptor?.format ?? "compact";
    let text: string;
    switch (format) {
        case "integer":
            text = Math.round(value).toLocaleString("en-US");
            break;
        case "percent": {
            const pctVal = descriptor?.percentScale === 100 ? value : value * 100;
            text = `${pctVal.toFixed(1).replace(/\.0$/u, "")}%`;
            break;
        }
        case "ratio": {
            if (Math.abs(value) >= 10_000) {
                text = formatCompactNumber(value, locale);
            } else if (Math.abs(value) >= 100) {
                text = Math.round(value).toLocaleString("en-US");
            } else if (Math.abs(value) >= 10) {
                text = value.toFixed(1).replace(/\.0$/u, "");
            } else {
                text = value.toFixed(2).replace(/0+$/u, "").replace(/\.$/u, "");
            }
            break;
        }
        case "decimal":
            text = value.toFixed(1);
            break;
        case "text":
            text = String(value);
            break;
        case "compact":
        default:
            text = formatCompactNumber(value, locale);
            break;
    }

    const precision = descriptor?.precisionKind;
    if (precision === "lower_bound") {
        text = `${text}+`;
    } else if (precision === "estimated") {
        text = `≈${text}`;
    }

    if (options?.withUnit) {
        const unit = descriptor?.unit ?? snapEntry?.unit ?? "";
        if (unit !== "" && format !== "percent" && !text.endsWith(unit)) {
            const sep = /^[A-Za-z]/u.test(unit) ? " " : "";
            text = `${text}${sep}${unit}`;
        }
    }
    return text;
}

export function formatWordCount(words: number | null | undefined, locale: string = "zh-CN", dash: string = "—"): string {
    if (words === null || words === undefined || !Number.isFinite(words) || words <= 0) {
        return dash;
    }
    const isZh = locale.toLowerCase().startsWith("zh");
    if (isZh) {
        if (words >= 10_000) {
            const wan = words / 10_000;
            return `${wan >= 100 ? wan.toFixed(0) : wan.toFixed(1).replace(/\.0$/u, "")}万字`;
        }
        return `${Math.round(words).toLocaleString("en-US")}字`;
    }
    if (words >= 1_000_000) {
        return `${(words / 1_000_000).toFixed(2).replace(/\.?0+$/u, "")}M chars`;
    }
    if (words >= 1_000) {
        return `${(words / 1_000).toFixed(0)}K chars`;
    }
    return `${Math.round(words)} chars`;
}

export function formatBytes(bytes: number | null | undefined): string {
    if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return "—";
    if (bytes < 1024) return `${Math.round(bytes)} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

export function formatShortDateTime(iso: string | null | undefined): string {
    if (!iso) return "—";
    const match = /^(\d{4})-(\d{2}-\d{2})[T ](\d{2}:\d{2})/u.exec(iso);
    if (match !== null) return `${match[2]} ${match[3]}`;
    if (/^\d{4}-\d{2}-\d{2}$/u.test(iso)) return iso.slice(5);
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return iso;
    const mm = String(parsed.getMonth() + 1).padStart(2, "0");
    const dd = String(parsed.getDate()).padStart(2, "0");
    const hh = String(parsed.getHours()).padStart(2, "0");
    const mi = String(parsed.getMinutes()).padStart(2, "0");
    return `${mm}-${dd} ${hh}:${mi}`;
}

export function formatShortMonthDay(dateStr: string | null | undefined): string {
    if (!dateStr) return "—";
    return /^\d{4}-\d{2}-\d{2}/u.test(dateStr) ? dateStr.slice(5, 10) : dateStr;
}

export function computeBookAgeDays(firstPublishedAtMs: number | null | undefined, refDateStr?: string | null): number | null {
    if (typeof firstPublishedAtMs !== "number" || !Number.isFinite(firstPublishedAtMs) || firstPublishedAtMs <= 0) {
        return null;
    }
    const refMs = refDateStr && /^\d{4}-\d{2}-\d{2}$/u.test(refDateStr)
        ? Date.parse(`${refDateStr}T23:59:59Z`)
        : Date.now();
    if (!Number.isFinite(refMs) || refMs < firstPublishedAtMs) return 1;
    return Math.max(1, Math.round((refMs - firstPublishedAtMs) / 86_400_000));
}

/** 防电子表格公式注入转义（radar.dashboard-ui 输出 8、边界与兼容 3）。 */
export function escapeFormulaSafeCsvCell(raw: string | number | boolean | null | undefined): string {
    if (raw === null || raw === undefined) return "";
    if (typeof raw === "number") return Number.isFinite(raw) ? String(raw) : "";
    if (typeof raw === "boolean") return raw ? "true" : "false";
    let text = String(raw);
    if (/^[=+\-−@\t\r]/u.test(text)) {
        text = `'${text}`;
    }
    if (/[",\n\r]/u.test(text)) {
        return `"${text.replaceAll('"', '""')}"`;
    }
    return text;
}

const GENRE_COMPATIBLE_CAPSULES: Readonly<Record<ContractV1MainGenre, ReadonlySet<string>>> = {
    eastern_cultivation: new Set(["xianxia", "xuanhuan", "wuxia"]),
    western_fantasy: new Set(["western-fantasy"]),
    urban_modern: new Set(["modern-urban", "urban-aura", "urban-power", "era-story", "ancient-farming", "literary-realism"]),
    scifi_futuristic: new Set(["scifi-space", "apocalypse"]),
    historical_military: new Set(["alt-history", "real-history"]),
    romance_relationship: new Set(["palace-intrigue", "ceo-romance", "campus-youth", "ancient-farming"]),
    mystery_thriller: new Set(["mystery-detective", "rule-horror", "supernatural-horror"]),
    game_sports: new Set(["game-system"]),
    acg_derivative: new Set(["fanfic"]),
    nonfiction_essay: new Set(["literary-realism"]),
};

export function filterCompatibleCapsulesForGenre(
    mainGenre: ContractV1MainGenre | null,
    capsules: readonly string[],
): string[] {
    if (mainGenre === null) return [...capsules];
    const allowed = GENRE_COMPATIBLE_CAPSULES[mainGenre];
    return capsules.filter((c) => allowed.has(c));
}

/** 细分流派的显示名（中、英），与开书页的流派名一致；不认识的 id 原样显示。 */
const GENRE_CAPSULE_LABELS: Readonly<Record<string, readonly [string, string]>> = {
    "alt-history": ["架空历史", "Alternate History"],
    "ancient-farming": ["古代种田经商", "Farming & Trade"],
    "apocalypse": ["末世求生", "Apocalypse"],
    "campus-youth": ["青春校园", "Campus"],
    "ceo-romance": ["豪门总裁", "High-Society Romance"],
    "era-story": ["年代文", "Period Fiction"],
    "fanfic": ["同人与衍生", "Fan Fiction"],
    "game-system": ["游戏与系统", "Game & System"],
    "literary-realism": ["现实文学", "Literary Realism"],
    "modern-urban": ["现代都市", "Modern City"],
    "mystery-detective": ["悬疑推理", "Mystery"],
    "palace-intrigue": ["宫斗宅斗", "Palace Intrigue"],
    "real-history": ["真实朝代", "Historical"],
    "rule-horror": ["规则怪谈", "Rules Horror"],
    "scifi-space": ["星际与未来", "Space & Future"],
    "supernatural-horror": ["灵异恐怖", "Supernatural Horror"],
    "urban-aura": ["都市异能与灵气复苏", "Urban Supernatural"],
    "urban-power": ["都市爽文", "Power Fantasy"],
    "western-fantasy": ["西方奇幻", "Western Fantasy"],
    "wuxia": ["武侠江湖", "Wuxia"],
    "xianxia": ["东方仙侠", "Xianxia"],
    "xuanhuan": ["东方玄幻", "Eastern High Fantasy"],
};

export function genreCapsuleLabel(capsule: string, locale: string = "zh-CN"): string {
    return GENRE_CAPSULE_LABELS[capsule]?.[locale.toLowerCase().startsWith("en") ? 1 : 0] ?? capsule;
}

export function getContractV1GenreOptions(locale: string = "zh-CN"): ReadonlyArray<{readonly value: ContractV1MainGenre; readonly label: string}> {
    const enLabels: Readonly<Record<ContractV1MainGenre, string>> = {
        eastern_cultivation: "Eastern Xuanhuan & Xianxia",
        western_fantasy: "Western Fantasy",
        urban_modern: "Modern Urban & Realism",
        scifi_futuristic: "Sci-Fi & Apocalypse",
        historical_military: "Historical & Alt-History",
        romance_relationship: "Romance & Relationships",
        mystery_thriller: "Mystery, Thriller & Weird",
        game_sports: "Games, System & Esports",
        acg_derivative: "Light Novel & Fanfic",
        nonfiction_essay: "Essays & Non-Fiction",
    };
    const isEn = locale.toLowerCase().startsWith("en");
    return CONTRACT_V1_MAIN_GENRES.map((value) => ({
        value,
        label: isEn ? enLabels[value] : CONTRACT_V1_MAIN_GENRE_LABELS[value],
    }));
}

/** 曾用名去重，并去掉与现在显示的书名相同的。 */
export function distinctFormerTitles(
    former: ReadonlyArray<{readonly title: string}> | undefined,
    shown: readonly string[],
): string[] {
    const hidden = new Set(shown);
    return [...new Set((former ?? []).map((item) => item.title))].filter((title) => !hidden.has(title));
}
