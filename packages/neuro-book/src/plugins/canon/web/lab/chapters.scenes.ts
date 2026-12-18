import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type ChaptersView from "nbook/plugins/canon/web/components/chapters/ChaptersView.vue";

/** 章节目录（docs/specs/canon/author-ui.md，组件文档 `ChaptersView.md`）：场景手写一本小书的卷与章。 */
const chapter = (index: number, title: string | null) => ({kind: "chapter" as const, chapter: String(index), index, title});
const group = (title: string, children: ReturnType<typeof chapter>[]) => ({kind: "group" as const, key: `group:/${title}`, title, children, chapters: children.length});

const volumes = [
    group("卷一 入学", [chapter(1, "店长塞给她两百块"), chapter(2, "第一次打工"), chapter(3, null)]),
    group("卷二 回家", [chapter(4, "天黑以后"), chapter(5, "回信")]),
    chapter(6, "后记"),
];

/** 各章字数：读到了的、读不出来的、还没读的（第 5、6 章）。 */
const counts = {
    "1": {kind: "ready" as const, words: 4210},
    "2": {kind: "ready" as const, words: 12_345},
    "3": {kind: "ready" as const, words: 98},
    "4": {kind: "unavailable" as const},
};

const sample = {props: {status: "ready" as const, outline: volumes, counts, active: "2"}, model: {collapsed: [] as string[]}};

/** 长英文章名：窄画布上截断而不撑破，序号与字数留着。 */
const english = [
    group("Volume One: A Considerably Longer Title For The First Part Of The Book", [
        chapter(1, "An Unreasonably Long Chapter Title That Keeps Going Past The Edge Of The Sidebar"),
        chapter(2, "Supercalifragilisticexpialidocious_without_any_break_opportunities"),
        chapter(3, null),
    ]),
];

/** 三百章：只画看得见的行，滚动时登记的章跟着变。 */
const long = Array.from({length: 300}, (_, at) => chapter(at + 1, `第 ${String(at + 1)} 回`));

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof ChaptersView>({
        component: "ChaptersView",
        scenes: [
            {id: "sample", label: "两卷与一章：当前在第 2 章；字数读到了、读不出来、还没读", input: sample},
            {id: "collapsed", label: "卷二折叠", input: {props: sample.props, model: {collapsed: ["group:/卷二"]}}},
            {id: "flat", label: "没有卷：平铺的章", input: {props: {status: "ready", outline: [chapter(1, "入学"), chapter(2, "打工"), chapter(3, null)], counts, active: null}, model: {collapsed: []}}},
            {id: "loading", label: "读取中", input: {props: {status: "loading", outline: [], counts: {}}, model: {collapsed: []}}},
            {id: "empty", label: "还没有章节", input: {props: {status: "empty", outline: [], counts: {}}, model: {collapsed: []}}},
            {id: "failed", label: "读取失败：说明下一步、带重试", input: {props: {status: "failed", outline: [], counts: {}}, model: {collapsed: []}}},
            {id: "disconnected", label: "世界已断开：底部叠一条提示", input: {props: {...sample.props, disconnected: true}, model: sample.model}},
            {id: "long-english", label: "长英文章名与卷名（390 宽不溢出）", input: {props: {status: "ready", outline: english, counts: {"1": {kind: "ready", words: 123_456}, "2": {kind: "ready", words: 8}}, active: "1"}, model: {collapsed: []}}},
            {id: "sample-english", label: "英文界面", input: sample},
            {id: "long", label: "三百章：滚动", input: {props: {status: "ready", outline: long, counts: {"1": {kind: "ready", words: 3200}}, active: "150"}, model: {collapsed: []}}},
        ],
        load: async () => (await import("./ChaptersViewFixture.vue")).default,
    }),
];
