/**
 * w00059 t05（官方小说站前端设计评审）第 3 轮样本数据：
 * - 为 `NovelsReaderR3` 提供 3 章可连续切换、可单页/双页对开分页的正文与段评样本；
 * - 复用 `samples.ts` 的作品头、分卷目录、章末评论与历史脱锚段评，避免重复维护。
 */

import {
    SAMPLE_CHAPTER,
    SAMPLE_PARAGRAPHS,
    type SampleParagraph,
} from "./samples";

export interface ReaderChapterR3 {
    readonly id: string;
    readonly indexLabel: string;
    readonly indexNumber: string;
    readonly volumeTitle: string;
    readonly title: string;
    readonly shortTitle: string;
    readonly versionNo: number;
    readonly wordCount: number;
    readonly publishedLabel: string;
    readonly authorNote: string;
    readonly authorSign: string;
    readonly paragraphs: readonly SampleParagraph[];
}

const EXTRA_CH14_PARAGRAPHS: readonly SampleParagraph[] = [
    {
        key: "p09",
        kind: "hr",
        html: "",
        plainQuote: "",
        commentCount: 0,
        threads: [],
    },
    {
        key: "p10",
        kind: "p",
        html: "石阶转过第二道弯，咸涩的潮气里忽然混进一点温热的机油味。陆明河举高防风灯，光晕顺着弧形拱顶推开三步，照见墙壁上每隔一尺便嵌着一枚黄铜刻度牌——从「子初」一直排到「卯正」，唯独「丑二」那一格空着，只留两个被强行撬断的铆钉孔。",
        plainQuote: "唯独「丑二」那一格空着，只留两个被强行撬断的铆钉孔。",
        commentCount: 5,
        threads: [
            {
                id: "pc-10-1",
                authorName: "旧港来客",
                body: "丑二刚好就是凌晨两点前后，和潮汐表停摆在两点零七分严丝合缝！",
                createdLabel: "28 分钟前",
                replies: [
                    {
                        id: "pc-10-1-r1",
                        authorName: "星河渡",
                        body: "撬断铆钉说明不是自然脱落，当年有人刻意把那一刻钟从灯塔里抹掉了。",
                        createdLabel: "15 分钟前",
                    },
                ],
            },
        ],
    },
    {
        key: "p11",
        kind: "p",
        html: "“别踩第三块青石。”身后忽然落下一声极轻的提醒。林清晚不知何时也跟进了铁门，肩头落满细碎的白雾，手里却攥着那把本该锁在钟楼抽屉里的<ruby>校时矩尺<rt>jiào shí jǔ chǐ</rt></ruby>，“上回港务署派人清淤，工匠的铁撬碰响了下面连着的报时簧片，整座外港听见了三声不该响的雾钟。”",
        plainQuote: "林清晚不知何时也跟进了铁门，手里却攥着那把本该锁在钟楼抽屉里的校时矩尺。",
        commentCount: 0,
        threads: [],
    },
    {
        key: "p12",
        kind: "p",
        html: "陆明河收住脚尖，灯火在两人之间轻轻晃了一寸。拱顶尽头的暗门没有锁眼，门心却浮雕着一只没有时针的表盘；他下意识把掌心里滚烫的铜壳怀表贴上去，<em>咔</em>的一声轻响，整面潮湿的石墙仿佛长长吐出一口气，往暗处退开了半掌宽的缝隙。",
        plainQuote: "整面潮湿的石墙仿佛长长吐出一口气，往暗处退开了半掌宽的缝隙。",
        commentCount: 7,
        threads: [
            {
                id: "pc-12-1",
                authorName: "青石巷",
                body: "怀表就是钥匙！卡在这里断章简直让人抓心挠肝，快翻下一章！",
                createdLabel: "9 分钟前",
                replies: [],
            },
        ],
    },
];

const CH13_PARAGRAPHS: readonly SampleParagraph[] = [
    {
        key: "c13-p01",
        kind: "p",
        html: "档案室的百叶窗坏了两片，午后灰白的天光斜切下来，正落在那只蒙尘的铁皮公文箱上。陆明河用棉布擦去箱盖上的港务徽记，指腹摸到一圈细微的火漆残痕。",
        plainQuote: "午后灰白的天光斜切下来，正落在那只蒙尘的铁皮公文箱上。",
        commentCount: 2,
        threads: [
            {
                id: "c13-t1",
                authorName: "北窗风",
                body: "上一章还是夜雨，这一章切到档案室灰白天光，冷暖过渡很像老电影。",
                createdLabel: "1 天前",
                replies: [],
            },
        ],
    },
    {
        key: "c13-p02",
        kind: "p",
        html: "箱底只压着三页泛黄的沉船舱单。第一页记着压舱石与松木板，第二页记着三十桶鲸油，直到翻到第三页末尾，一行被蓝黑墨水划掉又重新抄写的货物名称才映进眼底——<em>「南洋校时主摆配件，随船技师一名，免验进港。」</em>",
        plainQuote: "「南洋校时主摆配件，随船技师一名，免验进港。」",
        commentCount: 4,
        threads: [
            {
                id: "c13-t2",
                authorName: "南风知意",
                body: "免验进港的技师该不会就是后来住在灯塔底下的老守塔人吧？",
                createdLabel: "1 天前",
                replies: [],
            },
        ],
    },
    {
        key: "c13-p03",
        kind: "callout",
        calloutTitle: "港务署核销注记 · 存根第 09 号",
        html: "「此批器物径交灯塔副官签收，不入东仓总账。倘遇浓雾封港，以副钟所记时辰为准。」",
        plainQuote: "此批器物径交灯塔副官签收，不入东仓总账。",
        commentCount: 0,
        threads: [],
    },
    {
        key: "c13-p04",
        kind: "p",
        html: "窗外忽然起了雾。钟楼方向远远传来四下慢钟，可陆明河低头看腕上刚校过的小表，分针才刚走过半点。他把三页舱单折进工具箱夹层，决定等入夜换班后，独自走一趟防波堤尽头的灯塔。",
        plainQuote: "他把三页舱单折进工具箱夹层，决定等入夜换班后独自走一趟灯塔。",
        commentCount: 1,
        threads: [
            {
                id: "c13-t3",
                authorName: "云间鹤",
                body: "为第十四章铺好了动机，走吧，去灯塔！",
                createdLabel: "22 小时前",
                replies: [],
            },
        ],
    },
];

const CH15_PARAGRAPHS: readonly SampleParagraph[] = [
    {
        key: "c15-p01",
        kind: "p",
        html: "门缝后没有预想中的腐朽潮味，反而干燥得像一间终年烧着炭盆的修表作坊。两人侧身挤进石室，防风灯的火苗陡然一矮，又在下一瞬稳稳立起，照亮了半个穹顶下缓缓旋转的黄铜齿轮阵。",
        plainQuote: "照亮了半个穹顶下缓缓旋转的黄铜齿轮阵。",
        commentCount: 6,
        threads: [
            {
                id: "c15-t1",
                authorName: "长夜校书",
                body: "蒸汽奇幻的画面感一下子炸出来了！好想看这段配插图。",
                createdLabel: "刚刚",
                replies: [],
            },
        ],
    },
    {
        key: "c15-p02",
        kind: "p",
        html: "正中悬着一只两人高的擒纵摆轮，每一次摆动都带起极轻的金属余振。摆轮下方的橡木台上摆着三只无铭铜箱，其中两只的搭扣已经打开，里面铺着深绿绒布，只剩最右边那只仍用细铅丝封着口。",
        plainQuote: "橡木台上摆着三只无铭铜箱，两只已开，只剩最右边那只仍用铅丝封着口。",
        commentCount: 0,
        threads: [],
    },
    {
        key: "c15-p03",
        kind: "p",
        html: "林清晚把矩尺轻轻搭上木台边缘的刻槽，轻声说：“这不是给船只报时的副钟。陆明河，你看那根连进礁石底部的传动轴——<em>它在把整座港口的潮汐时刻往回拨。</em>”",
        plainQuote: "它在把整座港口的潮汐时刻往回拨。",
        commentCount: 9,
        threads: [
            {
                id: "c15-t2",
                authorName: "林间月",
                body: "头皮发麻！整卷标题「失时货轮」瞬间点透。",
                createdLabel: "刚刚",
                replies: [],
            },
        ],
    },
    {
        key: "c15-p04",
        kind: "p",
        html: "石室深处忽然传来一声极轻的咳嗽。炭盆旁的旧藤椅微微一晃，一盏拧得很低的鲸油灯被人慢慢拨亮。",
        plainQuote: "炭盆旁的旧藤椅微微一晃，一盏拧得很低的鲸油灯被人慢慢拨亮。",
        commentCount: 0,
        threads: [],
    },
];

export const READER_CHAPTERS_R3: readonly ReaderChapterR3[] = [
    {
        id: "ch-13",
        indexLabel: "CH. 13",
        indexNumber: "13",
        volumeTitle: "第二卷 失时货轮",
        title: "沉船舱单里的熟人",
        shortTitle: "第十三章 沉船舱单里的熟人",
        versionNo: 2,
        wordCount: 3820,
        publishedLabel: "2026-12-01 21:05",
        authorNote: "这一章收束档案室线索，正式把主角引向防波堤尽头的灯塔。",
        authorSign: "沈砚",
        paragraphs: CH13_PARAGRAPHS,
    },
    {
        id: "ch-14",
        indexLabel: "CH. 14",
        indexNumber: "14",
        volumeTitle: SAMPLE_CHAPTER.volumeTitle,
        title: "灯塔下的发条声",
        shortTitle: SAMPLE_CHAPTER.title,
        versionNo: SAMPLE_CHAPTER.versionNo,
        wordCount: SAMPLE_CHAPTER.wordCount,
        publishedLabel: SAMPLE_CHAPTER.publishedLabel,
        authorNote: SAMPLE_CHAPTER.authorNote,
        authorSign: "沈砚",
        paragraphs: [...SAMPLE_PARAGRAPHS, ...EXTRA_CH14_PARAGRAPHS],
    },
    {
        id: "ch-15",
        indexLabel: "CH. 15",
        indexNumber: "15",
        volumeTitle: "第二卷 失时货轮",
        title: "暗门里的潮汐表",
        shortTitle: "第十五章 暗门里的潮汐表",
        versionNo: 1,
        wordCount: 3190,
        publishedLabel: "2026-12-05 20:00",
        authorNote: "第二卷中段正式展开，藤椅上那位守塔人的身份将在下章揭晓。",
        authorSign: "沈砚",
        paragraphs: CH15_PARAGRAPHS,
    },
];

export interface ReaderPageSlice {
    readonly pageIndex: number;
    readonly showChapterHead: boolean;
    readonly showChapterEnd: boolean;
    readonly paragraphs: readonly SampleParagraph[];
}

/**
 * 为静态稿横排分页模式按固定语义权重切页，确保单页（760px）与双页对开（1180px）在 1440×900
 * 下页内呼吸均衡、不出现正文纵向溢出或半行裁断，同时支持随字号/容器重新分片。
 */
export function paginateChapterParagraphs(
    chapter: ReaderChapterR3,
    capacity: number,
    charsPerLine = 32,
): readonly ReaderPageSlice[] {
    const pages: ReaderPageSlice[] = [];
    let current: SampleParagraph[] = [];
    let isFirst = true;
    // 章扉头区占约 165px（含下边距）
    let used = 165;
    const lineH = 30.5;

    for (const para of chapter.paragraphs) {
        const plain = para.html.replace(/<rt>[\s\S]*?<\/rt>/g, "").replace(/<[^>]+>/g, "");
        const chars = plain.length + (para.kind === "p" ? 2 : 0);
        const lines = Math.max(1, Math.ceil(chars / Math.max(14, charsPerLine)));
        const weight =
            para.kind === "hr"
                ? 54
                : para.kind === "callout"
                  ? 56 + lines * (lineH * 0.96)
                  : 15 + lines * lineH;
        if (current.length > 0 && used + weight > capacity) {
            pages.push({
                pageIndex: pages.length,
                showChapterHead: isFirst,
                showChapterEnd: false,
                paragraphs: current,
            });
            current = [];
            isFirst = false;
            used = 0;
        }
        current.push(para);
        used += weight;
    }

    if (current.length > 0 || pages.length === 0) {
        pages.push({
            pageIndex: pages.length,
            showChapterHead: isFirst,
            showChapterEnd: true,
            paragraphs: current,
        });
    } else {
        const last = pages[pages.length - 1];
        pages[pages.length - 1] = {...last, showChapterEnd: true};
    }

    return pages;
}
