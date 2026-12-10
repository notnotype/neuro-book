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
