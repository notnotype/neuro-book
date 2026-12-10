/**
 * 小说站作者工作台“写作”视图原型（w00062 t05）样本数据。
 * 以《青灯录》第一章《雾起》既有底稿为基础，覆盖站点开放的 6 种方言与核心语法。
 */
import type {StudioChapter} from "./model";

export const CHAPTER_ONE_RICH_MD = [
    `<align value="center">`,
    `子时雾起，四十九灯之外，尚有一盏未名。`,
    `</align>`,
    ``,
    `## 一、第七盏灯`,
    ``,
    `雾是在子时之前漫上来的。守灯人把第七盏灯的灯芯拨了拨，火苗在玻璃罩里站稳，照出街对面那块<comment body="此处招牌伏笔在第十二章灯署旧案回收，保持无字设定。">没有字的招牌</comment>。`,
    ``,
    `城里没有钟。人们靠灯认时辰：*第一盏亮时收摊，第四盏亮时闭户，第七盏亮时，所有的话都要留到明天再说。*`,
    ``,
    `他数过很多次，从城东到城西一共**四十九根灯柱**，可是今晚数到==第五十根==的时候，他停住了。案头那卷发黄的<ruby text="sāng pí zhǐ">桑皮纸</ruby>簿册上，最末一栏只记着河工编号甲<sub>七</sub><sup>注</sup>，另可对照 [碑阴补记](https://novels.neurobook.net/notes/stele)。`,
    ``,
    `> [!NOTE] 河工司旧档 · 巡灯值班簿`,
    `> 景和十二年冬至重修外环灯柱，存录四则：**浊雾溢井**、**照夜失声**、**借灯镇念**、**七年一易**。`,
    ``,
    `<bilingual text="照亮长夜而自身不鸣，听见低响的人终将渡回旧岸；每逢七年潮生，青灯自会显现。">`,
    `照夜無聲，聞者歸渡；七載潮生，青燈自見。`,
    `</bilingual>`,
    ``,
    `那根柱子上挂着一盏他从没见过的灯，灯下压着一张纸，<comment body="确认结尾节奏：是否把“字迹是他自己的”拆成独立末段增强停顿？">纸上的字迹是他自己的</comment>。`,
    ``,
    `> 莫问第五十柱燃的是何处油，问你今夜忘了谁的名。`,
    ``,
    `---`,
    ``,
    `- 子时初刻：添油剪芯，核对西水关潮痕`,
    `- 子时二刻：闭户熄檐灯，封存白沙渡渡绳`,
].join("\n");

export const CHAPTER_TWO_MD = [
    `渡口的铁链比昨夜沉了半寸。潮水退下去之后，青石阶上留着一层发白的盐霜，踩上去发出细碎的响声。`,
    ``,
    `老渡夫没点桅灯，只把一只裂了口的铜炉推到船头，炭火映出水面漂着的一角残纸。`,
].join("\n");

export const REMOTE_CONFLICT_MD = [
    `<align value="center">`,
    `子时雾起，四十九灯之外，青琉璃灯已明。`,
    `</align>`,
    ``,
    `## 一、第七盏灯（远端修订）`,
    ``,
    `雾是在子时前三刻漫上来的。守灯人沈晦把第七盏灯的灯芯拨高半分，火苗在玻璃罩里轻晃一下，照出街对面那块没有字的榆木招牌。`,
    ``,
    `另一台设备于 08:16 补写：他从袖中取出那枚缺角的铜牌，贴在第五十根生铁灯柱冰冷的纹路上，恰好严丝合缝。`,
].join("\n");

const LONG_PARAGRAPH =
    "雾气沿着青石街巷缓慢推进，七盏罩灯隔着湿冷的夜色彼此遥望。守灯人提着油壶走过西水关石阶，逐一核对每根生铁灯柱底部的河工编号与油面余量，确认潮声尚未漫过第三道泄压暗渠。";

export function buildLongChapterMd(targetCodePoints: number): string {
    const chunk = `${LONG_PARAGRAPH}\n\n`;
    const repeats = Math.ceil(targetCodePoints / [...chunk].length);
    return `## 长卷巡灯录\n\n${chunk.repeat(repeats)}`;
}

export function createInitialChapters(): StudioChapter[] {
    return [
        {
            id: "ch-1",
            volumeTitle: "卷一",
            title: "第一章 雾起",
            kind: "body",
            status: "published",
            draftVersion: 2,
            publishedWordCount: 1600,
            contentMd: CHAPTER_ONE_RICH_MD,
            authorNote: "",
            updatedLabel: "12-05 08:00",
        },
        {
            id: "ch-2",
            volumeTitle: "卷一",
            title: "第二章 渡口",
            kind: "body",
            status: "published",
            draftVersion: 1,
            publishedWordCount: 1600,
            contentMd: CHAPTER_TWO_MD,
            authorNote: "",
            updatedLabel: "12-04 21:30",
        },
    ];
}

function buildStubChapterMd(volumeTitle: string, title: string, opening: string): string {
    return [`## ${title}`, ``, opening, ``, `（${volumeTitle}示例底稿，切换章节可校验滚动与正文载入。）`].join("\n");
}

interface ChapterSeed {
    readonly id: string;
    readonly volumeTitle: string;
    readonly title: string;
    readonly kind?: "body" | "extra" | "note";
    readonly status: "published" | "draft";
    readonly hasUnpublishedChanges?: boolean;
    readonly draftVersion: number;
    readonly publishedWordCount: number;
    readonly updatedLabel: string;
    readonly opening: string;
    readonly contentMd?: string;
}

const MANY_CHAPTER_SEEDS: readonly ChapterSeed[] = [
    {id: "ch-1", volumeTitle: "卷一 雾起长夜", title: "第一章 雾起", status: "published", draftVersion: 2, publishedWordCount: 1600, updatedLabel: "12-05 08:00", opening: "", contentMd: CHAPTER_ONE_RICH_MD},
    {id: "ch-2", volumeTitle: "卷一 雾起长夜", title: "第二章 渡口", status: "published", draftVersion: 1, publishedWordCount: 2480, updatedLabel: "12-04 21:30", opening: "", contentMd: CHAPTER_TWO_MD},
    {id: "ch-3", volumeTitle: "卷一 雾起长夜", title: "第三章 无字匾", status: "published", draftVersion: 3, publishedWordCount: 3120, updatedLabel: "12-03 23:12", opening: "雨脚停在卯时初刻，榆木匾额背面渗出一道极细的松烟墨痕。"},
    {id: "ch-4", volumeTitle: "卷一 雾起长夜", title: "第四章 桑皮旧簿", status: "published", hasUnpublishedChanges: true, draftVersion: 4, publishedWordCount: 2890, updatedLabel: "12-05 09:40", opening: "值班簿缺了景和十三年秋分那一页，装订线却还是新捻的麻绳。"},
    {id: "ch-5", volumeTitle: "卷一 雾起长夜", title: "第五章 西水关", status: "published", draftVersion: 2, publishedWordCount: 3640, updatedLabel: "12-01 20:05", opening: "闸口铁齿上挂着半截濡湿的红绸，随回潮一下下轻磕青石。"},
    {id: "ch-6", volumeTitle: "卷一 雾起长夜", title: "第六章 缺角铜牌", status: "published", draftVersion: 1, publishedWordCount: 2150, updatedLabel: "11-30 22:18", opening: "炉灰凉透之后，铜牌断口处反而映出一点极淡的靛青锈色。"},
    {id: "ch-7", volumeTitle: "卷一 雾起长夜", title: "第七章 巡夜钟", status: "published", draftVersion: 2, publishedWordCount: 4280, updatedLabel: "11-29 19:50", opening: "城里本不撞更，可那夜三鼓过后，鼓楼方向沉沉响了两声半。"},
    {id: "ch-8", volumeTitle: "卷一 雾起长夜", title: "第八章 借灯人", status: "published", hasUnpublishedChanges: true, draftVersion: 3, publishedWordCount: 3410, updatedLabel: "12-05 10:15", opening: "来借火的少年没提灯笼，只摊开一只盛满井水的白瓷碗。"},
    {id: "ch-9", volumeTitle: "卷二 暗渠灯谱", title: "第九章 第三道闸", status: "published", draftVersion: 1, publishedWordCount: 2960, updatedLabel: "11-27 21:44", opening: "提灯照进泄压暗渠，拱顶砖缝里密密麻麻刻着同一行小字。"},
    {id: "ch-10", volumeTitle: "卷二 暗渠灯谱", title: "第十章 碑阴拓片", status: "published", draftVersion: 2, publishedWordCount: 3870, updatedLabel: "11-26 23:02", opening: "湿纸揭起的刹那，拓包留下的乌黑底色里空出七个圆点。"},
    {id: "ch-11", volumeTitle: "卷二 暗渠灯谱", title: "第十一章 白沙渡绳", status: "published", draftVersion: 1, publishedWordCount: 2540, updatedLabel: "11-25 18:36", opening: "渡绳绷得笔直，对岸却既无舟影，也无人点灯应答。"},
    {id: "ch-12", volumeTitle: "卷二 暗渠灯谱", title: "第十二章 灯署旧案", status: "published", hasUnpublishedChanges: true, draftVersion: 5, publishedWordCount: 5120, updatedLabel: "12-06 00:18", opening: "封条上押着三任河工司主事的私印，唯独日期栏空着未填。"},
    {id: "ch-13", volumeTitle: "卷二 暗渠灯谱", title: "第十三章 失声巷", status: "published", draftVersion: 2, publishedWordCount: 3190, updatedLabel: "11-23 20:47", opening: "踏过界石那一步，油壶里的晃动声与脚步声同时断在耳边。"},
    {id: "ch-14", volumeTitle: "卷二 暗渠灯谱", title: "第十四章 檐下琉璃", status: "published", draftVersion: 1, publishedWordCount: 2730, updatedLabel: "11-22 22:11", opening: "铺子最深处倒扣着一盏青琉璃罩，罩沿缺口正好吻合旧案图样。"},
    {id: "ch-15", volumeTitle: "卷二 暗渠灯谱", title: "第十五章 冬至试油", status: "published", draftVersion: 1, publishedWordCount: 2140, updatedLabel: "11-21 19:28", opening: "灯油入盏时浑浊如浆，待火舌舔过灯芯才渐渐透亮。"},
    {id: "ch-16", volumeTitle: "卷二 暗渠灯谱", title: "第十六章 归舟无名", status: "published", hasUnpublishedChanges: true, draftVersion: 3, publishedWordCount: 4050, updatedLabel: "12-06 07:45", opening: "天将微明，一艘吃水极深的乌篷船静静靠上早已废弃的南栈。"},
    {id: "ch-17", volumeTitle: "卷二 暗渠灯谱", title: "番外 守灯人手记", kind: "extra", status: "published", draftVersion: 1, publishedWordCount: 1680, updatedLabel: "11-20 15:09", opening: "凡新入署者，须先记清外环四十九柱的顺逆次序与风向。"},
    {id: "ch-18", volumeTitle: "卷三 潮生无名", title: "第十七章 七年潮", status: "published", hasUnpublishedChanges: true, draftVersion: 2, publishedWordCount: 3090, updatedLabel: "12-06 08:22", opening: "江面没有起风，浪头却一寸寸漫过刻着旧年水线的石碑。"},
    {id: "ch-19", volumeTitle: "卷三 潮生无名", title: "第十八章 未名之盏", status: "published", draftVersion: 1, publishedWordCount: 2760, updatedLabel: "11-18 23:40", opening: "第五十根灯柱的铁门半掩着，里面早已点好一粒豆大的青火。"},
    {id: "ch-20", volumeTitle: "卷三 潮生无名", title: "第十九章 问名簿", status: "draft", draftVersion: 1, publishedWordCount: 1850, updatedLabel: "12-07 22:14", opening: "纸页自己翻到最后一折，先前空白的一行浮出两字墨迹。"},
    {id: "ch-21", volumeTitle: "卷三 潮生无名", title: "第二十章 熄灯令", status: "draft", draftVersion: 2, publishedWordCount: 1240, updatedLabel: "12-08 01:05", opening: "传令的木牌沿街递送，从东门到西门，一盏接一盏暗了下去。"},
    {id: "ch-22", volumeTitle: "卷三 潮生无名", title: "第二十一章 逆潮点灯", status: "draft", draftVersion: 1, publishedWordCount: 890, updatedLabel: "12-08 20:51", opening: "潮水拍灭了低处的罩灯，唯有高堤上的第七盏仍迎风亮着。"},
    {id: "ch-23", volumeTitle: "卷三 潮生无名", title: "第二十二章 天明渡口", status: "draft", draftVersion: 1, publishedWordCount: 420, updatedLabel: "12-09 14:33", opening: "雾散时，青石阶上只剩一只翻倒的油壶和半页被风压平的旧纸。"},
    {id: "ch-24", volumeTitle: "卷三 潮生无名", title: "卷末感言", kind: "note", status: "draft", draftVersion: 1, publishedWordCount: 610, updatedLabel: "12-09 23:10", opening: "写到此处，青灯录的三卷长夜暂告一段落。"},
];

/** 第 2 轮多卷多章目录样本（3 卷 24 章，覆盖已发布、有未发布改动与草稿三种状态）。 */
export function createManyChapters(): StudioChapter[] {
    return MANY_CHAPTER_SEEDS.map((seed) => ({
        id: seed.id,
        volumeTitle: seed.volumeTitle,
        title: seed.title,
        kind: seed.kind ?? "body",
        status: seed.status,
        hasUnpublishedChanges: seed.hasUnpublishedChanges ?? false,
        draftVersion: seed.draftVersion,
        publishedWordCount: seed.publishedWordCount,
        contentMd: seed.contentMd ?? buildStubChapterMd(seed.volumeTitle, seed.title, seed.opening),
        authorNote: "",
        updatedLabel: seed.updatedLabel,
    }));
}
