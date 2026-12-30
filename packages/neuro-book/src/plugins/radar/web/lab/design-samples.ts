/**
 * 定稿对照用的满载样本：题材、作品、段评的数量与长短接近真实榜单，用来和定案图并排看版式。
 * 只覆盖在 `createMockRadarRemote` 之上，行为测试用的缺省样本不受影响。
 */

import type {
    BoardWorkRowView,
    ChapterParagraph,
    ChapterParagraphContextResponse,
    GenreDistributionItem,
    ParagraphPulsePoint,
    RadarBoardDescriptor,
    RedactedComment,
} from "@notnotype/nb-radar/contracts";

import type {RadarRemoteAdapter} from "../dashboard-controller";
import type {createMockRadarRemote} from "./mock-remote";

type MockRemote = ReturnType<typeof createMockRadarRemote>;

const DATES = ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"] as const;
const LAST = DATES[DATES.length - 1]!;
const HASH64 = "a".repeat(64);

interface GenreSeed {
    readonly name: string;
    readonly count: number;
    /** P25、中位、P75、最高，单位同主指标。 */
    readonly heat: readonly [number, number, number, number];
    /** 新书榜中位 ÷ 主榜中位；`veteran` 是新榜未见且主榜长篇集中。 */
    readonly ratio: number | "veteran" | "sparse";
}

interface WorkSeed {
    readonly title: string;
    readonly author: string;
    readonly tier: string | null;
    readonly genre: readonly [string, string];
    readonly tags: readonly string[];
    readonly badge?: string;
    readonly words: number;
    readonly heat: number;
    readonly secondary?: number;
    readonly move: number;
    readonly pct: number;
    readonly sampled?: number;
}

interface SampleSet {
    readonly boards: readonly string[];
    readonly genres: readonly GenreSeed[];
    readonly works: readonly WorkSeed[];
    readonly tags: ReadonlyArray<readonly [string, number]>;
    readonly grams: ReadonlyArray<readonly [string, number]>;
    readonly intro: string;
}

const FANQIE: SampleSet = {
    boards: ["男频阅读榜", "男频新书榜", "女频阅读榜", "≤30万字最热书库"],
    genres: [
        {name: "都市脑洞", count: 30, heat: [310_000, 540_000, 720_000, 1_100_000], ratio: 0.82},
        {name: "规则怪谈", count: 30, heat: [270_000, 475_000, 640_000, 942_000], ratio: 0.86},
        {name: "历史脑洞", count: 30, heat: [230_000, 392_000, 520_000, 810_000], ratio: 0.56},
        {name: "古言种田", count: 30, heat: [250_000, 428_000, 590_000, 884_000], ratio: 0.7},
        {name: "年代重生", count: 30, heat: [210_000, 356_000, 480_000, 700_000], ratio: 0.49},
        {name: "传统玄幻", count: 30, heat: [200_000, 465_000, 690_000, 960_000], ratio: "veteran"},
        {name: "科幻末世", count: 4, heat: [180_000, 298_000, 410_000, 610_000], ratio: "sparse"},
    ],
    works: [
        {title: "系统想害我，我选择上交国家", author: "青山铸剑人", tier: null, genre: ["都市脑洞", "大国科技"], tags: ["上交国家", "反套路系统", "科研兴国"], badge: "双榜在榜", words: 426_000, heat: 1_100_000, move: 3, pct: 42.6, sampled: 3},
        {title: "雾锁终焉：第十三次回响", author: "白昼提灯", tier: "金番作家", genre: ["规则怪谈", "无限回廊"], tags: ["无限流", "规则怪谈", "高智商"], words: 1_284_000, heat: 942_000, move: 0, pct: 4.8},
        {title: "精神病院守夜准则：病友全是旧日神明", author: "折纸乌鸦", tier: null, genre: ["规则怪谈", "都市诡秘"], tags: ["规则怪谈", "克系轻喜", "守夜人"], badge: "双榜在榜", words: 218_000, heat: 886_000, move: 16, pct: 89.4},
        {title: "抄家前夜，我搬空国公府库房下江南", author: "岁晚煎茶", tier: null, genre: ["古言种田", "流放基建"], tags: ["古言种田", "搬空库房", "江南"], badge: "双榜在榜", words: 312_000, heat: 884_000, move: 5, pct: 31.2},
        {title: "九渊剑墟：从杂役峰苟到仙帝陨落", author: "踏雪寻青松", tier: "大神作家", genre: ["传统玄幻", "长生苟道"], tags: ["长生流", "传统玄幻", "稳健"], words: 3_420_000, heat: 832_000, move: -1, pct: -2.1},
        {title: "大明：朕的奏折怎么全带读者本章说", author: "玄武湖钓客", tier: null, genre: ["历史脑洞", "两宋元明"], tags: ["历史脑洞", "弹幕剧透", "崇祯翻盘"], words: 182_000, heat: 810_000, move: 9, pct: 27.5, sampled: 2},
        {title: "重生1983：从供销社临时工开始", author: "麦田看守", tier: null, genre: ["年代重生", "商战奋斗"], tags: ["年代文", "重生", "温馨"], words: 960_000, heat: 700_000, move: -2, pct: -6.3},
        {title: "废土补给站只收真话", author: "锈钉", tier: null, genre: ["科幻末世", "生存经营"], tags: ["末世基建", "经营", "群像"], words: 266_000, heat: 610_000, move: 4, pct: 18.9},
    ],
    tags: [["规则怪谈", 9], ["传统玄幻", 7], ["古言种田", 6], ["历史脑洞", 5], ["末世基建", 3]],
    grams: [["上交", 7], ["规则", 9], ["终焉", 5]],
    intro: "助研陈序脑海里绑定了一个恶意寄生系统，强迫他窃取九号风洞机密，否则零点抹杀。陈序拧开保温杯，直接敲响了保卫处的大门：同志，我要上交一个境外未知算力寄生体。",
};

const QIDIAN: SampleSet = {
    boards: ["月票榜", "畅销榜", "签约作者新书榜", "3日更新人气书库"],
    genres: [
        {name: "诡秘悬疑", count: 22, heat: [7_000, 12_000, 21_000, 34_000], ratio: 0.84},
        {name: "古典仙侠", count: 28, heat: [8_000, 14_000, 26_000, 41_000], ratio: 0.62},
        {name: "轻小说", count: 26, heat: [6_400, 9_600, 15_200, 22_600], ratio: 0.88},
        {name: "历史架空", count: 19, heat: [6_800, 11_000, 17_600, 28_800], ratio: 0.52},
        {name: "玄幻高武", count: 34, heat: [9_000, 17_000, 30_000, 47_000], ratio: "veteran"},
        {name: "都市异能", count: 21, heat: [5_600, 8_900, 14_100, 23_700], ratio: 0.54},
        {name: "科幻星际", count: 4, heat: [4_600, 6_800, 10_200, 17_000], ratio: "sparse"},
    ],
    works: [
        {title: "赤明巡天录", author: "观海听涛客", tier: "白金作家", genre: ["玄幻高武", "东方玄幻"], tags: ["群像史诗", "大神连载", "巡天"], words: 3_860_000, heat: 59_000, secondary: 1_840_000, move: 0, pct: 3.4},
        {title: "拔剑之前先算账", author: "青城算盘子", tier: "大神作家", genre: ["古典仙侠", "修真文明"], tags: ["反套路仙侠", "契约法理", "因果"], badge: "双榜在榜", words: 482_000, heat: 54_000, secondary: 642_000, move: 6, pct: 38.2, sampled: 3},
        {title: "雾港邮差：请勿在子夜回信", author: "钟楼怀表", tier: "精品作家", genre: ["诡秘悬疑", "蒸汽神秘"], tags: ["蒸汽朋克", "克系民俗", "理性"], badge: "双榜在榜", words: 234_000, heat: 47_000, secondary: 418_000, move: 14, pct: 71.8, sampled: 2},
        {title: "大晋督公：从锦衣案牍库开始长生", author: "寒江独钓翁", tier: "大神作家", genre: ["古典仙侠", "朝堂武道"], tags: ["苟道长生", "面板肝帝", "朝堂"], words: 1_620_000, heat: 40_000, secondary: 920_000, move: -1, pct: -4.2},
        {title: "陇右兴唐：我的县城通现代五金店", author: "关山度若飞", tier: "精品作家", genre: ["历史架空", "两晋隋唐"], tags: ["两界贸易", "晚唐边军", "基建"], words: 1_380_000, heat: 38_000, secondary: 785_000, move: 1, pct: 6.1},
        {title: "魔王城今天也在靠做独立游戏还债", author: "碳酸汽水鸽", tier: null, genre: ["轻小说", "搞笑吐槽"], tags: ["第四天灾", "文娱游戏", "轻松迪化"], words: 245_000, heat: 26_300, secondary: 645_000, move: 9, pct: 22.4},
        {title: "人在古代，靠复原失传菜谱续命", author: "灶下听雨", tier: null, genre: ["历史架空", "市井烟火"], tags: ["美食", "群像", "温馨"], words: 198_000, heat: 22_100, secondary: 306_000, move: 3, pct: 15.9},
    ],
    tags: [["反套路仙侠", 8], ["克系民俗", 6], ["面板肝帝", 6], ["人生模拟", 4], ["蒸汽朋克", 4]],
    grams: [["开始", 8], ["长生", 6], ["诡秘", 4]],
    intro: "掌教让陆沉去山下收一笔三百年的旧债。陆沉翻完账本，发现欠债的是满门祖师爷，抵押的是整座宗门的飞升资格。",
};

const CIWEIMAO: SampleSet = {
    boards: ["刀片榜", "间帖吐槽榜", "新书榜"],
    genres: [
        {name: "奇幻轻小说", count: 21, heat: [4_800, 7_850, 11_000, 18_000], ratio: 0.86},
        {name: "综漫同人", count: 24, heat: [4_600, 6_900, 10_100, 16_200], ratio: 0.75},
        {name: "游戏异界", count: 16, heat: [4_200, 5_800, 8_900, 14_300], ratio: 0.56},
        {name: "克系魔导", count: 12, heat: [4_000, 5_400, 8_400, 13_600], ratio: 0.79},
        {name: "科幻机甲", count: 4, heat: [2_600, 3_900, 5_800, 9_100], ratio: "sparse"},
        {name: "变身日常", count: 4, heat: [3_000, 4_600, 7_000, 10_900], ratio: "sparse"},
    ],
    works: [
        {title: "魔女财务官：勇者小队的报销单大有问题！", author: "白银羽毛笔", tier: null, genre: ["奇幻轻小说", "搞笑奇幻"], tags: ["反套路勇者", "西幻轻喜", "间帖梗王"], badge: "双榜在榜", words: 314_000, heat: 18_000, move: 4, pct: 74.6, sampled: 3},
        {title: "三周目被柴刀前，我把攻略对象全聘成了员工", author: "黑猫夜巡", tier: null, genre: ["奇幻轻小说", "恋爱修罗场"], tags: ["多周目", "修罗场", "经营"], words: 580_000, heat: 16_200, move: 1, pct: 12.4},
        {title: "在型月重工当土木老哥是不是搞错了什么", author: "迦勒底打灰人", tier: null, genre: ["综漫同人", "动漫穿越"], tags: ["二次元同人", "圣杯基建", "轻松"], badge: "双榜在榜", words: 226_000, heat: 15_800, move: 12, pct: 53.1},
        {title: "琥珀之剑：灰烬领主的第四天灾", author: "北境凛冬", tier: "签约作者", genre: ["游戏异界", "领主种田"], tags: ["第四天灾", "西幻史诗", "领地"], words: 890_000, heat: 14_300, move: 0, pct: 1.8},
        {title: "古神书店：借阅逾期会被触手上门催还哦", author: "深海柠檬茶", tier: null, genre: ["克系魔导", "都市奇幻"], tags: ["克系日常", "书店经营", "治愈"], badge: "双榜在榜", words: 258_000, heat: 13_600, move: 9, pct: 36.7},
        {title: "满级银龙姬只想在学院混退休金", author: "云端打盹", tier: null, genre: ["奇幻轻小说", "学院日常"], tags: ["龙姬", "学院", "慢热"], words: 402_000, heat: 11_000, move: -3, pct: -8.4},
    ],
    tags: [["二次元同人", 6], ["克系日常", 5], ["西幻轻喜", 5], ["第四天灾", 3]],
    grams: [["魔女", 7], ["勇者", 5]],
    intro: "帝国首席审计魔女伊蕾娜随军进驻勇者小队，每天的工作是驳回圣剑使的蕾丝女仆装附魔发票，顺便把深渊魔王城改造成免税贸易区。",
};

const SAMPLES: Readonly<Record<string, SampleSet>> = {fanqie: FANQIE, qidian: QIDIAN, ciweimao: CIWEIMAO};

function genreItem(seed: GenreSeed, platform: string): GenreDistributionItem {
    const [heatP25, heatMedian, heatP75, heatMax] = seed.heat;
    const numeric = typeof seed.ratio === "number" ? seed.ratio : null;
    const newBookCount = numeric === null ? 0 : Math.round(seed.count * 0.3);
    const mainCount = seed.count - newBookCount;
    return {
        genre: seed.name,
        workCount: seed.count,
        mainBoardWorkCount: mainCount,
        newBookCount,
        newSharePct: (newBookCount / seed.count) * 100,
        coveredDepth: 30,
        isEqualCapped: platform === "fanqie",
        medianWordCount: seed.ratio === "veteran" ? 2_860_000 : 420_000,
        mainMedianWordCount: seed.ratio === "veteran" ? 2_860_000 : 680_000,
        heatKnownCount: seed.count,
        heatMissingReason: null,
        heatP25,
        heatMedian,
        heatP75,
        heatMax,
        newBookRatio: numeric,
        newBookRatioQualification: numeric === null
            ? {status: "descriptive-only", basis: null, reason: "sparse-sample", numeratorCount: 0, denominatorCount: mainCount, value: null}
            : {status: "computable", basis: "heat-ratio", numeratorCount: newBookCount, denominatorCount: mainCount, value: numeric},
        veteranMonopoly: seed.ratio === "veteran",
        veteranMonopolyNote: seed.ratio === "veteran" ? `本次新书榜没有这个题材，主榜 ${seed.count} 本中位字数 286 万字` : null,
        rookieShare: 0.3,
        authorKnownCount: seed.count,
        boardMedianDelta: Math.round(heatMedian * 0.06),
        matchedSampleMedianDelta: Math.round(heatMedian * 0.04),
        matchedCount: Math.max(1, mainCount - 2),
        rotatedInCount: 2,
        sparse: seed.ratio === "sparse",
        topTags: [],
    };
}

function boardsOf(platform: string, template: readonly RadarBoardDescriptor[], names: readonly string[]): RadarBoardDescriptor[] {
    return names.map((name, idx) => ({
        ...template[Math.min(idx, template.length - 1)]!,
        boardId: `${platform}:sample_${idx}`,
        displayName: name,
        genderChannel: "mixed",
    }));
}

function rowsOf(platform: string, set: SampleSet, template: BoardWorkRowView): BoardWorkRowView[] {
    const metricKeys = Object.keys(template.visibleMetrics);
    return set.works.map((w, idx): BoardWorkRowView => {
        const rank = idx + 1;
        const tenK = w.words / 10_000;
        const visibleMetrics: BoardWorkRowView["visibleMetrics"] = {};
        metricKeys.forEach((key, i) => {
            if (i === 0) visibleMetrics[key] = w.heat;
            else if (/density|per_10k|per_1k/u.test(key)) visibleMetrics[key] = Math.round((w.heat / tenK) * 10) / 10;
            else visibleMetrics[key] = w.secondary ?? Math.round(w.heat * 4.6);
        });
        return {
            ...template,
            workUid: `${platform}:s${rank}`,
            platformWorkId: `s${rank}`,
            title: w.title,
            formerTitles: [],
            author: w.author,
            authorTier: w.tier,
            mainCategory: w.genre[0],
            subCategory: w.genre[1],
            tags: [...w.tags],
            honorBadges: w.badge ? [w.badge] : [],
            wordCount: w.words,
            dailyWordsAvg: 4_000 + ((idx * 1_900) % 5_000),
            isStarred: idx === 0,
            watchNote: null,
            watchlistStatusBadge: null,
            rankPos: rank,
            boardId: `${platform}:sample_0`,
            boardLabel: null,
            primaryMetricKey: metricKeys[0]!,
            primaryMetricValue: w.heat,
            lastKnownMetricDate: null,
            lastKnownMetricValue: null,
            visibleMetrics,
            rankDelta: w.move,
            metricDeltaPct: w.pct,
            periodResetCrossed: false,
            sparklineAxis: "rank",
            sparkline: DATES.map((date, d) => ({
                date,
                rankPos: Math.max(1, Math.round(rank + (w.move * (DATES.length - 1 - d)) / (DATES.length - 1) + (w.move === 0 ? 0 : (d % 3) * 0.2))),
                metricValue: Math.round(w.heat * (1 - (w.pct / 100) * ((DATES.length - 1 - d) / DATES.length) * 0.7)),
            })),
            sampledChapterCount: w.sampled ?? 0,
        };
    });
}

/** 段落在章内的位置 → 章内中位倍率；没列出的是常态段。 */
const PEAKS: Readonly<Record<number, number>> = {5: 12, 16: 16, 23: 9.4};
const PARA_COUNT = 26;
const MEDIAN_COMMENTS = 14;
const DEFAULT_PARA = 16;

const PULSES: readonly ParagraphPulsePoint[] = Array.from({length: PARA_COUNT}, (_, i) => {
    const ratio = PEAKS[i] ?? [0.8, 1, 1.2, 0.9, 1.1][i % 5]!;
    const observed = i !== 20;
    return {
        paraIndex: i,
        paraId: `p${i}`,
        paraCharLen: 90,
        observed,
        commentCount: observed ? Math.round(ratio * MEDIAN_COMMENTS) : null,
        chapterMedianRatio: observed ? ratio : null,
        chapterMeanRatio: observed ? ratio / 2 : null,
        isDialogue: i === DEFAULT_PARA,
        isStatPanel: false,
        isShortOrTailMeme: false,
    };
});

const PARA_TEXTS: Readonly<Record<number, string>> = {
    15: "三名穿铅灰防辐射服的工程师推门而入，将法拉第笼罩在陈序座椅四周。系统面板上的猩红大字第一次出现了零点三秒的乱码雪花。",
    16: "“第一阶段测试通过。”老组长把那份盖着绝密钢印的文件推到他面前，“从现在起，它每向你索取一次机密，我们就向它索取一次算力。你怕不怕？”",
    17: "陈序拧开保温杯，吹了吹浮在水面的枸杞。窗外的风洞正在预热，低沉的轰鸣盖过了脑海里那句迟迟没有说完的倒计时。",
};
const FILLER = [
    "走廊尽头的灯一盏接一盏亮起来，值班员在交接簿上又添了一行字，笔尖停了停，没有写下时间。",
    "他把那张折过三次的便签摊平，墨迹从背面透过来，隐约是另一个人的字。",
    "没有人说话。会议桌上的录音笔闪着红点，像一只不肯合上的眼睛。",
];

function paragraph(idx: number): ChapterParagraph {
    const text = PARA_TEXTS[idx] ?? FILLER[idx % FILLER.length]!;
    return {
        paraIndex: idx,
        paraId: `p${idx}`,
        charStart: idx * 100,
        charEnd: idx * 100 + text.length,
        paraCharLen: text.length,
        text,
        paraSha256: HASH64,
        dialogueCharRatio: idx === DEFAULT_PARA ? 0.62 : 0,
        isDialogue: idx === DEFAULT_PARA,
        isStatPanel: false,
        isShortOrTailMeme: false,
    };
}

function sampleComment(seed: number, bucket: RedactedComment["sampleBucket"], text: string, likes: number, replies: number, authorReply = false): RedactedComment {
    return {
        commentIdHash: String(seed).padStart(24, "0"),
        level: "paragraph",
        chapterId: "ch_1",
        paraIndex: DEFAULT_PARA,
        sampleBucket: bucket,
        bucketRank: seed,
        sourceScope: "full_list",
        dedupCertainty: "exact",
        redactionRuleVersion: "v1",
        saltGeneration: 1,
        textRedacted: text,
        likeCount: likes,
        replyCount: replies,
        isAuthorReply: authorReply,
        ratingRaw: null,
        ratingScale: null,
        sentimentBucket: null,
        sentimentSource: null,
        readerProgressChapters: null,
        createdAtBucket: "2026-12-25",
    };
}

const TOP_LIKED: readonly RedactedComment[] = [
    sampleComment(1, "top_liked", "别人被系统绑架是升级打怪，他直接带着系统去单位打卡上班，这个反套路我服了！", 4_620, 2, true),
    sampleComment(2, "top_liked", "前面第三章随手写的保温杯，到这里才发现是全书的节拍器，草蛇灰线绝了。", 1_980, 1),
    sampleComment(3, "top_liked", "老组长这句“你怕不怕”比任何热血口号都管用。", 1_145, 0),
];
const DISPUTED: readonly RedactedComment[] = [
    sampleComment(4, "high_reply_controversial", "有个疑问：法拉第笼能屏蔽寄生体的话，系统又是怎么继续倒计时的？是设定漏洞，还是故意留的钩子？", 182, 74),
    sampleComment(5, "high_reply_controversial", "节奏是不是太快了，上交这一步我以为至少要铺垫五章。", 96, 41),
];

export function createDesignSampleRemote(base: MockRemote): MockRemote {
    const platformOf = (workUid: string): string => workUid.split(":")[0]!;
    const isSample = (workUid: string): boolean => /:s\d+$/u.test(workUid);

    const queryBoardWorksPage: RadarRemoteAdapter["queryBoardWorksPage"] = async (query) => {
        const res = await base.queryBoardWorksPage({platform: query.platform, sliceIds: query.sliceIds});
        const set = SAMPLES[query.platform];
        const template = res.ok ? res.value.rows[0] : undefined;
        if (!res.ok || set === undefined || template === undefined) return base.queryBoardWorksPage(query);
        const keyword = query.keyword?.trim() ?? "";
        const rows = rowsOf(query.platform, set, template).filter((r) =>
            (!query.watchlistOnly || r.isStarred)
            && (!query.mainCategory || r.mainCategory === query.mainCategory)
            && (query.tagsAll ?? []).every((tag) => r.tags.includes(tag))
            && (query.maxWords === undefined || (r.wordCount ?? 0) <= query.maxWords)
            && (query.minWords === undefined || (r.wordCount ?? 0) >= query.minWords)
            && (keyword === "" || r.title.includes(keyword) || r.author.includes(keyword)));
        return {ok: true, value: {...res.value, totalMatched: rows.length, nextCursor: null, rows}};
    };

    const sampleRow = async (workUid: string): Promise<BoardWorkRowView | undefined> => {
        const page = await queryBoardWorksPage({platform: platformOf(workUid), sliceIds: []});
        return page.ok ? page.value.rows.find((r) => r.workUid === workUid) : undefined;
    };

    return {
        ...base,
        queryBoardWorksPage,
        async queryDashboardOverview(input) {
            const res = await base.queryDashboardOverview(input);
            const set = SAMPLES[input.platform];
            if (!res.ok || set === undefined || res.value.overview === null) return res;
            const boards = boardsOf(input.platform, res.value.boards, set.boards);
            const uid = (idx: number): string => `${input.platform}:s${idx + 1}`;
            const {trends} = res.value.overview;
            const mover = (idx: number) => {
                const w = set.works[idx]!;
                return {
                    workUid: uid(idx),
                    platformWorkId: `s${idx + 1}`,
                    title: w.title,
                    author: w.author,
                    mainCategory: w.genre[0],
                    boardId: boards[0]!.boardId,
                    currentRank: idx + 1,
                    rankDelta: w.move,
                    currentHeat: w.heat,
                    heatDeltaPct: w.pct,
                };
            };
            const crossed = set.works.findIndex((w, i) => i > 2 && w.badge !== undefined);
            return {
                ok: true,
                value: {
                    ...res.value,
                    boards,
                    literalSnapshot: res.value.literalSnapshot === null ? null : {...res.value.literalSnapshot, boardLabels: {}},
                    headline: {...res.value.headline, coveredBoardCount: set.boards.length, uniqueWorkCount: 184, comparableWorkCount: 152, newEntryCount: 13, uncollectedBoardLabels: []},
                    genreDailySeries: set.genres.slice(0, 4).map((g, gi) => ({
                        genre: g.name,
                        points: DATES.map((date, d) => {
                            const value = Math.round(g.heat[1] * (1 - (0.16 - gi * 0.04) * ((DATES.length - 1 - d) / (DATES.length - 1))));
                            return {snapshotDate: date, boardMedian: value, matchedSampleMedian: value, workCount: g.count};
                        }),
                    })),
                    overview: {
                        ...res.value.overview,
                        boardIds: boards.map((b) => b.boardId),
                        totalUniqueWorks: 184,
                        genres: set.genres.map((g) => genreItem(g, input.platform)),
                        topTags: set.tags.map(([tag, count]) => ({tag, count})),
                        titleGrams: set.grams.map(([gram, count]) => ({gram, length: 2 as const, count})),
                        crossBoardBreakouts: crossed < 0
                            ? []
                            : res.value.overview.crossBoardBreakouts.map((cb) => ({
                                ...cb,
                                workUid: uid(crossed),
                                title: set.works[crossed]!.title,
                                mainCategory: set.works[crossed]!.genre[0],
                                primaryMetricValue: set.works[crossed]!.heat,
                            })),
                        trends: {
                            ...trends,
                            surging: trends.surging.flatMap((s) => [{...s, ...mover(2)}, {...s, ...mover(0)}]),
                            entered: trends.entered.map((e) => ({...e, ...mover(5), rankDelta: null, heatDeltaPct: null})),
                            slumping: trends.slumping.map((s) => ({...s, ...mover(set.works.findIndex((w) => w.move < 0))})),
                        },
                    },
                },
            };
        },
        async queryWorkDossier(query) {
            const row = isSample(query.workUid) ? await sampleRow(query.workUid) : undefined;
            // 底样只有 101 号采过章节，借它的目录与书评结构
            const res = await base.queryWorkDossier({...query, workUid: `${platformOf(query.workUid)}:101`});
            const set = SAMPLES[platformOf(query.workUid)];
            if (!res.ok || row === undefined || set === undefined) return base.queryWorkDossier(query);
            const rank = row.rankPos ?? 1;
            const heat = row.primaryMetricValue ?? 0;
            const seedPoint = res.value.timeline.points[0]!;
            const sampled = row.sampledChapterCount > 0;
            return {
                ok: true,
                value: {
                    ...res.value,
                    work: {
                        ...res.value.work,
                        workUid: row.workUid,
                        platformWorkId: row.platformWorkId,
                        title: row.title,
                        formerTitles: [],
                        authorRaw: row.author,
                        authorNorm: row.author,
                        authorTier: row.authorTier,
                        mainCategory: row.mainCategory,
                        subCategory: row.subCategory,
                        tags: row.tags,
                        honorBadges: row.honorBadges,
                        wordCount: row.wordCount,
                        introText: set.intro,
                        primaryMetricKey: row.primaryMetricKey,
                        primaryMetricValue: row.primaryMetricValue,
                        extraMetrics: row.visibleMetrics,
                        isStarred: row.isStarred,
                        watchNote: null,
                    },
                    timeline: {
                        ...res.value.timeline,
                        points: Array.from({length: 30}, (_, i) => {
                            const left = 29 - i;
                            const date = new Date(Date.parse(`${LAST}T00:00:00Z`) - left * 86_400_000).toISOString().slice(0, 10);
                            return {
                                ...seedPoint,
                                snapshotDate: date,
                                observedAt: `${date}T15:30:00Z`,
                                sliceId: `slc_d${i}`,
                                rankPos: rank + Math.round(33 * (left / 29) ** 1.25 + (i % 4 === 1 && left > 0 ? 1 : 0)),
                                primaryMetricValue: Math.round(heat * (1 - 0.55 * (left / 29) ** 0.7)),
                            };
                        }),
                        cadence: {...res.value.timeline.cadence, dailyWordsAvg: row.dailyWordsAvg},
                    },
                    toc: sampled
                        ? res.value.toc.map((c) => ({
                            ...c,
                            volumeName: "第一卷 档案室里的倒计时",
                            chapterTitle: c.chapterIndex === 1 ? "既然系统判我叛逃，那我把系统源码交上去" : "风洞里的第二份口供",
                            visibility: {...c.visibility, paraCounts: c.visibility.body, paraDetails: c.visibility.body},
                        }))
                        : [],
                    selectedChapterId: sampled ? (query.selectedChapterId ?? res.value.selectedChapterId) : null,
                    defaultSelectedParaIndex: sampled ? DEFAULT_PARA : null,
                    paragraphPulses: sampled ? [...PULSES] : [],
                },
            };
        },
        async queryChapterParagraphContext(query) {
            const res = await base.queryChapterParagraphContext(query);
            if (!res.ok || !isSample(query.workUid)) return res;
            const idx = Math.min(PARA_COUNT - 1, Math.max(0, query.paraIndex ?? DEFAULT_PARA));
            const isPeak = idx === DEFAULT_PARA;
            const value: ChapterParagraphContextResponse = {
                ...res.value,
                chapterTitle: "既然系统判我叛逃，那我把系统源码交上去",
                selectedParaIndex: idx,
                previousParagraph: idx > 0 ? paragraph(idx - 1) : null,
                currentParagraph: paragraph(idx),
                nextParagraph: idx < PARA_COUNT - 1 ? paragraph(idx + 1) : null,
                authorPsText: "感谢大家追读到这一章，今晚零点还有加更。",
                topLikedComments: isPeak ? [...TOP_LIKED] : TOP_LIKED.slice(0, 1),
                controversialComments: isPeak ? [...DISPUTED] : [],
            };
            return {ok: true, value};
        },
    };
}
