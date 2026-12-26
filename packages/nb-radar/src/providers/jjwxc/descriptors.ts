import type {
    GenderChannel,
    MetricDescriptor,
    PlatformCapabilities,
    RadarBoardDescriptor,
} from "../shared-types";

export const JJWXC_HOMEPAGE_URL = "https://www.jjwxc.net";
export const JJWXC_TOPTEN_BASE_URL = "https://www.jjwxc.net/topten.php";
export const JJWXC_ONEBOOK_BASE_URL = "https://www.jjwxc.net/onebook.php";
export const JJWXC_APP_CDN_BASICINFO_URL = "https://app-cdn.jjwxc.net/androidapi/novelbasicinfo";

/**
 * 晋江 topten.php 全站榜单覆盖的 18 个标准分频名称。
 * 榜单内按此分频分组并映射为快照的 subGenreKey 与作品的 mainCategory。
 */
export const JJWXC_STANDARD_CHANNELS = [
    "古代言情",
    "现代言情",
    "古代穿越",
    "现代都市纯爱",
    "现代幻想纯爱",
    "古代纯爱",
    "衍生纯爱",
    "幻想现言",
    "奇幻言情",
    "未来游戏悬疑",
    "百合",
    "无CP",
    "二次元言情",
    "衍生言情",
    "衍生无cp",
    "未来幻想纯爱",
    "原创轻小说",
    "多元",
] as const;

export type JjwxcChannelName = (typeof JJWXC_STANDARD_CHANNELS)[number];

/** 根据晋江分频名称映射作品性别频道，纯爱/无CP/多元保留为 mixed 或按读者群归类 */
export function inferJjwxcGenderChannel(channelOrClass: string): GenderChannel {
    if (/言情|百合|现言|古穿|古代穿越/.test(channelOrClass)) {
        return "female";
    }
    return "mixed";
}

export const JJWXC_BOARDS: readonly RadarBoardDescriptor[] = [
    {
        boardId: "jjwxc:mixed:gold_income",
        platform: "jjwxc",
        genderChannel: "mixed",
        boardKind: "rank",
        boardSlug: "12",
        displayName: "晋江收入金榜",
        primaryMetricKey: "favorites",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: true,
        sourceUrl: `${JJWXC_TOPTEN_BASE_URL}?orderstr=12&t=0`,
        notes: "全站 18 分频收入金榜，列表走 GB18030 直连，核心指标由 app-cdn / onebook 详情补齐",
    },
    {
        boardId: "jjwxc:mixed:monthly",
        platform: "jjwxc",
        genderChannel: "mixed",
        boardKind: "rank",
        boardSlug: "7",
        displayName: "晋江月榜",
        primaryMetricKey: "favorites",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: true,
        sourceUrl: `${JJWXC_TOPTEN_BASE_URL}?orderstr=7&t=0`,
    },
    {
        boardId: "jjwxc:mixed:quarterly",
        platform: "jjwxc",
        genderChannel: "mixed",
        boardKind: "rank",
        boardSlug: "8",
        displayName: "晋江季度榜",
        primaryMetricKey: "favorites",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: false,
        sourceUrl: `${JJWXC_TOPTEN_BASE_URL}?orderstr=8&t=0`,
    },
    {
        boardId: "jjwxc:mixed:completed_gold",
        platform: "jjwxc",
        genderChannel: "mixed",
        boardKind: "rank",
        boardSlug: "14",
        displayName: "晋江完结金榜",
        primaryMetricKey: "favorites",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: false,
        sourceUrl: `${JJWXC_TOPTEN_BASE_URL}?orderstr=14&t=0`,
    },
    {
        boardId: "jjwxc:mixed:newcomer_gold",
        platform: "jjwxc",
        genderChannel: "mixed",
        boardKind: "new_rank",
        boardSlug: "15",
        displayName: "晋江新手金榜",
        primaryMetricKey: "favorites",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: true,
        sourceUrl: `${JJWXC_TOPTEN_BASE_URL}?orderstr=15&t=0`,
    },
    {
        boardId: "jjwxc:mixed:per_1k_words_gold",
        platform: "jjwxc",
        genderChannel: "mixed",
        boardKind: "rank",
        boardSlug: "17",
        displayName: "晋江千字金榜",
        primaryMetricKey: "favorites",
        perGenreCap: null,
        preferredMode: "direct",
        defaultEnabled: false,
        sourceUrl: `${JJWXC_TOPTEN_BASE_URL}?orderstr=17&t=0`,
    },
] as const;

export const JJWXC_CAPABILITIES: PlatformCapabilities = {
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
        direct: "partial",
        cdp: "full",
        freeChapter: "full",
        vipPurchasedChapter: "auth_cdp_only",
        separatesAuthorNote: true,
    },
    fetchParagraphComments: {
        direct: "unsupported",
        cdp: "unsupported",
        support: "unsupported",
        hasNativeSegmentId: false,
    },
    fetchChapterComments: {
        direct: "full",
        cdp: "full",
        support: "full",
    },
    fetchBookReviews: {
        direct: "full",
        cdp: "full",
        support: "full",
    },
};

/**
 * 晋江声明式差异指标清单：
 * 收藏（主）、营养液、积分、总评数、字数、营养液/收藏比。
 */
export const JJWXC_METRICS: readonly MetricDescriptor[] = [
    {
        key: "favorites",
        label: "文章收藏",
        unit: "收藏",
        format: "compact_wan",
        primary: true,
        metricGroup: "heat",
        description: "晋江作品被读者加入书架收藏的总数（核心吸量指标）",
    },
    {
        key: "nutrition_count",
        label: "营养液",
        unit: "瓶",
        format: "compact_wan",
        primary: false,
        metricGroup: "engagement",
        description: "读者灌溉的营养液总瓶数（付费/活跃读者追更粘性信号）",
    },
    {
        key: "platform_score_pts",
        label: "作品积分",
        unit: "分",
        format: "compact_wan",
        primary: false,
        metricGroup: "scale",
        description: "晋江综合作品积分",
    },
    {
        key: "comment_count",
        label: "总评数",
        unit: "条",
        format: "compact_wan",
        primary: false,
        metricGroup: "engagement",
        description: "整书累计书评与章评楼总数",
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
        key: "nutrition_to_favorites_ratio",
        label: "营养液/收藏比",
        unit: "",
        format: "ratio",
        primary: false,
        metricGroup: "engagement",
        description: "营养液数 ÷ 收藏数，衡量读者追更投入与粘性转化深度",
    },
] as const;
