/**
 * `nbook.radar` 看板浏览器 E2E 与真机亮暗截图演示造数 CLI（仅测试与本地截图脚本调用，不进产品打包）：
 *
 * 用法：
 *   bun src/plugins/radar/testing/seed-demo-cli.ts <stateRoot> [--mode full|day1|cold] [--no-plugin]
 *
 * 写入内容：
 * 1. 默认在 `<stateRoot>/plugins` 经正式 `createPluginInventory(...).install(...)` 安装第 6 个异构第三方扩展插件
 *    `ext.radar-boluobao`（平台 `boluobao` · 菠萝包轻小说：含 `lower_bound` 下界精度、`percentScale: 100` 完读率、
 *    `enumLabels` 签约等级与 `derivedRatio` 万字火券比）；
 * 2. `--mode cold`：不创建 `<stateRoot>/radar/radar.sqlite`（用于首装零快照冷启动不建库验收）；
 * 3. `--mode day1`：仅写入 `2026-12-26` 单日快照（用于 Day-1 单快照隐藏走势线、无 0% 假涨跌与未深采引导验收）；
 * 4. `--mode full`：向 `<stateRoot>/radar/radar.sqlite` 写入 `2026-12-22 .. 2026-12-26` 连续 5 日多平台切片、
 *    跳过/部分失败运行记录、起点前 3 本完整黄金三章正文（含未观测段缺口、对话突刺段、普通过渡对照段、折叠作话、
 *    高赞 Top 10 + `replyCount >= 3` 争议双桶热评、章评与书评已读进度分布）、未深采锁章缺口目录、
 *    晋江按章盖楼章评与跨日防丢盯盘池（含曾用名与掉出榜单作品）、番茄/七猫/刺猬猫/菠萝包全套差异指标时序。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";

import {
    buildFetchedChapterPayload,
    CIWEIMAO_BOARDS,
    computeParagraphCommentStats,
    createBuiltinProviders,
    ensureLocalSalt,
    JJWXC_BOARDS,
    QIMAO_BOARDS,
    redactAndSampleComments,
    toSourceDeclaration,
} from "@notnotype/nb-radar";
import {openRadarStore} from "@notnotype/nb-radar/bun-sqlite";
import type {
    ChapterTocItem,
    FetchedBoardPayload,
    GenderChannel,
    MetricDescriptor,
    NormalizedRankEntry,
    NormalizedWork,
    PlatformCapabilities,
    PlatformId,
    RadarBoardDescriptor,
    RadarRunItemRecord,
    RadarSourceDeclaration,
    RawCommentInput,
    RawParagraphCommentBundleInput,
    SerialStatus,
} from "@notnotype/nb-radar/contracts";

import {productPlugins} from "nbook/manifest";
import {createPluginInventory} from "nbook/plugin-platform/backend/inventory";
import {NO_INSTALLED_PLUGINS} from "nbook/plugin-platform/backend/startup";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";

export type SeedDemoMode = "full" | "day1" | "cold";

const BOLUOBAO_METRICS: readonly MetricDescriptor[] = [
    {
        key: "fire_tickets",
        label: "火券热度",
        unit: "火券",
        valueKind: "number",
        format: "compact",
        temporalKind: "rolling_gauge",
        higherIsBetter: true,
        precisionKind: "lower_bound",
        primary: true,
        metricGroup: "boluobao_fire",
        allowedOps: ["sort", "median", "quantile", "delta_abs", "delta_pct"],
        description: "菠萝包轻小说公开火券热度下界值",
    },
    {
        key: "completion_rate",
        label: "追读完读率",
        unit: "%",
        valueKind: "number",
        format: "percent",
        percentScale: 100,
        temporalKind: "rolling_gauge",
        higherIsBetter: true,
        precisionKind: "exact",
        primary: false,
        metricGroup: "boluobao_completion",
        allowedOps: ["sort", "median", "quantile"],
    },
    {
        key: "contract_tier",
        label: "签约等级",
        valueKind: "enum",
        format: "text",
        enumLabels: {
            S: "S级殿堂",
            A: "A级独签",
            B: "B级新锐",
        },
        temporalKind: "rolling_gauge",
        higherIsBetter: true,
        precisionKind: "exact",
        primary: false,
        metricGroup: "boluobao_tier",
    },
    {
        key: "fire_per_10k",
        label: "万字火券比",
        unit: "券/万字",
        valueKind: "number",
        format: "ratio",
        temporalKind: "rolling_gauge",
        higherIsBetter: true,
        precisionKind: "lower_bound",
        primary: false,
        metricGroup: "boluobao_density",
        allowedOps: ["sort", "median", "quantile"],
        derivedRatio: {
            numerator: "fire_tickets",
            denominator: "word_count_10k",
        },
    },
];

const BOLUOBAO_BOARDS: readonly RadarBoardDescriptor[] = [
    {
        boardId: "boluobao:mixed:fire_rank",
        platform: "boluobao",
        displayName: "轻小说火券总榜",
        endpointKind: "api",
        boardKind: "rank",
        genderChannel: "mixed",
        metricGroup: "boluobao_fire",
        primaryMetricKey: "fire_tickets",
        requiredFields: ["title", "author", "mainCategory"],
        optionalFields: ["completion_rate", "contract_tier"],
        periodKind: "daily_rolling",
        minExpectedItems: 3,
        plannedDepth: 15,
        perGenreCap: null,
        preferredMode: "direct",
        fallbackMode: "cdp",
        authLoginUrl: "https://book.sfacg.example/login",
        descriptorVersion: 1,
    },
    {
        boardId: "boluobao:mixed:new_rising",
        platform: "boluobao",
        displayName: "新番潜力上升榜",
        endpointKind: "api",
        boardKind: "new_rank",
        referenceMainBoardId: "boluobao:mixed:fire_rank",
        genderChannel: "mixed",
        metricGroup: "boluobao_fire",
        primaryMetricKey: "fire_tickets",
        requiredFields: ["title", "author", "mainCategory"],
        periodKind: "daily_rolling",
        minExpectedItems: 2,
        plannedDepth: 10,
        perGenreCap: null,
        preferredMode: "direct",
        fallbackMode: null,
        descriptorVersion: 1,
    },
];

const BOLUOBAO_CAPABILITIES: PlatformCapabilities = {
    boards: "full",
    newBookLibrary: "partial",
    bookDetail: "full",
    toc: "full",
    freeChapterContent: "full",
    vipChapterContent: "auth-cdp-only",
    bookReviews: "full",
    chapterComments: "full",
    paragraphComments: "full",
    separatesAuthorNote: true,
    hasNativeSegmentId: false,
};

const BOLUOBAO_DECLARATION: RadarSourceDeclaration = {
    platform: "boluobao",
    displayName: "菠萝包轻小说",
    homepageUrl: "https://book.sfacg.example",
    primaryHeatMetric: "fire_tickets",
    metrics: [...BOLUOBAO_METRICS],
    boards: [...BOLUOBAO_BOARDS],
    capabilities: BOLUOBAO_CAPABILITIES,
};

async function installSixthSourceExtensionPlugin(stateRoot: string): Promise<void> {
    const stagingSrc = join(stateRoot, ".seed-boluobao-plugin-src");
    await rm(stagingSrc, {recursive: true, force: true});
    await mkdir(stagingSrc, {recursive: true});

    const manifestJson = {
        publisher: "ext",
        name: "radar-boluobao",
        version: "1.0.0",
        displayName: "菠萝包轻小说数据源",
        description: "第三方异构轻小说榜单扩展数据源（含下界精度、百分率、枚举分级与安全派生比率）",
        engines: {neurobook: ">=0.1.0"},
        hostFeatures: ["radar.sources"],
        entries: {
            server: {
                location: "server",
                main: "server.js",
                activationEvents: ["onStartup"],
                contributes: [
                    {
                        capability: "radar.sources",
                        id: "ext.radar-boluobao.source.boluobao",
                        declaration: BOLUOBAO_DECLARATION,
                    },
                ],
            },
        },
    };

    const serverJs = `const declaration = ${JSON.stringify(BOLUOBAO_DECLARATION, null, 2)};

const provider = {
    ...declaration,
    async fetchBoard(boardId) {
        const today = new Date().toISOString().slice(0, 10);
        const nowIso = new Date().toISOString();
        return {
            status: "ok",
            modeUsed: "direct",
            warnings: [],
            data: {
                platform: "boluobao",
                boardId,
                snapshotDate: today,
                observedAt: nowIso,
                entries: [
                    {
                        boardId,
                        subGenreKey: "__all__",
                        rankPos: 1,
                        primaryMetricKey: "fire_tickets",
                        primaryMetricValue: 186000,
                        metricRawText: "18.6万+",
                        extraMetrics: {
                            fire_tickets: 186000,
                            completion_rate: 81.6,
                            contract_tier: "S",
                        },
                        observedAt: nowIso,
                        work: {
                            workUid: "boluobao:bl1",
                            platform: "boluobao",
                            platformWorkId: "bl1",
                            canonicalWorkId: "boluobao:bl1",
                            canonicalLinkBasis: "self",
                            title: "魔女小姐的灰烬铁路日志",
                            authorRaw: "白昼提灯",
                            authorNorm: "白昼提灯",
                            genderChannel: "mixed",
                            mainCategory: "奇幻轻小说",
                            subCategory: "蒸汽旅途",
                            tags: ["魔女", "公路片", "群像"],
                            stylelabDomain: null,
                            serialStatus: "ongoing",
                            wordCount: 460000,
                            chapterCount: 142,
                            introText: "魔女与蒸汽列车的灰烬纪行。",
                            coverUrl: null,
                            sourceUrl: null,
                            latestChapterTitle: null,
                            latestUpdatedAt: nowIso,
                            primaryMetricKey: "fire_tickets",
                            primaryMetricValue: 186000,
                            extraMetrics: {
                                fire_tickets: 186000,
                                completion_rate: 81.6,
                                contract_tier: "S",
                            },
                        },
                    }
                ],
            },
        };
    },
};

export function activate() {
    return {
        contributions: {
            "radar.sources": {
                "ext.radar-boluobao.source.boluobao": provider,
            },
        },
    };
}
`;

    await writeFile(join(stagingSrc, "package.json"), JSON.stringify(manifestJson, null, 2), "utf8");
    await writeFile(join(stagingSrc, "server.js"), serverJs, "utf8");

    const inventory = createPluginInventory({
        root: join(stateRoot, "plugins"),
        profile: NEUROBOOK_PROFILE,
        builtin: productPlugins.map((p) => ({id: p.id, version: p.version})),
        startup: NO_INSTALLED_PLUGINS,
        record: () => undefined,
    });
    const res = await inventory.install(stagingSrc);
    await rm(stagingSrc, {recursive: true, force: true});
    if (!res.ok) {
        throw new Error(`Failed to install ext.radar-boluobao: ${res.code} - ${res.detail}`);
    }
}

interface WorkSeedSpec {
    readonly id: string;
    readonly title: string;
    readonly formerTitle?: string;
    readonly author: string;
    readonly authorTier?: string;
    readonly mainCategory: string;
    readonly subCategory?: string;
    readonly tags: readonly string[];
    readonly honorBadges?: readonly string[];
    readonly wordCount: number;
    readonly dailyDeltaWords?: number;
    readonly serialStatus?: SerialStatus;
    readonly firstPublishedAt?: number;
    readonly vipStartChapter?: number;
    readonly baseMetric: number;
    readonly dailyGrowthPct?: number;
    readonly extraMetricsOf?: (metricVal: number, dayIdx: number) => Record<string, number | string | boolean | null>;
    readonly inNewBoard?: boolean;
    readonly dropOnLastDay?: boolean;
    readonly nullMetricOnLastDay?: boolean;
}

function makeWorkAndEntry(input: {
    readonly platform: PlatformId;
    readonly board: RadarBoardDescriptor;
    readonly snapshotDate: string;
    readonly observedAt: string;
    readonly rankPos: number;
    readonly spec: WorkSeedSpec;
    readonly dayIdx: number;
    readonly totalDays: number;
}): {readonly work: NormalizedWork; readonly entry: NormalizedRankEntry} {
    const {platform, board, snapshotDate, observedAt, rankPos, spec, dayIdx, totalDays} = input;
    const workUid = `${platform}:${spec.id}`;
    const isLastDay = dayIdx === totalDays - 1;
    const currentTitle = spec.formerTitle && dayIdx <= 1 ? spec.formerTitle : spec.title;

    const growth = 1 + (spec.dailyGrowthPct ?? 0.04) * dayIdx;
    const computedMetric = Math.round(spec.baseMetric * growth);
    const primaryMetricValue = spec.nullMetricOnLastDay && isLastDay
        ? null
        : (board.primaryMetricKey === null ? null : computedMetric);

    const wordCount = Math.max(
        20_000,
        spec.wordCount - (totalDays - 1 - dayIdx) * (spec.dailyDeltaWords ?? 4_200),
    );
    const extraMetrics: Record<string, number | string | boolean | null> = {
        ...(board.primaryMetricKey !== null && primaryMetricValue !== null
            ? {[board.primaryMetricKey]: primaryMetricValue}
            : {}),
        ...(spec.extraMetricsOf ? spec.extraMetricsOf(computedMetric, dayIdx) : {}),
    };

    const work: NormalizedWork = {
        workUid,
        platform,
        platformWorkId: spec.id,
        canonicalWorkId: workUid,
        canonicalLinkBasis: "self",
        title: currentTitle,
        authorRaw: spec.author,
        authorNorm: spec.author,
        authorTier: spec.authorTier ?? null,
        honorBadges: spec.honorBadges ? [...spec.honorBadges] : [],
        mainCategory: spec.mainCategory,
        subCategory: spec.subCategory ?? "",
        tags: [...spec.tags],
        stylelabDomain: null,
        introText: `${currentTitle}围绕${spec.mainCategory}核心冲突展开，主角在高压危局中步步破局。`,
        wordCount,
        chapterCount: Math.max(12, Math.round(wordCount / 3_200)),
        serialStatus: spec.serialStatus ?? "ongoing",
        genderChannel: board.genderChannel,
        firstPublishedAt: spec.firstPublishedAt ?? Date.parse("2026-10-15T08:00:00.000Z"),
        vipStartChapter: spec.vipStartChapter ?? 28,
        coverUrl: null,
        sourceUrl: null,
        latestChapterTitle: `第${String(Math.max(12, Math.round(wordCount / 3_200)))}章 风起长夜`,
        latestUpdatedAt: observedAt,
        primaryMetricKey: board.primaryMetricKey,
        primaryMetricValue,
        extraMetrics,
    };

    const entry: NormalizedRankEntry = {
        work,
        boardId: board.boardId,
        subGenreKey: "__all__",
        rankPos,
        primaryMetricKey: board.primaryMetricKey,
        primaryMetricValue,
        metricRawText: null,
        extraMetrics,
        observedAt,
    };

    return {work, entry};
}

export async function seedRadarDemoState(
    stateRoot: string,
    options: {readonly mode?: SeedDemoMode; readonly installPlugin?: boolean} = {},
): Promise<void> {
    const mode: SeedDemoMode = options.mode ?? "full";
    const installPlugin = options.installPlugin !== false;

    await mkdir(stateRoot, {recursive: true});
    if (installPlugin) {
        await installSixthSourceExtensionPlugin(stateRoot);
    }

    if (mode === "cold") {
        return;
    }

    const radarDir = join(stateRoot, "radar");
    const salt = ensureLocalSalt(radarDir);
    const store = openRadarStore({radarDir});

    try {
        const builtinProviders = createBuiltinProviders();
        const builtinByPlatform = new Map(builtinProviders.map((p) => [p.platform, p]));
        for (const p of builtinProviders) {
            store.upsertPlatformDeclaration(toSourceDeclaration(p), {
                active: true,
                ownerPluginId: "nbook.radar",
                ownerGeneration: 1,
            });
        }
        store.upsertPlatformDeclaration(BOLUOBAO_DECLARATION, {
            active: true,
            ownerPluginId: "ext.radar-boluobao",
            ownerGeneration: 1,
        });

        const dates = mode === "day1"
            ? ["2026-12-26"]
            : ["2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"];

        // ---------------- 1. 番茄小说（fanqie） ----------------
        const fanqieDecl = toSourceDeclaration(builtinByPlatform.get("fanqie")!);
        const fanqieReadBoard = fanqieDecl.boards.find((b) => b.boardId === "fanqie:male:read")!;
        const fanqieNewBoard = fanqieDecl.boards.find((b) => b.boardId === "fanqie:male:new")!;

        const fanqieWorks: readonly WorkSeedSpec[] = [
            {
                id: "fq101",
                title: "十日终焉后：我在旧神禁区模拟词条",
                author: "青衫观潮",
                authorTier: "金番作家",
                mainCategory: "都市脑洞",
                subCategory: "高武模拟",
                tags: ["模拟器", "词条掠夺", "群像智斗"],
                honorBadges: ["金番殿堂"],
                wordCount: 245_000,
                dailyGrowthPct: 0.09,
                baseMetric: 1_120_000,
                inNewBoard: true,
                extraMetricsOf: (_m, d) => ({rank_pos_diff: d >= 3 ? 4 : 1}),
            },
            {
                id: "fq102",
                title: "民俗调查局：开局接管百鬼夜行街",
                author: "夜雨听钟",
                authorTier: "签约新锐",
                mainCategory: "悬疑脑洞",
                subCategory: "民俗诡异",
                tags: ["规则怪谈", "民俗诡异", "克系微恐"],
                wordCount: 198_000,
                dailyGrowthPct: 0.11,
                baseMetric: 940_000,
                inNewBoard: true,
                extraMetricsOf: () => ({rank_pos_diff: 3}),
            },
            {
                id: "fq103",
                title: "全民词条觉醒：只有我能合成神话序列",
                author: "踏雪寻碑",
                authorTier: "品牌作家",
                mainCategory: "都市脑洞",
                subCategory: "序列进化",
                tags: ["模拟器", "词条掠夺", "序列晋升"],
                wordCount: 276_000,
                dailyGrowthPct: 0.07,
                baseMetric: 890_000,
                inNewBoard: true,
                extraMetricsOf: () => ({rank_pos_diff: 2}),
            },
            {
                id: "fq104",
                title: "大明镇抚司：我以长生剑问鼎庙堂",
                author: "寒江孤影",
                authorTier: "殿堂作家",
                mainCategory: "历史古代",
                subCategory: "架空朝堂",
                tags: ["朝堂权谋", "长生流", "锦衣卫"],
                honorBadges: ["百万在读"],
                wordCount: 1_860_000,
                dailyGrowthPct: 0.02,
                baseMetric: 860_000,
                inNewBoard: false,
                extraMetricsOf: () => ({rank_pos_diff: 0}),
            },
            {
                id: "fq105",
                title: "纸人抬轿：我的规矩就是雾城铁律",
                author: "归鸦入墨",
                authorTier: "签约作家",
                mainCategory: "悬疑脑洞",
                subCategory: "诡异复苏",
                tags: ["规则怪谈", "民俗诡异", "民俗器物"],
                wordCount: 232_000,
                dailyGrowthPct: 0.08,
                baseMetric: 810_000,
                inNewBoard: true,
                extraMetricsOf: () => ({rank_pos_diff: 5}),
            },
            {
                id: "fq106",
                title: "修仙从药庐杂役苟到仙界巨擘",
                author: "松风煮茗",
                authorTier: "品牌作家",
                mainCategory: "东方仙侠",
                subCategory: "凡人稳健",
                tags: ["稳健修仙", "炼丹种田", "长生流"],
                wordCount: 1_320_000,
                dailyGrowthPct: 0.03,
                baseMetric: 760_000,
                inNewBoard: false,
                extraMetricsOf: () => ({rank_pos_diff: -1}),
            },
            {
                id: "fq107",
                title: "冰河末世：我的移动堡垒无限升级",
                author: "铁甲苍狼",
                authorTier: "签约作家",
                mainCategory: "科幻末世",
                subCategory: "载具求生",
                tags: ["末世囤货", "机械堡垒", "避难所"],
                wordCount: 640_000,
                dailyGrowthPct: 0.04,
                baseMetric: 685_000,
                inNewBoard: true,
                extraMetricsOf: () => ({rank_pos_diff: 1}),
            },
            {
                id: "fq108",
                title: "玄武门前夜：贞观铁骑踏破万里",
                author: "秦关汉月",
                authorTier: "知名作家",
                mainCategory: "历史古代",
                subCategory: "隋唐争霸",
                tags: ["历史争霸", "朝堂权谋", "铁血军团"],
                wordCount: 2_140_000,
                dailyGrowthPct: 0.01,
                baseMetric: 650_000,
                inNewBoard: false,
                extraMetricsOf: () => ({rank_pos_diff: -2}),
            },
            {
                id: "fq109",
                title: "都市夜巡人：我的影子能吞噬神明词条",
                author: "白鹿衔枝",
                authorTier: "新锐作家",
                mainCategory: "都市脑洞",
                subCategory: "神明序列",
                tags: ["模拟器", "词条掠夺", "夜巡小队"],
                wordCount: 165_000,
                dailyGrowthPct: 0.12,
                baseMetric: 615_000,
                inNewBoard: true,
                extraMetricsOf: () => ({rank_pos_diff: 6}),
            },
            {
                id: "fq110",
                title: "雾海列车：请勿在午夜回应敲门声",
                author: "栖鸦少年",
                authorTier: "新锐作家",
                mainCategory: "悬疑脑洞",
                subCategory: "无限列车",
                tags: ["规则怪谈", "民俗诡异", "无限流"],
                wordCount: 184_000,
                dailyGrowthPct: 0.09,
                baseMetric: 580_000,
                inNewBoard: true,
                extraMetricsOf: () => ({rank_pos_diff: 2}),
            },
            {
                id: "fq111",
                title: "剑出昆仑三万里，人间再无谪仙人",
                author: "云海观剑",
                authorTier: "品牌作家",
                mainCategory: "东方仙侠",
                subCategory: "古典剑修",
                tags: ["剑道", "群像", "稳健修仙"],
                wordCount: 890_000,
                dailyGrowthPct: 0.03,
                baseMetric: 540_000,
                inNewBoard: true,
                extraMetricsOf: () => ({rank_pos_diff: 1}),
            },
            {
                id: "fq112",
                title: "深渊废土：从锈铁义体到赛博天尊",
                author: "霓虹焊枪",
                authorTier: "签约作家",
                mainCategory: "科幻末世",
                subCategory: "赛博进化",
                tags: ["赛博废土", "机械飞升", "序列晋升"],
                wordCount: 410_000,
                dailyGrowthPct: -0.04,
                baseMetric: 590_000,
                inNewBoard: false,
                extraMetricsOf: () => ({rank_pos_diff: -3}),
            },
            {
                id: "fq113",
                title: "北境边军：从烽火卒到天下兵马大元帅",
                author: "朔风吹雪",
                authorTier: "殿堂作家",
                mainCategory: "历史古代",
                subCategory: "边塞军旅",
                tags: ["朝堂权谋", "历史争霸", "寒门崛起"],
                wordCount: 2_680_000,
                dailyGrowthPct: 0.01,
                baseMetric: 515_000,
                inNewBoard: false,
                extraMetricsOf: () => ({rank_pos_diff: -1}),
            },
            {
                id: "fq114",
                title: "星环避难所：我在太阳熄灭前造戴森球",
                author: "折光星尘",
                authorTier: "新锐作家",
                mainCategory: "科幻末世",
                subCategory: "硬核重工",
                tags: ["末世囤货", "星际基建", "硬科幻"],
                wordCount: 215_000,
                dailyGrowthPct: 0.07,
                baseMetric: 472_000,
                inNewBoard: true,
                extraMetricsOf: () => ({rank_pos_diff: 3}),
            },
        ];

        // ---------------- 2. 起点中文网（qidian） ----------------
        const qidianDecl = toSourceDeclaration(builtinByPlatform.get("qidian")!);
        const qidianYuepiaoBoard = qidianDecl.boards.find((b) => b.boardId === "qidian:male:yuepiao")!;
        const qidianNewbookBoard = qidianDecl.boards.find((b) => b.boardId === "qidian:male:newbook")!;

        const qidianWorks: readonly WorkSeedSpec[] = [
            {
                id: "qd201",
                title: "青萍剑冢：从守碑人到万古剑主",
                author: "听风煮酒",
                authorTier: "白金作家",
                mainCategory: "仙侠",
                subCategory: "古典仙侠",
                tags: ["剑修", "守碑悟道", "朝代更迭"],
                honorBadges: ["月票榜首", "十二天王"],
                wordCount: 840_000,
                dailyGrowthPct: 0.08,
                baseMetric: 48_500,
                inNewBoard: false,
                extraMetricsOf: (m) => ({total_recommend: m * 7, favorites: m * 12}),
            },
            {
                id: "qd202",
                title: "深空余烬：第九观测站",
                author: "星海测绘员",
                authorTier: "大神作家",
                mainCategory: "科幻",
                subCategory: "星际文明",
                tags: ["深空探索", "遗迹考古", "群像智斗"],
                honorBadges: ["科幻精品"],
                wordCount: 265_000,
                dailyGrowthPct: 0.12,
                baseMetric: 36_200,
                inNewBoard: true,
                extraMetricsOf: (m) => ({total_recommend: m * 5, favorites: m * 10}),
            },
            {
                id: "qd203",
                title: "大明海疆：蒸汽与火器",
                author: "潮汐钟表匠",
                authorTier: "Lv5作家",
                mainCategory: "历史",
                subCategory: "两宋元明",
                tags: ["大航海", "工业攀科技", "朝堂博弈"],
                wordCount: 292_000,
                dailyGrowthPct: 0.09,
                baseMetric: 29_800,
                inNewBoard: true,
                extraMetricsOf: (m) => ({total_recommend: m * 6, favorites: m * 9}),
            },
            {
                id: "qd204",
                title: "烬海铸神录",
                author: "灰塔行者",
                authorTier: "Lv4作家",
                mainCategory: "玄幻",
                subCategory: "高武世界",
                tags: ["序列神途", "诡秘蒸汽", "学院流"],
                wordCount: 210_000,
                dailyGrowthPct: 0.1,
                baseMetric: 24_600,
                inNewBoard: true,
                extraMetricsOf: (m) => ({total_recommend: m * 5, favorites: m * 8}),
            },
            {
                id: "qd205",
                title: "长安诡事录：不良帅的验尸手札",
                author: "墨染朱砂",
                authorTier: "大神作家",
                mainCategory: "仙侠",
                subCategory: "志怪悬疑",
                tags: ["民俗志怪", "刑侦破案", "盛唐"],
                wordCount: 1_240_000,
                dailyGrowthPct: 0.04,
                baseMetric: 22_900,
                inNewBoard: false,
                extraMetricsOf: (m) => ({total_recommend: m * 8, favorites: m * 13}),
            },
            {
                id: "qd206",
                title: "巫师纪元：从符文芯片开始真理之路",
                author: "银环学者",
                authorTier: "Lv5作家",
                mainCategory: "奇幻",
                subCategory: "现代魔法",
                tags: ["巫师流", "芯片解析", "位面远征"],
                wordCount: 1_560_000,
                dailyGrowthPct: 0.02,
                baseMetric: 19_400,
                inNewBoard: false,
                extraMetricsOf: (m) => ({total_recommend: m * 9, favorites: m * 14}),
            },
            {
                id: "qd207",
                title: "旧日回响：我在伦敦开古董钟表店",
                author: "雾都煤气灯",
                authorTier: "新锐作家",
                mainCategory: "玄幻",
                subCategory: "异世大陆",
                tags: ["序列神途", "诡秘蒸汽", "幕后流"],
                wordCount: 185_000,
                dailyGrowthPct: 0.13,
                baseMetric: 16_800,
                inNewBoard: true,
                extraMetricsOf: (m) => ({total_recommend: m * 4, favorites: m * 9}),
            },
            {
                id: "qd208",
                title: "星门彼端的人类帝国",
                author: "巡天舰长",
                authorTier: "Lv4作家",
                mainCategory: "科幻",
                subCategory: "超级科技",
                tags: ["深空探索", "星际舰队", "文明跃迁"],
                wordCount: 730_000,
                dailyGrowthPct: 0.05,
                baseMetric: 15_100,
                inNewBoard: false,
                extraMetricsOf: (m) => ({total_recommend: m * 6, favorites: m * 11}),
            },
            {
                id: "qd209",
                title: "昆仑问道：我的丹炉连通上古仙墟",
                author: "白云抱石",
                authorTier: "Lv5作家",
                mainCategory: "仙侠",
                subCategory: "幻想修仙",
                tags: ["剑修", "炼丹", "群像"],
                wordCount: 256_000,
                dailyGrowthPct: 0.09,
                baseMetric: 14_300,
                inNewBoard: true,
                extraMetricsOf: (m) => ({total_recommend: m * 5, favorites: m * 9}),
            },
            {
                id: "qd210",
                title: "灰雾序列：第七钟楼守夜人",
                author: "铜钟宿鸦",
                authorTier: "新锐作家",
                mainCategory: "玄幻",
                subCategory: "诡秘幻想",
                tags: ["序列神途", "诡秘蒸汽", "推理"],
                wordCount: 228_000,
                dailyGrowthPct: 0.11,
                baseMetric: 13_600,
                inNewBoard: true,
                extraMetricsOf: (m) => ({total_recommend: m * 5, favorites: m * 8}),
            },
            {
                id: "qd211",
                title: "木星轨道电梯建造纪事",
                author: "拉格朗日点",
                authorTier: "Lv4作家",
                mainCategory: "科幻",
                subCategory: "硬科幻",
                tags: ["深空探索", "重工基建", "群像智斗"],
                wordCount: 410_000,
                dailyGrowthPct: 0.06,
                baseMetric: 12_800,
                inNewBoard: false,
                extraMetricsOf: (m) => ({total_recommend: m * 6, favorites: m * 10}),
            },
        ];

        // ---------------- 3. 刺猬猫（ciweimao） ----------------
        const ciweimaoMonthlyBoard = CIWEIMAO_BOARDS.find((b) => b.boardId === "ciweimao:mixed:monthly")!;
        const ciweimaoNewbookBoard = CIWEIMAO_BOARDS.find((b) => b.boardId === "ciweimao:mixed:newbook")!;

        const ciweimaoWorks: readonly WorkSeedSpec[] = [
            {
                id: "cwm301",
                title: "型月：在迦勒底兼职时间管理局顾问",
                author: "星海观测者",
                authorTier: "殿堂签约",
                mainCategory: "动漫穿越",
                subCategory: "综漫奇幻",
                tags: ["综漫", "人理修复", "高密度吐槽"],
                honorBadges: ["万票认证"],
                wordCount: 680_000,
                dailyGrowthPct: 0.08,
                baseMetric: 16_400,
                inNewBoard: false,
                extraMetricsOf: (m) => ({
                    subscribe_score: m * 22,
                    total_tsukkomi: 184_000,
                    blade_count: 9_800,
                    favorites: 142_000,
                }),
            },
            {
                id: "cwm302",
                title: "明日方舟：罗德岛的后勤基建主任",
                author: "源石咖啡馆",
                authorTier: "精品作家",
                mainCategory: "游戏世界",
                subCategory: "泰拉纪事",
                tags: ["基建经营", "轻松日常", "群像"],
                wordCount: 240_000,
                dailyGrowthPct: 0.11,
                baseMetric: 13_200,
                inNewBoard: true,
                extraMetricsOf: (m) => ({
                    subscribe_score: m * 19,
                    total_tsukkomi: 96_500,
                    blade_count: 6_400,
                    favorites: 89_000,
                }),
            },
            {
                id: "cwm303",
                title: "魔女学园的炼金课助教绝不加班",
                author: "白银坩埚",
                authorTier: "签约新星",
                mainCategory: "原生幻想",
                subCategory: "学院奇幻",
                tags: ["魔女学园", "炼金术", "恋爱喜剧"],
                wordCount: 215_000,
                dailyGrowthPct: 0.1,
                baseMetric: 11_500,
                inNewBoard: true,
                extraMetricsOf: (m) => ({
                    subscribe_score: m * 17,
                    total_tsukkomi: 78_200,
                    blade_count: 5_100,
                    favorites: 74_000,
                }),
            },
            {
                id: "cwm304",
                title: "赛博木叶：我的忍术搭载义体芯片",
                author: "电磁苦无",
                authorTier: "知名作家",
                mainCategory: "动漫穿越",
                subCategory: "忍界重构",
                tags: ["脑洞重构", "赛博朋克", "热血战斗"],
                wordCount: 920_000,
                dailyGrowthPct: 0.04,
                baseMetric: 9_800,
                inNewBoard: false,
                extraMetricsOf: (m) => ({
                    subscribe_score: m * 18,
                    total_tsukkomi: 215_000,
                    blade_count: 11_200,
                    favorites: 118_000,
                }),
            },
            {
                id: "cwm305",
                title: "星穹铁道：在仙舟写游记的卜算学徒",
                author: "玉兆青雀",
                authorTier: "新锐作家",
                mainCategory: "游戏世界",
                subCategory: "星海旅途",
                tags: ["轻松日常", "群像", "仙舟"],
                wordCount: 182_000,
                dailyGrowthPct: 0.13,
                baseMetric: 8_900,
                inNewBoard: true,
                extraMetricsOf: (m) => ({
                    subscribe_score: m * 16,
                    total_tsukkomi: 69_400,
                    blade_count: 4_300,
                    favorites: 66_000,
                }),
            },
            {
                id: "cwm306",
                title: "龙族：卡塞尔学院的言灵古文献修复师",
                author: "青铜烛台",
                authorTier: "签约作家",
                mainCategory: "原生幻想",
                subCategory: "都市异能",
                tags: ["学院奇幻", "弥补遗憾", "炼金术"],
                wordCount: 530_000,
                dailyGrowthPct: 0.05,
                baseMetric: 7_600,
                inNewBoard: false,
                extraMetricsOf: (m) => ({
                    subscribe_score: m * 15,
                    total_tsukkomi: 112_000,
                    blade_count: 7_900,
                    favorites: 81_000,
                }),
            },
            {
                id: "cwm307",
                title: "综漫：在箱庭世界经营万事屋",
                author: "白夜风铃",
                authorTier: "精品作家",
                mainCategory: "动漫穿越",
                subCategory: "箱庭幻想",
                tags: ["综漫", "高密度吐槽", "群像"],
                wordCount: 268_000,
                dailyGrowthPct: 0.09,
                baseMetric: 7_100,
                inNewBoard: true,
                extraMetricsOf: (m) => ({
                    subscribe_score: m * 17,
                    total_tsukkomi: 84_000,
                    blade_count: 5_400,
                    favorites: 72_000,
                }),
            },
            {
                id: "cwm308",
                title: "艾尔登：交界地的赐福巡礼笔记",
                author: "黄金树影",
                authorTier: "签约作家",
                mainCategory: "游戏世界",
                subCategory: "西幻冒险",
                tags: ["轻松日常", "群像", "考据"],
                wordCount: 390_000,
                dailyGrowthPct: 0.06,
                baseMetric: 6_500,
                inNewBoard: false,
                extraMetricsOf: (m) => ({
                    subscribe_score: m * 16,
                    total_tsukkomi: 63_000,
                    blade_count: 4_800,
                    favorites: 59_000,
                }),
            },
            {
                id: "cwm309",
                title: "银塔魔女的魔导蒸汽工坊",
                author: "星砂发条",
                authorTier: "新锐作家",
                mainCategory: "原生幻想",
                subCategory: "蒸汽奇幻",
                tags: ["魔女学园", "炼金术", "基建经营"],
                wordCount: 196_000,
                dailyGrowthPct: 0.12,
                baseMetric: 6_100,
                inNewBoard: true,
                extraMetricsOf: (m) => ({
                    subscribe_score: m * 18,
                    total_tsukkomi: 58_600,
                    blade_count: 4_100,
                    favorites: 54_000,
                }),
            },
        ];

        // ---------------- 4. 晋江文学城（jjwxc） ----------------
        const jjwxcGoldBoard = JJWXC_BOARDS.find((b) => b.boardId === "jjwxc:mixed:gold_income")!;
        const jjwxcNewbieBoard = JJWXC_BOARDS.find((b) => b.boardId === "jjwxc:mixed:newcomer_gold")!;

        const jjwxcWorks: readonly WorkSeedSpec[] = [
            {
                id: "jj401",
                title: "长安春深杏花雨",
                formerTitle: "春深锁长安",
                author: "云鬓花颜",
                authorTier: "金榜作者",
                mainCategory: "古代言情",
                subCategory: "市井朝堂",
                tags: ["朝堂探案", "欢喜冤家", "市井烟火"],
                honorBadges: ["强推奖章"],
                wordCount: 420_000,
                dailyGrowthPct: 0.07,
                baseMetric: 128_000,
                inNewBoard: false,
                extraMetricsOf: (m) => ({
                    nutrition_count: Math.round(m * 1.45),
                    platform_score_pts: m * 18_000,
                    comment_count: 34_200,
                }),
            },
            {
                id: "jj402",
                title: "落雪满南山：我在大理寺当少卿",
                author: "折梅寄北",
                authorTier: "签约新秀",
                mainCategory: "古代言情",
                subCategory: "悬疑探案",
                tags: ["朝堂探案", "群像成长", "女官"],
                wordCount: 235_000,
                dailyGrowthPct: 0.11,
                baseMetric: 94_000,
                inNewBoard: true,
                extraMetricsOf: (m) => ({
                    nutrition_count: Math.round(m * 1.62),
                    platform_score_pts: m * 14_000,
                    comment_count: 21_600,
                }),
            },
            {
                id: "jj403",
                title: "星际植物学家在荒星种出灵脉花园",
                author: "青柠薄荷",
                authorTier: "高收藏作者",
                mainCategory: "幻想现言",
                subCategory: "星际种田",
                tags: ["治愈种田", "萌宠灵植", "直播基建"],
                wordCount: 268_000,
                dailyGrowthPct: 0.09,
                baseMetric: 86_500,
                inNewBoard: true,
                extraMetricsOf: (m) => ({
                    nutrition_count: Math.round(m * 1.38),
                    platform_score_pts: m * 15_000,
                    comment_count: 19_800,
                }),
            },
            {
                id: "jj404",
                title: "无限博物志：失落展馆的守夜人",
                author: "白瓷茶盏",
                authorTier: "金榜作者",
                mainCategory: "未来游戏悬疑",
                subCategory: "规则解谜",
                tags: ["无限流", "高智商解谜", "无CP"],
                wordCount: 780_000,
                dailyGrowthPct: 0.04,
                baseMetric: 79_200,
                inNewBoard: false,
                extraMetricsOf: (m) => ({
                    nutrition_count: Math.round(m * 1.78),
                    platform_score_pts: m * 19_500,
                    comment_count: 41_500,
                }),
            },
            {
                id: "jj406",
                title: "汴京食肆小娘子：从夜市摊到御膳房",
                author: "春水煎茶",
                authorTier: "高收藏作者",
                mainCategory: "古代言情",
                subCategory: "美食经营",
                tags: ["市井烟火", "朝堂探案", "美食"],
                wordCount: 284_000,
                dailyGrowthPct: 0.09,
                baseMetric: 74_800,
                inNewBoard: true,
                extraMetricsOf: (m) => ({
                    nutrition_count: Math.round(m * 1.52),
                    platform_score_pts: m * 14_800,
                    comment_count: 18_400,
                }),
            },
            {
                id: "jj405",
                title: "烟雨江南：苏绣掌门人的非遗工坊",
                author: "细雨轻舟",
                authorTier: "签约作者",
                mainCategory: "现代言情",
                subCategory: "都市职场",
                tags: ["非遗传承", "温柔治愈", "行业文"],
                wordCount: 310_000,
                dailyGrowthPct: -0.03,
                baseMetric: 62_000,
                inNewBoard: false,
                dropOnLastDay: true,
                extraMetricsOf: (m) => ({
                    nutrition_count: Math.round(m * 1.15),
                    platform_score_pts: m * 12_000,
                    comment_count: 11_300,
                }),
            },
        ];

        // ---------------- 5. 七猫中文网（qimao） ----------------
        const qimaoHotDayBoard = QIMAO_BOARDS.find((b) => b.boardId === "qimao:male:hot_day")!;
        const qimaoWorks: readonly WorkSeedSpec[] = [
            {
                id: "qm501",
                title: "寒门首辅：从县试案首到万世师表",
                author: "青灯黄卷",
                authorTier: "七猫金榜",
                mainCategory: "历史",
                subCategory: "科举朝堂",
                tags: ["科举入仕", "家国天下", "权谋"],
                wordCount: 1_120_000,
                dailyGrowthPct: 0.05,
                baseMetric: 620_000,
                nullMetricOnLastDay: true,
                extraMetricsOf: () => ({rating_score: 9.4}),
            },
            {
                id: "qm502",
                title: "镇国医圣：下山后全城权贵求我出诊",
                author: "苍松剑客",
                authorTier: "签约精品",
                mainCategory: "都市",
                subCategory: "都市高手",
                tags: ["神医下山", "快节奏", "高手回归"],
                wordCount: 860_000,
                dailyGrowthPct: 0.04,
                baseMetric: 510_000,
                nullMetricOnLastDay: true,
                extraMetricsOf: () => ({rating_score: 9.1}),
            },
            {
                id: "qm503",
                title: "九域剑尊：开局觉醒太古剑骨",
                author: "北冥望月",
                authorTier: "人气作家",
                mainCategory: "玄幻",
                subCategory: "东方玄幻",
                tags: ["传统玄幻", "剑道无双", "宗门大比"],
                wordCount: 1_450_000,
                dailyGrowthPct: 0.03,
                baseMetric: 465_000,
                extraMetricsOf: () => ({rating_score: 9.2}),
            },
        ];

        // ---------------- 6. 菠萝包轻小说（异构第 6 扩展源 boluobao） ----------------
        const boluobaoFireBoard = BOLUOBAO_BOARDS[0]!;
        const boluobaoNewBoard = BOLUOBAO_BOARDS[1]!;
        const boluobaoWorks: readonly WorkSeedSpec[] = [
            {
                id: "bl601",
                title: "魔女小姐的灰烬铁路日志",
                author: "白昼提灯",
                authorTier: "殿堂轻小说家",
                mainCategory: "奇幻轻小说",
                subCategory: "蒸汽旅途",
                tags: ["魔女", "公路旅途", "群像"],
                honorBadges: ["年度金赏"],
                wordCount: 460_000,
                dailyGrowthPct: 0.08,
                baseMetric: 168_000,
                inNewBoard: false,
                extraMetricsOf: () => ({completion_rate: 82.4, contract_tier: "S"}),
            },
            {
                id: "bl602",
                title: "在地下城开深夜食堂是否搞错了什么",
                author: "橘猫汤勺",
                authorTier: "独签作家",
                mainCategory: "日常搞笑",
                subCategory: "美食经营",
                tags: ["地下城", "治愈美食", "轻松吐槽"],
                wordCount: 245_000,
                dailyGrowthPct: 0.11,
                baseMetric: 136_000,
                inNewBoard: true,
                extraMetricsOf: () => ({completion_rate: 77.8, contract_tier: "A"}),
            },
            {
                id: "bl603",
                title: "星舰坟场的机娘维修师",
                author: "零号扳手",
                authorTier: "新番签约",
                mainCategory: "科幻机甲",
                subCategory: "星际重工",
                tags: ["机娘", "硬核维修", "太空歌剧"],
                wordCount: 192_000,
                dailyGrowthPct: 0.13,
                baseMetric: 114_000,
                inNewBoard: true,
                extraMetricsOf: () => ({completion_rate: 79.6, contract_tier: "A"}),
            },
            {
                id: "bl604",
                title: "勇者退休后在边境小城当图书管理员",
                author: "风铃草",
                authorTier: "独签作家",
                mainCategory: "奇幻轻小说",
                subCategory: "慢活日常",
                tags: ["魔女", "公路旅途", "慢节奏"],
                wordCount: 610_000,
                dailyGrowthPct: 0.04,
                baseMetric: 98_500,
                inNewBoard: false,
                extraMetricsOf: () => ({completion_rate: 74.1, contract_tier: "S"}),
            },
            {
                id: "bl605",
                title: "赛博女仆的战术防卫手册",
                author: "银翼齿轮",
                authorTier: "新番签约",
                mainCategory: "科幻机甲",
                subCategory: "近未来都市",
                tags: ["机娘", "硬核维修", "战术日常"],
                wordCount: 168_000,
                dailyGrowthPct: 0.09,
                baseMetric: 84_200,
                inNewBoard: true,
                extraMetricsOf: () => ({completion_rate: 71.5, contract_tier: "B"}),
            },
            {
                id: "bl606",
                title: "钟塔魔女与群星航线图",
                author: "月下纺锤",
                authorTier: "独签作家",
                mainCategory: "奇幻轻小说",
                subCategory: "奇幻冒险",
                tags: ["魔女", "公路旅途", "群像"],
                wordCount: 258_000,
                dailyGrowthPct: 0.1,
                baseMetric: 79_600,
                inNewBoard: true,
                extraMetricsOf: () => ({completion_rate: 76.2, contract_tier: "A"}),
            },
            {
                id: "bl607",
                title: "第七轨道上的自律型机娘",
                author: "深空铆钉",
                authorTier: "独签作家",
                mainCategory: "科幻机甲",
                subCategory: "轨道防线",
                tags: ["机娘", "硬核维修", "群像"],
                wordCount: 380_000,
                dailyGrowthPct: 0.06,
                baseMetric: 73_400,
                inNewBoard: false,
                extraMetricsOf: () => ({completion_rate: 75.0, contract_tier: "A"}),
            },
        ];

        // 逐日发布全部 6 站切片与运行记录
        let latestFanqieSliceId = "";
        let latestJjwxcSliceId = "";

        for (let dayIdx = 0; dayIdx < dates.length; dayIdx += 1) {
            const date = dates[dayIdx]!;
            const observedAt = `${date}T07:30:00.000Z`;
            const runId = `seed_run_${date.replace(/-/gu, "")}`;
            const runItems: RadarRunItemRecord[] = [];

            const publishPlatformBoard = (
                platform: PlatformId,
                board: RadarBoardDescriptor,
                specs: readonly WorkSeedSpec[],
                ownerPluginId: string,
                qualityStatus: "ok" | "partial" = "ok",
            ): string => {
                const activeSpecs = specs.filter(
                    (sp) => !(sp.dropOnLastDay && dates.length > 1 && dayIdx === dates.length - 1),
                );
                const sorted = [...activeSpecs].sort((a, b) => {
                    const ma = a.baseMetric * (1 + (a.dailyGrowthPct ?? 0.04) * dayIdx);
                    const mb = b.baseMetric * (1 + (b.dailyGrowthPct ?? 0.04) * dayIdx);
                    return mb - ma;
                });

                const entries: NormalizedRankEntry[] = [];
                sorted.forEach((sp, idx) => {
                    const {work, entry} = makeWorkAndEntry({
                        platform,
                        board,
                        snapshotDate: date,
                        observedAt,
                        rankPos: idx + 1,
                        spec: sp,
                        dayIdx,
                        totalDays: dates.length,
                    });
                    store.upsertWork(work, observedAt);
                    entries.push(entry);
                });

                const payload: FetchedBoardPayload = {
                    platform,
                    boardId: board.boardId,
                    boardKind: board.boardKind,
                    genderChannel: board.genderChannel as GenderChannel,
                    snapshotDate: date,
                    capturedAt: observedAt,
                    coverageKind: "full_board",
                    entries,
                };

                const slice = store.publishBoardSlice({
                    payload,
                    board,
                    runId,
                    ownerPluginId,
                    ownerGeneration: 1,
                    modeUsed: qualityStatus === "partial" ? "direct" : "direct",
                    qualityStatus,
                    fieldCompleteness: qualityStatus === "partial" ? 0.67 : 1,
                    observedAt,
                    publishedAt: observedAt,
                    timezone: "Asia/Shanghai",
                });

                runItems.push({
                    boardId: board.boardId,
                    platform,
                    sliceId: slice.sliceId,
                    modeUsed: "direct",
                    degradedFrom: null,
                    status: qualityStatus,
                    reasonCode: null,
                    skipCode: null,
                    itemCount: entries.length,
                    coveredDepth: entries.length,
                    fieldCompleteness: qualityStatus === "partial" ? 0.67 : 1,
                    diagnosticDetail: qualityStatus === "partial"
                        ? "Mode A 直连仅返回名次切片，动态热度待 CDP 注水补齐"
                        : null,
                });

                return slice.sliceId;
            };

            latestFanqieSliceId = publishPlatformBoard("fanqie", fanqieReadBoard, fanqieWorks, "nbook.radar");
            publishPlatformBoard(
                "fanqie",
                fanqieNewBoard,
                fanqieWorks.filter((w) => w.inNewBoard),
                "nbook.radar",
            );
            // 记录番茄 <=30万字书库未采跳过项，使顶栏事实题记如实披露缺口
            runItems.push({
                boardId: "fanqie:male:library_30w",
                platform: "fanqie",
                sliceId: null,
                modeUsed: "cdp",
                degradedFrom: null,
                status: "skipped",
                reasonCode: "cdp-unavailable",
                skipCode: "cdp-unavailable",
                itemCount: 0,
                coveredDepth: 0,
                fieldCompleteness: 0,
                diagnosticDetail: "30万字新书库需启用独立 Chrome CDP 通道",
            });

            publishPlatformBoard("qidian", qidianYuepiaoBoard, qidianWorks, "nbook.radar");
            publishPlatformBoard(
                "qidian",
                qidianNewbookBoard,
                qidianWorks.filter((w) => w.inNewBoard),
                "nbook.radar",
            );

            publishPlatformBoard("ciweimao", ciweimaoMonthlyBoard, ciweimaoWorks, "nbook.radar");
            publishPlatformBoard(
                "ciweimao",
                ciweimaoNewbookBoard,
                ciweimaoWorks.filter((w) => w.inNewBoard),
                "nbook.radar",
            );

            latestJjwxcSliceId = publishPlatformBoard("jjwxc", jjwxcGoldBoard, jjwxcWorks, "nbook.radar");
            publishPlatformBoard(
                "jjwxc",
                jjwxcNewbieBoard,
                jjwxcWorks.filter((w) => w.inNewBoard),
                "nbook.radar",
            );

            const isLastDay = dayIdx === dates.length - 1;
            publishPlatformBoard(
                "qimao",
                qimaoHotDayBoard,
                qimaoWorks,
                "nbook.radar",
                isLastDay ? "partial" : "ok",
            );

            publishPlatformBoard("boluobao", boluobaoFireBoard, boluobaoWorks, "ext.radar-boluobao");
            publishPlatformBoard(
                "boluobao",
                boluobaoNewBoard,
                boluobaoWorks.filter((w) => w.inNewBoard),
                "ext.radar-boluobao",
            );

            store.recordRun({
                runId,
                snapshotDate: date,
                startedAt: observedAt,
                finishedAt: `${date}T07:31:15.000Z`,
                triggerKind: "manual",
                status: "partial",
                items: runItems,
            });
        }

        // ---------------- 7. 盯盘池与已保存筛选预设 ----------------
        store.setWorkStarred({
            workUid: "jjwxc:jj401",
            starred: true,
            watchNote: "观察市井探案开篇的章评互动密度与营养液转化比",
            baselineSliceId: latestJjwxcSliceId,
        });
        store.setWorkStarred({
            workUid: "jjwxc:jj405",
            starred: true,
            watchNote: "跟踪非遗职场文在换榜边缘的留存回落节奏",
            baselineSliceId: latestJjwxcSliceId,
        });
        store.setWorkStarred({
            workUid: "jjwxc:jj402",
            starred: true,
            watchNote: "新晋大理寺女官群像对标样本",
            baselineSliceId: latestJjwxcSliceId,
        });
        store.setWorkStarred({
            workUid: "fanqie:fq101",
            starred: true,
            watchNote: "都市脑洞词条模拟器头部参照母本",
            baselineSliceId: latestFanqieSliceId,
        });

        store.saveFilter({
            filterId: "preset_seedling_ongoing",
            name: "≤30万新锐连载",
            platform: "fanqie",
            genderChannel: "mixed",
            boardScope: "__merged__",
            filterRuleVersion: 1,
            criteriaJson: {
                wordSegment: "seedling",
                serialStatus: "ongoing",
            },
            lastSeenSliceId: latestFanqieSliceId,
        });

        // ---------------- 8. 起点前 3 本完整黄金三章深采语料 + 双桶热评 + 书评进度桶 ----------------
        const seedQidianThreeChapters = (
            workUid: string,
            bookLabel: string,
            leaveGapOnCh1Para4: boolean,
        ): void => {
            const tocItems: ChapterTocItem[] = [
                {
                    chapterId: "ch1",
                    chapterIndex: 1,
                    volumeName: "第一卷 风起青萍",
                    chapterTitle: "第一章 残碑与守夜人",
                    isVip: false,
                    isLocked: false,
                    publishedAt: "2026-10-15T08:00:00.000Z",
                    wordCountHint: 3120,
                    isAuthorNoteOnlyHint: false,
                },
                {
                    chapterId: "ch2",
                    chapterIndex: 2,
                    volumeName: "第一卷 风起青萍",
                    chapterTitle: "第二章 剑鸣三百里",
                    isVip: false,
                    isLocked: false,
                    publishedAt: "2026-10-16T08:00:00.000Z",
                    wordCountHint: 3280,
                    isAuthorNoteOnlyHint: false,
                },
                {
                    chapterId: "ch3",
                    chapterIndex: 3,
                    volumeName: "第一卷 风起青萍",
                    chapterTitle: "第三章 夜渡寒鸦渡",
                    isVip: false,
                    isLocked: false,
                    publishedAt: "2026-10-17T08:00:00.000Z",
                    wordCountHint: 3410,
                    isAuthorNoteOnlyHint: false,
                },
            ];
            store.saveTocItems(workUid, tocItems, "2026-12-26T08:00:00.000Z");

            for (const toc of tocItems) {
                const paragraphsText = [
                    `朔风卷着铅灰色的细雪掠过${bookLabel}荒废百年的断碑林，林间每一座石碑背面都刻着早已失传的旧纪元剑纹，在夜色里泛着微不可察的冷铁微光。`,
                    "陈砚提着一盏防风黄铜油灯停在第七十二座无字残碑前，指腹轻轻摩挲过碑沿那道昨日才新添的三寸剑痕，灯芯在风里轻轻一跳。",
                    "青石台阶下传来枯枝被靴底碾碎的轻响，一道披着玄铁大氅的身影自风雪尽头拾级而上，腰间玉牌刻着司天监的暗金云纹。",
                    "“守碑人一脉三十年不问世事，今夜司天监封山锁脉，你当真要替碑底那缕残魂挡这一剑？”来人按住剑柄，声音冷得像檐下冰棱。",
                    "陈砚没有抬头，只是将铜灯稳稳搁在残碑底座，抬手拂去碑顶积雪：“入剑冢者先卸佩剑，这是太祖亲立的规矩。大人若要硬闯，不妨先问问满山三千残剑答不答应。”",
                    "山谷两侧的松林在风中发出低沉的呼啸，远处废墟深处的铜钟无人自鸣，余音顺着峡谷石壁层层回荡。",
                    "大氅客眼神微凝，指节在剑锷上叩出一声清越金铁之音，半步之内积雪尽数化作细碎白雾向四周激荡开去。",
                    "【检测到第一纪元残缺剑意 · 气血负荷：72% | 碑林共鸣度：39%】一道唯有陈砚可见的古篆刻痕在视网膜深处缓缓浮现。",
                    "“好一个满山残剑！”大氅客反手拔剑出鞘三寸，寒芒映亮半座山门，“那本官今夜便替司天监称一称青萍剑冢还剩几斤几两！”",
                    "话音未落，第七十二座无字石碑骤然裂开一道细若游丝的赤金纹路，整座碑林深处沉睡百年的断剑同时震颤低鸣。",
                    "石阶两侧的残灯一盏接一盏自行燃起幽蓝火苗，将两人的影子拉得极长，一直投向深不见底的锁龙渊。",
                    "而在三百里外的神京观星台上，钦天监正监望着骤然偏移三分的紫微垣星轨，手中的青玉算筹啪地断成两截——风暴才刚刚揭开一角。",
                ].join("\n");

                const qdCapturedAt = "2026-12-26T08:05:00.000Z";
                const chapterPayload = buildFetchedChapterPayload({
                    workUid,
                    chapterId: toc.chapterId,
                    chapterIndex: toc.chapterIndex,
                    volumeName: toc.volumeName,
                    chapterTitle: toc.chapterTitle,
                    isVip: false,
                    accessTier: "public_free",
                    publishedAt: toc.publishedAt,
                    bodyText: paragraphsText,
                    authorPsText: "作者有话说：感谢各位书友的月票与追读支持，第一卷高潮铺垫已完成，明晚八点准时双更！",
                    authorNoteSeparation: "native_dom",
                    chapterCommentCount: 18,
                    visibility: {
                        body: {status: "complete", capturedAt: qdCapturedAt, reasonCode: null},
                        paraCounts: {
                            status: leaveGapOnCh1Para4 && toc.chapterIndex === 1 ? "partial" : "complete",
                            capturedAt: qdCapturedAt,
                            reasonCode: null,
                            observedParas: leaveGapOnCh1Para4 && toc.chapterIndex === 1 ? 11 : 12,
                            totalParas: 12,
                        },
                        paraDetails: {status: "complete", capturedAt: qdCapturedAt, reasonCode: null},
                        chapterComments: {status: "complete", capturedAt: qdCapturedAt, reasonCode: null},
                        bookReviews: {status: "complete", capturedAt: "2026-12-26T08:06:00.000Z", reasonCode: null},
                    },
                    capturedAt: qdCapturedAt,
                });

                // 为第 4 段（index 4 对话高潮突刺段）构造 13 条评论：前 10 条高赞进 top_liked，后 3 条低赞高回复（replyCount >= 3）进 high_reply_controversial！
                const peakParaRawComments: RawCommentInput[] = [
                    {
                        rawCommentId: `${workUid}_${toc.chapterId}_p4_c1`,
                        text: "“先问问满山三千残剑答不答应”——这句台词画面感直接拉满，守碑人稳如老狗的气场立住了！",
                        likeCount: 642,
                        replyCount: 19,
                        isAuthorReply: true,
                        sourceScope: "platform_featured",
                        createdAt: "2026-12-25T12:00:00Z",
                    },
                    {
                        rawCommentId: `${workUid}_${toc.chapterId}_p4_c2`,
                        text: "没有废话狠话，先把铜灯搁稳拂雪再讲规矩，这种克制的压迫感比上来就爆气爽太多了。",
                        likeCount: 418,
                        replyCount: 8,
                        createdAt: "2026-12-25T12:10:00Z",
                    },
                    {
                        rawCommentId: `${workUid}_${toc.chapterId}_p4_c3`,
                        text: "注意前面第 1 段提过昨日新添的三寸剑痕，主角其实早就试过碑底残剑的共鸣了，细节伏笔好评！",
                        likeCount: 289,
                        replyCount: 6,
                        createdAt: "2026-12-25T12:20:00Z",
                    },
                    {
                        rawCommentId: `${workUid}_${toc.chapterId}_p4_c4`,
                        text: "开篇三章节奏太稳了，风雪夜+孤灯+残碑林，古典仙侠的肃杀味一下子就出来了。",
                        likeCount: 215,
                        replyCount: 2,
                        createdAt: "2026-12-25T12:30:00Z",
                    },
                    {
                        rawCommentId: `${workUid}_${toc.chapterId}_p4_c5`,
                        text: "司天监明显是在试探太祖留下的封印松没松，这一剑踢到铁板了哈哈。",
                        likeCount: 174,
                        replyCount: 4,
                        createdAt: "2026-12-25T12:40:00Z",
                    },
                    {
                        rawCommentId: `${workUid}_${toc.chapterId}_p4_c6`,
                        text: "直角与弯引号原样保留得很干净，对话节奏读着特别顺畅。",
                        likeCount: 136,
                        replyCount: 1,
                        createdAt: "2026-12-25T12:50:00Z",
                    },
                    {
                        rawCommentId: `${workUid}_${toc.chapterId}_p4_c7`,
                        text: "守碑三十年一朝拔剑，最吃这种隐忍老六人设！",
                        likeCount: 112,
                        replyCount: 2,
                        createdAt: "2026-12-25T13:00:00Z",
                    },
                    {
                        rawCommentId: `${workUid}_${toc.chapterId}_p4_c8`,
                        text: "这里太祖规矩应该和后面神京紫微垣星轨偏移是同一条暗线。",
                        likeCount: 95,
                        replyCount: 1,
                        createdAt: "2026-12-25T13:10:00Z",
                    },
                    {
                        rawCommentId: `${workUid}_${toc.chapterId}_p4_c9`,
                        text: "追读停不下来，求快点进锁龙渊副本！",
                        likeCount: 78,
                        replyCount: 0,
                        createdAt: "2026-12-25T13:20:00Z",
                    },
                    {
                        rawCommentId: `${workUid}_${toc.chapterId}_p4_c10`,
                        text: "回复 @青衫书友：确实，这章对话占比差不多三成五，一点不水。",
                        likeCount: 64,
                        replyCount: 1,
                        createdAt: "2026-12-25T13:30:00Z",
                    },
                    // 以下 3 条点赞较低但楼中楼回复数 >= 3（自动落入 high_reply_controversial 待辨争议桶！）
                    {
                        rawCommentId: `${workUid}_${toc.chapterId}_p4_controversy_1`,
                        text: "等等，司天监正四品大人大半夜独自闯禁地是不是有点莽？按理说应该先调镇魔卫合围吧？",
                        likeCount: 19,
                        replyCount: 26,
                        isAuthorReply: true,
                        createdAt: "2026-12-25T14:00:00Z",
                    },
                    {
                        rawCommentId: `${workUid}_${toc.chapterId}_p4_controversy_2`,
                        text: "主角在第一卷就亮出三千残剑底牌会不会太早暴露？后面神京怎么圆战力梯度？",
                        likeCount: 14,
                        replyCount: 15,
                        createdAt: "2026-12-25T14:20:00Z",
                    },
                    {
                        rawCommentId: `${workUid}_${toc.chapterId}_p4_controversy_3`,
                        text: "这句到底是太祖真立过铁律还是主角拿旧规矩诈司天监的？楼里吵翻了。",
                        likeCount: 11,
                        replyCount: 9,
                        createdAt: "2026-12-25T14:40:00Z",
                    },
                ];

                const paraBundles: RawParagraphCommentBundleInput[] = [
                    {paraIndex: 0, reportedCommentCount: 14, comments: [{rawCommentId: `${workUid}_${toc.chapterId}_p0`, text: "开篇风雪断碑林意境绝了！", likeCount: 88, replyCount: 2}]},
                    {paraIndex: 1, reportedCommentCount: 9, comments: [{rawCommentId: `${workUid}_${toc.chapterId}_p1`, text: "昨日新添的三寸剑痕是关键细节。", likeCount: 45, replyCount: 1}]},
                    {paraIndex: 2, reportedCommentCount: 7, comments: []},
                    {paraIndex: 3, reportedCommentCount: 22, comments: [{rawCommentId: `${workUid}_${toc.chapterId}_p3`, text: "司天监压迫感来了。", likeCount: 62, replyCount: 4}]},
                    {paraIndex: 4, reportedCommentCount: 168, comments: peakParaRawComments},
                    {paraIndex: 5, reportedCommentCount: 4, comments: []},
                    // 若开启第 1 章未观测缺口演示，跳过 paraIndex: 6 的统计行，使脉冲条出现真实空白虚线缺口而不画伪矮柱
                    ...(leaveGapOnCh1Para4 && toc.chapterIndex === 1
                        ? []
                        : [{paraIndex: 6, reportedCommentCount: 6, comments: []}]),
                    {paraIndex: 7, reportedCommentCount: 31, comments: [{rawCommentId: `${workUid}_${toc.chapterId}_p7`, text: "古篆面板克制不突兀，气血负荷设定有意思。", likeCount: 73, replyCount: 3}]},
                    {paraIndex: 8, reportedCommentCount: 19, comments: []},
                    {paraIndex: 9, reportedCommentCount: 46, comments: [{rawCommentId: `${workUid}_${toc.chapterId}_p9`, text: "赤金裂纹配万剑齐鸣，燃起来了！", likeCount: 129, replyCount: 5}]},
                    {paraIndex: 10, reportedCommentCount: 11, comments: []},
                    {paraIndex: 11, reportedCommentCount: 54, comments: [{rawCommentId: `${workUid}_${toc.chapterId}_p11`, text: "章末切神京钦天监断算筹，钩子太稳了！", likeCount: 156, replyCount: 7}]},
                ];

                // 先按 complete 算出全章精确中位倍率，再按需剔除第 6 段模拟局部未观测缺口
                const fullStats = computeParagraphCommentStats(chapterPayload.paragraphs, paraBundles, {
                    salt,
                    platform: "qidian",
                    workUid,
                    chapterId: toc.chapterId,
                    contentSha256: chapterPayload.contentSha256,
                    visibility: "complete",
                });
                const finalStats = leaveGapOnCh1Para4 && toc.chapterIndex === 1
                    ? fullStats.filter((st) => st.paraIndex !== 6)
                    : fullStats;

                const chapterComments = redactAndSampleComments(
                    [
                        {
                            rawCommentId: `${workUid}_${toc.chapterId}_chc1`,
                            level: "chapter",
                            text: "本章从风雪孤灯起笔到万剑共鸣收束，起承转合教科书级别，已投月票！",
                            likeCount: 198,
                            replyCount: 12,
                            createdAt: "2026-12-25T15:00:00Z",
                        },
                        {
                            rawCommentId: `${workUid}_${toc.chapterId}_chc2`,
                            level: "chapter",
                            text: "对比同赛道那些一上来就砸十行属性表的写法，把金手指压在第 8 段危局点出舒服太多了。",
                            likeCount: 124,
                            replyCount: 5,
                            createdAt: "2026-12-25T15:30:00Z",
                        },
                    ],
                    {
                        salt,
                        platform: "qidian",
                        workUid,
                        chapterId: toc.chapterId,
                        contentSha256: chapterPayload.contentSha256,
                        defaultLevel: "chapter",
                    },
                );

                store.saveChapterAndComments({
                    chapter: chapterPayload,
                    paragraphStats: finalStats,
                    chapterComments,
                    capturedAt: "2026-12-26T08:05:00.000Z",
                });
            }

            const bookReviews = redactAndSampleComments(
                [
                    {
                        rawCommentId: `${workUid}_rev1`,
                        level: "book_review",
                        text: "古典仙侠与朝堂制度结合得严丝合缝，前三章立人设、立规矩、立世界观悬念一气呵成。",
                        likeCount: 312,
                        replyCount: 18,
                        ratingRaw: 9.6,
                        ratingScale: 10,
                        platformSentimentTag: "positive",
                        readerProgressChapters: 68,
                        createdAt: "2026-12-24T10:00:00Z",
                    },
                    {
                        rawCommentId: `${workUid}_rev2`,
                        level: "book_review",
                        text: "文笔老辣但前两章慢热铺垫偏细，习惯快节奏无脑爽的读者可能第 2 章才进状态。",
                        likeCount: 45,
                        replyCount: 9,
                        ratingRaw: 5.5,
                        ratingScale: 10,
                        platformSentimentTag: "neutral",
                        readerProgressChapters: 3,
                        createdAt: "2026-12-24T11:00:00Z",
                    },
                    {
                        rawCommentId: `${workUid}_rev3`,
                        level: "book_review",
                        text: "中期神京支线出场人物略多，希望主线镜头继续聚焦剑冢与北境。",
                        likeCount: 28,
                        replyCount: 11,
                        ratingRaw: 4.0,
                        ratingScale: 10,
                        platformSentimentTag: "negative",
                        readerProgressChapters: 24,
                        createdAt: "2026-12-25T09:00:00Z",
                    },
                ],
                {
                    salt,
                    platform: "qidian",
                    workUid,
                    defaultLevel: "book_review",
                    defaultRatingScale: 10,
                },
            );
            store.saveBookReviews(workUid, bookReviews, {
                visibility: "complete",
                ratingScale: 10,
                capturedAt: "2026-12-26T08:06:00.000Z",
            });
        };

        seedQidianThreeChapters("qidian:qd201", "青萍山剑冢", true);
        seedQidianThreeChapters("qidian:qd202", "木卫二第九深空站", false);
        seedQidianThreeChapters("qidian:qd203", "东番海疆船政局", false);

        // 为黄金三章并排对照预置作者研究手记（同时覆盖 2 本与 3 本对照组合）
        for (const studyKey of [
            `triptych:${["qidian:qd201", "qidian:qd202", "qidian:qd203"].sort().join("|")}`,
            `triptych:${["qidian:qd201", "qidian:qd202"].sort().join("|")}`,
        ]) {
            const suffix = studyKey.includes("qd203") ? "3b" : "2b";
            store.saveStudyNote({
                noteId: `seed_note_qd201_${suffix}`,
                studyKey,
                workUid: "qidian:qd201",
                tag: "my_judgment",
                bodyText: "第1章前5段零系统面板，先用「先卸佩剑」立主角行为底线，第8段才点出残缺剑意提示，克制感极强。",
                lockedSliceIds: [],
            });
            store.saveStudyNote({
                noteId: `seed_note_qd202_${suffix}`,
                studyKey,
                workUid: "qidian:qd202",
                tag: "counter_example",
                bodyText: "反例对照：同章第6段纯环境过渡段仅4条互动，证明高互动并非靠堆砌景物辞藻，而是靠规则冲突台词。",
                lockedSliceIds: [],
            });
        }

        // 起点第 4 本《烬海铸神录》保留为「未深采 + 含纯感言章 + 第 3 章真实 VIP 锁章缺口」目录（验证锁章防跳号冒充）
        store.saveTocItems(
            "qidian:qd204",
            [
                {
                    chapterId: "qd204_c1",
                    chapterIndex: 1,
                    volumeName: "第一卷 灰雾港",
                    chapterTitle: "第一章 雾港拾荒者",
                    isVip: false,
                    isLocked: false,
                    publishedAt: "2026-12-01T08:00:00.000Z",
                    wordCountHint: 3050,
                    isAuthorNoteOnlyHint: false,
                },
                {
                    chapterId: "qd204_c2_note",
                    chapterIndex: 2,
                    volumeName: "第一卷 灰雾港",
                    chapterTitle: "上架与更新说明感言",
                    isVip: false,
                    isLocked: false,
                    publishedAt: "2026-12-02T08:00:00.000Z",
                    wordCountHint: 180,
                    isAuthorNoteOnlyHint: true,
                },
                {
                    chapterId: "qd204_c3_vip",
                    chapterIndex: 3,
                    volumeName: "第一卷 灰雾港",
                    chapterTitle: "第三章 血色神龛（VIP 锁章）",
                    isVip: true,
                    isLocked: true,
                    publishedAt: "2026-12-03T08:00:00.000Z",
                    wordCountHint: 3400,
                    isAuthorNoteOnlyHint: false,
                },
                {
                    chapterId: "qd204_c4_free",
                    chapterIndex: 4,
                    volumeName: "第一卷 灰雾港",
                    chapterTitle: "第四章 钟楼密约",
                    isVip: false,
                    isLocked: false,
                    publishedAt: "2026-12-04T08:00:00.000Z",
                    wordCountHint: 3200,
                    isAuthorNoteOnlyHint: false,
                },
            ],
            "2026-12-26T08:08:00.000Z",
        );

        // ---------------- 9. 晋江《长安春深杏花雨》按章盖楼章评与营养液反馈（无段评自适应降级） ----------------
        store.saveTocItems(
            "jjwxc:jj401",
            [
                {
                    chapterId: "jj401_c1",
                    chapterIndex: 1,
                    volumeName: "第一卷 杏花春雨",
                    chapterTitle: "第1章 曲江春宴失窃案",
                    isVip: false,
                    isLocked: false,
                    publishedAt: "2026-11-01T10:00:00.000Z",
                    wordCountHint: 3360,
                    isAuthorNoteOnlyHint: false,
                },
                {
                    chapterId: "jj401_c2",
                    chapterIndex: 2,
                    volumeName: "第一卷 杏花春雨",
                    chapterTitle: "第2章 东市胡饼铺的账册",
                    isVip: false,
                    isLocked: false,
                    publishedAt: "2026-11-02T10:00:00.000Z",
                    wordCountHint: 3490,
                    isAuthorNoteOnlyHint: false,
                },
            ],
            "2026-12-26T08:10:00.000Z",
        );

        const jjCapturedAt = "2026-12-26T08:11:00.000Z";
        const jjwxcCh1 = buildFetchedChapterPayload({
            workUid: "jjwxc:jj401",
            chapterId: "jj401_c1",
            chapterIndex: 1,
            volumeName: "第一卷 杏花春雨",
            chapterTitle: "第1章 曲江春宴失窃案",
            isVip: false,
            accessTier: "public_free",
            publishedAt: "2026-11-01T10:00:00.000Z",
            bodyText: [
                "三月三上巳日，曲江池畔杏花微雨沾湿了青绸帷幔，京兆府新任少尹沈知微捏着半枚沾了金粉的波斯琉璃扣，目光越过满席勋贵落在水榭尽头的乐坊船上。",
                "“琉璃扣产自西市康家胡商，全长安不过十二枚，失窃的贡品玉册怕是还没出曲江坊门。”沈知微合上袖珍验物录，语气清淡却让堂下主簿额角见汗。",
                "廊下忽有人撑着一把油纸竹伞缓步而来，玄衣窄袖、腰悬大理寺少卿鱼袋，正是宿敌裴渡：“沈少尹断案还是一如既往地快，只可惜大理寺半刻钟前已封了康家货栈。”",
                "两人隔着檐角细雨四目相对，一个握着证物琉璃扣，一个攥着货栈封条，空气里仿佛有细密火花无声碰撞。",
            ].join("\n"),
            authorPsText: "作者有话说：开新文啦！评论区前五十楼发红包，营养液满五千加更~",
            authorNoteSeparation: "native_dom",
            chapterCommentCount: 64,
            visibility: {
                body: {status: "complete", capturedAt: jjCapturedAt, reasonCode: null},
                paraCounts: {status: "unavailable", capturedAt: jjCapturedAt, reasonCode: "platform-chapter-centric"},
                paraDetails: {status: "unavailable", capturedAt: jjCapturedAt, reasonCode: "platform-chapter-centric"},
                chapterComments: {status: "complete", capturedAt: jjCapturedAt, reasonCode: null},
            },
            capturedAt: jjCapturedAt,
        });

        const jjwxcChapterComments = redactAndSampleComments(
            [
                {
                    rawCommentId: "jj401_c1_floor1",
                    level: "chapter",
                    text: "灌溉营养液 +20 瓶！沈少尹和裴少卿这宿敌联手查案的张力绝了，市井烟火气写得太地道了！",
                    likeCount: 284,
                    replyCount: 16,
                    isAuthorReply: true,
                    createdAt: "2026-12-24T12:00:00Z",
                },
                {
                    rawCommentId: "jj401_c1_floor2",
                    level: "chapter",
                    text: "从《春深锁长安》追过来的老读者打卡！新书名《长安春深杏花雨》更有上巳春宴的画面感了，营养液全投给你！",
                    likeCount: 176,
                    replyCount: 7,
                    createdAt: "2026-12-24T12:30:00Z",
                },
                {
                    rawCommentId: "jj401_c1_floor3",
                    level: "chapter",
                    text: "波斯琉璃扣的伏笔扣得好紧，第一章就把案子悬念和男女主交锋全立住了。",
                    likeCount: 119,
                    replyCount: 4,
                    createdAt: "2026-12-24T13:00:00Z",
                },
            ],
            {
                salt,
                platform: "jjwxc",
                workUid: "jjwxc:jj401",
                chapterId: "jj401_c1",
                contentSha256: jjwxcCh1.contentSha256,
                defaultLevel: "chapter",
            },
        );

        store.saveChapterAndComments({
            chapter: jjwxcCh1,
            paragraphStats: [],
            chapterComments: jjwxcChapterComments,
            capturedAt: "2026-12-26T08:11:00.000Z",
        });

        // ---------------- 10. 番茄首作前 3 章可读正文（验证段评仅限原生 App 降级不留空脉冲架） ----------------
        for (let idx = 1; idx <= 3; idx += 1) {
            const fqCapturedAt = "2026-12-26T08:15:00.000Z";
            const fqCh = buildFetchedChapterPayload({
                workUid: "fanqie:fq101",
                chapterId: `fq101_c${idx}`,
                chapterIndex: idx,
                volumeName: "第一卷 灰雾轮回",
                chapterTitle: `第${idx}章 第十一次终焉模拟`,
                isVip: false,
                accessTier: "public_free",
                publishedAt: `2026-11-1${idx}T09:00:00.000Z`,
                bodyText: [
                    "倒计时归零的刹那，灰雾禁区上空的青铜巨钟敲响第十一声，所有幸存者腕表上的词条槽同时亮起刺目猩红。",
                    "“别选力量型白色词条，第三轮潮汐是认知污染！”陆离一把按住身旁同伴的手腕，眼底倒映出前十次轮回积攒的金色合成树。",
                    "远处高塔顶端的旧神石像缓缓睁开第三只石眼，整条街区的重力方向在三息之内翻转了九十度。",
                ].join("\n"),
                visibility: {
                    body: {status: "complete", capturedAt: fqCapturedAt, reasonCode: null},
                    paraCounts: {status: "unavailable", capturedAt: fqCapturedAt, reasonCode: "app-only-skipped"},
                    paraDetails: {status: "unavailable", capturedAt: fqCapturedAt, reasonCode: "app-only-skipped"},
                    chapterComments: {status: "unavailable", capturedAt: fqCapturedAt, reasonCode: "app-only-skipped"},
                },
                capturedAt: fqCapturedAt,
            });
            store.saveTocItems(
                "fanqie:fq101",
                [1, 2, 3].map((n) => ({
                    chapterId: `fq101_c${n}`,
                    chapterIndex: n,
                    volumeName: "第一卷 灰雾轮回",
                    chapterTitle: `第${n}章 第十一次终焉模拟`,
                    isVip: false,
                    isLocked: false,
                    publishedAt: `2026-11-1${n}T09:00:00.000Z`,
                    wordCountHint: 2800,
                    isAuthorNoteOnlyHint: false,
                })),
                "2026-12-26T08:15:00.000Z",
            );
            store.saveChapterAndComments({
                chapter: fqCh,
                paragraphStats: [],
                chapterComments: [],
                capturedAt: "2026-12-26T08:15:00.000Z",
            });
        }
    } finally {
        store.close();
    }
}

if (import.meta.main) {
    const args = process.argv.slice(2);
    const stateRootArg = args.find((a) => !a.startsWith("--"));
    if (!stateRootArg) {
        console.error("Usage: bun src/plugins/radar/testing/seed-demo-cli.ts <stateRoot> [--mode full|day1|cold] [--no-plugin]");
        process.exit(2);
    }
    const modeIdx = args.indexOf("--mode");
    const rawMode = modeIdx >= 0 ? args[modeIdx + 1] : "full";
    const mode: SeedDemoMode = rawMode === "day1" || rawMode === "cold" ? rawMode : "full";
    const installPlugin = !args.includes("--no-plugin");

    await seedRadarDemoState(resolve(stateRootArg), {mode, installPlugin});
}
