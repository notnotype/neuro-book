import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type DecisionsPage from "nbook/plugins/plot/web/components/DecisionsPage.vue";
import type SecretsMatrix from "nbook/plugins/plot/web/components/SecretsMatrix.vue";
import type SecretsPage from "nbook/plugins/plot/web/components/SecretsPage.vue";
import type PeoplePicker from "nbook/plugins/plot/web/components/PeoplePicker.vue";
import type ForeshadowBoard from "nbook/plugins/plot/web/components/ForeshadowBoard.vue";
import type ForeshadowTimeline from "nbook/plugins/plot/web/components/ForeshadowTimeline.vue";
import type ForeshadowToolbar from "nbook/plugins/plot/web/components/ForeshadowToolbar.vue";
import {timelineGroups, timelineLane, timelineVolumes} from "nbook/plugins/plot/web/foreshadow-timeline";
import {chapterIndex} from "nbook/plugins/plot/web/labels";
import type GoalGroup from "nbook/plugins/plot/web/components/GoalGroup.vue";
import type HubBar from "nbook/plugins/plot/web/components/HubBar.vue";
import type PlotNavView from "nbook/plugins/plot/web/components/PlotNavView.vue";
import type {AuditStats} from "nbook/plugins/plot/web/nav-items";
import {TIMELINE_PAGE} from "nbook/plugins/plot/shared/sidebar";
import type KnowingMark from "nbook/plugins/plot/web/components/KnowingMark.vue";
import type ReadFailure from "nbook/plugins/plot/web/components/ReadFailure.vue";
import type SplitSettingsPage from "nbook/plugins/plot/web/components/settings/SplitSettingsPage.vue";
import {splitSettings} from "nbook/plugins/plot/shared/split-settings";
import {plotCatalogs} from "nbook/plugins/plot/web/text";
import type {SplitModels} from "nbook/plugins/plot/web/split-models";
import type {SettingsPageSubject} from "nbook/plugins/settings/web/lab/page-fixture";
import type {SettingDefinition} from "nbook/shared/settings";

import {beatFixtures} from "./beats.scenes";
import type {BeatPartOf} from "./beat-fixtures";
import {longSample, thousandSample} from "./foreshadow-sample";
import type {ForeshadowSample} from "./foreshadow-sample";
import {timelineFixtures} from "./timeline.scenes";
import {attitudes, candidates, goals, names, people, rows} from "./tables-sample";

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

/** “剧情”分节的数：写了一段时间的长篇，有冲突、有超期。 */
const auditStats: AuditStats = {
    timeline: {nodes: 36, beats: 39, conflicts: 2},
    ledger: {unpaid: 12, silent: 3, all: 18},
    secrets: {all: 7, misbelieves: 2},
    decisions: {pending: 5, overdue: 1, decided: 9},
    goals: {active: 14},
};
const noStats: AuditStats = {timeline: null, ledger: null, secrets: null, decisions: null, goals: null};

/** 剧情侧的几个零件（plot 插件，docs/specs/plot/author-ui.md 输出 1、8、12、14）：场景用带剧情数据的星瑕样本里的样子手写。 */
/** 章节编排入口上的小图：五章，前两章写了大半。 */
const arrangeSample = {chapters: 5, columns: [{beats: 13, written: 9}, {beats: 12, written: 10}, {beats: 2, written: 0}, {beats: 2, written: 0}, {beats: 1, written: 0}]};

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof SecretsMatrix>({
        component: "SecretsMatrix",
        scenes: [
            {id: "sample", label: "按主体分组：知道、信错了、忘了、读者从哪一段起、计划与决策", input: {props: {rows, people, names, now: 3}}},
            {id: "interactive", label: "能改：格子是按钮，从目标表跳过来的一行亮着", input: {props: {rows, people, names, now: 3, interactive: true, highlight: "k3"}}},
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
            {id: "drawer", label: "打开抽屉：伏笔属性（主层 + 节点编排入口卡）", input: board()},
            {id: "drawer-node", label: "打开抽屉：点珠子进节点编排子层（带返回头）", input: board()},
            {id: "drawer-add-node", label: "打开抽屉：新建节点（节点挂载 ChoiceGroup）", input: board()},
            {id: "unplaced", label: "待排构想浮笺展开", input: board()},
            {id: "create", label: "新建伏笔窗口（重要程度与落点 ChoiceGroup）", input: board()},
            {id: "create-no-chapters", label: "新建伏笔窗口：无章节时排入章节停用", input: board({}, {chapters: [], binder: [], rows: []})},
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
            {id: "sample", label: "瞒着别人、打架、因为、停滞、达成，态度里一条还没归纳", input: {props: {holder: "xia", goals, attitudes, names}}},
            {id: "interactive", label: "能改：右边有编辑，从冲突跳过来的一行亮着", input: {props: {holder: "xia", goals, attitudes, names, interactive: true, highlight: "g1"}}},
            {id: "collapsed", label: "收起", input: {props: {holder: "xia", goals, attitudes, names, collapsed: true}}},
            {id: "goals-only", label: "只有目标", input: {props: {holder: "xia", goals: goals.slice(0, 1), attitudes: [], names}}},
            {id: "sample-english", label: "英文界面", input: {props: {holder: "xia", goals, attitudes, names}}},
        ],
        load: async () => (await import("./GoalGroupFixture.vue")).default,
    }),
    defineLabFixture<typeof KnowingMark>({
        component: "KnowingMark",
        scenes: [
            {id: "knows", label: "知道", input: {props: {degree: "knows", label: "知道"}}},
            {id: "misbelieves", label: "信错了", input: {props: {degree: "misbelieves", label: "信错了"}}},
            {id: "suspects", label: "怀疑", input: {props: {degree: "suspects", label: "怀疑"}}},
            {id: "forgot", label: "忘了", input: {props: {degree: "forgot", label: "忘了"}}},
            {id: "none", label: "没听过", input: {props: {degree: "none", label: "不知道"}}},
            {id: "quiet-english", label: "跟着小字走，英文", input: {props: {degree: "misbelieves", label: "Believes something false", quiet: true}}},
        ],
        load: async () => (await import("./KnowingMarkFixture.vue")).default,
    }),
    defineLabFixture<typeof PlotNavView>({
        component: "PlotNavView",
        scenes: [
            {id: "sample", label: "有数：时间冲突与超期的待定是警告色，时间轴是当前页", input: {props: {stats: auditStats, arrange: arrangeSample, bound: true, activePage: TIMELINE_PAGE}}},
            {id: "loose", label: "时间轴一拍都没落格，没有要处理的", input: {props: {stats: {...auditStats, timeline: {nodes: 0, beats: 39, conflicts: 0}, decisions: {pending: 5, overdue: 0, decided: 9}}, bound: true, activePage: ""}}},
            {id: "empty", label: "新书：都写说明句，不画 0", input: {props: {stats: noStats, bound: true, activePage: ""}}},
            {id: "unbound", label: "没有打开作品", input: {props: {stats: noStats, bound: false, activePage: ""}}},
            {id: "sample-english", label: "英文界面", input: {props: {stats: auditStats, bound: true, activePage: TIMELINE_PAGE}}},
        ],
        load: async () => (await import("./PlotNavViewFixture.vue")).default,
    }),
    defineLabFixture<typeof HubBar>({
        component: "HubBar",
        scenes: [
            {id: "sample", label: "左边一组筛选，右边一颗主按钮", input: {props: {label: "知情表"}}},
            {id: "long-english", label: "英文，放不下时换行", input: {props: {label: "Who knows"}}},
        ],
        load: async () => (await import("./HubBarFixture.vue")).default,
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
    defineLabFixture<BeatPartOf<typeof SecretsPage, "reads" | "client" | "state" | "open" | "newEntry" | "reveal" | "hub">>({
        component: "SecretsPage",
        noInput: "读取服务与页面状态由夹具从星瑕样本构建",
        scenes: [
            {id: "sample", label: "知情矩阵与单行筛选（0 条分段自动隐藏）"},
            {id: "all-segments", label: "四段均有数据（窄屏超出收进“更多”）"},
            {id: "popover-reveal", label: "计划格浮层首屏：新建揭示与待定子层入口"},
            {id: "popover-decision", label: "计划格浮层子层：挂接待定决策（带返回头）"},
            {id: "popover-cell", label: "角色知情格浮层：编辑知情程度"},
            {id: "empty", label: "还没有秘密"},
            {id: "sample-english", label: "英文界面"},
        ],
        load: async () => (await import("./SecretsPageFixture.vue")).default,
    }),
    defineLabFixture<BeatPartOf<typeof DecisionsPage, "reads" | "client" | "state" | "open" | "hub">>({
        component: "DecisionsPage",
        noInput: "读取服务与页面状态由夹具从星瑕样本构建",
        scenes: [
            {id: "sample", label: "待定、已定与已结束单行筛选（可即时搜索）"},
            {id: "no-closed", label: "无已结束项（0 条分段自动隐藏）"},
            {id: "decided", label: "已定约束列表"},
            {id: "popover-decide", label: "拍板浮层首屏：主动作定案与次级子层入口"},
            {id: "popover-drop", label: "拍板浮层子层：放弃待定（带返回头）"},
            {id: "popover-supersede", label: "已定浮层子层：新决策取代（带返回头）"},
            {id: "create", label: "新建待定浮动窗口"},
            {id: "empty", label: "还没有待定与约束"},
            {id: "sample-english", label: "英文界面"},
        ],
        load: async () => (await import("./DecisionsPageFixture.vue")).default,
    }),
    defineLabFixture<BeatPartOf<SettingsPageSubject<typeof SplitSettingsPage>, "models">>({
        component: "SplitSettingsPage",
        noInput: "设置页从配置服务与模型状态读值，没有可登记的 JSON 输入",
        scenes: [
            {id: "default", label: "跟随主力模型"},
            {id: "english", label: "英文界面"},
        ],
        load: async () => {
            const [{createSettingsPageFixture}, {defineComponent, h, shallowRef}, {default: SplitSettingsPageView}] = await Promise.all([
                import("nbook/plugins/settings/web/lab/page-fixture"),
                import("vue"),
                import("nbook/plugins/plot/web/components/settings/SplitSettingsPage.vue"),
            ]);
            const models: SplitModels = {
                snapshot: shallowRef(null),
                rows: shallowRef({rows: [], lookup: new Map()}),
                failed: shallowRef(false),
                start: () => undefined,
                dispose: () => undefined,
            };
            const Page = defineComponent({
                name: "SplitSettingsPageLabWrapper",
                inheritAttrs: false,
                setup: (_props, {attrs}) => () => h(SplitSettingsPageView, {...attrs, models, openRole: () => undefined} as never),
            });
            return createSettingsPageFixture(Page, {
                plugin: "nbook.plot",
                catalogs: plotCatalogs,
                settings: Object.values(splitSettings.settings) as ReadonlyArray<SettingDefinition<unknown>>,
            });
        },
    }),
    ...beatFixtures,
    ...timelineFixtures,
];
