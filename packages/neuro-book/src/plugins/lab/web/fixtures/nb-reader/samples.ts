/**
 * ReaderShell 场景的样本数据：一部虚构作品的目录、第 38 章的块（含引用、小节标题、分隔线与一个超高块）、几条评论。
 * 正文是为场景写的原创短文，长度够滚动与分出几页即可；评论列表只是插槽里的占位内容，外壳不关心它的结构。
 */

import type {ReaderBlock} from "@notnotype/nb-reader";
import type {ReaderChapterMeta, ReaderVolumeGroup} from "@notnotype/nb-reader/vue";

const PARAGRAPHS: readonly string[] = [
    "雾是在子时之前漫上来的。先是贴着运河的青石驳岸爬行，像一匹湿透的素缎，无声无息地吞掉了系船的铁环，接着顺着排水暗沟钻进南市每一条狭窄的巷口。",
    "沈晦提着铜油壶站在长街尽头，把第七盏灯的玻璃罩轻轻掀开一指缝，拿竹签挑去灯芯顶端结成米粒大的灰花。火苗晃了晃，在潮冷的空气里重新站稳。",
    "城里没有钟楼，也没有敲更的梆子。百年前一场大火烧塌了鼓楼，城守索性下令不再重修，改沿主街竖起四十九根生铁灯柱，每晚由灯署的人挨盏点亮。",
    "城里人靠灯数认时辰：第一盏亮时，摊主熄掉炭炉收拢油布；第三盏亮时，脚夫扛着麻绳离岸；等到第七盏灯的光漫过石板路，全城便只剩一种规矩。",
    "凡是未说完的话、未算清的账、未拆封的信，一律留到明日天明之后再议。",
    "沈晦在灯署当差已经七年，这四十九根灯柱的脾气，他比自己的掌纹还熟。东门桥头那根总爱渗风，灯芯要留得比别处短半分才不熏黑玻璃。",
    "他沿着青石路慢慢往西走，靴底沾了露水，踩在微凹的石面上发出极轻的沙沙声。油壶里的菜籽油还剩半壶，摇晃起来沉甸甸的，像盛着一汪温热的琥珀。",
    "走到第九盏灯下，他忽然停住了脚步。灯柱脚边蹲着一个人，裹着一件过长的蓑衣，兜帽压得很低，手里攥着一封没有封口的信。",
    "“灯还没到点它的时辰。”那人没有抬头，声音被雾泡得发闷，“可我等不到明天了。”",
    "沈晦没有立刻答话。他把油壶换到左手，右手在腰间的铜钥上按了按，那是灯署给守灯人的唯一一件可以称作兵器的东西。",
    "“信给我。”他说，“明日天明，我替你送到该去的地方。”",
    "那人终于抬起头。兜帽下是一张年轻得过分的脸，眼角却有一道旧疤，像一笔没写完的字。",
];

function paragraph(index: number, html: string): ReaderBlock {
    return {blockIndex: index, paragraphKey: `p_${index}`, commentable: true, blockType: "paragraph", renderedHtml: `<p>${html}</p>`};
}

/** 第 38 章：普通段落加一个小节标题、一段引用、一条分隔线。引用与标题不可评论。 */
export const READER_BLOCKS: readonly ReaderBlock[] = [
    ...PARAGRAPHS.slice(0, 5).map((text, index) => paragraph(index, text)),
    {blockIndex: 5, paragraphKey: null, commentable: false, blockType: "heading", renderedHtml: "<h2>第七盏灯</h2>"},
    ...PARAGRAPHS.slice(5, 9).map((text, index) => paragraph(6 + index, text)),
    {blockIndex: 10, paragraphKey: null, commentable: false, blockType: "quote", renderedHtml: "<blockquote><p>灯署守则第三条：灯可以熄，信不可以拆。</p></blockquote>"},
    ...PARAGRAPHS.slice(9).map((text, index) => paragraph(11 + index, text)),
    {blockIndex: 14, paragraphKey: null, commentable: false, blockType: "hr", renderedHtml: "<hr>"},
];

/** 超高块：一份很长的守则清单，单块高过一页，分页时独占一页、页内滚动。 */
export const OVERSIZED_BLOCK: ReaderBlock = {
    blockIndex: 7,
    paragraphKey: "p_7_long",
    commentable: true,
    blockType: "list",
    renderedHtml: `<ul>${Array.from({length: 48}, (_, index) => `<li>灯署守则第 ${index + 1} 条：守灯人在雾夜须沿主街自东向西巡灯，遇灯芯结花即刻剪去，遇玻璃罩有裂纹须当夜记入册，天明交灯署核销。</li>`).join("")}</ul>`,
};

/** 看字体用：在第 38 章末尾多一段带加粗与强调的话，看楷体没有粗体时的样子。 */
export function fontSampleBlocks(): ReaderBlock[] {
    return [
        ...READER_BLOCKS,
        paragraph(15, "他把信折好，<strong>千万不要拆</strong>，这是守灯人的第一条规矩；<em>天明之前</em>，连风也不许知道信里写了什么。永、愿、鹜、龘、〇、“引号”与 ABC 123 一并看一眼。"),
    ];
}

export function oversizedBlocks(): ReaderBlock[] {
    const blocks = READER_BLOCKS.map((block) => (block.blockIndex === OVERSIZED_BLOCK.blockIndex ? OVERSIZED_BLOCK : block));
    return blocks;
}

export const READER_CHAPTER: ReaderChapterMeta = {
    id: "c38",
    title: "第七盏灯",
    volumeTitle: "第二卷 雾港",
    ordinal: "第三十八章",
    wordCount: 3200,
    updatedAt: "2026-12-01",
    authorNote: "这一章的灯数是对的，欢迎来对账。",
    prevChapterId: "c37",
    nextChapterId: "c39",
};

export const READER_VOLUMES: readonly ReaderVolumeGroup[] = [
    {
        id: "v1",
        title: "第一卷 灯署",
        chapters: Array.from({length: 6}, (_, index) => ({id: `c${index + 1}`, title: `第 ${index + 1} 章 灯署的新人`, wordCount: 3000 + index * 40, updatedAt: "2026-10-01"})),
    },
    {
        id: "v2",
        title: "第二卷 雾港",
        chapters: [
            {id: "c37", title: "第三十七章 湿透的素缎", wordCount: 2980, updatedAt: "2026-11-28"},
            {id: "c38", title: "第三十八章 第七盏灯", wordCount: 3200, updatedAt: "2026-12-01"},
            {id: "c39", title: "第三十九章 没封口的信", wordCount: 3100, updatedAt: "2026-12-04"},
        ],
    },
];

/** 各段落的评论条数。 */
export const PARAGRAPH_COMMENT_COUNTS: Readonly<Record<string, number>> = {p_0: 12, p_1: 3, p_2: 0, p_3: 7, p_6: 1, p_8: 24};

export const CHAPTER_COMMENT_COUNT = 5;
export const TOTAL_COMMENT_COUNT = CHAPTER_COMMENT_COUNT + Object.values(PARAGRAPH_COMMENT_COUNTS).reduce((sum, count) => sum + count, 0);

export const SAMPLE_COMMENTS: readonly {readonly id: string; readonly author: string; readonly body: string}[] = [
    {id: "k1", author: "林汐", body: "第七盏灯的光为什么偏偏照在那块没有字的牌子上，前面有伏笔吗。"},
    {id: "k2", author: "阿砚", body: "守灯人的规矩写得很克制，反而让人觉得这座城有点冷。"},
    {id: "k3", author: "无名氏", body: "“信不可以拆”这一句我先记下了。"},
];
