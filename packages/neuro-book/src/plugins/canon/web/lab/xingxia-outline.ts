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
