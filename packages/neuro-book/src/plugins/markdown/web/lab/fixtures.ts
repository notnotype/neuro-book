import {defineComponent, h} from "vue";
import type {Component} from "vue";

import {provideEditorText} from "nbook/plugins/editor/web/lab/editor-text";
import {createSubjectFixture, defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type AnnotationsMenu from "nbook/plugins/markdown/web/components/annotations/AnnotationsMenu.vue";
import type {AnnotationRow} from "nbook/plugins/markdown/web/parts/annotations/useAnnotations";
import type MarkdownAiContinue from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiContinue.vue";
import type MarkdownAiFailure from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiFailure.vue";
import type MarkdownAiPrompt from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiPrompt.vue";
import type MarkdownAiReview from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiReview.vue";
import type MarkdownAiSafety from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiSafety.vue";
import type MarkdownAiUndo from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiUndo.vue";
import type MarkdownImageCard from "nbook/plugins/markdown/web/components/menus/MarkdownImageCard.vue";

/** 给夹具补上翻译端口：`english` 场景用英文界面。 */
const withText = (fixture: Component): Component => defineComponent({
    inheritAttrs: false,
    setup: (_props, {attrs}) => {
        provideEditorText(String(attrs.scene));
        return () => h(fixture, attrs);
    },
});
/** 这几张都排在正文里，窄了靠容器查询换排法：框替版心，宽 606 是写作景稿纸的一行 34 字加两边各宽出的一点。 */
const PAPER = "mx-auto w-full max-w-[606px] [container-type:inline-size]";

const CONTEXTS = [{id: "beats", count: 5, on: true}, {id: "knowing", count: 3, on: true}, {id: "foreshadows", count: 2, on: false}] as const;
const PROMPT = {task: "rewrite", beat: null, contexts: CONTEXTS, caution: "星瑾还不知道哥哥就是魔法少女", failure: null, tooLong: false, handoff: true} as const;
const INSTRUCTION = "加强掏钱的笨拙感，补星瑾指尖一僵";
const REVIEW = {kind: "rewrite", streaming: false, version: 1, versions: 1, accepted: 3, total: 3, length: 86, cut: false, failure: null, handoff: true} as const;
const NEXT = {beat: {id: "b4", order: 4, text: "离开书店，兄妹在雨檐下短暂僵持", detail: "", written: false, quote: null}, deep: false, caution: "星瑾还不知道哥哥就是魔法少女", shortcut: "Ctrl+J"} as const;
const SAFETY = {change: {title: "加强掏钱买单的僵硬感", at: "2026-12-23T14:22:00", others: 0}, reverted: false, busy: false, problem: null} as const;

/** 随手开关的一行：开关那个设置项在这里用不到。 */
const annotation = (id: string, title: string, declaration: Partial<AnnotationRow["kind"]["declaration"]>, row: Partial<Omit<AnnotationRow, "kind">> = {}): AnnotationRow => ({
    kind: {id, declaration: {title, channel: "wash", setting: id, order: 1, sample: {text: "星瑕", tone: "rose"}, ...declaration}, setting: {} as AnnotationRow["kind"]["setting"], provider: () => ({scan: async () => ({ok: true, value: []})})},
    enabled: true, hidden: false, status: "ready", count: 0, ...row,
});
const NAMES = (row: Partial<Omit<AnnotationRow, "kind">> = {}): AnnotationRow => annotation("names", "设定名词", {empty: {text: "这本书建了条目，名字才会标出来", action: {title: "去建条目", command: "new-entry"}}}, {count: 24, ...row});
const DIALOGUE = (row: Partial<Omit<AnnotationRow, "kind">> = {}): AnnotationRow => annotation("dialogue", "对话", {channel: "ink", sample: {before: "“", text: "你好", after: "”", tone: "pine"}}, {count: 12, ...row});
const TIME = (row: Partial<Omit<AnnotationRow, "kind">> = {}): AnnotationRow => annotation("time", "时间词", {sample: {text: "三更", tone: "teal"}}, {count: 3, ...row});
const ANNOTATIONS = {shown: true, enabled: true, enableKind: async () => true} as const;

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof AnnotationsMenu>({
        component: "AnnotationsMenu",
        scenes: [
            {id: "default", label: "两类都开着，点按钮打开弹层", input: {props: {...ANNOTATIONS, rows: [NAMES(), DIALOGUE()]}}},
            {id: "mixed", label: "第三方多一行；藏起一类、一类没打开", input: {props: {...ANNOTATIONS, rows: [NAMES({hidden: true}), DIALOGUE(), TIME({enabled: false})]}}},
            {id: "empty", label: "这本书还没有条目，另一类标不出来", input: {props: {...ANNOTATIONS, rows: [NAMES({status: "empty", count: 0}), DIALOGUE({status: "failed", count: 0})]}}},
            {id: "off", label: "这个标签页全都不看", input: {props: {...ANNOTATIONS, shown: false, rows: [NAMES(), DIALOGUE()]}}},
            {id: "english", label: "英文界面", input: {props: {...ANNOTATIONS, rows: [NAMES(), DIALOGUE({hidden: true})]}}},
        ],
        load: async () => withText(createSubjectFixture<typeof AnnotationsMenu>((await import("nbook/plugins/markdown/web/components/annotations/AnnotationsMenu.vue")).default, {events: ["update", "settings", "execute"], frame: "flex h-[420px] w-[360px] justify-end p-2"})),
    }),
    defineLabFixture<typeof MarkdownImageCard>({
        component: "MarkdownImageCard",
        // 卡片的数据来自夹具里的假文件服务；场景决定数据与宿主状态，`english` 用英文界面。需要的锚点、菜单文字与插图能力由夹具给出。
        scenes: [
            {id: "list", label: "存放目录里的图：缩略图、名字过长截中间、坏图画占位", input: {props: {open: true, session: 1, anchor: null, media: null, current: "project://卷一/第一章.md"}}},
            {id: "loading", label: "读取中", input: {props: {open: true, session: 1, anchor: null, media: null, current: "project://卷一/第一章.md"}}},
            {id: "empty", label: "没有图", input: {props: {open: true, session: 1, anchor: null, media: null, current: "project://卷一/第一章.md"}}},
            {id: "error", label: "读不了：说明原因", input: {props: {open: true, session: 1, anchor: null, media: null, current: "project://卷一/第一章.md"}}},
            {id: "truncated", label: "查到的比显示的多：末尾一行提示", input: {props: {open: true, session: 1, anchor: null, media: null, current: "project://卷一/第一章.md"}}},
            {id: "no-library", label: "宿主没有提供插图能力：只能插入网址的图片，上传置灰", input: {props: {open: true, session: 1, anchor: null, media: null, current: "project://卷一/第一章.md"}}},
            {id: "unbound", label: "没有绑定作品：列表为空，上传置灰", input: {props: {open: true, session: 1, anchor: null, media: null, current: "project://卷一/第一章.md"}}},
            {id: "english", label: "英文界面", input: {props: {open: true, session: 1, anchor: null, media: null, current: "project://卷一/第一章.md"}}},
        ],
        load: async () => (await import("./MarkdownImageCardFixture.vue")).default,
    }),
    defineLabFixture<typeof MarkdownAiPrompt>({
        component: "MarkdownAiPrompt",
        scenes: [
            {id: "rewrite", label: "改写：三类参考与一句提醒", input: {props: PROMPT, model: {instruction: INSTRUCTION}}},
            {id: "continue", label: "接着写：还没有要求，不是一章所以没有参考", input: {props: {...PROMPT, task: "continue", contexts: [], caution: null}, model: {instruction: ""}}},
            {id: "beat", label: "按一拍写", input: {props: {...PROMPT, task: "beat", beat: "离开书店，兄妹在雨檐下短暂僵持"}, model: {instruction: ""}}},
            {id: "unconfigured", label: "还没选好模型：能去设置", input: {props: {...PROMPT, failure: "unconfigured"}, model: {instruction: INSTRUCTION}}},
            {id: "too-long", label: "选得太长：不能生成", input: {props: {...PROMPT, tooLong: true}, model: {instruction: INSTRUCTION}}},
            {id: "english", label: "英文界面", input: {props: {...PROMPT, caution: "Jin doesn't know who her brother is"}, model: {instruction: ""}}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkdownAiPrompt>((await import("nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiPrompt.vue")).default, {events: ["submit", "cancel", "toggle", "handoff", "settings"], frame: PAPER})),
    }),
    defineLabFixture<typeof MarkdownAiReview>({
        component: "MarkdownAiReview",
        scenes: [
            {id: "ready", label: "写完：留着几处", input: {props: REVIEW}},
            {id: "versions", label: "第二版，共三版；有一处不要", input: {props: {...REVIEW, version: 2, versions: 3, accepted: 2}}},
            {id: "streaming", label: "边写边看", input: {props: {...REVIEW, streaming: true}}},
            {id: "insert", label: "写新稿：多少字", input: {props: {...REVIEW, kind: "insert", total: 0, accepted: 0, length: 214}}},
            {id: "same", label: "和原文一样：没有可采纳的", input: {props: {...REVIEW, accepted: 0, total: 0}}},
            {id: "cut", label: "没写完停在半截", input: {props: {...REVIEW, cut: true}}},
            {id: "failed", label: "换一版时没写成：上一版还在", input: {props: {...REVIEW, failure: "rate-limit"}}},
            {id: "english", label: "英文界面", input: {props: {...REVIEW, versions: 2}}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkdownAiReview>((await import("nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiReview.vue")).default, {events: ["stop", "accept", "reject", "again", "refine", "step", "handoff", "settings"], frame: PAPER})),
    }),
    defineLabFixture<typeof MarkdownAiContinue>({
        component: "MarkdownAiContinue",
        scenes: [
            {id: "light", label: "轻量协作：很淡的胶囊", input: {props: NEXT}},
            {id: "deep", label: "深度共创：摆着下一拍", input: {props: {...NEXT, deep: true}}},
            {id: "deep-done", label: "深度共创，拍都写了：退回胶囊", input: {props: {...NEXT, deep: true, beat: null}}},
            {id: "no-caution", label: "没有要留意的事", input: {props: {...NEXT, deep: true, caution: null}}},
            {id: "english", label: "英文界面", input: {props: {...NEXT, deep: true, caution: "Jin doesn't know who her brother is"}}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkdownAiContinue>((await import("nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiContinue.vue")).default, {events: ["continue", "beat", "pick"], frame: PAPER})),
    }),
    defineLabFixture<typeof MarkdownAiFailure>({
        component: "MarkdownAiFailure",
        scenes: [
            {id: "unconfigured", label: "没选好模型：能去设置", input: {props: {failure: "unconfigured"}}},
            {id: "network", label: "连不上：再试就行，不引去设置", input: {props: {failure: "network"}}},
            {id: "english", label: "英文界面", input: {props: {failure: "auth"}}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkdownAiFailure>((await import("nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiFailure.vue")).default, {events: ["settings"], frame: PAPER})),
    }),
    defineLabFixture<typeof MarkdownAiSafety>({
        component: "MarkdownAiSafety",
        scenes: [
            {id: "changed", label: "助手改过这一章", input: {props: SAFETY}},
            {id: "others", label: "一起改了别的文件", input: {props: {...SAFETY, change: {...SAFETY.change, others: 2}}}},
            {id: "reverted", label: "已撤回：能重做", input: {props: {...SAFETY, reverted: true}}},
            {id: "conflict", label: "作者后来改过同一段：没撤成", input: {props: {...SAFETY, problem: "conflict"}}},
            {id: "english", label: "英文界面", input: {props: {...SAFETY, change: {...SAFETY.change, title: ""}}}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkdownAiSafety>((await import("nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiSafety.vue")).default, {events: ["toggle"]})),
    }),
    defineLabFixture<typeof MarkdownAiUndo>({
        component: "MarkdownAiUndo",
        scenes: [
            {id: "rewrite", label: "刚采纳改稿", input: {props: {kind: "rewrite", shortcut: "⌘Z"}}},
            {id: "insert", label: "新稿写进了正文", input: {props: {kind: "insert", shortcut: "Ctrl+Z"}}},
            {id: "english", label: "英文界面", input: {props: {kind: "rewrite", shortcut: "Ctrl+Z"}}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkdownAiUndo>((await import("nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiUndo.vue")).default, {events: ["undo", "close", "hold"]})),
    }),
];
