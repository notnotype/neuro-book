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
        45: 1,
        48: 3,
        58: 5,
        60: 2,
    };
    const titles: Record<number, string> = {
        2: "寒渊旧约（楔子插叙）",
        6: "霜剑试锋",
        11: "风雪夜归",
        15: "残玉微澜",
        19: "剑穗遗香",
        22: "孤城暮角",
        25: "玄冰惊鸿",
        26: "天刑替劫",
        27: "冰棺封山",
        39: "尺素霜痕",
        42: "天阙重逢",
        45: "星盘同契",
        48: "碎玉补天",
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

const FOCUS_PARAGRAPH =
    "那时的沈砚并不知道，眼前这个替他挡风的苏阿七，便是日后名动北境的太虚剑宗首徒苏清寒；更不知她袖中那截霜色剑穗，会在三年后系住两人的生死。";
const CITY_PARAGRAPH =
    "城楼下忽然有人失声惊呼：“快看云端，那是太虚峰的玄冰仙子苏清寒！”众人仰首望去，只见漫天风雪在百丈高空骤然静止。";

/** 区间从文字里算，不手写下标，免得改了句子标亮就错位。 */
function rangeOf(paragraph: string, term: string): {readonly start: number; readonly end: number} {
    const start = paragraph.indexOf(term);
    if (start < 0) throw new Error(`样本段落里没有「${term}」`);
    return {start, end: start + term.length};
}

function chapterHit(input: {
    readonly chapter: number;
    readonly title: string;
    readonly volume: string;
    readonly block: number;
    readonly rawStart: number;
    readonly snippet: string;
    readonly term: string;
    readonly quoteKind: "inside-quotes" | "outside-quotes";
}): SearchHit {
    const chapterId = String(input.chapter);
    const path = `manuscripts.binder/${chapterId.padStart(5, "0")}-${input.title}.md`;
    const address = `project://${path}`;
    const rawEnd = input.rawStart + input.term.length;
    const replaceable = input.term === "苏清寒";
    return {
        hitId: `ch:lab:${chapterId}:${String(input.block)}:${String(input.rawStart)}`,
        providerId: CHAPTERS_SEARCH_PROVIDER_ID,
        domain: SEARCH_DOMAIN_CHAPTERS,
        title: `第 ${chapterId} 章 · ${input.title}`,
        subtitle: input.volume,
        snippet: input.snippet,
        matchRanges: [rangeOf(input.snippet, input.term)],
        replaceable,
        target: {
            kind: "document",
            address,
            reveal: {kind: "hit", rawStart: input.rawStart, rawEnd, matchedText: input.term, matchCase: false},
        },
        meta: {
            kind: "chapter",
            inBinder: true,
            chapterId,
            chapterNumber: input.chapter,
            chapterTitle: input.title,
            groupPath: [input.volume],
            address,
            path,
            blockIndex: input.block,
            rawStart: input.rawStart,
            rawEnd,
            matchedText: input.term,
            dirty: false,
            ...(replaceable
                ? {replaceHitId: formatReplaceHitId(chapterId, input.rawStart, rawEnd)}
                : {nonReplaceableReason: "alias-expansion" as const}),
            quoteKind: input.quoteKind,
        },
    };
}

function foreshadowHit(id: string, title: string, snippet: string, chapter: number, badges: ReadonlyArray<string>): SearchHit {
    return {
        hitId: `plot:fs:${id}`,
        providerId: BEATS_SEARCH_PROVIDER_ID,
        domain: SEARCH_DOMAIN_BEATS,
        title,
        subtitle: badges.join(" · "),
        snippet,
        matchRanges: [rangeOf(snippet, "苏清寒")],
        replaceable: false,
        target: {kind: "plot-beat", foreshadowId: id, chapterId: String(chapter)},
        meta: {
            kind: "plot-beat",
            beatKind: "foreshadow",
            foreshadowId: id,
            chapterId: String(chapter),
            chapterNumber: chapter,
            stage: badges[0] === "已回收" ? "paidOff" : "echoing",
            badges: [...badges],
        },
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
    chapterHit({
        chapter: 2,
        title: "寒渊旧约（楔子插叙）",
        volume: "卷一 · 寒渊拾烬",
        block: 3,
        rawStart: 221,
        snippet: FOCUS_PARAGRAPH,
        term: "苏阿七",
        quoteKind: "outside-quotes",
    }),
    {
        hitId: "ch:lab:0:b%3A2:3:31:34:240:243",
        providerId: CHAPTERS_SEARCH_PROVIDER_ID,
        domain: SEARCH_DOMAIN_CHAPTERS,
        title: "第 2 章 · 寒渊旧约（楔子插叙）",
        subtitle: "卷一 · 寒渊拾烬",
        snippet: FOCUS_PARAGRAPH,
        matchRanges: [rangeOf(FOCUS_PARAGRAPH, "苏清寒")],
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
    chapterHit({
        chapter: 6,
        title: "霜剑试锋",
        volume: "卷一 · 寒渊拾烬",
        block: 1,
        rawStart: 64,
        snippet: "试剑台上霜气如雾，苏清寒只出了半式，对面三名外门弟子的剑便齐齐落了地。",
        term: "苏清寒",
        quoteKind: "outside-quotes",
    }),
    chapterHit({
        chapter: 6,
        title: "霜剑试锋",
        volume: "卷一 · 寒渊拾烬",
        block: 3,
        rawStart: 152,
        snippet: "“清寒师姐手下留情！”台下有人喊得比挨打的还急，惹得满场哄笑。",
        term: "清寒师姐",
        quoteKind: "inside-quotes",
    }),
    chapterHit({
        chapter: 6,
        title: "霜剑试锋",
        volume: "卷一 · 寒渊拾烬",
        block: 5,
        rawStart: 268,
        snippet: "沈砚盯着她收剑的手势，忽然想起寒渊镇那把竹伞，苏阿七撑伞时也是这样先压一压腕。",
        term: "苏阿七",
        quoteKind: "outside-quotes",
    }),
    {
        hitId: "ch:lab:1:b%3A25:1:15:18:80:83",
        providerId: CHAPTERS_SEARCH_PROVIDER_ID,
        domain: SEARCH_DOMAIN_CHAPTERS,
        title: "第 25 章 · 玄冰惊鸿",
        subtitle: "卷二 · 北境星陨",
        snippet: CITY_PARAGRAPH,
        matchRanges: [rangeOf(CITY_PARAGRAPH, "苏清寒")],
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
        snippet: "苏清寒，太虚剑宗首徒，卷一第 2 章初登场，佩霜色剑穗，微服行走寒渊镇时化名苏阿七。",
        matchRanges: [{start: 0, end: 3}],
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
    foreshadowHit("fs-umbrella", "伏笔 · 寒渊镇竹伞", "苏清寒化名行走时撑的竹伞，第 6 章由收剑手势呼应。", 2, ["呼应中", "第 2 章埋设"]),
    foreshadowHit("fs-half-answer", "伏笔 · 祭坛半句答复", "沈砚欠苏清寒的半句答复，留到天阙重逢时说完。", 25, ["已回收", "第 25 章埋设"]),
];

const SAMPLE_CONTEXTS: ReadonlyArray<SearchHitContext> = [
    {
        hitId: "ch:lab:0:b%3A2:3:31:34:240:243",
        beforeParagraph: "“你既叫苏阿七，家里排行第七？”沈砚捧着热茶随口问道。女子指尖在粗陶碗沿轻轻一叩，淡声道：“随口起的俗名罢了，在寒渊镇行走，名字越轻越省事。”",
        currentParagraph: FOCUS_PARAGRAPH,
        afterParagraph: "春雪渐歇时，青衣女子留下两枚温热的铜钱，背起木匣隐入苍茫山道。茶棚檐角滴落的水珠砸在青石板上，替这段寒渊旧约敲下了第一声轻响。",
        matchRanges: [rangeOf(FOCUS_PARAGRAPH, "苏清寒")],
        truncated: false,
    },
    {
        hitId: "ch:lab:1:b%3A25:1:15:18:80:83",
        beforeParagraph: "雪城古祭坛四周早已被各方宗门围得水泄不通。青铜星盘悬于半空，缺口处恰好与沈砚袖中的星瑕残玉形状吻合。",
        currentParagraph: CITY_PARAGRAPH,
        afterParagraph: "苏清寒踏雪而落，素白剑袍纤尘不染。她目光扫过祭坛中央的沈砚，微不可察地点了点头，旋即横剑挡在星盘北侧。",
        matchRanges: [rangeOf(CITY_PARAGRAPH, "苏清寒")],
        truncated: false,
    },
];

/** 未载入列表的章只需要处数对得上，勾选统计按它们累加。 */
function plannedChapter(
    num: number,
    title: string,
    volume: string,
    count: number,
): PrepareReplaceOutput["chapters"][number] {
    const chapterId = String(num);
    const path = `manuscripts.binder/${chapterId.padStart(5, "0")}-${title}.md`;
    return {
        chapterId,
        chapterNumber: num,
        chapterTitle: title,
        groupPath: [volume],
        address: `project://${path}`,
        path,
        baselineHash: `hash-ch${chapterId}`,
        editCount: count,
        skippedNonReplaceableCount: 0,
        edits: Array.from({length: count}, (_, index) => {
            const rawStart = 64 + index * 100;
            return {
                hitId: formatReplaceHitId(chapterId, rawStart, rawStart + 3),
                blockIndex: index + 1,
                rawStart,
                rawEnd: rawStart + 3,
                beforeText: "苏清寒",
                afterText: "苏清歌",
                beforeSnippet: "苏清寒",
                afterSnippet: "苏清歌",
            };
        }),
    };
}

const SAMPLE_REPLACE_PLAN: PrepareReplaceOutput = {
    planId: "plan_lab_sqh",
    totalChapters: 12,
    totalEdits: 20,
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
        ...([
            [6, "霜剑试锋", "卷一 · 寒渊拾烬", 1],
            [11, "风雪夜归", "卷一 · 寒渊拾烬", 1],
            [15, "残玉微澜", "卷一 · 寒渊拾烬", 2],
            [19, "剑穗遗香", "卷一 · 寒渊拾烬", 2],
            [22, "孤城暮角", "卷二 · 北境星陨", 1],
            [26, "天刑替劫", "卷二 · 北境星陨", 2],
            [39, "尺素霜痕", "卷二 · 北境星陨", 1],
            [42, "天阙重逢", "卷三 · 天阙补天", 2],
            [58, "旧名新雪", "卷三 · 天阙补天", 4],
            [60, "星瑕归真", "卷三 · 天阙补天", 2],
        ] as const).map(([num, title, volume, count]) => plannedChapter(num, title, volume, count)),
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
                    {providerId: BEATS_SEARCH_PROVIDER_ID, domain: SEARCH_DOMAIN_BEATS, status: "ok", totalHits: 3, hasMore: false},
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
    controller.recentQueries.value = ["苏清寒", "星瑕残玉", "寒渊"];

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
