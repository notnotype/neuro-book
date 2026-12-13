/**
 * 公开目录的投影（`site.market` 输出 22）：公开响应里的每个对象都只由这里的四个函数生成，别处不拼公开字段。
 * 从库里的行与作者写的包说明取值，一律按白名单逐项重建，不展开、不透传：包说明来自作者，多出来的键不能进公开 JSON；
 * 账号、内部备注、撤下与拒绝的理由、检查失败的细节根本不在这里能拿到的参数里。
 */

import type {CatalogBan, CatalogPlugin, CatalogVersion, ContributionCounts} from "@notnotype/nb-site-market-contract";

import type {CatalogEntry} from "./snapshot";

/** 公开接口能读的版本列：不含 `withdrawn_reason` 与检查失败的细节。 */
export interface PublicVersionRow {
    readonly version: string;
    readonly state: "included" | "withdrawn";
    readonly info_json: string | null;
    readonly sha256: string | null;
    readonly size: number | null;
    readonly included_at: number | null;
    readonly checked_repo_path: string | null;
}

/** 公开接口能读的封禁列：不含内部备注与创建者。 */
export interface PublicBanRow {
    readonly versions: string;
    readonly reason: string;
    readonly at: number;
}

const iso = (ms: number): string => new Date(ms).toISOString();
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const count = (value: unknown): number => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0);

/** 按合同的固定键重建；`botPresets` 是数字时才给。 */
export function contributionCounts(value: unknown): ContributionCounts {
    const source = isRecord(value) ? value : {};
    return {
        serverCode: source.serverCode === true,
        browserCode: source.browserCode === true,
        agentTools: count(source.agentTools),
        views: count(source.views),
        skills: count(source.skills),
        profiles: count(source.profiles),
        ...(typeof source.botPresets === "number" && Number.isSafeInteger(source.botPresets) && source.botPresets >= 0 ? {botPresets: source.botPresets} : {}),
    };
}

const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

function enginesOf(info: Readonly<Record<string, unknown>>): string {
    const engines = info.engines;
    return isRecord(engines) && typeof engines.neurobook === "string" ? engines.neurobook : "";
}

function hostFeaturesOf(info: Readonly<Record<string, unknown>>): string[] {
    return Array.isArray(info.hostFeatures) ? info.hostFeatures.filter((feature): feature is string => typeof feature === "string") : [];
}

export function catalogItem(entry: CatalogEntry): CatalogPlugin {
    const {info} = entry;
    return {
        id: entry.id,
        publisher: entry.publisher,
        displayName: text(info.displayName),
        description: text(info.description),
        license: text(info.license),
        categories: [...entry.categories],
        keywords: [...entry.keywords],
        repository: `https://github.com/${entry.repositoryPath}`,
        version: entry.version,
        engines: enginesOf(info),
        hostFeatures: hostFeaturesOf(info),
        contributes: contributionCounts(info.contributes),
        firstIncludedAt: iso(entry.firstIncludedAt),
        updatedAt: iso(entry.updatedAt),
    };
}

export const catalogBan = (ban: PublicBanRow): CatalogBan => ({versions: ban.versions, reason: ban.reason, at: iso(ban.at)});

/** `bans` 是已经筛过的、命中这个版本的封禁。 */
export function catalogVersion(row: PublicVersionRow, bans: ReadonlyArray<PublicBanRow>): CatalogVersion {
    const parsed: unknown = row.info_json === null ? null : JSON.parse(row.info_json);
    const info = isRecord(parsed) ? parsed : {};
    return {
        version: row.version,
        state: row.state,
        engines: enginesOf(info),
        hostFeatures: hostFeaturesOf(info),
        contributes: contributionCounts(info.contributes),
        sha256: row.sha256 ?? "",
        size: row.size ?? 0,
        includedAt: iso(row.included_at ?? 0),
        source: row.checked_repo_path ?? "",
        bans: bans.map(catalogBan),
    };
}
