import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type SecretsMatrix from "nbook/plugins/plot/web/components/SecretsMatrix.vue";
import type {SecretRow} from "nbook/plugins/plot/core/author/secrets";
import type {AuthorDegree} from "nbook/plugins/plot/core/author/knowing";
import type PeoplePicker from "nbook/plugins/plot/web/components/PeoplePicker.vue";
import type ForeshadowBoard from "nbook/plugins/plot/web/components/ForeshadowBoard.vue";
import type ForeshadowTimeline from "nbook/plugins/plot/web/components/ForeshadowTimeline.vue";
import type ForeshadowToolbar from "nbook/plugins/plot/web/components/ForeshadowToolbar.vue";
import {timelineGroups, timelineLane, timelineVolumes} from "nbook/plugins/plot/web/foreshadow-timeline";
import {chapterIndex} from "nbook/plugins/plot/web/labels";
import type GoalGroup from "nbook/plugins/plot/web/components/GoalGroup.vue";
import type {AuthorAttitude, AuthorGoal} from "nbook/plugins/plot/core/author/goals";
import type ReadFailure from "nbook/plugins/plot/web/components/ReadFailure.vue";

import {beatFixtures} from "./beats.scenes";
import {longSample, thousandSample} from "./foreshadow-sample";
import type {ForeshadowSample} from "./foreshadow-sample";

const name = (text: string, type = "人物") => ({name: text, type});
const names = {
    xia: name("星瑕"), jin: name("星瑾"), hui: name("彗"), parents: name("父母"), sprite: name("魔法精灵（名字未定）"),
    k1: name("哥哥就是星瑕", "知识点"), k2: name("星瑕做过魔法少女", "知识点"), k3: name("那几年哥哥是被软禁", "知识点"), k4: name("父母没有死", "知识点"),
    g1: name("不让星瑾知道那几年的事", "目标"), g2: name("做个好哥哥", "目标"), g3: name("把星瑾接回家", "目标"), g4: name("弄清哥哥那几年去了哪", "目标"),
};
const cell = (degree: AuthorDegree, belief: string | null = null) => ({degree, belief});
const rows: SecretRow[] = [
    {point: "k1", secrecy: "secret", subject: "xia", people: {hui: cell("knows"), xia: cell("knows"), jin: cell("none")}, others: [], othersTotal: 0, reader: {degree: "knows", suspects: {chapter: "1", paragraph: 8}, knows: {chapter: "1", paragraph: 8}}, reveals: [{plan: "p0", chapter: "1", mode: "explicit", done: true}], decisions: [], guards: []},
    {point: "k2", secrecy: "secret", subject: "xia", people: {hui: cell("knows"), xia: cell("knows"), jin: cell("forgot")}, others: [{person: "sprite", degree: "knows"}], othersTotal: 1, reader: {degree: "knows", suspects: {chapter: "1", paragraph: 13}, knows: {chapter: "1", paragraph: 13}}, reveals: [], decisions: [], guards: []},
    {point: "k3", secrecy: "secret", subject: "xia", people: {hui: cell("knows"), xia: cell("knows"), jin: cell("misbelieves", "哥哥那几年不想回家，也不想管她")}, others: [], othersTotal: 0, reader: {degree: "suspects", suspects: {chapter: "2", paragraph: 10}, knows: null}, reveals: [], decisions: [{id: "d1", text: "什么时候让星瑾知道那几年的事", status: "pending", conclusion: null, due: "3"}], guards: []},
    {point: "k4", secrecy: "topSecret", subject: "parents", people: {hui: cell("none"), xia: cell("none"), jin: cell("none")}, others: [{person: "parents", degree: "knows"}, {person: "sprite", degree: "suspects"}], othersTotal: 2, reader: {degree: "unaware", suspects: null, knows: null}, reveals: [{plan: "p1", chapter: "3", mode: "explicit", done: false}], decisions: [{id: "d2", text: "父母以什么身份回来", status: "decided", conclusion: "双王", due: null}], guards: []},
];
const people = ["hui", "xia", "jin"];
const goal = (id: string, holder: string, extra: Partial<AuthorGoal>): AuthorGoal => ({id, holder, name: names[id as keyof typeof names].name, 状态: "active", 轻重: "major", 层次: "want", 为什么: null, 基于: [], 冲突: [], 后继: null, 隐秘: null, conflicts: [], last: null, quiet: 2, stalled: false, ...extra});
const goals: AuthorGoal[] = [
    goal("g1", "xia", {隐秘: "k3", 基于: ["k3"], conflicts: [{id: "g4", writtenOn: "other", holder: "jin"}]}),
    goal("g2", "xia", {隐秘: "k1", quiet: 31, stalled: true}),
    goal("g3", "xia", {状态: "achieved", last: {chapter: "2"}, quiet: 1}),
];
const attitudes: AuthorAttitude[] = [
    {object: "jin", 态度: "想补偿她，又不知道怎么开口", notReduced: false, 起因: null, 称呼: "星瑾"},
    {object: "hui", 态度: null, notReduced: true, 起因: null, 称呼: "彗"},
];
const candidates = [{id: "hui", name: "彗"}, {id: "xia", name: "星瑕"}, {id: "jin", name: "星瑾"}, {id: "parents", name: "父母"}, {id: "sprite", name: "魔法精灵（名字未定）"}];

/** 伏笔脉络轴的场景输入：样本（行、名字、章表、活页夹分组、所选位置）放进 props，看法、需留心、搜索、卷是模型。 */
function board(model: {lens?: "volume" | "person" | "object"; attention?: boolean; query?: string; volume?: number | null} = {}, extra: Partial<ForeshadowSample> & {blockedReason?: string; loading?: boolean; failure?: {code: string; detail?: string}} = {}, sample: ForeshadowSample = longSample()) {
    return {
        props: {...sample, snapshot: {version: 1, inputDigest: "lab", line: "main", position: "", mode: "actual" as const}, ...extra},
        model: {lens: model.lens ?? "volume", attention: model.attention ?? false, query: model.query ?? "", volume: model.volume ?? null},
    };
}

/** 脉络轴画布的场景输入：从长篇样本算好行与分组。 */
function timeline(lens: "volume" | "person" | "object") {
    const sample = longSample();
    const index = chapterIndex(sample.chapters);
    const lanes = sample.rows.map((row) => timelineLane(row, index, sample.now));
    return {groups: timelineGroups(lanes, lens, sample.names), lens, names: sample.names, from: 1, to: 120, volumes: timelineVolumes(sample.binder, index), now: sample.now};
}

/** 剧情侧的几个零件（plot 插件，docs/specs/plot/author-ui.md 输出 1、8、12、14）：场景用带剧情数据的星瑕样本里的样子手写。 */
export const fixtures: LabFixture[] = [
    defineLabFixture<typeof SecretsMatrix>({
        component: "SecretsMatrix",
        scenes: [
            {id: "sample", label: "按主体分组：知道、信错了、忘了、读者从哪一段起、计划与决策", input: {props: {rows, people, names, now: 3}}},
            {id: "compact", label: "窄的版式：一行一条的列表", input: {props: {rows, people, names, now: 3, compact: true}}},
            {id: "sample-english", label: "英文界面", input: {props: {rows, people, names, now: 3}}},
        ],
        load: async () => (await import("./SecretsMatrixFixture.vue")).default,
    }),
    defineLabFixture<typeof PeoplePicker>({
        component: "PeoplePicker",
        scenes: [
            {id: "sample", label: "缺省点名三个主要角色", input: {props: {candidates}, model: {modelValue: ["hui", "xia", "jin"]}}},
            {id: "max", label: "选满了（上限 2）", input: {props: {candidates, max: 2}, model: {modelValue: ["xia", "jin"]}}},
            {id: "sample-english", label: "英文界面", input: {props: {candidates}, model: {modelValue: ["xia"]}}},
        ],
        load: async () => (await import("./PeoplePickerFixture.vue")).default,
    }),
    defineLabFixture<typeof ForeshadowBoard>({
        component: "ForeshadowBoard",
        scenes: [
            {id: "long", label: "长篇三卷：120 章，所选位置第 42 章，久没提、在途、收了、放弃、只有打算", input: board()},
            {id: "person", label: "按人物看：按关联的人分组，一条可在几组", input: board({lens: "person"})},
            {id: "object", label: "按物件看：按敏感物件分组", input: board({lens: "object"})},
            {id: "attention", label: "需留心：久没提的高亮，其余压淡", input: board({attention: true})},
            {id: "volume", label: "只看第二卷", input: board({volume: 1})},
            {id: "drawer", label: "打开抽屉：伏笔属性", input: board()},
            {id: "drawer-node", label: "打开抽屉：点珠子停在节点编排", input: board()},
            {id: "unplaced", label: "待排构想浮笺展开", input: board()},
            {id: "create", label: "新建伏笔窗口", input: board()},
            {id: "read-only", label: "不能写：按计划读", input: board({}, {blockedReason: "按计划视图下不能修改伏笔，请切回实际视图"})},
            {id: "filtered", label: "搜索筛空", input: board({query: "没有这样的线"})},
            {id: "thousand", label: "千章十卷：横向滚动，所选位置滚进视野", input: board({}, {}, thousandSample())},
            {id: "empty", label: "还没有伏笔", input: board({}, {rows: []})},
            {id: "loading", label: "读取中", input: board({}, {rows: [], loading: true})},
            {id: "failure", label: "读取失败", input: board({}, {rows: [], failure: {code: "external-failed", detail: "剧情插件还没启动"}})},
            {id: "long-english", label: "英文界面", input: board()},
            {id: "drawer-english", label: "英文界面：抽屉", input: board()},
        ],
        load: async () => (await import("./ForeshadowBoardFixture.vue")).default,
    }),
    defineLabFixture<typeof ForeshadowTimeline>({
        component: "ForeshadowTimeline",
        scenes: [
            {id: "volume", label: "按卷：三卷 120 章，所选位置第 42 章", input: {props: timeline("volume")}},
            {id: "person", label: "按人物分组", input: {props: timeline("person")}},
            {id: "selected", label: "选中一行、需留心压淡其余", input: {props: {...timeline("volume"), selected: "fs-bell", attention: true}}},
            {id: "volume-english", label: "英文界面", input: {props: timeline("volume")}},
        ],
        load: async () => (await import("./ForeshadowTimelineFixture.vue")).default,
    }),
    defineLabFixture<typeof ForeshadowToolbar>({
        component: "ForeshadowToolbar",
        scenes: [
            {id: "sample", label: "三卷、两条需留心", input: {props: {volumes: timelineVolumes(longSample().binder, chapterIndex(longSample().chapters)), total: 120, attentionCount: 2}, model: {lens: "volume", attention: false, query: "", volume: null}}},
            {id: "pressed", label: "需留心按下、搜着东西、只看第二卷", input: {props: {volumes: timelineVolumes(longSample().binder, chapterIndex(longSample().chapters)), total: 120, attentionCount: 2}, model: {lens: "person", attention: true, query: "钟楼", volume: 1}}},
            {id: "plain", label: "一卷、没有需留心、不能写", input: {props: {volumes: [], total: 12, attentionCount: 0, blockedReason: "按计划视图下不能修改伏笔，请切回实际视图"}, model: {lens: "volume", attention: false, query: "", volume: null}}},
            {id: "sample-english", label: "英文界面", input: {props: {volumes: timelineVolumes(longSample().binder, chapterIndex(longSample().chapters)), total: 120, attentionCount: 2}, model: {lens: "volume", attention: false, query: "", volume: null}}},
        ],
        load: async () => (await import("./ForeshadowToolbarFixture.vue")).default,
    }),
    defineLabFixture<typeof GoalGroup>({
        component: "GoalGroup",
        scenes: [
            {id: "sample", label: "瞒着别人、打架、因为、停滞、达成，态度里一条还没归纳", input: {props: {goals, attitudes, names}}},
            {id: "goals-only", label: "只有目标", input: {props: {goals: goals.slice(0, 1), attitudes: [], names}}},
            {id: "sample-english", label: "英文界面", input: {props: {goals, attitudes, names}}},
        ],
        load: async () => (await import("./GoalGroupFixture.vue")).default,
    }),
    defineLabFixture<typeof ReadFailure>({
        component: "ReadFailure",
        scenes: [
            {id: "thrown", label: "取数出错：写服务给的说明", input: {props: {failure: {code: "external-failed", detail: "剧情插件还没启动"}}}},
            {id: "line", label: "这条线读不到", input: {props: {failure: {code: "line-not-found"}}}},
            {id: "not-found", label: "找不到这个条目", input: {props: {failure: {code: "not-found", detail: {code: "not-found"}}}}},
            {id: "thrown-english", label: "英文界面", input: {props: {failure: {code: "external-failed", detail: "The plot plugin has not started"}}}},
        ],
        load: async () => (await import("./ReadFailureFixture.vue")).default,
    }),
    ...beatFixtures,
];
