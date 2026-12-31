import type BookOpening from "nbook/plugins/book-opening/web/components/BookOpening.vue";
import type CastSheet from "nbook/plugins/book-opening/web/components/CastSheet.vue";
import type CosmosStage from "nbook/plugins/book-opening/web/components/CosmosStage.vue";
import type DraftField from "nbook/plugins/book-opening/web/components/DraftField.vue";
import type GeneBar from "nbook/plugins/book-opening/web/components/GeneBar.vue";
import type GenreAtlas from "nbook/plugins/book-opening/web/components/GenreAtlas.vue";
import type LyraDesk from "nbook/plugins/book-opening/web/components/LyraDesk.vue";
import type ManualDesk from "nbook/plugins/book-opening/web/components/ManualDesk.vue";
import type PactPage from "nbook/plugins/book-opening/web/components/PactPage.vue";
import type PactPreview from "nbook/plugins/book-opening/web/components/PactPreview.vue";
import type PactSheet from "nbook/plugins/book-opening/web/components/PactSheet.vue";
import type WorldSheet from "nbook/plugins/book-opening/web/components/WorldSheet.vue";
import {EMPTY_SCENE} from "nbook/plugins/book-opening/web/cosmos/scene";
import {addPerson, writeField} from "nbook/plugins/book-opening/web/draft";
import type {Opening} from "nbook/plugins/book-opening/web/opening";
import {defineLabFixture} from "nbook/plugins/lab/web/scene-kit";
import type {LabFixture, LabHostDriven} from "nbook/plugins/lab/web/scene-kit";
import {BUILTIN_TEMPLATE_INFOS, EXTENSION_TEMPLATE_INFO} from "nbook/plugins/projects/web/lab/studio-fixture-data";

import {createOpeningFixture, walkTo} from "./opening-host";

/** 开书模型带着方法，不是能写进场景输入的数据：登记时从类型里去掉，由场景宿主补上。 */
type WithoutModel<C> = C extends abstract new (...args: never[]) => infer Instance ? Instance extends {$props: infer Props} ? new () => Omit<Instance, "$props"> & {$props: Omit<Props, "opening">} : never : never;

const FULL = "relative h-full w-full overflow-hidden";
const SHEET = "h-full w-full overflow-y-auto";
const templates = [...BUILTIN_TEMPLATE_INFOS, EXTENSION_TEMPLATE_INFO];

/** 作者写过书名与一句话，再请星璃换一版：两格旁边都摆着待选的写法。 */
const withOffers = (opening: Opening): void => {
    walkTo(1)(opening);
    writeField(opening.draft, "title", "听雨的人");
    writeField(opening.draft, "premise", "下雨的时候，他能听见别人忘掉的事。");
    opening.redraft();
};
const fiveSeats = (opening: Opening): void => {
    walkTo(3)(opening);
    for (const name of ["陆停", "周婆婆"]) addPerson(opening.draft, {name, role: "旧城的邻居", want: "把日子照常过下去", secret: ""}, "human");
};
const {stars: _stars, hovered: _hovered, ...emptyScene} = EMPTY_SCENE;
const STARS = [
    {id: "a", title: "半卷残灯", seed: "一盏每晚替人续命的灯，今晚照见了掌灯的人。", genre: "xianxia", genreName: "仙侠", x: -250, y: 78, size: 1.18, kind: "genre" as const, template: null, glow: 1},
    {id: "b", title: "无昼灯塔", seed: "守塔人按日志点灯，日志里写着明天的船难。", genre: "mystery-detective", genreName: "悬疑", x: 168, y: -92, size: 1.14, kind: "genre" as const, template: null, glow: 1},
    {id: "c", title: "盐湖邮局", seed: "寄不出去的信都会在盐湖底下等着。", genre: "era-story", genreName: "年代", x: 34, y: 164, size: 0.8, kind: "genre" as const, template: null, glow: 0.3},
];

/** 一起开书（docs/specs/writing/book-opening.md）的场景：四幕、手填、没有模型与有模型，另有各零件单独的状态。 */
export const fixtures: LabFixture[] = [
    defineLabFixture<WithoutModel<typeof BookOpening>>({
        component: "BookOpening",
        scenes: [
            {id: "stars", label: "寻星（没有模型）", input: {props: {templates}}},
            {id: "stars-tone", label: "寻星：选了口吻与机制", input: {props: {templates}}},
            {id: "pact", label: "题名：内置种子", input: {props: {templates}}},
            {id: "pact-offers", label: "题名：星璃给了另一种写法", input: {props: {templates}}},
            {id: "world", label: "世界", input: {props: {templates}}},
            {id: "cast", label: "人物", input: {props: {templates}}},
            {id: "manual", label: "直接手填", input: {props: {templates}}},
            {id: "failed", label: "星璃没答上来", input: {props: {templates}}},
            {id: "loading-templates", label: "模板还没取到", input: {props: {templates: null}}},
            {id: "english", label: "英文界面（寻星）", input: {props: {templates}}},
            {id: "cast-english", label: "英文界面（人物）", input: {props: {templates}}},
        ],
        load: async () => createOpeningFixture((await import("nbook/plugins/book-opening/web/components/BookOpening.vue")).default, {
            "stars-tone": {prepare: (opening) => Object.assign(opening.draft, {tone: "suspense", devices: ["rebirth"], relation: "two-heroines"})},
            pact: {prepare: walkTo(1)},
            "pact-offers": {model: "ready", prepare: withOffers},
            world: {prepare: walkTo(2)},
            cast: {prepare: walkTo(3)},
            manual: {prepare: (opening) => opening.setMode("manual")},
            failed: {model: "failing", prepare: walkTo(1)},
            "cast-english": {prepare: walkTo(3)},
        }, {events: ["close", "open"], frame: FULL}),
    }),
    defineLabFixture<typeof CosmosStage>({
        component: "CosmosStage",
        scenes: [
            {id: "stars", label: "三颗星，可拖可点", input: {props: {scene: emptyScene, stars: STARS, interactive: true, label: "题材星海"}}},
            {id: "nucleus", label: "题名：双主角与系统的星核", input: {props: {scene: {...emptyScene, act: 1, genes: {...emptyScene.genes, system: true, twin: true}}, stars: STARS, interactive: false, label: "题材星海"}}},
            {id: "planet", label: "世界：三道轨道，亮着一道", input: {props: {scene: {...emptyScene, act: 2, biome: "amber-desert", rules: ["r1", "r2", "r3"], litRule: "r2"}, stars: STARS, interactive: false, label: "题材星海"}}},
            {id: "horizon", label: "人物：地平线与一道弧", input: {props: {scene: {...emptyScene, act: 3, bonds: [{from: {x: 120, y: 160}, to: {x: 520, y: 110}, under: false, lit: true}]}, stars: STARS, interactive: false, label: "题材星海"}}},
            {id: "quiet", label: "手填时只当背景", input: {props: {scene: {...emptyScene, quiet: true}, stars: STARS, interactive: false, label: "题材星海"}}},
        ],
        load: async () => createOpeningFixture((await import("nbook/plugins/book-opening/web/components/CosmosStage.vue")).default, {}, {events: ["pick", "rest"], frame: FULL}),
    }),
    defineLabFixture<WithoutModel<typeof LyraDesk>>({
        component: "LyraDesk",
        scenes: [
            {id: "missing", label: "没有模型", input: {model: {collapsed: false}}},
            {id: "thinking", label: "她在写", input: {model: {collapsed: false}}},
            {id: "answered", label: "说了一句、问了一句", input: {model: {collapsed: false}}},
            {id: "failed", label: "没接上话：连不上", input: {model: {collapsed: false}}},
            {id: "rejected", label: "没接上话：密钥无效，说的话放回输入框", input: {model: {collapsed: false}}},
            {id: "collapsed", label: "收起", input: {model: {collapsed: true}}},
            {id: "english", label: "英文界面", input: {model: {collapsed: false}}},
        ],
        load: async () => createOpeningFixture((await import("nbook/plugins/book-opening/web/components/LyraDesk.vue")).default, {
            thinking: {model: "silent", prepare: walkTo(1)},
            answered: {model: "ready", prepare: walkTo(1)},
            failed: {model: "failing", prepare: walkTo(1)},
            rejected: {model: "rejected", prepare: (opening) => {
                walkTo(1)(opening);
                opening.say("主角能不能是个老人？");
            }},
        }, {events: ["any"], frame: "w-full max-w-[420px]"}),
    }),
    defineLabFixture<typeof GenreAtlas>({
        component: "GenreAtlas",
        scenes: [
            {id: "open", label: "全部题材", input: {props: {stars: STARS}, model: {open: true}}},
            {id: "english", label: "英文界面", input: {props: {stars: STARS}, model: {open: true}}},
        ],
        load: async () => createOpeningFixture((await import("nbook/plugins/book-opening/web/components/GenreAtlas.vue")).default, {}, {events: ["pick", "blank"], frame: FULL, extra: (opening) => ({stars: opening.stars(templates)})}),
    }),
    defineLabFixture<typeof GeneBar>({
        component: "GeneBar",
        scenes: [
            {id: "strip", label: "一行排开", input: {props: {layout: "strip", draft: {relation: null, devices: [], tone: null}}}},
            {id: "rows", label: "一类一行，选了几个", input: {props: {layout: "rows", draft: {relation: "two-heroines", devices: ["rebirth", "system"], tone: "suspense"}}}},
            {id: "english", label: "英文界面", input: {props: {layout: "rows", draft: {relation: "pair", devices: ["infinite"], tone: "healing"}}}},
        ],
        load: async () => createOpeningFixture((await import("nbook/plugins/book-opening/web/components/GeneBar.vue")).default, {}, {events: ["change"], frame: "w-full"}),
    }),
    defineLabFixture<typeof DraftField>({
        component: "DraftField",
        scenes: [
            {id: "empty", label: "空着", input: {props: {name: "foe", label: "谁在挡路", hint: "一个人、一条规矩，或者一场天气", field: {text: "", by: "ai", offer: null}}}},
            {id: "mine", label: "作者写的", input: {props: {name: "foe", label: "谁在挡路", hint: "", field: {text: "守钟会，靠遗忘维持太平。", by: "human", offer: null}}}},
            {id: "offer", label: "旁边摆着另一种写法", input: {props: {name: "foe", label: "谁在挡路", hint: "", field: {text: "守钟会，靠遗忘维持太平。", by: "human", offer: "他自己：每修好一次钟，就又忘掉一点。"}}}},
            {id: "title", label: "书名被拒", input: {props: {name: "title", label: "书名", hint: "", display: true, problem: "还差一个书名", field: {text: "", by: "ai", offer: null}}}},
            {id: "english", label: "英文界面", input: {props: {name: "title", label: "Title", hint: "It can wait", display: true, field: {text: "The Rain Bell", by: "human", offer: "What the Bell Forgot"}}}},
        ],
        load: async () => createOpeningFixture((await import("nbook/plugins/book-opening/web/components/DraftField.vue")).default, {}, {events: ["write", "release", "take", "drop"], frame: "w-full"}),
    }),
    defineLabFixture<WithoutModel<typeof PactSheet>>({
        component: "PactSheet",
        scenes: [
            {id: "seeded", label: "内置种子", input: {props: {templates}}},
            {id: "offers", label: "两格有另一种写法", input: {props: {templates}}},
            {id: "blank", label: "空白手稿", input: {props: {templates}}},
            {id: "english", label: "英文界面", input: {props: {templates}}},
        ],
        load: async () => createOpeningFixture((await import("nbook/plugins/book-opening/web/components/PactSheet.vue")).default, {seeded: {prepare: walkTo(1)}, offers: {model: "ready", prepare: withOffers}, blank: {prepare: (opening) => opening.startBlank()}, english: {prepare: walkTo(1)}}, {events: [], frame: SHEET}),
    }),
    defineLabFixture<WithoutModel<typeof WorldSheet>>({
        component: "WorldSheet",
        noInput: "唯一的 prop 是带方法的开书模型，由场景宿主建好",
        scenes: [
            {id: "seeded", label: "内置种子"},
            {id: "empty", label: "什么都还没有"},
            {id: "drafting", label: "星璃在写"},
            {id: "english", label: "英文界面"},
        ],
        load: async () => createOpeningFixture((await import("nbook/plugins/book-opening/web/components/WorldSheet.vue")).default, {seeded: {prepare: walkTo(2)}, empty: {prepare: (opening) => opening.startBlank()}, drafting: {model: "silent", prepare: walkTo(2)}, english: {prepare: walkTo(2)}}, {events: ["light"], frame: SHEET}),
    }),
    defineLabFixture<WithoutModel<typeof CastSheet>>({
        component: "CastSheet",
        scenes: [
            {id: "three", label: "三席", input: {props: {narrow: false}}},
            {id: "five", label: "五席，两位没写关系", input: {props: {narrow: false}}},
            {id: "narrow", label: "窄屏单列", input: {props: {narrow: true}}},
            {id: "empty", label: "还没有人", input: {props: {narrow: false}}},
            {id: "english", label: "英文界面", input: {props: {narrow: false}}},
        ],
        load: async () => createOpeningFixture((await import("nbook/plugins/book-opening/web/components/CastSheet.vue")).default, {three: {prepare: walkTo(3)}, five: {prepare: fiveSeats}, narrow: {prepare: walkTo(3)}, empty: {prepare: (opening) => opening.startBlank()}, english: {prepare: walkTo(3)}}, {events: ["bonds"], frame: SHEET}),
    }),
    defineLabFixture<WithoutModel<typeof ManualDesk>>({
        component: "ManualDesk",
        noInput: "唯一的 prop 是带方法的开书模型，由场景宿主建好",
        scenes: [
            {id: "empty", label: "四空都空着"},
            {id: "filled", label: "从星海带来的内容"},
            {id: "refused", label: "没写书名就成书"},
            {id: "english", label: "英文界面"},
        ],
        load: async () => createOpeningFixture((await import("nbook/plugins/book-opening/web/components/ManualDesk.vue")).default, {filled: {prepare: walkTo(2)}, refused: {prepare: (opening) => void opening.land(null, async () => ({ok: false, field: null, message: ""}))}}, {events: ["land"], frame: SHEET}),
    }),
    defineLabFixture<LabHostDriven<typeof PactPage>>({
        component: "PactPage",
        noInput: "两个 prop 都是带方法的对象，由夹具建好",
        scenes: [
            {id: "written", label: "立好的契约，带一条规矩"},
            {id: "bare", label: "只有一句话"},
            {id: "long", label: "每一项都很长，六条规矩"},
            {id: "missing", label: "没立过"},
            {id: "failed", label: "读不到"},
            {id: "refused", label: "改什么都存不上"},
            {id: "english", label: "英文界面"},
        ],
        load: async () => (await import("./pact-fixture")).pactFixture("page"),
    }),
    defineLabFixture<LabHostDriven<typeof PactPreview>>({
        component: "PactPreview",
        noInput: "两个 prop 都是带方法的对象，由夹具建好",
        scenes: [
            {id: "written", label: "立好的契约"},
            {id: "bare", label: "只有一句话"},
            {id: "long", label: "每一项都很长"},
            {id: "missing", label: "没立过"},
            {id: "loading", label: "正在读"},
            {id: "failed", label: "读不到"},
            {id: "missing-english", label: "英文界面，没立过"},
        ],
        load: async () => (await import("./pact-fixture")).pactFixture("preview"),
    }),
];
