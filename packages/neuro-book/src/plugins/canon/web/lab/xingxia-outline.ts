/** 《星瑕》的章节目录：内容照写作景的定稿画，目录与“本章剧情”的整景场景共用。四卷 93 章，第三卷写到第 88 章，第 89 章只有细纲。 */
import type {ChapterDigest} from "../../shared/contracts";
import type {WordCount} from "../chapter-words";
import type {ChaptersEditor} from "../components/chapters/chapters-edit";
import type {OutlineChapter, OutlineNode} from "../components/chapters/chapters-outline";

const TITLES: Readonly<Record<number, string>> = {83: "城东旧巷的雨", 84: "停摆的铜摆", 85: "阁楼里的半截钥匙", 86: "暴雨前的晚饭", 87: "雨夜钟楼与旧账本", 88: "第 7 页的下落", 89: "旧制银扣的来历"};
const WORDS: Readonly<Record<number, number>> = {83: 2890, 84: 3210, 85: 3340, 86: 2910, 87: 3140, 88: 1280, 89: 0, 91: 0, 92: 0, 93: 0};
const VOLUMES = [["第一卷 · 认知滤镜", 1, 40], ["第二卷 · 银发旧影", 41, 82], ["第三卷 · 钟楼旧事", 83, 89], ["第四卷 · 归墟星尘", 90, 93]] as const;

export const xingxiaChapters: readonly OutlineChapter[] = Array.from({length: 93}, (_, at) => ({kind: "chapter", chapter: String(at + 1), index: at + 1, title: TITLES[at + 1] ?? null}));
export const xingxiaVolumes = VOLUMES.map(([title, from, to]) => ({title, chapters: xingxiaChapters.slice(from - 1, to)}));

const outline: readonly OutlineNode[] = xingxiaVolumes.map(({title, chapters}, volume) => ({kind: "group", key: `group:/${title}`, volume, title, children: chapters, chapters: chapters.length}));
const counts: Readonly<Record<string, WordCount>> = Object.fromEntries(xingxiaChapters.map(({chapter, index}) => [chapter, {kind: "ready", words: WORDS[index] ?? 2700 + ((index * 137) % 700)}]));
const digests: Readonly<Record<string, ChapterDigest>> = {
    "83": {beats: 2, written: 2, line: "连日阴雨下骑楼远望停摆表盘；星瑾记下钟停的时刻"},
    "84": {beats: 2, written: 2, line: "夜潜二层发现棘轮新擦拭亮痕；铜摆底座有人动过"},
    "85": {beats: 3, written: 3, line: "铁皮糖盒翻出被剪断的星芒钥匙；她把另一半藏进袖口"},
    "86": {beats: 3, written: 3, line: "晚饭桌星瑾借樟木箱钥匙试探；星瑕把话岔开"},
    "87": {beats: 4, written: 2, line: "雨夜对峙滤镜泛纹，残破小瓶滚落；彗自顶梁现身"},
    "88": {beats: 4, written: 3, line: "午夜访城南老当铺，第 7 页换了主人"},
    "89": {beats: 3, written: 0, line: "拟写：追查当铺取件人衣领上的银扣"},
};

const accept = () => Promise.resolve({ok: true as const});
/** 写入都答应、目录不变：只看入口的样子。 */
export const acceptingEditor: ChaptersEditor = {blocked: null, createChapter: accept, renameChapter: accept, moveChapter: accept, moveChapters: accept, deleteChapter: accept, createVolume: accept, renameVolume: accept, moveVolume: accept, deleteVolume: accept, undo: accept, redo: accept};

export const xingxiaOutline = {status: "ready" as const, outline, counts, digests, active: "87", todayAdded: 2480};

/* ---------- R3 定稿（w00076 t05）的样本：5 章与 149 章，拍点文字与定稿同一份，用来逐项对照 ---------- */

type Beat = readonly [text: string, written: boolean];
const R3_BEATS: Readonly<Record<string, readonly Beat[]>> = {
    "1": [["被软禁，靠彗做的魔偶逃脱", false], ["早餐，煎蛋和热牛奶", true], ["星瑾说过不吃煎蛋", true], ["“晚上不用等我”，出门上学", true], ["回房松开认知滤镜，变回原身", true], ["一早上下来，魔力又少了", true], ["在阳台读《如何做个好哥哥》", true], ["银行提醒，做魔法少女那几年", true], ["问彗怎么做一个好姐姐", true], ["得到五条建议，划掉第五条", true], ["官方仍维持星瑕的公开身份", false], ["星瑾被安排到刻薄的亲戚家", false], ["以哥哥的样子接星瑾回家", false]],
    "2": [["从第二条开始，用钱说话", true], ["办一张卡，存进零花钱", true], ["订草莓蛋糕，写“给星瑾”", true], ["把淡金色的长发拢进帽子", true], ["回家前变回哥哥的样子", true], ["星瑾看见蛋糕和那张卡", true], ["星瑾没去碰那张卡", true], ["“一个电话都没有”", true], ["星瑾回了房间，门又关上", true], ["消费提醒，余额 19,800", true], ["星瑾以为哥哥是不想回家", false], ["星瑾把卡推回来", false]],
    "3": [["揭开父母的下落", false], ["星瑾在自己房间发现那只魔偶", false]],
    "4": [["替星瑾开家长会，撞见旧部下", false], ["便利店帮星瑾挑创可贴", false]],
    "5": [["巡检组下令重查旧址魔偶", false]],
};
const digestOf = (chapter: string, beats: readonly Beat[]): ChapterDigest => ({
    beats: beats.length,
    written: beats.filter(([, written]) => written).length,
    line: beats.slice(0, 4).map(([text]) => text).join("；"),
    list: beats.map(([text, written], at) => ({id: `${chapter}-${String(at)}`, text, written})),
});
const r3Digests: Readonly<Record<string, ChapterDigest>> = Object.fromEntries(Object.entries(R3_BEATS).map(([chapter, beats]) => [chapter, digestOf(chapter, beats)]));
const r3Chapters: readonly OutlineChapter[] = ["好哥哥真难当", "用钱说话", null, "家长会与旧账", "暗流初动"].map((title, at) => ({kind: "chapter", chapter: String(at + 1), index: at + 1, title}));
const volumeOf = (title: string, volume: number, children: readonly OutlineChapter[]): OutlineNode => ({kind: "group", key: `group:/${title}`, volume, title, children, chapters: children.length});
const r3Counts: Readonly<Record<string, WordCount>> = {"1": {kind: "ready", words: 501}, "2": {kind: "ready", words: 335}, "3": {kind: "ready", words: 0}, "4": {kind: "ready", words: 0}, "5": {kind: "ready", words: 0}};
const r3Outline = [volumeOf("第一卷 · 伪装日常", 0, r3Chapters.slice(0, 3)), volumeOf("第二卷 · 穹顶之下", 1, r3Chapters.slice(3))];
export const xingxiaR3 = {status: "ready" as const, outline: r3Outline, counts: r3Counts, digests: r3Digests, active: "1", todayAdded: 0};

const NUMERALS = "一二三四五六七八九十";
const POOL = Object.values(R3_BEATS).flat().map(([text]) => text);
/** 第三卷起每卷 18 章：前五卷写完，第八卷写到一半，再往后是空白章。 */
function longSample() {
    const chapters = [...r3Chapters];
    const words: Record<string, WordCount> = {...r3Counts};
    const beats: Record<string, ChapterDigest> = {...r3Digests};
    const volumes = [...r3Outline];
    for (let at = 2; at < 10; at += 1) {
        const children = Array.from({length: 18}, (_, nth): OutlineChapter => ({kind: "chapter", chapter: String(chapters.length + nth + 1), index: chapters.length + nth + 1, title: null}));
        children.forEach(({chapter}, nth) => {
            const state = at < 7 ? "written" : at === 7 && nth === 0 ? "written" : at === 7 && nth === 1 ? "writing" : "blank";
            const count = state === "blank" ? 0 : 6 + ((nth * 5 + at) % 9);
            words[chapter] = {kind: "ready", words: state === "written" ? 2800 + ((nth * 317 + at * 211) % 1700) : state === "writing" ? 1240 : 0};
            if (count > 0) beats[chapter] = digestOf(chapter, Array.from({length: count}, (_unused, beat): Beat => [POOL[(nth * 3 + at * 5 + beat) % POOL.length]!, state === "written" || beat < 4]));
        });
        chapters.push(...children);
        volumes.push(volumeOf(`第${NUMERALS[at]!}卷 · 未命名`, at, children));
    }
    return {status: "ready" as const, outline: volumes as readonly OutlineNode[], counts: words as Readonly<Record<string, WordCount>>, digests: beats as Readonly<Record<string, ChapterDigest>>, active: "97", todayAdded: 0};
}
export const xingxiaR3Long = longSample();
