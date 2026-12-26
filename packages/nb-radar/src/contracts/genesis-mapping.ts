/**
 * 五站原生分类 / 标签 → 开书 L0 `contract-v1` 10 主类、细分流派胶囊与 StyleLab 创作域的版本化确定性映射表
 * （docs/specs/radar/dashboard-ui.md 输出 10、docs/specs/radar/analytics-and-tools.md 输出 9、
 * docs/proposals/book-genesis-notes-and-style-ecosystem.md 第 4.2 节）。
 *
 * 分层规则：
 * 1. 保留平台原生 `mainCategory` / `subCategory` 原文不覆盖；
 * 2. 确定性映射至开书 `contract-v1` 10 主类（9 大正交题材 + `nonfiction_essay`）与 `nbook.book-opening` 26 颗细分流派胶囊；
 * 3. 映射不唯一或无命中时如实返回 `confidence: "ambiguous" | "unmapped"` 与候选主类列表，由作者点选确认，绝不强填猜测值。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import type {GenderChannel, PlatformId} from "./primitives";

export const CATEGORY_MAPPING_VERSION = "radar-genesis-map-v1" as const;

/** 开书表单 L0 必填的 10 主类（`contract-v1` 9 大正交题材 + 散文随笔/非虚构）。 */
export const CONTRACT_V1_MAIN_GENRES = [
    "eastern_cultivation", // 东方玄幻仙侠武侠
    "western_fantasy",     // 西幻奇幻异世
    "urban_modern",        // 现代都市现实时代
    "scifi_futuristic",    // 科幻末世无限机甲
    "historical_military", // 历史架空军事朝堂
    "romance_relationship",// 言情纯爱情感婚恋
    "mystery_thriller",    // 悬疑推理惊悚诡秘
    "game_sports",         // 游戏电竞系统竞技
    "acg_derivative",      // 轻小说二次元衍生同人
    "nonfiction_essay",    // 散文随笔非虚构
] as const;

export type ContractV1MainGenre = (typeof CONTRACT_V1_MAIN_GENRES)[number];

export const ContractV1MainGenreSchema = Type.Union([
    Type.Literal("eastern_cultivation"),
    Type.Literal("western_fantasy"),
    Type.Literal("urban_modern"),
    Type.Literal("scifi_futuristic"),
    Type.Literal("historical_military"),
    Type.Literal("romance_relationship"),
    Type.Literal("mystery_thriller"),
    Type.Literal("game_sports"),
    Type.Literal("acg_derivative"),
    Type.Literal("nonfiction_essay"),
]);

export const CONTRACT_V1_MAIN_GENRE_LABELS: Readonly<Record<ContractV1MainGenre, string>> = {
    eastern_cultivation: "东方玄幻·仙侠",
    western_fantasy: "西幻·奇幻异世",
    urban_modern: "都市·现实时代",
    scifi_futuristic: "科幻·末世未来",
    historical_military: "历史·架空朝堂",
    romance_relationship: "言情·纯爱情感",
    mystery_thriller: "悬疑·惊悚诡秘",
    game_sports: "游戏·系统竞技",
    acg_derivative: "二次元·轻小说衍生",
    nonfiction_essay: "散文随笔·非虚构",
};

/** StyleLab 5 创作域粗类（仅作可选附加字段，不覆盖原生分类标签）。 */
export type StyleLabDomain =
    | "ancient_eastern"
    | "modern_urban"
    | "speculative_scifi_fantasy"
    | "romance_emotional"
    | "acg_light_derivative";

export const GenesisMappingResultSchema = Type.Object({
    mappingVersion: Type.Literal(CATEGORY_MAPPING_VERSION),
    confidence: Type.Union([
        Type.Literal("high"),
        Type.Literal("ambiguous"),
        Type.Literal("unmapped"),
    ]),
    recommendedGenre: Type.Union([ContractV1MainGenreSchema, Type.Null()]),
    recommendedGenreLabel: Type.Union([Type.String(), Type.Null()]),
    candidateGenres: Type.Array(ContractV1MainGenreSchema),
    subGenreCapsules: Type.Array(Type.String()),
    stylelabDomain: Type.Union([Type.String(), Type.Null()]),
}, {additionalProperties: false});
export type GenesisMappingResult = Static<typeof GenesisMappingResultSchema>;

interface RuleEntry {
    readonly pattern: RegExp;
    readonly genre: ContractV1MainGenre;
    readonly capsules: readonly string[];
    readonly domain: StyleLabDomain | null;
    readonly ambiguousWith?: readonly ContractV1MainGenre[];
}

const DETERMINISTIC_RULES: readonly RuleEntry[] = [
    {pattern: /出版图书|经管励志|社科科普|散文随笔/u, genre: "nonfiction_essay", capsules: ["literary-realism"], domain: "modern_urban"},
    {pattern: /规则怪谈|克苏鲁|诡秘|恐怖|灵异|惊悚/u, genre: "mystery_thriller", capsules: ["rule-horror", "supernatural-horror"], domain: "speculative_scifi_fantasy"},
    {pattern: /悬疑|推理|刑侦|探案/u, genre: "mystery_thriller", capsules: ["mystery-detective"], domain: "modern_urban"},
    {pattern: /衍生|同人|综漫|二次元|轻小说|动漫/u, genre: "acg_derivative", capsules: ["fanfic"], domain: "acg_light_derivative"},
    {pattern: /末世|废土|丧尸|天灾|无限流|诸天/u, genre: "scifi_futuristic", capsules: ["apocalypse"], domain: "speculative_scifi_fantasy"},
    {pattern: /科幻|星际|机甲|赛博|未来世界/u, genre: "scifi_futuristic", capsules: ["scifi-space"], domain: "speculative_scifi_fantasy"},
    {pattern: /游戏|电竞|网游|体育|虚拟网游/u, genre: "game_sports", capsules: ["game-system"], domain: "speculative_scifi_fantasy"},
    {pattern: /宫斗|宅斗|女尊|古言|古代言情|古色古香/u, genre: "romance_relationship", capsules: ["palace-intrigue"], domain: "romance_emotional", ambiguousWith: ["historical_military"]},
    {pattern: /种田|经商|年代文|年代/u, genre: "urban_modern", capsules: ["ancient-farming", "era-story"], domain: "modern_urban", ambiguousWith: ["romance_relationship"]},
    {pattern: /豪门|总裁|现言|现代言情|婚恋|纯爱|百合|青春校园|青春浪漫/u, genre: "romance_relationship", capsules: ["ceo-romance", "campus-youth"], domain: "romance_emotional"},
    {pattern: /仙侠|修真|修仙|洪荒/u, genre: "eastern_cultivation", capsules: ["xianxia"], domain: "ancient_eastern"},
    {pattern: /武侠|江湖|国术/u, genre: "eastern_cultivation", capsules: ["wuxia"], domain: "ancient_eastern"},
    {pattern: /玄幻|东方玄幻|高武世界|异世大陆/u, genre: "eastern_cultivation", capsules: ["xuanhuan"], domain: "ancient_eastern"},
    {pattern: /西幻|西方奇幻|奇幻|魔法|领主/u, genre: "western_fantasy", capsules: ["western-fantasy"], domain: "speculative_scifi_fantasy"},
    {pattern: /历史|架空历史|两晋隋唐|秦汉三国|大明|清史|军事|抗战/u, genre: "historical_military", capsules: ["alt-history", "real-history"], domain: "ancient_eastern"},
    {pattern: /都市高武|都市异能|都市脑洞|都市修真|异术超能/u, genre: "urban_modern", capsules: ["urban-aura", "urban-power"], domain: "modern_urban", ambiguousWith: ["eastern_cultivation"]},
    {pattern: /都市|现实|职场|娱乐明星|乡土|民生/u, genre: "urban_modern", capsules: ["modern-urban", "literary-realism"], domain: "modern_urban"},
];

export function mapPlatformCategoryToGenesis(input: {
    readonly platform: PlatformId;
    readonly mainCategory: string;
    readonly subCategory?: string;
    readonly tags?: readonly string[];
    readonly genderChannel?: GenderChannel;
}): GenesisMappingResult {
    const primaryText = `${input.mainCategory} ${input.subCategory ?? ""}`.trim();
    const tagText = (input.tags ?? []).slice(0, 6).join(" ");
    const combined = `${primaryText} ${tagText}`.trim();

    if (combined === "") {
        return {
            mappingVersion: CATEGORY_MAPPING_VERSION,
            confidence: "unmapped",
            recommendedGenre: null,
            recommendedGenreLabel: null,
            candidateGenres: ["urban_modern", "eastern_cultivation", "romance_relationship"],
            subGenreCapsules: [],
            stylelabDomain: null,
        };
    }

    const matched: RuleEntry[] = [];
    for (const rule of DETERMINISTIC_RULES) {
        if (rule.pattern.test(primaryText)) {
            matched.push(rule);
        }
    }
    if (matched.length === 0 && tagText !== "") {
        for (const rule of DETERMINISTIC_RULES) {
            if (rule.pattern.test(tagText)) {
                matched.push(rule);
            }
        }
    }

    if (matched.length === 0) {
        const fallbackCandidates: ContractV1MainGenre[] = input.genderChannel === "female"
            ? ["romance_relationship", "urban_modern", "historical_military"]
            : ["urban_modern", "eastern_cultivation", "scifi_futuristic"];
        return {
            mappingVersion: CATEGORY_MAPPING_VERSION,
            confidence: "unmapped",
            recommendedGenre: null,
            recommendedGenreLabel: null,
            candidateGenres: fallbackCandidates,
            subGenreCapsules: [],
            stylelabDomain: null,
        };
    }

    const primary = matched[0]!;
    const candidatesSet = new Set<ContractV1MainGenre>([primary.genre]);
    for (const m of matched.slice(1)) candidatesSet.add(m.genre);
    for (const extra of primary.ambiguousWith ?? []) candidatesSet.add(extra);

    const capsulesSet = new Set<string>(primary.capsules);
    for (const m of matched.slice(1, 2)) {
        for (const c of m.capsules) capsulesSet.add(c);
    }
    if (/系统/u.test(combined)) capsulesSet.add("game-system");

    const distinctMatchedGenres = new Set(matched.map((m) => m.genre));
    const isAmbiguous = distinctMatchedGenres.size > 1 || (primary.ambiguousWith !== undefined && primary.ambiguousWith.length > 0 && /言情|脑洞|种田/u.test(primaryText) && matched.length > 1);

    return {
        mappingVersion: CATEGORY_MAPPING_VERSION,
        confidence: isAmbiguous ? "ambiguous" : "high",
        recommendedGenre: isAmbiguous ? null : primary.genre,
        recommendedGenreLabel: isAmbiguous ? null : CONTRACT_V1_MAIN_GENRE_LABELS[primary.genre],
        candidateGenres: [...candidatesSet],
        subGenreCapsules: [...capsulesSet].slice(0, 4),
        stylelabDomain: primary.domain,
    };
}
