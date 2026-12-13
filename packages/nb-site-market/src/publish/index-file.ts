/**
 * 把收录的版本与生效中的封禁写成索引字节（`site.market` 输出 12）。纯函数：同样的输入得到同样的字节，所以内容没变时索引不重写。
 *
 * 放不下时的顺序：封禁全留；先按每个插件的字节预算裁老版本，预算逐档收紧；还放不下就按首次收录从新到旧略去整个插件。
 */

import {NEUROBOOK_DISTRIBUTION} from "@notnotype/nb-plugin-format/neurobook";
import {compareVersions, readCategories, readKeywords} from "@notnotype/nb-plugin-format/package";
import {MARKET_LIMITS} from "@notnotype/nb-site-market-contract/constants";

/** 版本项写进索引的形状：包说明去掉 `schema` 与 `file`，加 `url` 与 `publishedAt`。 */
export interface IndexedVersion {
    readonly version: string;
    /** 检查时存下的包说明字段（含 `id`、`version`、`sha256`、`size`、`extra` 等），原样写出。 */
    readonly info: Readonly<Record<string, unknown>>;
    readonly url: string;
    readonly publishedAt: number;
}

export interface IndexedPlugin {
    readonly id: string;
    readonly publisher: string;
    /** 市场钉住的来源 `owner/repo`；还没读到过仓库时为 null。 */
    readonly repositoryPath: string | null;
    readonly firstIncludedAt: number;
    readonly versions: readonly IndexedVersion[];
}

export interface IndexedBan {
    readonly rowId: number;
    readonly id: string;
    readonly versions: string;
    readonly reason: string;
    readonly at: number;
}

export interface IndexTrim {
    /** 每个插件版本项的字节预算。 */
    readonly budgetBytes: number;
    readonly omittedPlugins: number;
}

export interface BuiltIndex {
    readonly bytes: Uint8Array;
    readonly trimmed: IndexTrim | null;
    /** 索引里出现的下载地址到包的 sha256。 */
    readonly downloads: ReadonlyMap<string, string>;
}

const MARKET_SCHEMA = NEUROBOOK_DISTRIBUTION.marketSchema;
/** 最后一档 0：每个插件只留最高的一个版本；还放不下才略去整个插件。 */
const PLUGIN_BUDGETS = [...[64, 32, 16, 8].map((kib) => kib * 1024), 0];

const size = (value: unknown): number => Buffer.byteLength(JSON.stringify(value), "utf8");
const byText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/**
 * 版本项是存下的包说明原样（作者自填的 `repository` 也留着），只去掉 `categories` 与 `keywords`：它们只在插件条目一级
 * （site.market 输出 32），客户端不读版本项里的，写进来只占索引字节与作者的 8 KiB 额度。
 */
export const versionEntry = (version: IndexedVersion): Record<string, unknown> => {
    const {categories: _categories, keywords: _keywords, ...info} = version.info;
    return {
        ...info,
        url: version.url,
        publishedAt: new Date(version.publishedAt).toISOString(),
    };
};

export const banEntry = (ban: Pick<IndexedBan, "id" | "versions" | "reason" | "at">): Record<string, unknown> => ({
    id: ban.id,
    versions: ban.versions,
    reason: ban.reason,
    at: new Date(ban.at).toISOString(),
});

/** 插件条目自己的显示字段取最高版本的。`budget` 为 null 时放全部版本；否则从高到低放到超预算为止，至少放一个。 */
function pluginEntry(plugin: IndexedPlugin & {readonly sorted: readonly IndexedVersion[]}, budget: number | null): Record<string, unknown> {
    const versions: Record<string, unknown>[] = [];
    let used = 0;
    for (const version of plugin.sorted) {
        const entry = versionEntry(version);
        used += size(entry) + 1;
        if (budget !== null && used > budget && versions.length > 0) break;
        versions.push(entry);
    }
    const head = plugin.sorted[0]!.info;
    // 分类按部署的这一版表再筛一次，表里删掉的分类随之消失；标签存下时已规范过，再读一遍不改变结果，也防住以后改了规则的旧数据。
    const categories = readCategories(head.categories).values;
    const keywords = readKeywords(head.keywords).values;
    return {
        id: plugin.id,
        displayName: head.displayName,
        description: head.description,
        license: head.license,
        // 钉住的来源，不是作者包说明里自填的值（输出 32）；版本项里的仍是包说明原样。
        ...(plugin.repositoryPath === null ? {} : {repository: `https://github.com/${plugin.repositoryPath}`}),
        publisher: {name: plugin.publisher},
        firstIncludedAt: new Date(plugin.firstIncludedAt).toISOString(),
        ...(categories.length === 0 ? {} : {categories}),
        ...(keywords.length === 0 ? {} : {keywords}),
        versions,
        ...(versions.length < plugin.sorted.length ? {olderVersionsOmitted: true} : {}),
    };
}

export const downloadsOf = (plugins: readonly Record<string, unknown>[]): ReadonlyMap<string, string> =>
    new Map(plugins.flatMap((plugin) => (plugin.versions as {url: string; sha256: string}[]).map((version) => [version.url, version.sha256] as const)));

export function buildIndex(
    input: {readonly plugins: readonly IndexedPlugin[]; readonly bans: readonly IndexedBan[]},
    trimBytes: number = MARKET_LIMITS.indexTrimBytes,
): BuiltIndex {
    const plugins = input.plugins
        .filter((plugin) => plugin.versions.length > 0)
        .map((plugin) => ({...plugin, sorted: [...plugin.versions].sort((left, right) => compareVersions(right.version, left.version))}))
        .sort((left, right) => byText(left.id, right.id));
    const blocked = [...input.bans].sort((left, right) => byText(left.id, right.id) || left.at - right.at || left.rowId - right.rowId).map(banEntry);

    const render = (entries: readonly Record<string, unknown>[], omitted: number): Uint8Array =>
        new TextEncoder().encode(
            `${JSON.stringify({schema: MARKET_SCHEMA, name: "official", plugins: entries, blocked, ...(omitted > 0 ? {pluginsOmitted: omitted} : {})})}\n`,
        );
    const result = (entries: readonly Record<string, unknown>[], bytes: Uint8Array, trimmed: IndexTrim | null): BuiltIndex => ({
        bytes,
        trimmed,
        downloads: downloadsOf(entries),
    });

    let entries = plugins.map((plugin) => pluginEntry(plugin, null));
    let bytes = render(entries, 0);
    if (bytes.length <= trimBytes) return result(entries, bytes, null);
    for (const budget of PLUGIN_BUDGETS) {
        entries = plugins.map((plugin) => pluginEntry(plugin, budget));
        bytes = render(entries, 0);
        if (bytes.length <= trimBytes) return result(entries, bytes, {budgetBytes: budget, omittedPlugins: 0});
    }

    const newestFirst = plugins
        .map((plugin, position) => ({position, at: plugin.firstIncludedAt, id: plugin.id}))
        .sort((left, right) => right.at - left.at || byText(right.id, left.id));
    const omitted = new Set<number>();
    // `"pluginsOmitted":<n>` 自己也占几个字节。
    let total = bytes.length + 32;
    for (const {position} of newestFirst) {
        if (total <= trimBytes) break;
        omitted.add(position);
        total -= size(entries[position]) + 1;
    }
    const kept = entries.filter((_, position) => !omitted.has(position));
    return result(kept, render(kept, omitted.size), {budgetBytes: PLUGIN_BUDGETS.at(-1)!, omittedPlugins: omitted.size});
}
