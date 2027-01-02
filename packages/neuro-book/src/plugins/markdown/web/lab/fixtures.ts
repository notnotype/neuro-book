import {provideAgentView} from "@notnotype/nb-agent-ui/vue";
import {provideMarkdownHost} from "@notnotype/nb-markdown/host";
import {defineComponent, h, onBeforeUnmount} from "vue";
import type {Component} from "vue";

import {provideEditorText} from "nbook/plugins/editor/web/lab/editor-text";
import {nbookMarkdownHost} from "nbook/plugins/markdown/web/host";
import {providerIcon} from "nbook/ui/provider-icons";
import {createSubjectFixture, defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type AnnotationCard from "nbook/plugins/markdown/web/components/annotations/AnnotationCard.vue";
import type AnnotationsMenu from "nbook/plugins/markdown/web/components/annotations/AnnotationsMenu.vue";
import type MarkCards from "nbook/plugins/markdown/web/components/annotations/MarkCards.vue";
import type MarkedSample from "nbook/plugins/markdown/web/components/annotations/MarkedSample.vue";
import type MarkPalettePage from "nbook/plugins/markdown/web/components/annotations/MarkPalettePage.vue";
import {BUILTIN_SCHEMES, DEFAULT_LOOK, markVars} from "nbook/plugins/markdown/shared/mark-look";
import type {MarkLook} from "nbook/plugins/markdown/shared/mark-look";
import {lookSettings} from "nbook/plugins/markdown/shared/settings";
import {installMarkStyle} from "nbook/plugins/markdown/web/parts/annotations/mark-style";
import type {AnnotationRow} from "nbook/plugins/markdown/web/parts/annotations/useAnnotations";
import type MarkdownAiAway from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiAway.vue";
import type {InlineSaid} from "nbook/plugins/inline-ai/shared/contracts";
import type MarkdownAiBox from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiBox.vue";
import type {InlineSpot} from "nbook/plugins/markdown/web/components/menus/inline-ai/session";
import type {SettingsPageSubject} from "nbook/plugins/settings/web/lab/page-fixture";
import type {SettingDefinition} from "nbook/shared/settings";
import type MarkdownAiContinue from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiContinue.vue";
import type MarkdownAiDock from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiDock.vue";
import type MarkdownAiFailure from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiFailure.vue";
import type MarkdownAiLost from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiLost.vue";
import type MarkdownAiSafety from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiSafety.vue";
import type MarkdownAiThinking from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiThinking.vue";
import type MarkdownAiThread from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiThread.vue";
import type MarkdownAiUndo from "nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiUndo.vue";
import type MarkdownImageCard from "nbook/plugins/markdown/web/components/menus/MarkdownImageCard.vue";

/** 给夹具补上翻译端口、模型选择器与 PromptEditor 宿主、以及缺省的标记颜色：`english` 场景用英文界面。 */
const withText = (fixture: Component): Component => defineComponent({
    inheritAttrs: false,
    setup: (_props, {attrs}) => {
        provideEditorText(String(attrs.scene));
        provideAgentView({renderers: () => ({icons: (icon) => (icon.kind === "key" && icon.set === "provider" ? providerIcon(icon.key) : null)})});
        provideMarkdownHost(nbookMarkdownHost({report: () => undefined, stickers: null, stickerKnown: null}));
        onBeforeUnmount(installMarkStyle(() => DEFAULT_LOOK));
        return () => h(fixture, attrs);
    },
});
/** 这几张排在正文上面或稿纸底下，窄了靠容器查询换排法：框替版心，宽 606 是写作景稿纸的一行 34 字加两边各宽出的一点。 */
const PAPER = "mx-auto w-full max-w-[606px] [container-type:inline-size]";

const INSTRUCTION = "加强掏钱的笨拙感，补星瑾指尖一僵";
const SPOTS: readonly InlineSpot[] = [{id: 1, number: 1, quote: "他掏出一叠零钱", state: "cited"}, {id: 2, number: 2, quote: "“别看我。”", state: "cited"}, {id: 3, number: 3, quote: "雨檐很窄，两个人并…", state: "cited"}];
const BOX = {
    phase: "prompt", task: "rewrite", beat: null, docked: true, spots: SPOTS, current: 1, draft: null, asking: null, running: false, said: [], window: "lab",
    acceptable: true, failure: null, acceptBlocked: null, full: false, tooLong: false, tooMany: false, overflow: 0, overlapDeferred: 0, comments: 0, quiet: true,
} as const;
const EMPTY = {input: "", presetsOpen: false, activeDrawer: null, expanded: false};
const DRAFT = {place: 1, kind: "rewrite", missing: false, version: 1, versions: 1, accepted: 2, total: 2, length: 86, plain: false, cut: false} as const;
const WRITING = {...BOX, phase: "streaming", running: true, current: 2, asking: INSTRUCTION, spots: SPOTS.map((spot, at): InlineSpot => ({...spot, state: at === 0 ? "ready" : at === 1 ? "writing" : "waiting"}))} as const;
const REVIEW = {...BOX, phase: "review", draft: DRAFT, spots: SPOTS.map((spot): InlineSpot => ({...spot, state: "ready"}))} as const;
const saidOf = (id: string, delivery: InlineSaid["delivery"], state: InlineSaid["state"], text: string, written: string | null = null): InlineSaid => ({id, window: "lab", address: null, text, task: "rewrite", delivery, state, failure: null, places: [{key: "aa", quote: "他掏出一叠零钱", text: written, cut: false}], reply: null, thinking: null, thinkingMs: null, createdAt: 0});
const NEXT = {beat: {id: "b4", order: 4, text: "离开书店，兄妹在雨檐下短暂僵持", detail: "", written: false, quote: null}, caution: "星瑾还不知道哥哥就是魔法少女"} as const;
const SAFETY = {change: {title: "加强掏钱买单的僵硬感", at: "2026-12-23T14:22:00", others: 0}, reverted: false, busy: false, problem: null} as const;

/** 随手开关的一行。 */
const annotation = (id: string, title: string, declaration: Partial<AnnotationRow["declaration"]>, row: Partial<Omit<AnnotationRow, "id" | "declaration">> = {}): AnnotationRow => ({
    id, declaration: {title, channel: "name", setting: id, order: 1, sample: {text: "星瑕", tone: "person"}, ...declaration},
    enabled: true, hidden: false, status: "ready", count: 0, ...row,
});
const NAMES = (row: Partial<Omit<AnnotationRow, "id" | "declaration">> = {}): AnnotationRow => annotation("names", "设定名词", {empty: {text: "这本书建了条目，名字才会标出来", action: {title: "去建条目", command: "new-entry"}}}, {count: 24, ...row});
const DIALOGUE = (row: Partial<Omit<AnnotationRow, "id" | "declaration">> = {}): AnnotationRow => annotation("dialogue", "对话", {channel: "speech", sample: {text: "“你好”", tone: "speech"}}, {count: 12, ...row});
const TIME = (row: Partial<Omit<AnnotationRow, "id" | "declaration">> = {}): AnnotationRow => annotation("time", "时间词", {channel: "wash", sample: {text: "三更", tone: "quiet"}}, {count: 3, ...row});
const NOTES = [
    annotation("knowing", "谁还不知道", {channel: "note", level: "warning", sample: {text: "哥哥", tone: "caution"}}, {count: 2}),
    annotation("foreshadow", "伏笔", {channel: "note", sample: {text: "那张卡", tone: "quiet"}}, {count: 4}),
];
const ANNOTATIONS = {shown: true, enabled: true, enableFailed: false, look: DEFAULT_LOOK, chars: 34, fits: null} as const;

const MINE: MarkLook["own"][number] = {...BUILTIN_SCHEMES[1]!, id: "own-1", name: "旧信纸"};
const OWN_LOOK: MarkLook = {...DEFAULT_LOOK, method: "nameWash", scheme: "own-1", own: [MINE], tweaks: {"own-1": {light: {place: "#406b4c"}}}, speech: 120, byKind: true};

const CARD_SAMPLE = "“给[person:星瑾]买草莓蛋糕。”";

const openEntry = {title: "打开条目", command: "open-entry"} as const;
const STAR = {title: "星瑕", tone: "person", kind: "高中生", lead: "替妹妹扛下一切、夜里变成魔法少女的哥哥", open: openEntry} as const;
const CARD = {title: "星瑕", tone: "person", state: "ready", card: null} as const;

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof AnnotationCard>({
        component: "AnnotationCard",
        scenes: [
            {id: "default", label: "人物：一句话、称呼、提醒与外貌", input: {props: {...CARD, card: {items: [{...STAR, rows: [{label: "称呼", text: "叫星瑾“小瑾”，叫安雅“安医生”"}, {label: "误以为", text: "妹妹早就不在意他了", warn: true}, {label: "外貌", text: "银发，眼角有一颗痣，个子很高"}]}]}}}},
            {id: "long", label: "名字、身份、一句话都很长：截断，不撑高", input: {props: {...CARD, card: {items: [{...STAR, title: "阿尔伯特·冯·施特劳斯", kind: "北境第三骑士团前副团长", lead: "从战场上捡回一条命之后再也不肯提剑，靠给人写信过日子，写到第三年收到了一封写给自己的信", rows: [{label: "称呼", text: "叫伊丽莎白·冯·霍恩海姆“我亲爱的伊丽莎白小姐”"}, {label: "不知道", text: "当年下令撤退的就是他一直敬重的那位老师", warn: true}, {label: "状态", text: "右手使不上力，天一冷就疼"}]}]}}}},
            {id: "no-lead", label: "没写一句话：直接是下面几行", input: {props: {...CARD, card: {items: [{title: "星瑾", tone: "person", kind: "人物", rows: [{label: "外貌", text: "短发"}, {label: "又叫", text: "小瑾"}], open: openEntry}]}}}},
            {id: "bare", label: "什么都没写：只有名字", input: {props: {...CARD, card: {items: [{title: "路人甲", tone: "person", kind: "人物", rows: [], open: openEntry}]}}}},
            {id: "place", label: "地点", input: {props: {...CARD, title: "旧书店", card: {items: [{title: "旧书店", tone: "place", kind: "地点", lead: "兄妹常去的二手书店，老板从不赶人", rows: [{label: "现状", text: "正在盘点，提早打烊"}], open: openEntry}]}}}},
            {id: "item", label: "物品", input: {props: {...CARD, title: "怀表", card: {items: [{title: "怀表", tone: "thing", kind: "物品", lead: "停在三点的旧怀表", rows: [{label: "在谁手里", text: "星瑾"}, {label: "现状", text: "表蒙碎了"}], open: openEntry}]}}}},
            {id: "same", label: "两个同名", input: {props: {...CARD, title: "明月", card: {items: [{title: "明月", tone: "person", kind: "人物", lead: "城里最红的歌女", rows: [], open: openEntry}, {title: "明月", tone: "place", kind: "地点", lead: "城南临河的酒楼，消息最灵通", rows: [], open: openEntry}]}}}},
            {id: "loading", label: "正在读", input: {props: {...CARD, state: "loading"}}},
            {id: "failed", label: "没读到：能再试", input: {props: {...CARD, state: "failed"}}},
            {id: "english", label: "英文界面", input: {props: {...CARD, state: "failed"}}},
        ],
        load: async () => withText(createSubjectFixture<typeof AnnotationCard>((await import("nbook/plugins/markdown/web/components/annotations/AnnotationCard.vue")).default, {events: ["open", "retry"], frame: "p-6"})),
    }),
    defineLabFixture<typeof AnnotationsMenu>({
        component: "AnnotationsMenu",
        scenes: [
            {id: "default", label: "两类都开着，点按钮打开弹层", input: {props: {...ANNOTATIONS, rows: [NAMES(), DIALOGUE()]}}},
            {id: "notes", label: "四类：行下的两类画线", input: {props: {...ANNOTATIONS, rows: [NAMES(), DIALOGUE(), ...NOTES]}}},
            {id: "mixed", label: "第三方多一行；藏起一类、一类没打开", input: {props: {...ANNOTATIONS, rows: [NAMES({hidden: true}), DIALOGUE(), TIME({enabled: false})]}}},
            {id: "own", label: "名词铺底、自己存的一套、按类分色，改过颜色", input: {props: {...ANNOTATIONS, look: OWN_LOOK, rows: [NAMES(), DIALOGUE(), ...NOTES]}}},
            {id: "empty", label: "这本书还没有条目，另一类标不出来", input: {props: {...ANNOTATIONS, rows: [NAMES({status: "empty", count: 0}), DIALOGUE({status: "failed", count: 0})]}}},
            {id: "enable-failed", label: "打开时写不进设置", input: {props: {...ANNOTATIONS, enableFailed: true, rows: [NAMES({enabled: false}), DIALOGUE()]}}},
            {id: "off", label: "这个标签页全都不看", input: {props: {...ANNOTATIONS, shown: false, rows: [NAMES(), DIALOGUE()]}}},
            {id: "english", label: "英文界面", input: {props: {...ANNOTATIONS, rows: [NAMES(), DIALOGUE({hidden: true})]}}},
        ],
        load: async () => withText(createSubjectFixture<typeof AnnotationsMenu>((await import("nbook/plugins/markdown/web/components/annotations/AnnotationsMenu.vue")).default, {events: ["update", "enable", "settings", "execute", "look", "lookPreview", "chars"], frame: "flex h-[720px] w-[400px] justify-end p-2"})),
    }),
    defineLabFixture<typeof MarkedSample>({
        component: "MarkedSample",
        scenes: [
            {id: "speech", label: "一句对话里夹着名字", input: {props: {text: "[person:星瑕]说：“给[person:星瑾]买草莓蛋糕。”"}}},
            {id: "note", label: "行下的线与小字", input: {props: {text: "“[caution:一个电话都没有|以为哥哥不想回家]。”[quiet:那张卡|第 9 章再用]"}}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkedSample>((await import("nbook/plugins/markdown/web/components/annotations/MarkedSample.vue")).default, {events: ["pick"], frame: "p-6 text-[17px] leading-loose [font-family:var(--font-prose)]"})),
    }),
    defineLabFixture<typeof MarkCards>({
        component: "MarkCards",
        scenes: [
            {id: "default", label: "两张内置的、一张能删的", input: {props: {label: "配色", selected: "amber", cards: [...BUILTIN_SCHEMES.map((scheme) => ({id: scheme.id, title: scheme.id === "amber" ? "琥珀" : "朱批", samples: [CARD_SAMPLE], vars: markVars(DEFAULT_LOOK, "light", scheme)})), {id: MINE.id, title: MINE.name, samples: [CARD_SAMPLE], vars: markVars(DEFAULT_LOOK, "light", MINE), removeLabel: "删除“旧信纸”"}]}}},
            {id: "compact", label: "弹层里的小一档", input: {props: {label: "配色", compact: true, selected: "cinnabar", cards: BUILTIN_SCHEMES.map((scheme) => ({id: scheme.id, title: scheme.id === "amber" ? "琥珀" : "朱批", samples: ["[person:星瑾]“别走”"], vars: markVars(DEFAULT_LOOK, "light", scheme)}))}}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkCards>((await import("nbook/plugins/markdown/web/components/annotations/MarkCards.vue")).default, {events: ["select", "remove"], frame: "w-full max-w-[520px] p-6"})),
    }),
    defineLabFixture<SettingsPageSubject<typeof MarkPalettePage>>({
        component: "MarkPalettePage",
        noInput: "页面只收窗口的上下文与配置服务，值从配置里读，没有可登记的 JSON 输入",
        scenes: [
            {id: "default", label: "缺省：朱批、对话铺底"},
            {id: "own", label: "名词铺底、自己存的一套、按类分色，改过颜色与浓淡"},
            {id: "faint", label: "名字的颜色改得太浅：提示看不清"},
            {id: "blocked", label: "配置写不了：控件停用"},
            {id: "english", label: "英文界面"},
        ],
        load: async () => {
            const {createSettingsPageFixture} = await import("nbook/plugins/settings/web/lab/page-fixture");
            const {markdownCatalogs} = await import("nbook/plugins/markdown/web/text");
            const key = (name: keyof typeof lookSettings.settings): string => lookSettings.settings[name].key;
            return createSettingsPageFixture((await import("nbook/plugins/markdown/web/components/annotations/MarkPalettePage.vue")).default, {
                plugin: "nbook.markdown",
                catalogs: markdownCatalogs,
                settings: Object.values(lookSettings.settings) as ReadonlyArray<SettingDefinition<unknown>>,
                layers: {
                    own: {user: {values: {[key("marks.method")]: "nameWash", [key("marks.scheme")]: MINE.id, [key("marks.schemes")]: [MINE], [key("marks.colors")]: OWN_LOOK.tweaks, [key("marks.ink")]: 120, [key("marks.byKind")]: true}}},
                    faint: {user: {values: {[key("marks.colors")]: {cinnabar: {light: {nameInk: "#e9b7ae"}, dark: {nameInk: "#6a4038"}}}}}},
                    blocked: {user: {values: {}, invalid: "第 3 行：缺少逗号"}},
                },
            });
        },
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
    defineLabFixture<typeof MarkdownAiBox>({
        component: "MarkdownAiBox",
        scenes: [
            {id: "empty", label: "空着：接着写", input: {props: {...BOX, task: "continue", spots: []}, model: EMPTY}},
            {id: "beside", label: "浮在选中的字旁边：能取消", input: {props: {...BOX, docked: false, spots: SPOTS.slice(0, 1)}, model: EMPTY}},
            {id: "cited", label: "引用了三处，写了要求", input: {props: BOX, model: {...EMPTY, input: INSTRUCTION}}},
            {id: "presets", label: "预设展开", input: {props: {...BOX, docked: false, spots: SPOTS.slice(0, 1)}, model: {...EMPTY, presetsOpen: true}}},
            {id: "comments", label: "按批注改：带意见与超十条的分批提示", input: {props: {...BOX, overflow: 2, spots: [{...SPOTS[0]!, quote: "老哥", note: "她只叫哥哥，不叫老哥"}, {...SPOTS[1]!, quote: "轻哼一声", note: "动作太轻佻，改成抿嘴"}, {...SPOTS[2]!, quote: "转身进了屋", note: "加一个关门声"}]}, model: EMPTY}},
            {id: "full", label: "引用满十处：折成几行", input: {props: {...BOX, full: true, spots: Array.from({length: 10}, (_, at) => ({...SPOTS[at % 3]!, id: at + 1, number: at + 1}))}, model: EMPTY}},
            {id: "beat", label: "按一条节拍写", input: {props: {...BOX, task: "beat", beat: "离开书店，兄妹在雨檐下短暂僵持", spots: []}, model: EMPTY}},
            {id: "writing", label: "正在改第二处", input: {props: WRITING, model: EMPTY}},
            {id: "queued", label: "又补充了一句、又排了一句", input: {props: {...WRITING, said: [saidOf("s1", "steer", "queued", "别加新道具"), saidOf("s2", "followup", "queued", "这一句改短")]}, model: EMPTY}},
            {id: "held", label: "停下了：排着的留着，话回到框里", input: {props: {...BOX, said: [saidOf("s1", "steer", "held", "别加新道具"), saidOf("s2", "followup", "held", "这一句改短")]}, model: {...EMPTY, input: INSTRUCTION}}},
            {id: "review", label: "等着收三处", input: {props: REVIEW, model: EMPTY}},
            {id: "refine", label: "等着收，又写了一句", input: {props: REVIEW, model: {...EMPTY, input: "再短一点，别点破她在难过"}}},
            {id: "versions", label: "第二版，共三版；有一处改动不要；停在半截", input: {props: {...REVIEW, draft: {...DRAFT, version: 2, versions: 3, accepted: 1, cut: true}}, model: EMPTY}},
            {id: "insert", label: "接着写的稿：多少字", input: {props: {...REVIEW, spots: [{...SPOTS[0]!, number: 0, quote: "", state: "ready"}], draft: {...DRAFT, kind: "insert", accepted: 0, total: 0, length: 214}}, model: EMPTY}},
            {id: "missing", label: "几处一起改时，这一处没写出来", input: {props: {...REVIEW, draft: {...DRAFT, missing: true, accepted: 0, total: 0}}, model: EMPTY}},
            {id: "history", label: "往回看前面说过的", input: {props: {...BOX, spots: [], task: "continue", said: [saidOf("s0", "followup", "done", INSTRUCTION, "他慌忙掏出一叠零钱，硬币滚了一地。"), saidOf("s1", "followup", "stopped", "再短一点")]}, model: {...EMPTY, activeDrawer: "thread"}}},
            {id: "unconfigured", label: "还没选好模型：能去设置", input: {props: {...BOX, failure: "unconfigured"}, model: {...EMPTY, input: INSTRUCTION}}},
            {id: "english", label: "英文界面", input: {props: {...REVIEW, draft: {...DRAFT, version: 2, versions: 2}}, model: EMPTY}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkdownAiBox>((await import("nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiBox.vue")).default, {events: ["send", "cancel", "collapse", "dock", "stop", "rush", "accept", "reject", "acceptAll", "rejectAll", "again", "step", "move", "plain", "pick", "hover", "drop", "note", "takeBack", "discard", "resume", "renew", "switchSession", "refreshSessions", "configureModel", "retryModels", "comments", "continue", "handoff", "saveComment", "settings", "selectTask", "escape"], frame: PAPER, runtimeProps: {numbersOf: (id: string) => (id === "s2" ? [3] : [1, 2])}})),
    }),
    defineLabFixture<typeof MarkdownAiThinking>({
        component: "MarkdownAiThinking",
        scenes: [
            {id: "streaming", label: "实时滚动思考视口", input: {props: {thinking: "先核对这一章前面星瑾的态度变化，再压短动作描写，避免把秘密说破。", thinkingMs: null, streaming: true, outputReady: false}}},
            {id: "done", label: "已完成收折单行", input: {props: {thinking: "保留笨拙感与指尖一僵的细节，对白维持克制。", thinkingMs: 2400, streaming: false, outputReady: true}}},
            {id: "english", label: "英文界面", input: {props: {thinking: "Tighten the gesture while keeping the secret intact.", thinkingMs: 1800, streaming: false, outputReady: true}}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkdownAiThinking>((await import("nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiThinking.vue")).default, {frame: PAPER})),
    }),
    defineLabFixture<typeof MarkdownAiThread>({
        component: "MarkdownAiThread",
        scenes: [
            {id: "chat", label: "问答与改稿混排多轮流", input: {props: {items: [{...saidOf("t1", "followup", "done", "这一段会不会太早暴露哥哥身份？"), task: "chat", reply: "不会，目前只有细节铺垫，星瑾的视角仍停留在误解哥哥冷淡。", thinking: "对照前面两章的知情状态，没有直接点破身份。", thinkingMs: 1900}, saidOf("t2", "followup", "done", INSTRUCTION, "他慌忙掏出一叠零钱，硬币滚了一地。")]}}},
            {id: "compact", label: "单处浮条紧凑高度", input: {props: {compact: true, items: [saidOf("t1", "followup", "done", INSTRUCTION, "他慌忙掏出一叠零钱，硬币滚了一地。")]}}},
            {id: "english", label: "英文界面", input: {props: {items: [{...saidOf("t1", "followup", "done", "Does this give away the twist too early?"), task: "chat", reply: "No, the hint stays subtle from her point of view.", thinking: "Checked the current reveal schedule.", thinkingMs: 1400}]}}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkdownAiThread>((await import("nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiThread.vue")).default, {frame: PAPER})),
    }),
    defineLabFixture<typeof MarkdownAiDock>({
        component: "MarkdownAiDock",
        scenes: [
            {id: "idle", label: "待命态底条", input: {props: {shortcut: "Ctrl+J"}}},
            {id: "annotations", label: "有三条待改批注", input: {props: {comments: 3, shortcut: "Ctrl+J"}}},
            {id: "generating", label: "生成中收起活态带微型停下钮", input: {props: {busy: true, activeIndex: 2, totalPlaces: 3, queued: 1, shortcut: "Ctrl+J"}}},
            {id: "diff", label: "有两处改稿待收", input: {props: {pending: 2, shortcut: "Ctrl+J"}}},
            {id: "english", label: "英文界面", input: {props: {comments: 3, shortcut: "⌘J"}}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkdownAiDock>((await import("nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiDock.vue")).default, {events: ["open", "stop"], frame: "flex items-end justify-center pt-6"})),
    }),
    defineLabFixture<typeof MarkdownAiAway>({
        component: "MarkdownAiAway",
        scenes: [
            {id: "review", label: "改稿还没定", input: {props: {phase: "review"}}},
            {id: "streaming", label: "正在写", input: {props: {phase: "streaming"}}},
            {id: "english", label: "英文界面", input: {props: {phase: "prompt"}}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkdownAiAway>((await import("nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiAway.vue")).default, {events: ["back"]})),
    }),
    defineLabFixture<typeof MarkdownAiLost>({
        component: "MarkdownAiLost",
        scenes: [
            {id: "draft", label: "改稿放不回去", input: {props: {lost: {text: "他慌忙掏出一叠钱。", kind: "draft", numbers: []}}}},
            {id: "place", label: "在框里：别的几处还没定，去掉的一处没有稿", input: {props: {inside: true, lost: {text: "", kind: "place", numbers: [2]}}}},
            {id: "request", label: "只有要求", input: {props: {lost: {text: "更笨拙一点", kind: "request", numbers: []}}}},
            {id: "english", label: "英文界面", input: {props: {lost: {text: "He fumbled for the cash.", kind: "draft", numbers: []}}}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkdownAiLost>((await import("nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiLost.vue")).default, {events: ["close"]})),
    }),
    defineLabFixture<typeof MarkdownAiContinue>({
        component: "MarkdownAiContinue",
        scenes: [
            {id: "deep", label: "摆着下一拍", input: {props: NEXT}},
            {id: "no-caution", label: "没有要留意的事", input: {props: {...NEXT, caution: null}}},
            {id: "english", label: "英文界面", input: {props: {...NEXT, caution: "Jin doesn't know who her brother is"}}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkdownAiContinue>((await import("nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiContinue.vue")).default, {events: ["beat", "pick"], frame: PAPER})),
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
            {id: "rewrite", label: "刚收下改稿", input: {props: {kind: "rewrite", places: 1, dropped: 0, shortcut: "⌘Z"}}},
            {id: "many", label: "一轮收下了三处", input: {props: {kind: "rewrite", places: 3, dropped: 0, shortcut: "Ctrl+Z"}}},
            {id: "insert", label: "新稿写进了正文", input: {props: {kind: "insert", places: 1, dropped: 0, shortcut: "Ctrl+Z"}}},
            {id: "english", label: "英文界面", input: {props: {kind: "rewrite", places: 1, dropped: 0, shortcut: "Ctrl+Z"}}},
        ],
        load: async () => withText(createSubjectFixture<typeof MarkdownAiUndo>((await import("nbook/plugins/markdown/web/components/menus/inline-ai/MarkdownAiUndo.vue")).default, {events: ["undo", "close", "hold"]})),
    }),
];
