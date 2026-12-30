import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import {xingxiaOutline, xingxiaR3, xingxiaR3Long} from "./xingxia-outline";
import type ChaptersView from "nbook/plugins/canon/web/components/chapters/ChaptersView.vue";

/** 章节目录（docs/specs/canon/author-ui.md，组件文档 `ChaptersView.md`）：场景手写一本小书的卷与章。 */
const chapter = (index: number, title: string | null) => ({kind: "chapter" as const, chapter: String(index), index, title});
const group = (title: string, volume: number, children: ReturnType<typeof chapter>[]) => ({kind: "group" as const, key: `group:/${title}`, volume, title, children, chapters: children.length});

const volumes = [
    group("卷一 入学", 0, [chapter(1, "店长塞给她两百块"), chapter(2, "第一次打工"), chapter(3, null)]),
    group("卷二 回家", 1, [chapter(4, "天黑以后"), chapter(5, "回信")]),
    chapter(6, "后记"),
];

/** 各章字数：读到了的、读不出来的、还没读的（第 5、6 章）。 */
const counts = {
    "1": {kind: "ready" as const, words: 4210},
    "2": {kind: "ready" as const, words: 12_345},
    "3": {kind: "ready" as const, words: 98},
    "4": {kind: "unavailable" as const},
};

/** 各章的拍：第 2 章还有拍没写进正文，第 5 章只有细纲。 */
const digests = {
    "1": {beats: 2, written: 2, line: "店长多给了一张；她在巷口数了三遍"},
    "2": {beats: 4, written: 2, line: "第一天就打碎盘子；老板没扣钱；隔壁桌认出了她"},
    "5": {beats: 3, written: 0, line: "信封里只有一张车票；她决定回去"},
};
/** 全部读到：卷头与底栏有合计。 */
const allCounts = {...counts, "4": {kind: "ready" as const, words: 3010}, "5": {kind: "ready" as const, words: 0}, "6": {kind: "ready" as const, words: 0}};

const sample = {props: {status: "ready" as const, outline: volumes, counts, digests, active: "2"}, model: {collapsed: [] as string[], density: "beats" as const}};
const full = {status: "ready" as const, outline: volumes, counts: allCounts, digests, active: "2", todayAdded: 2480};

/** 长英文章名：窄画布上截断而不撑破，序号与字数留着。 */
const english = [
    group("Volume One: A Considerably Longer Title For The First Part Of The Book", 0, [
        chapter(1, "An Unreasonably Long Chapter Title That Keeps Going Past The Edge Of The Sidebar"),
        chapter(2, "Supercalifragilisticexpialidocious_without_any_break_opportunities"),
        chapter(3, null),
    ]),
];

/** 三百章：没进视野的行不排版。 */
const long = Array.from({length: 300}, (_, at) => chapter(at + 1, `第 ${String(at + 1)} 回`));

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof ChaptersView>({
        component: "ChaptersView",
        scenes: [
            {id: "r3", label: "R3 定稿样本：《星瑕》5 章，当前第 1 章展拍", input: {props: xingxiaR3, model: {collapsed: [], density: "beats" as const}}},
            {id: "r3-long", label: "R3 定稿样本：149 章、10 卷，停在第 97 章", input: {props: xingxiaR3Long, model: {collapsed: [], density: "beats" as const}}},
            {id: "r3-lines", label: "R3 定稿样本：单行目录", input: {props: xingxiaR3, model: {collapsed: [], density: "lines" as const}}},
            {id: "book", label: "定稿目录：《星瑕》，当前在第 87 章", input: {props: xingxiaOutline, model: {collapsed: ["group:/第一卷 · 认知滤镜", "group:/第二卷 · 银发旧影", "group:/第四卷 · 归墟星尘"], density: "beats" as const}}},
            {id: "book-outlined", label: "定稿目录：显示细纲", input: {props: xingxiaOutline, model: {collapsed: ["group:/第一卷 · 认知滤镜", "group:/第二卷 · 银发旧影", "group:/第四卷 · 归墟星尘"], density: "digests" as const}}},
            {id: "sample", label: "两卷与一章：当前在第 2 章；字数读到了、读不出来、还没读", input: sample},
            {id: "compact", label: "紧凑：全部读到，只有当前章带微摘，底栏有全书与今日", input: {props: full, model: {collapsed: [], density: "beats" as const}}},
            {id: "outlined", label: "显示细纲：每章一行微摘", input: {props: full, model: {collapsed: [], density: "digests" as const}}},
            {id: "collapsed", label: "卷二折叠", input: {props: sample.props, model: {collapsed: ["group:/卷二 回家"], density: "beats" as const}}},
            {id: "editable", label: "能改：新建、右键菜单、F2 改名、拖动、删除第 6 章", input: {props: full, model: {collapsed: [], density: "beats" as const}}},
            {id: "editable-blocked", label: "世界只读：改动的入口不可用，悬停写原因", input: {props: full, model: {collapsed: [], density: "beats" as const}}},
            {id: "empty-editable", label: "还没有章节，能新建", input: {props: {status: "empty", outline: [], counts: {}}, model: {collapsed: [], density: "beats" as const}}},
            {id: "flat", label: "没有卷：平铺的章", input: {props: {status: "ready", outline: [chapter(1, "入学"), chapter(2, "打工"), chapter(3, null)], counts, active: null}, model: {collapsed: [], density: "beats" as const}}},
            {id: "loading", label: "读取中", input: {props: {status: "loading", outline: [], counts: {}}, model: {collapsed: [], density: "beats" as const}}},
            {id: "empty", label: "还没有章节", input: {props: {status: "empty", outline: [], counts: {}}, model: {collapsed: [], density: "beats" as const}}},
            {id: "failed", label: "读取失败：说明下一步、带重试", input: {props: {status: "failed", outline: [], counts: {}}, model: {collapsed: [], density: "beats" as const}}},
            {id: "disconnected", label: "世界已断开：底部叠一条提示", input: {props: {...sample.props, disconnected: true}, model: sample.model}},
            {id: "long-english", label: "长英文章名与卷名（390 宽不溢出）", input: {props: {status: "ready", outline: english, counts: {"1": {kind: "ready", words: 123_456}, "2": {kind: "ready", words: 8}}, active: "1"}, model: {collapsed: [], density: "beats" as const}}},
            {id: "sample-english", label: "英文界面", input: sample},
            {id: "long", label: "三百章：滚动", input: {props: {status: "ready", outline: long, counts: {"1": {kind: "ready", words: 3200}}, active: "150"}, model: {collapsed: [], density: "beats" as const}}},
        ],
        load: async () => (await import("./ChaptersViewFixture.vue")).default,
    }),
];
