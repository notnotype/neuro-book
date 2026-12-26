import type {
    MetricDescriptor,
    PlatformCapabilities,
    RadarBoardDescriptor,
} from "../shared-types";

export const QIMAO_HOMEPAGE_URL = "https://www.qimao.com";
export const QIMAO_RANK_BASE_URL = "https://www.qimao.com/paihang";
export const QIMAO_SHUKU_BASE_URL = "https://www.qimao.com/shuku";

export function buildQimaoLibraryPageUrl(page: number): string {
    return `${QIMAO_SHUKU_BASE_URL}/a-a-a-1-1-a-0-click-${page}/`;
}

export function buildQimaoCategoryProbeUrl(mainCategoryId: string): string {
    return `${QIMAO_SHUKU_BASE_URL}/a-${encodeURIComponent(mainCategoryId)}-a-a-a-a-a-click-1/`;
}

/** 七猫已知高频主分类 ID 映射（省去重复分类探针请求，未知 ID 动态回查分类页标题） */
export const QIMAO_KNOWN_MAIN_CATEGORIES: Readonly<Record<string, string>> = {
    "1": "都市",
    "2": "玄幻",
    "3": "仙侠",
    "4": "历史",
    "5": "科幻",
    "6": "游戏",
    "7": "奇幻",
    "12": "现代言情",
    "13": "古代言情",
    "14": "幻想言情",
    "15": "青春浪漫",
    "257": "衍生同人",
};

export const QIMAO_BOARDS: readonly RadarBoardDescriptor[] = [
    // 男频榜单
    {
        boardId: "qimao:male:hot_day",
        platform: "qimao",
        genderChannel: "male",
        boardKind: "rank",
        boardSlug: "boy/hot/date",
        displayName: "七猫男频大热榜·日榜",
        primaryMetricKey: "heat_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: true,
        sourceUrl: `${QIMAO_RANK_BASE_URL}/boy/hot/date/`,
        notes: "直连拿 Top 20 名次与元数据（primaryMetric=null + partial_missing_heat），CDP 补动态热度值与滚动条目",
    },
    {
        boardId: "qimao:male:hot_month",
        platform: "qimao",
        genderChannel: "male",
        boardKind: "rank",
        boardSlug: "boy/hot/month",
        displayName: "七猫男频大热榜·月榜",
        primaryMetricKey: "heat_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: false,
        sourceUrl: `${QIMAO_RANK_BASE_URL}/boy/hot/month/`,
    },
    {
        boardId: "qimao:male:new",
        platform: "qimao",
        genderChannel: "male",
        boardKind: "new_rank",
        boardSlug: "boy/new/date",
        displayName: "七猫男频新书榜",
        primaryMetricKey: "heat_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: true,
        sourceUrl: `${QIMAO_RANK_BASE_URL}/boy/new/date/`,
    },
    {
        boardId: "qimao:male:finish",
        platform: "qimao",
        genderChannel: "male",
        boardKind: "rank",
        boardSlug: "boy/over/date",
        displayName: "七猫男频完结榜",
        primaryMetricKey: "heat_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: false,
        sourceUrl: `${QIMAO_RANK_BASE_URL}/boy/over/date/`,
    },
    {
        boardId: "qimao:male:collect",
        platform: "qimao",
        genderChannel: "male",
        boardKind: "rank",
        boardSlug: "boy/collect/date",
        displayName: "七猫男频收藏榜",
        primaryMetricKey: "heat_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: false,
        sourceUrl: `${QIMAO_RANK_BASE_URL}/boy/collect/date/`,
    },
    // 女频榜单
    {
        boardId: "qimao:female:hot_day",
        platform: "qimao",
        genderChannel: "female",
        boardKind: "rank",
        boardSlug: "girl/hot/date",
        displayName: "七猫女频大热榜·日榜",
        primaryMetricKey: "heat_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: true,
        sourceUrl: `${QIMAO_RANK_BASE_URL}/girl/hot/date/`,
    },
    {
        boardId: "qimao:female:hot_month",
        platform: "qimao",
        genderChannel: "female",
        boardKind: "rank",
        boardSlug: "girl/hot/month",
        displayName: "七猫女频大热榜·月榜",
        primaryMetricKey: "heat_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: false,
        sourceUrl: `${QIMAO_RANK_BASE_URL}/girl/hot/month/`,
    },
    {
        boardId: "qimao:female:new",
        platform: "qimao",
        genderChannel: "female",
        boardKind: "new_rank",
        boardSlug: "girl/new/date",
        displayName: "七猫女频新书榜",
        primaryMetricKey: "heat_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: true,
        sourceUrl: `${QIMAO_RANK_BASE_URL}/girl/new/date/`,
    },
    {
        boardId: "qimao:female:finish",
        platform: "qimao",
        genderChannel: "female",
        boardKind: "rank",
        boardSlug: "girl/over/date",
        displayName: "七猫女频完结榜",
        primaryMetricKey: "heat_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: false,
        sourceUrl: `${QIMAO_RANK_BASE_URL}/girl/over/date/`,
    },
    {
        boardId: "qimao:female:collect",
        platform: "qimao",
        genderChannel: "female",
        boardKind: "rank",
        boardSlug: "girl/collect/date",
        displayName: "七猫女频收藏榜",
        primaryMetricKey: "heat_score",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: false,
        sourceUrl: `${QIMAO_RANK_BASE_URL}/girl/collect/date/`,
    },
    // 全站潜力新书书库（3 天内更新 · 30 万字以下 · 连载中 · 按点击量排序）
    {
        boardId: "qimao:mixed:library_new",
        platform: "qimao",
        genderChannel: "mixed",
        boardKind: "library_new",
        boardSlug: "shuku_30w_3d_click",
        displayName: "七猫全站潜力新书库（≤30万字·3日更新）",
        primaryMetricKey: null,
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: true,
        sourceUrl: buildQimaoLibraryPageUrl(1),
        notes: "SSR 全量直出，名次即点击量页序，自动剔除出版物频道 channelId === '3'",
    },
] as const;

export const QIMAO_CAPABILITIES: PlatformCapabilities = {
    fetchBoards: {
        direct: "partial",
        cdp: "full",
    },
    fetchNewBookLibrary: {
        direct: "full",
        cdp: "full",
    },
    fetchBookDetail: {
        direct: "full",
        cdp: "full",
    },
    fetchToc: {
        direct: "partial",
        cdp: "full",
    },
    fetchChapterContent: {
        direct: "unsupported",
        cdp: "full",
        freeChapter: "cdp_only",
        vipPurchasedChapter: "unsupported",
        separatesAuthorNote: false,
    },
    fetchParagraphComments: {
        direct: "app_only_skipped",
        cdp: "app_only_skipped",
        support: "app_only_skipped",
        hasNativeSegmentId: false,
    },
    fetchChapterComments: {
        direct: "app_only_skipped",
        cdp: "app_only_skipped",
        support: "app_only_skipped",
    },
    fetchBookReviews: {
        direct: "full",
        cdp: "full",
        support: "full",
    },
};

/**
 * 七猫声明式差异指标清单：
 * 热度值（主，直连缺时标 null 并写降级码）、名次、字数、评分。
 */
export const QIMAO_METRICS: readonly MetricDescriptor[] = [
    {
        key: "popularity_heat",
        label: "热度值",
        unit: "热度",
        format: "compact_wan",
        primary: true,
        metricGroup: "heat",
        nullableInDirectMode: true,
        description: "七猫排行榜动态热度值；直连 SSR 未注水时保持 null 并附带 partial_missing_heat 降级码，CDP 下补齐",
    },
    {
        key: "rank_pos",
        label: "名次",
        unit: "名",
        format: "rank",
        primary: false,
        metricGroup: "position",
        description: "排行榜名次或书库点击量页序",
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
        key: "rating_score",
        label: "评分",
        unit: "分",
        format: "decimal",
        primary: false,
        metricGroup: "quality",
        description: "七猫作品公开读者评分（10 分制）",
    },
] as const;
