/**
 * 清单与包说明里的 `categories`（分类）与 `keywords`（标签）：写法、规范化与上限只在这里定一份，构建预设、`nbooke pack`、
 * `parsePackageInfo`、市场的检查器、索引与公开目录都调这里的函数，不各写一份。
 * 规则见 docs/specs/runtime/plugin-manifest.md 的字段表与 docs/specs/site/market.md 的分类表。
 *
 * 读取一律宽容：写得不对的项丢掉、整个字段形状不对当作没写，从不让清单、包说明或检查失败（这两个字段只给市场的列表与筛选用）。
 * 先后只有一种：丢掉不合写法的，再去重（静默），最后截到上限。
 */

/** site.market 的分类表，顺序就是公开目录分类计数的顺序。改表是 Spec 的修订；合同包 `MARKET_CATEGORIES` 另带中英文名，两份由测试核对一致。 */
export const PLUGIN_CATEGORY_IDS = [
    "writing", "review", "worldbuilding", "plotting", "research", "translation", "agents",
    "models", "media", "import-export", "appearance", "productivity", "integrations", "other",
] as const;
export type PluginCategoryId = (typeof PLUGIN_CATEGORY_IDS)[number];

/** 每个插件至多几个分类与标签，标签的长度按 Unicode 码位计（不是 UTF-16 单元）。 */
export const CATALOG_FIELD_LIMITS = {categories: 3, keywords: 10, keywordChars: 24} as const;

const KEYWORD_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N}-]*$/u;

/**
 * 标签的规范写法：NFKC，去首尾空白，`toLowerCase()`（与语言区域无关），再要求以字母或数字开头、只含字母、数字与连字符，
 * 1 到 24 个码位。不合写法为 null（含空格、`C++` 这类写法整条丢掉，不转成连字符）。
 */
export function normalizeKeyword(raw: string): string | null {
    const value = raw.normalize("NFKC").trim().toLowerCase();
    if (!KEYWORD_PATTERN.test(value)) return null;
    const length = [...value].length;
    return length >= 1 && length <= CATALOG_FIELD_LIMITS.keywordChars ? value : null;
}

export interface CatalogFieldRead {
    /** 规范化、去重、截断之后的值，顺序同输入。 */
    readonly values: ReadonlyArray<string>;
    /** 不合写法（标签）或不在表里（分类）的原值，按出现顺序。 */
    readonly dropped: ReadonlyArray<string>;
    /** 超出个数上限被截掉的部分。 */
    readonly overflow: ReadonlyArray<string>;
    /** 整个字段不是字符串数组。为 true 时 `values` 为空。 */
    readonly malformed: boolean;
}

function readField(value: unknown, limit: number, accept: (raw: string) => string | null): CatalogFieldRead {
    if (!Array.isArray(value) || !value.every((item): item is string => typeof item === "string")) {
        return {values: [], dropped: [], overflow: [], malformed: true};
    }
    const kept: string[] = [];
    const dropped: string[] = [];
    for (const raw of value) {
        const accepted = accept(raw);
        if (accepted === null) dropped.push(raw);
        else if (!kept.includes(accepted)) kept.push(accepted);
    }
    return {values: kept.slice(0, limit), dropped, overflow: kept.slice(limit), malformed: false};
}

/**
 * 读分类：只留在表里的（精确相等，不做大小写与空白归一），重复的留第一个，至多 3 个。`table` 只是为了让市场写索引、回答公开目录时
 * 传“当时的表”；产品代码里它就是部署的这一版常量，测试拿它模拟“表里删掉了某个分类”。
 */
export function readCategories(value: unknown, table: ReadonlyArray<string> = PLUGIN_CATEGORY_IDS): CatalogFieldRead {
    return readField(value, CATALOG_FIELD_LIMITS.categories, (raw) => (table.includes(raw) ? raw : null));
}

/** 读标签：每项按 `normalizeKeyword` 规范化，不合写法的丢掉，重复的留第一个，至多 10 个。 */
export function readKeywords(value: unknown): CatalogFieldRead {
    return readField(value, CATALOG_FIELD_LIMITS.keywords, normalizeKeyword);
}
