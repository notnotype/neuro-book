import type {
    MetricDescriptor,
    PlatformCapabilities,
    RadarBoardDescriptor,
} from "../shared-types";

export const CIWEIMAO_HOMEPAGE_URL = "https://www.ciweimao.com";
export const CIWEIMAO_RANK_INDEX_URL = "https://www.ciweimao.com/rank-index";
export const CIWEIMAO_BOOK_BASE_URL = "https://www.ciweimao.com/book";
export const CIWEIMAO_CHAPTER_BASE_URL = "https://www.ciweimao.com/chapter";

export interface CiweimaoBoardSectionMapping {
    readonly slug: string;
    readonly sectionHeader: string;
}

/** `rank-index` 单页包含的 9 大榜单标题与 slug 对应表 */
export const CIWEIMAO_RANK_SECTIONS: readonly CiweimaoBoardSectionMapping[] = [
    { slug: "monthly", sectionHeader: "月票榜" },
    { slug: "subscribe", sectionHeader: "订阅榜" },
    { slug: "click", sectionHeader: "点击榜" },
    { slug: "favor", sectionHeader: "收藏榜" },
    { slug: "recommend", sectionHeader: "推荐榜" },
    { slug: "newbook", sectionHeader: "新书榜" },
    { slug: "tsukkomi", sectionHeader: "吐槽榜" },
    { slug: "blade", sectionHeader: "刀片榜" },
    { slug: "update", sectionHeader: "更新榜" },
] as const;

export const CIWEIMAO_BOARDS: readonly RadarBoardDescriptor[] = [
    {
        boardId: "ciweimao:mixed:monthly",
        platform: "ciweimao",
        genderChannel: "mixed",
        boardKind: "rank",
        boardSlug: "monthly",
        displayName: "刺猬猫月票榜",
        primaryMetricKey: "monthly_tickets",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: true,
        sourceUrl: CIWEIMAO_RANK_INDEX_URL,
        notes: "rank-index 单页 SSR 直出 9 榜 Top 10",
    },
    {
        boardId: "ciweimao:mixed:subscribe",
        platform: "ciweimao",
        genderChannel: "mixed",
        boardKind: "rank",
        boardSlug: "subscribe",
        displayName: "刺猬猫订阅榜",
        primaryMetricKey: "board_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: true,
        sourceUrl: CIWEIMAO_RANK_INDEX_URL,
    },
    {
        boardId: "ciweimao:mixed:click",
        platform: "ciweimao",
        genderChannel: "mixed",
        boardKind: "rank",
        boardSlug: "click",
        displayName: "刺猬猫点击榜",
        primaryMetricKey: "board_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: true,
        sourceUrl: CIWEIMAO_RANK_INDEX_URL,
    },
    {
        boardId: "ciweimao:mixed:favor",
        platform: "ciweimao",
        genderChannel: "mixed",
        boardKind: "rank",
        boardSlug: "favor",
        displayName: "刺猬猫收藏榜",
        primaryMetricKey: "favorites",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: false,
        sourceUrl: CIWEIMAO_RANK_INDEX_URL,
    },
    {
        boardId: "ciweimao:mixed:recommend",
        platform: "ciweimao",
        genderChannel: "mixed",
        boardKind: "rank",
        boardSlug: "recommend",
        displayName: "刺猬猫推荐榜",
        primaryMetricKey: "total_recommend",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: false,
        sourceUrl: CIWEIMAO_RANK_INDEX_URL,
    },
    {
        boardId: "ciweimao:mixed:newbook",
        platform: "ciweimao",
        genderChannel: "mixed",
        boardKind: "new_rank",
        boardSlug: "newbook",
        displayName: "刺猬猫新书榜",
        primaryMetricKey: "board_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: true,
        sourceUrl: CIWEIMAO_RANK_INDEX_URL,
    },
    {
        boardId: "ciweimao:mixed:tsukkomi",
        platform: "ciweimao",
        genderChannel: "mixed",
        boardKind: "rank",
        boardSlug: "tsukkomi",
        displayName: "刺猬猫吐槽榜",
        primaryMetricKey: "board_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: true,
        sourceUrl: CIWEIMAO_RANK_INDEX_URL,
    },
    {
        boardId: "ciweimao:mixed:blade",
        platform: "ciweimao",
        genderChannel: "mixed",
        boardKind: "rank",
        boardSlug: "blade",
        displayName: "刺猬猫刀片榜",
        primaryMetricKey: "board_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: false,
        sourceUrl: CIWEIMAO_RANK_INDEX_URL,
    },
    {
        boardId: "ciweimao:mixed:update",
        platform: "ciweimao",
        genderChannel: "mixed",
        boardKind: "rank",
        boardSlug: "update",
        displayName: "刺猬猫更新榜",
        primaryMetricKey: "board_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: false,
        sourceUrl: CIWEIMAO_RANK_INDEX_URL,
    },
] as const;

export const CIWEIMAO_CAPABILITIES: PlatformCapabilities = {
    fetchBoards: {
        direct: "full",
        cdp: "full",
    },
    fetchNewBookLibrary: {
        direct: "unsupported",
        cdp: "unsupported",
    },
    fetchBookDetail: {
        direct: "full",
        cdp: "full",
    },
    fetchToc: {
        direct: "full",
        cdp: "full",
    },
    fetchChapterContent: {
        direct: "unsupported",
        cdp: "auth_cdp_only",
        freeChapter: "auth_cdp_only",
        vipPurchasedChapter: "auth_cdp_only",
        separatesAuthorNote: true,
    },
    fetchParagraphComments: {
        direct: "unsupported",
        cdp: "auth_cdp_only",
        support: "auth_cdp_only",
        hasNativeSegmentId: true,
    },
    fetchChapterComments: {
        direct: "unsupported",
        cdp: "unsupported",
        support: "unsupported",
    },
    fetchBookReviews: {
        direct: "full",
        cdp: "full",
        support: "full",
    },
};

/**
 * 刺猬猫声明式差异指标清单：
 * 榜单值（主，随榜别为月票/订阅/点击/吐槽/刀片）、字数、总点击、总推荐、总吐槽。
 */
export const CIWEIMAO_METRICS: readonly MetricDescriptor[] = [
    {
        key: "board_score",
        label: "榜单值",
        unit: "",
        format: "compact_wan",
        primary: true,
        metricGroup: "heat",
        description: "刺猬猫单项榜单公开数值（随榜别表示月票/订阅/点击/收藏/推荐/吐槽/刀片）",
    },
    {
        key: "word_count",
        label: "字数",
        unit: "字",
        format: "compact_wan",
        primary: false,
        metricGroup: "scale",
        description: "作品当前累计总字数",
    },
    {
        key: "total_clicks",
        label: "总点击",
        unit: "次",
        format: "compact_wan",
        primary: false,
        metricGroup: "heat",
        description: "作品详情页公开累计总点击量",
    },
    {
        key: "total_recommend",
        label: "总推荐",
        unit: "票",
        format: "compact_wan",
        primary: false,
        metricGroup: "engagement",
        description: "作品详情页公开累计总推荐票",
    },
    {
        key: "total_tsukkomi",
        label: "总吐槽",
        unit: "条",
        format: "compact_wan",
        primary: false,
        metricGroup: "engagement",
        description: "全书累计二次元段落间帖（吐槽 tsukkomi）总数",
    },
] as const;
