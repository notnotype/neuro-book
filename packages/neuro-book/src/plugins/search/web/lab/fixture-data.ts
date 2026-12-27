/**
 * `nbook.search` Component Lab 场景数据与可控内存替身（长篇小说《星瑕》真实题材）：
 * 覆盖三卷 60 章阅读序热力谱（含卷二第 27–38 章连续 12 章断档与无文件空章）、设定实体「苏清寒」与带马甲语境标注的别名芯片、
 * 引号内外台词/叙述区分、三段书页语境、安全替换三级豁免与讲述影响预检，以及替换完成后按组撤回状态。
 */

import type {
    ChapterDistributionSlot,
    PrepareReplaceOutput,
    ReplaceExecutionReport,
    SearchClient,
    SearchDistribution,
    SearchHit,
    SearchHitContext,
    SearchQueryRequest,
    SearchQueryResponse,
} from "nbook/plugins/search/shared/contracts";
import {
    BEATS_SEARCH_PROVIDER_ID,
    CHAPTERS_SEARCH_PROVIDER_ID,
    ENTITIES_SEARCH_PROVIDER_ID,
    formatReplaceHitId,
    SEARCH_DOMAIN_BEATS,
    SEARCH_DOMAIN_CHAPTERS,
    SEARCH_DOMAIN_ENTITIES,
} from "nbook/plugins/search/shared/contracts";
import {createSearchController} from "nbook/plugins/search/web/search-controller";
import type {SearchController} from "nbook/plugins/search/web/search-controller";

export type SearchLabPreset =
    | "browse"
    | "replace-diff"
    | "batch-done"
    | "empty-filtered"
    | "error"
    | "english";

function buildSixtyChapterDistribution(aliasCounts?: Readonly<Record<string, number>>): SearchDistribution {
    const volMeta = [
        {title: "卷一 · 寒渊拾烬", start: 1, end: 20},
        {title: "卷二 · 北境星陨", start: 21, end: 40},
        {title: "卷三 · 天阙补天", start: 41, end: 60},
    ];
    const hitCounts: Record<number, number> = {
        2: 4,
        6: 3,
        11: 2,
        15: 3,
        19: 3,
        22: 2,
        25: 3,
        26: 3,
        // 第 27–38 章连续 12 章 0 命中（自动触发断档提醒与浅斜纹标示）
        39: 1,
        42: 3,
        48: 2,
        58: 5,
        60: 4,
    };
    const titles: Record<number, string> = {
        2: "寒渊旧约（楔子插叙）",
        6: "霜剑试锋",
        11: "风雪夜归",
        25: "玄冰惊鸿",
        42: "天阙重逢",
        58: "旧名新雪",
        60: "星瑕归真",
    };

    const chapters: ChapterDistributionSlot[] = [];
    const groups = volMeta.map((vol) => {
        let volHits = 0;
        for (let num = vol.start; num <= vol.end; num += 1) {
            const count = hitCounts[num] ?? 0;
            volHits += count;
            chapters.push({
                chapterId: String(num),
                chapterNumber: num,
                chapterTitle: titles[num] ?? `霜雪卷第 ${String(num)} 节`,
                groupPath: [vol.title],
                count,
                capped: false,
                missingFile: num === 34,
                dirty: num === 42,
                wordCount: num === 34 ? 0 : 3200 + (num % 7) * 214,
                paragraphCount: num === 34 ? 0 : 5 + (num % 4),
            });
        }
        return {
            groupPath: [vol.title],
            chapterCount: vol.end - vol.start + 1,
            hitCount: volHits,
            capped: false,
        };
    });

    return {
        totalBinderHits: chapters.reduce((acc, slot) => acc + slot.count, 0),
        unarrangedHits: 1,
        hasCappedChapter: false,
        countsComplete: true,
        chapters,
        groups,
        ...(aliasCounts === undefined ? {} : {aliasCounts: {...aliasCounts}}),
    };
}

const SAMPLE_HITS: ReadonlyArray<SearchHit> = [
    {
        hitId: "ch:lab:0:b%3A2:1:3:6:42:45",
        providerId: CHAPTERS_SEARCH_PROVIDER_ID,
        domain: SEARCH_DOMAIN_CHAPTERS,
        title: "第 2 章 · 寒渊旧约（楔子插叙）",
        subtitle: "卷一 · 寒渊拾烬",
        snippet: "那自称苏阿七的青衣女子将竹伞往沈砚头顶偏了三分，自己半边肩头却落满了湿冷的春雪。",
        matchRanges: [{start: 3, end: 6}],
        replaceable: false,
        target: {
            kind: "document",
            address: "project://manuscripts.binder/00002-寒渊旧约.md",
            reveal: {kind: "hit", rawStart: 42, rawEnd: 45, matchedText: "苏阿七", matchCase: false},
        },
        meta: {
            kind: "chapter",
            inBinder: true,
            chapterId: "2",
            chapterNumber: 2,
            chapterTitle: "寒渊旧约（楔子插叙）",
            groupPath: ["卷一 · 寒渊拾烬"],
            address: "project://manuscripts.binder/00002-寒渊旧约.md",
            path: "manuscripts.binder/00002-寒渊旧约.md",
            blockIndex: 1,
            rawStart: 42,
            rawEnd: 45,
            matchedText: "苏阿七",
            dirty: false,
            nonReplaceableReason: "alias-expansion",
            quoteKind: "outside-quotes",
        },
    },
    {
        hitId: "ch:lab:0:b%3A2:2:4:7:110:113",
        providerId: CHAPTERS_SEARCH_PROVIDER_ID,
        domain: SEARCH_DOMAIN_CHAPTERS,
        title: "第 2 章 · 寒渊旧约（楔子插叙）",
        subtitle: "卷一 · 寒渊拾烬",
        snippet: "“你既叫苏阿七，家里排行第七？”沈砚捧着热茶随口问道。女子指尖在粗陶碗沿轻轻一叩。",
        matchRanges: [{start: 4, end: 7}],
        replaceable: false,
        target: {
            kind: "document",
            address: "project://manuscripts.binder/00002-寒渊旧约.md",
            reveal: {kind: "hit", rawStart: 110, rawEnd: 113, matchedText: "苏阿七", matchCase: false},
        },
        meta: {
            kind: "chapter",
            inBinder: true,
            chapterId: "2",
            chapterNumber: 2,
            chapterTitle: "寒渊旧约（楔子插叙）",
            groupPath: ["卷一 · 寒渊拾烬"],
            address: "project://manuscripts.binder/00002-寒渊旧约.md",
            path: "manuscripts.binder/00002-寒渊旧约.md",
            blockIndex: 2,
            rawStart: 110,
            rawEnd: 113,
            matchedText: "苏阿七",
            dirty: false,
            nonReplaceableReason: "alias-expansion",
            quoteKind: "inside-quotes",
        },
    },
    {
        hitId: "ch:lab:0:b%3A2:3:31:34:240:243",
        providerId: CHAPTERS_SEARCH_PROVIDER_ID,
        domain: SEARCH_DOMAIN_CHAPTERS,
        title: "第 2 章 · 寒渊旧约（楔子插叙）",
        subtitle: "卷一 · 寒渊拾烬",
        snippet: "那时的沈砚并不知道，眼前这个替他挡风的苏阿七，便是日后名动北境的太虚剑宗首徒苏清寒；更不知她袖中那截霜色剑穗，会在三年后系住两人的生死。",
        matchRanges: [{start: 39, end: 42}],
        replaceable: true,
        target: {
            kind: "document",
            address: "project://manuscripts.binder/00002-寒渊旧约.md",
            reveal: {kind: "hit", rawStart: 240, rawEnd: 243, matchedText: "苏清寒", matchCase: false},
        },
        meta: {
            kind: "chapter",
            inBinder: true,
            chapterId: "2",
            chapterNumber: 2,
            chapterTitle: "寒渊旧约（楔子插叙）",
            groupPath: ["卷一 · 寒渊拾烬"],
            address: "project://manuscripts.binder/00002-寒渊旧约.md",
            path: "manuscripts.binder/00002-寒渊旧约.md",
            blockIndex: 3,
            rawStart: 240,
            rawEnd: 243,
            matchedText: "苏清寒",
            dirty: false,
            replaceHitId: formatReplaceHitId("2", 240, 243),
            quoteKind: "outside-quotes",
        },
    },
    {
        hitId: "ch:lab:1:b%3A25:1:15:18:80:83",
        providerId: CHAPTERS_SEARCH_PROVIDER_ID,
        domain: SEARCH_DOMAIN_CHAPTERS,
        title: "第 25 章 · 玄冰惊鸿",
        subtitle: "卷二 · 北境星陨",
        snippet: "城楼下忽然有人失声惊呼：“快看云端，那是太虚峰的玄冰仙子苏清寒！”众人仰首望去，只见漫天风雪在百丈高空骤然静止。",
        matchRanges: [{start: 28, end: 31}],
        replaceable: true,
        target: {
            kind: "document",
            address: "project://manuscripts.binder/00025-玄冰惊鸿.md",
            reveal: {kind: "hit", rawStart: 80, rawEnd: 83, matchedText: "苏清寒", matchCase: false},
        },
        meta: {
            kind: "chapter",
            inBinder: true,
            chapterId: "25",
            chapterNumber: 25,
            chapterTitle: "玄冰惊鸿",
            groupPath: ["卷二 · 北境星陨"],
            address: "project://manuscripts.binder/00025-玄冰惊鸿.md",
            path: "manuscripts.binder/00025-玄冰惊鸿.md",
            blockIndex: 1,
            rawStart: 80,
            rawEnd: 83,
            matchedText: "苏清寒",
            dirty: false,
            replaceHitId: formatReplaceHitId("25", 80, 83),
            quoteKind: "inside-quotes",
        },
    },
    {
        hitId: "ch:lab:2:b%3A42:2:1:5:32:36",
        providerId: CHAPTERS_SEARCH_PROVIDER_ID,
        domain: SEARCH_DOMAIN_CHAPTERS,
        title: "第 42 章 · 天阙重逢",
        subtitle: "卷三 · 天阙补天",
        snippet: "“清寒师姐，久违了。”沈砚停在三步之外，取出已与青铜星砂重铸合一的星瑕残玉。",
        matchRanges: [{start: 1, end: 5}],
        replaceable: false,
        target: {
            kind: "document",
            address: "project://manuscripts.binder/00042-天阙重逢.md",
            reveal: {kind: "hit", rawStart: 32, rawEnd: 36, matchedText: "清寒师姐", matchCase: false},
        },
        meta: {
            kind: "chapter",
            inBinder: true,
            chapterId: "42",
            chapterNumber: 42,
            chapterTitle: "天阙重逢",
            groupPath: ["卷三 · 天阙补天"],
            address: "project://manuscripts.binder/00042-天阙重逢.md",
            path: "manuscripts.binder/00042-天阙重逢.md",
            blockIndex: 2,
            rawStart: 32,
            rawEnd: 36,
            matchedText: "清寒师姐",
            dirty: true,
            nonReplaceableReason: "alias-expansion",
            quoteKind: "inside-quotes",
        },
    },
    {
        hitId: "canon:entry-sqh:name",
        providerId: ENTITIES_SEARCH_PROVIDER_ID,
        domain: SEARCH_DOMAIN_ENTITIES,
        title: "苏清寒",
        subtitle: "character · 别名：清寒师姐、玄冰仙子、苏阿七",
        snippet: "太虚剑宗首徒，卷一第 2 章初登场，佩霜色剑穗，微服行走寒渊镇时化名苏阿七。",
        matchRanges: [{start: 0, end: 4}],
        replaceable: false,
        target: {kind: "canon-entry", entryId: "entry-sqh"},
        meta: {
            kind: "canon-entry",
            entryId: "entry-sqh",
            entryName: "苏清寒",
            entryKind: "character",
            matchedField: "name",
            summary: "太虚剑宗首徒 · 卷一第 2 章初登场 · 涉事 28 拍",
            aliases: ["清寒师姐（天枢同门）", "玄冰仙子（北境尊号）", "苏阿七（卷一微服化名）"],
            appeared: true,
        },
    },
    {
        hitId: "plot:fs:fs-sword-tassel",
        providerId: BEATS_SEARCH_PROVIDER_ID,
        domain: SEARCH_DOMAIN_BEATS,
        title: "伏笔 · 霜色剑穗旧约",
        subtitle: "呼应中 · 第 2 章埋设 · 12 章未提及",
        snippet: "苏清寒袖中霜色剑穗实为太虚剑宗掌门信物，卷二北境断档期间未再露面。",
        matchRanges: [{start: 0, end: 3}],
        replaceable: false,
        target: {kind: "plot-beat", foreshadowId: "fs-sword-tassel", chapterId: "2"},
        meta: {
            kind: "plot-beat",
            beatKind: "foreshadow",
            foreshadowId: "fs-sword-tassel",
            chapterId: "2",
            chapterNumber: 2,
            stage: "echoing",
            longSilenceChapters: 12,
            badges: ["呼应中", "第 2 章埋设", "12 章未提及"],
        },
    },
];

const SAMPLE_CONTEXTS: ReadonlyArray<SearchHitContext> = [
    {
        hitId: "ch:lab:0:b%3A2:3:31:34:240:243",
        beforeParagraph: "“你既叫苏阿七，家里排行第七？”沈砚捧着热茶随口问道。女子指尖在粗陶碗沿轻轻一叩，淡声道：“随口起的俗名罢了，在寒渊镇行走，名字越轻越省事。”",
        currentParagraph: "那时的沈砚并不知道，眼前这个替他挡风的苏阿七，便是日后名动北境的太虚剑宗首徒苏清寒；更不知她袖中那截霜色剑穗，会在三年后系住两人的生死。",
        afterParagraph: "春雪渐歇时，青衣女子留下两枚温热的铜钱，背起木匣隐入苍茫山道。茶棚檐角滴落的水珠砸在青石板上，替这段寒渊旧约敲下了第一声轻响。",
        matchRanges: [{start: 39, end: 42}],
        truncated: false,
    },
    {
        hitId: "ch:lab:1:b%3A25:1:15:18:80:83",
        beforeParagraph: "雪城古祭坛四周早已被各方宗门围得水泄不通。青铜星盘悬于半空，缺口处恰好与沈砚袖中的星瑕残玉形状吻合。",
        currentParagraph: "城楼下忽然有人失声惊呼：“快看云端，那是太虚峰的玄冰仙子苏清寒！”众人仰首望去，只见漫天风雪在百丈高空骤然静止。",
        afterParagraph: "苏清寒踏雪而落，素白剑袍纤尘不染。她目光扫过祭坛中央的沈砚，微不可察地点了点头，旋即横剑挡在星盘北侧。",
        matchRanges: [{start: 28, end: 31}],
        truncated: false,
    },
];

const SAMPLE_REPLACE_PLAN: PrepareReplaceOutput = {
    planId: "plan_lab_sqh",
    totalChapters: 2,
    totalEdits: 2,
    skippedNonReplaceable: 0,
    previewTruncated: false,
    chapters: [
        {
            chapterId: "2",
            chapterNumber: 2,
            chapterTitle: "寒渊旧约（楔子插叙）",
            groupPath: ["卷一 · 寒渊拾烬"],
            address: "project://manuscripts.binder/00002-寒渊旧约.md",
            path: "manuscripts.binder/00002-寒渊旧约.md",
            baselineHash: "hash-ch2",
            editCount: 1,
            skippedNonReplaceableCount: 0,
            edits: [
                {
                    hitId: formatReplaceHitId("2", 240, 243),
                    blockIndex: 3,
                    rawStart: 240,
                    rawEnd: 243,
                    beforeText: "苏清寒",
                    afterText: "苏清歌",
                    beforeSnippet: "便是日后名动北境的太虚剑宗首徒苏清寒；",
                    afterSnippet: "便是日后名动北境的太虚剑宗首徒苏清歌；",
                },
            ],
        },
        {
            chapterId: "25",
            chapterNumber: 25,
            chapterTitle: "玄冰惊鸿",
            groupPath: ["卷二 · 北境星陨"],
            address: "project://manuscripts.binder/00025-玄冰惊鸿.md",
            path: "manuscripts.binder/00025-玄冰惊鸿.md",
            baselineHash: "hash-ch25",
            editCount: 1,
            skippedNonReplaceableCount: 0,
            edits: [
                {
                    hitId: formatReplaceHitId("25", 80, 83),
                    blockIndex: 1,
                    rawStart: 80,
                    rawEnd: 83,
                    beforeText: "苏清寒",
                    afterText: "苏清歌",
                    beforeSnippet: "那是太虚峰的玄冰仙子苏清寒！”",
                    afterSnippet: "那是太虚峰的玄冰仙子苏清歌！”",
                },
            ],
        },
    ],
    tellingImpacts: [
        {
            tellingId: "telling_1",
            ownerKind: "change",
            ownerId: "change_1",
            chapterId: "2",
            quote: "便是日后名动北境的太虚剑宗首徒苏清寒",
            nth: 1,
            status: "lost",
            lostReason: "quote-not-found",
            beforeParagraph: 4,
        },
        {
            tellingId: "telling_2",
            ownerKind: "change",
            ownerId: "change_2",
            chapterId: "25",
            quote: "那是太虚峰的玄冰仙子苏清寒",
            nth: 1,
            status: "misbound",
            beforeParagraph: 2,
            afterParagraph: 5,
        },
    ],
    entityHints: [
        {
            entryId: "entry-sqh",
            entryName: "苏清寒",
            entryKind: "character",
            matchedField: "name",
            aliases: ["清寒师姐", "玄冰仙子", "苏阿七"],
        },
    ],
};

const SAMPLE_BATCH_REPORT: ReplaceExecutionReport = {
    requestId: "req_lab_done",
    planId: "plan_lab_sqh",
    status: "completed",
    historyGroupId: "grp_lab_1",
    revertibility: "full",
    writtenChapters: 12,
    totalReplacements: 20,
    chapters: [],
};

export function createLabSearchController(preset: SearchLabPreset): SearchController {
    const aliasCounts: Record<string, number> = {
        "苏清寒": 20,
        "清寒师姐": 6,
        "玄冰仙子": 5,
        "苏阿七": 7,
    };

    const fakeClient: SearchClient = {
        providers: async () => ({ok: true, value: []}),
        query: async (req: SearchQueryRequest) => {
            if (preset === "error" || (req.regex === true && req.query.includes("["))) {
                return {ok: false, code: "invalid-regex", detail: "Unclosed character class"};
            }
            if (preset === "empty-filtered" && req.quoteMode === "inside-quotes") {
                const emptyRes: SearchQueryResponse = {
                    hits: [],
                    inlineContexts: [],
                    distribution: buildSixtyChapterDistribution(),
                    providerStatuses: [
                        {providerId: CHAPTERS_SEARCH_PROVIDER_ID, domain: SEARCH_DOMAIN_CHAPTERS, status: "ok", totalHits: 0, hasMore: false},
                        {providerId: ENTITIES_SEARCH_PROVIDER_ID, domain: SEARCH_DOMAIN_ENTITIES, status: "ok", totalHits: 0, hasMore: false},
                        {providerId: BEATS_SEARCH_PROVIDER_ID, domain: SEARCH_DOMAIN_BEATS, status: "ok", totalHits: 0, hasMore: false},
                    ],
                    nextCursor: null,
                    unsettledDocuments: [],
                };
                return {ok: true, value: emptyRes};
            }
            let filtered = SAMPLE_HITS;
            if (req.quoteMode === "inside-quotes") {
                filtered = SAMPLE_HITS.filter((h) => h.meta.kind !== "chapter" || h.meta.quoteKind === "inside-quotes");
            } else if (req.quoteMode === "outside-quotes") {
                filtered = SAMPLE_HITS.filter((h) => h.meta.kind !== "chapter" || h.meta.quoteKind === "outside-quotes");
            }
            if (req.scope?.groupPath && req.scope.groupPath.length > 0) {
                const prefix = req.scope.groupPath[0];
                filtered = filtered.filter((h) => h.meta.kind !== "chapter" || h.meta.groupPath[0] === prefix);
            }
            const response: SearchQueryResponse = {
                hits: [...filtered],
                inlineContexts: [...SAMPLE_CONTEXTS],
                distribution: buildSixtyChapterDistribution(aliasCounts),
                providerStatuses: [
                    {providerId: CHAPTERS_SEARCH_PROVIDER_ID, domain: SEARCH_DOMAIN_CHAPTERS, status: "ok", totalHits: 38, hasMore: false},
                    {providerId: ENTITIES_SEARCH_PROVIDER_ID, domain: SEARCH_DOMAIN_ENTITIES, status: "ok", totalHits: 1, hasMore: false},
                    {providerId: BEATS_SEARCH_PROVIDER_ID, domain: SEARCH_DOMAIN_BEATS, status: "ok", totalHits: 1, hasMore: false},
                ],
                nextCursor: null,
                unsettledDocuments: [],
            };
            return {ok: true, value: response};
        },
        readContext: async (hitIds) => ({
            ok: true,
            value: SAMPLE_CONTEXTS.filter((c) => hitIds.includes(c.hitId)),
        }),
        openTarget: async () => ({ok: true, value: null}),
        prepareReplace: async () => ({ok: true, value: SAMPLE_REPLACE_PLAN}),
        executeReplace: async () => ({ok: true, value: SAMPLE_BATCH_REPORT}),
        replaceOutcome: async () => ({ok: true, value: SAMPLE_BATCH_REPORT}),
        revertReplaceGroup: async () => ({status: "reverted", files: []}),
        session: () => ({
            open: true,
            replaceMode: preset === "replace-diff",
            query: "苏清寒",
            activeDomain: null,
            hits: SAMPLE_HITS,
            activeIndex: 2,
            lastHistoryGroupId: null,
        }),
        stepHit: async () => ({ok: true, value: SAMPLE_HITS[2]!}),
    };

    const controller = createSearchController({client: fakeClient, debounceMs: 0});
    controller.open.value = true;

    if (preset === "error") {
        controller.query.value = "[未闭合正则";
        controller.regex.value = true;
        void controller.runSearch();
        return controller;
    }

    controller.query.value = "苏清寒";
    if (preset === "empty-filtered") {
        controller.quoteMode.value = "inside-quotes";
        void controller.runSearch();
        return controller;
    }

    if (preset === "replace-diff") {
        controller.replacement.value = "苏清歌";
        controller.replaceMode.value = true;
        void controller.runSearch().then(() => {
            controller.activeHitId.value = "ch:lab:0:b%3A2:3:31:34:240:243";
        });
        return controller;
    }

    if (preset === "batch-done") {
        controller.lastReport.value = SAMPLE_BATCH_REPORT;
        controller.lastReplaceQuery.value = "苏清寒";
        controller.lastReplaceText.value = "苏清歌";
        void controller.runSearch().then(() => {
            controller.activeHitId.value = "ch:lab:0:b%3A2:3:31:34:240:243";
        });
        return controller;
    }

    void controller.runSearch().then(() => {
        controller.activeHitId.value = "ch:lab:0:b%3A2:3:31:34:240:243";
    });
    return controller;
}
