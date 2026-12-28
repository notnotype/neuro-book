/**
 * 模型列表的前端粗品牌归类与筛选（docs/specs/models/settings-pages.md 输出 6）：不改后端存储字段，只在展示层把
 * 几十上百个模型按 6 大品牌（Claude / GPT / Gemini / DeepSeek / Qwen / 其他）收拢，告别按版本前缀切出几十个 1–3 条碎组。
 */

import type {ModelRow} from "@notnotype/nb-models/contract";

export type ModelBrand = "Claude" | "GPT" | "Gemini" | "DeepSeek" | "Qwen" | "other";

export const MODEL_BRAND_ORDER: readonly ModelBrand[] = ["Claude", "GPT", "Gemini", "DeepSeek", "Qwen", "other"];

export interface ModelFilters {
    readonly brand: "all" | ModelBrand;
    readonly enabled: boolean;
    readonly vision: boolean;
    readonly reasoning: boolean;
    readonly missingCtx: boolean;
}

export const EMPTY_MODEL_FILTERS: ModelFilters = {
    brand: "all",
    enabled: false,
    vision: false,
    reasoning: false,
    missingCtx: false,
};

/** 这么多以内平铺不分组；大于它按 6 大品牌粗分。 */
export const MODEL_FLAT_LIMIT = 12;
/** 这么多以上出现行内搜索框（改版前阈值）。 */
export const MODEL_SEARCH_THRESHOLD = 8;
/** 这么多以上出现筛选弹层按钮。 */
export const MODEL_FILTER_THRESHOLD = 5;
/** 这么多以内粗品牌组默认展开，超过它默认收起以保几百个模型时不卡顿。 */
export const MODEL_AUTO_OPEN_LIMIT = 200;
/** 搜索或平铺时单次至多渲染的行数。 */
export const MODEL_RENDER_LIMIT = 200;

/** 根据模型 id、名称与后端系列名推断粗粒度品牌。 */
export function modelBrandOf(model: Pick<ModelRow, "id" | "name" | "group">): ModelBrand {
    const raw = `${model.id} ${model.group ?? ""} ${model.name}`.toLowerCase();
    // 去掉服务商路径前缀（例如 openrouter 的 `anthropic/claude-3.5-sonnet`、`openai/o3-mini`）。
    const leaf = model.id.includes("/") ? model.id.slice(model.id.lastIndexOf("/") + 1).toLowerCase() : model.id.toLowerCase();
    if (raw.includes("claude") || raw.includes("anthropic/")) return "Claude";
    if (
        raw.includes("deepseek")
        || leaf.startsWith("deepseek")
    ) return "DeepSeek";
    if (
        raw.includes("gemini")
        || raw.includes("gemma")
        || raw.includes("google/")
    ) return "Gemini";
    if (
        raw.includes("qwen")
        || raw.includes("qwq")
        || leaf.startsWith("qwen")
        || leaf.startsWith("qwq")
    ) return "Qwen";
    if (
        raw.includes("gpt")
        || raw.includes("chatgpt")
        || raw.includes("codex")
        || raw.includes("openai/")
        || /^o[134](?:[-_.\s]|$)/u.test(leaf)
    ) return "GPT";
    return "other";
}

/** 当前模型集里实际出现过的粗品牌（按固定顺序，供筛选弹层列出）。 */
export function presentBrandsOf(rows: readonly ModelRow[]): readonly ModelBrand[] {
    const seen = new Set<ModelBrand>();
    for (const row of rows) seen.add(modelBrandOf(row));
    return MODEL_BRAND_ORDER.filter((brand) => seen.has(brand));
}

export function activeFilterCount(filters: ModelFilters): number {
    let count = 0;
    if (filters.brand !== "all") count += 1;
    if (filters.enabled) count += 1;
    if (filters.vision) count += 1;
    if (filters.reasoning) count += 1;
    if (filters.missingCtx) count += 1;
    return count;
}

export function filterModelRows(rows: readonly ModelRow[], query: string, filters: ModelFilters): readonly ModelRow[] {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => {
        if (needle !== "" && !row.name.toLowerCase().includes(needle) && !row.id.toLowerCase().includes(needle)) return false;
        if (filters.brand !== "all" && modelBrandOf(row) !== filters.brand) return false;
        if (filters.enabled && !row.enabled) return false;
        if (filters.vision && !row.vision) return false;
        if (filters.reasoning && !row.reasoning) return false;
        if (filters.missingCtx && row.contextWindow !== null) return false;
        return true;
    });
}

export interface ModelBrandGroup {
    readonly brand: ModelBrand;
    readonly models: readonly ModelRow[];
    readonly enabledCount: number;
}

/** 按固定顺序将模型行分进 6 大粗品牌组。 */
export function groupByBrand(rows: readonly ModelRow[]): readonly ModelBrandGroup[] {
    const buckets = new Map<ModelBrand, ModelRow[]>();
    for (const row of rows) {
        const brand = modelBrandOf(row);
        const list = buckets.get(brand);
        if (list === undefined) buckets.set(brand, [row]);
        else list.push(row);
    }
    return MODEL_BRAND_ORDER
        .filter((brand) => buckets.has(brand))
        .map((brand) => {
            const models = buckets.get(brand)!;
            return {brand, models, enabledCount: models.filter((model) => model.enabled).length};
        });
}

const BRAND_REDUNDANT_PREFIXES: Readonly<Record<ModelBrand, readonly string[]>> = {
    Claude: ["anthropic/", "claude/"],
    GPT: ["openai/"],
    Gemini: ["google/"],
    DeepSeek: ["deepseek/"],
    Qwen: ["qwen/", "alibaba/"],
    other: [],
};

/** 去掉与当前品牌分组重复的厂商路径前缀（例如 Claude 组下 `anthropic/claude-opus-5` → `claude-opus-5`）。 */
export function stripGroupPrefix(id: string, brand: ModelBrand | null): string {
    if (brand === null) return id;
    const lower = id.toLowerCase();
    for (const prefix of BRAND_REDUNDANT_PREFIXES[brand]) {
        if (lower.startsWith(prefix) && id.length > prefix.length) return id.slice(prefix.length);
    }
    return id;
}

/**
 * 为同一列表/品牌组内的每条模型算出展示用短 id：在品牌组内去掉重复的厂商前缀；
 * 若去前缀后同组出现冲突，冲突的几条退回完整 id，绝不引入歧义。
 */
export function shortModelIds(rows: readonly Pick<ModelRow, "id">[], brand: ModelBrand | null): ReadonlyMap<string, string> {
    const candidates = rows.map((row) => stripGroupPrefix(row.id, brand));
    const counts = new Map<string, number>();
    for (const value of candidates) {
        const key = value.toLowerCase();
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const result = new Map<string, string>();
    for (let i = 0; i < rows.length; i += 1) {
        const id = rows[i]!.id;
        const candidate = candidates[i]!;
        result.set(id, (counts.get(candidate.toLowerCase()) ?? 0) > 1 ? id : candidate);
    }
    return result;
}
