import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type EntryPage from "nbook/plugins/canon/web/components/entry-page/EntryPage.vue";
import type Bookplate from "nbook/plugins/canon/web/components/entry-page/Bookplate.vue";
import type EntryRail from "nbook/plugins/canon/web/components/entry-page/EntryRail.vue";
import type TelemetryBand from "nbook/plugins/canon/web/components/entry-page/TelemetryBand.vue";
import type TimeCapsule from "nbook/plugins/canon/web/components/entry-page/TimeCapsule.vue";
import type ComponentChecklist from "nbook/plugins/canon/web/components/entry-page/ComponentChecklist.vue";
import type EntryPropertiesDialog from "nbook/plugins/canon/web/components/entry-page/EntryPropertiesDialog.vue";
import type ViewPointPicker from "nbook/plugins/canon/web/components/entry-page/ViewPointPicker.vue";
import type EntryCompare from "nbook/plugins/canon/web/components/entry-page/EntryCompare.vue";
import type TimelineBand from "nbook/plugins/canon/web/components/entry-page/TimelineBand.vue";
import type PageNotices from "nbook/plugins/canon/web/components/entry-page/PageNotices.vue";
import type WorldStatus from "nbook/plugins/canon/web/components/entry-page/WorldStatus.vue";

const value = (path: string, label: string, display: string, extra: Record<string, unknown> = {}) => ({path, entry: null, label, raw: display, display, ...extra});
const chapters = [{chapter: "1", index: 1, title: "雨夜的来客", start: "1:start", end: "1:end"}, {chapter: "2", index: 2, title: null, start: "2:start", end: "2:end"}];
const tabs = [
    {value: "data:character", label: "人物", iconClass: "i-lucide-user-round", segment: "own" as const, removable: true, looks: true},
    {value: "text", label: "文字", iconClass: "i-lucide-file-text", segment: "own" as const},
    {value: "data:panel", label: "数值", iconClass: "i-lucide-gauge", segment: "own" as const, removable: true, looks: true},
    {value: "plot", label: "涉及情节", iconClass: "i-lucide-git-commit-horizontal", segment: "view" as const, count: 4},
];
const entryLineOptions = [
    {id: "main", name: null, depth: 0},
    {id: "l1", name: "重来的那个晚上", depth: 1},
    {id: "l2", name: "旧钟楼失火之前", depth: 1},
];
const entryLooks = [
    {value: "card", label: "用户", iconClass: "i-lucide-layout-panel-top"},
    {value: "agent", label: "AI", iconClass: "i-lucide-bot"},
    {value: "raw", label: "原始", iconClass: "i-lucide-braces"},
];
const page = {props: {status: "normal" as const, name: "星瑕", summary: "第三魔法学院一年级，靠打工交学费", sameAs: null, chapters, tabs, kind: "人物", appears: "一开始就在"}, model: {position: "2:end", planned: false, tab: "text"}};

const cell = (key: string, label: string, kind: "gauge" | "pips" | "number" | "text", shown: string, extra: Record<string, unknown> = {}) => ({key, label, kind, value: shown, suffix: "", sub: "", ratio: null, filled: 0, total: 0, amount: null, path: key, ...extra});
const panelCells = [
    cell("panel.mana", "魔力", "gauge", "760", {suffix: "/ 1,080", ratio: 0.7, amount: 760}),
    cell("panel.rewind", "回溯次数", "pips", "2", {suffix: "/ 3", filled: 2, total: 3, amount: 2}),
    cell("panel.money", "存款", "number", "24,500", {suffix: "联邦币", amount: 24500}),
    cell("character.现在的状态", "处境", "text", "左腕旧伤发作，把门反锁着", {sub: "旧钟楼"}),
];
const moodCells = [
    cell("attitude.态度", "现在的态度", "text", "粘着哥哥，不肯说在学院里被欺负的事"),
    cell("character.现在在哪", "现在在哪", "text", "星家"),
    cell("attitude.目标", "目标", "text", "学会做布丁"),
];
const change = (before: string, delta: string, trend: "up" | "down" | "none", ratio: number | null = null, filled = 0) => ({before, delta, trend, ratio, filled});
const panelChanges = {"panel.mana": change("1,000", "−240", "down", 0.92), "panel.rewind": change("3", "−1", "down", 1, 3), "panel.money": change("7,200", "+17,300", "up")};

/** 条目页外壳的组件（docs/specs/canon/author-ui.md）：场景用星瑕样本里的样子手写。 */
export const fixtures: LabFixture[] = [
    defineLabFixture<typeof EntryPage>({
        component: "EntryPage",
        scenes: [
            {id: "sample", label: "页头与分页", input: page},
            {id: "same-as", label: "马甲、还没出场、选过的章不在了", input: {props: {...page.props, name: "哥哥", summary: "星瑕扮成的男生", sameAs: {id: "xingxia", name: "星瑕"}, notAppeared: true, positionGone: true}, model: {...page.model, position: "1:end"}}},
            {id: "read-only", label: "世界只读", input: {props: {...page.props, readOnly: "不确定世界里写进去了什么，先不能写"}, model: page.model}},
            {id: "loading", label: "读取中", input: {props: {status: "loading" as const}, model: {position: "", planned: false, tab: ""}}},
            {id: "failed", label: "读取失败", input: {props: {status: "failed" as const}, model: {position: "", planned: false, tab: ""}}},
            {id: "missing", label: "找不到", input: {props: {status: "missing" as const}, model: {position: "", planned: false, tab: ""}}},
            {id: "deleted", label: "已删除", input: {props: {status: "deleted" as const, name: "旧设定"}, model: {position: "", planned: false, tab: ""}}},
            {id: "editable", label: "页头可编辑：改名字、简介、别名，更多里有条目属性", input: {props: {...page.props, editable: true, aliases: ["小瑕", "夜王"]}, model: {...page.model, tab: "data:character"}}},
            {id: "editable-blocked", label: "页头可编辑但算着计划：入口禁用", input: {props: {...page.props, editable: true, editReason: "先不算计划", aliases: ["小瑕"]}, model: {...page.model, planned: true}}},
            {id: "deleted-restorable", label: "已删除、可以恢复", input: {props: {status: "deleted" as const, name: "旧设定", editable: true}, model: {position: "", planned: false, tab: ""}}},
            {id: "blank", label: "刚新建的普通条目：没有简介、别名、种类，没有章（右栏写“未定”与“一开始就在”）", input: {props: {status: "normal" as const, name: "新条目", summary: "", sameAs: null, chapters: [], tabs: tabs.filter((item) => item.value === "text"), kind: "", appears: "一开始就在", editable: true}, model: {position: "", planned: false, tab: "text"}}},
            {id: "portrait", label: "有立绘：藏书票里画图", input: {props: {...page.props, editable: true, aliases: ["小瑕", "夜王"], summary: "前蓝星最强的魔法少女，隐退后以哥哥的样子把妹妹接回家住，魔力还没恢复到能变身的程度", appears: "第 2 章开头", portrait: {path: "插图/星瑕-立绘.png", alt: "星瑕的立绘"}, plateAction: "open" as const}, model: page.model}},
            {id: "sheet", label: "人物的档案头：单字藏书票、四格仪带、时光胶囊与双章对比", input: {props: {...page.props, editable: true, aliases: ["小瑕", "夜王"], plateAction: "add" as const, cells: panelCells, changeCount: 5, canCompare: true}, model: page.model}},
            {id: "sheet-compare", label: "双章对比：仪带叠着基准那一侧", input: {props: {...page.props, cells: panelCells, cellChanges: panelChanges, changeCount: 5, canCompare: true}, model: {...page.model, comparing: true}}},
            {id: "editable-english", label: "页头可编辑（英文界面）", input: {props: {...page.props, editable: true, aliases: ["Xia"]}, model: page.model}},
            {id: "looks", label: "档案头、世界线视角下拉与轻轨无底槽看法切换", input: {props: {...page.props, editable: true, aliases: ["小瑕", "夜王"], cells: panelCells, changeCount: 5, canCompare: true, canPlan: true, lineOptions: entryLineOptions, resolvedLine: "main", looks: entryLooks}, model: {...page.model, tab: "data:character", look: "card", line: ""}}},
        ],
        load: async () => (await import("./EntryPageFixture.vue")).default,
    }),
    defineLabFixture<typeof Bookplate>({
        component: "Bookplate",
        scenes: [
            {id: "person", label: "没有图的人物：单字与“人”印，悬停浮出“上传立绘”", input: {props: {name: "星瑕", kind: "人物", action: "add" as const}}},
            {id: "place", label: "地点", input: {props: {name: "星家", kind: "地点"}}},
            {id: "org", label: "组织", input: {props: {name: "对策委员会", kind: "组织"}}},
            {id: "image", label: "有图：点了看图", input: {props: {name: "星瑕", kind: "人物", action: "open" as const, portrait: {path: "插图/星瑕-立绘.png", alt: "星瑕的立绘"}}}},
            {id: "blocked", label: "现在加不了", input: {props: {name: "星瑕", kind: "人物", action: "add" as const, reason: "世界只读"}}},
            {id: "sample-english", label: "英文名字与界面", input: {props: {name: "Xia", kind: "Person", action: "add" as const}}},
        ],
        load: async () => (await import("./BookplateFixture.vue")).default,
    }),
    defineLabFixture<typeof TelemetryBand>({
        component: "TelemetryBand",
        scenes: [
            {id: "panel", label: "有数值的人物：刻度条、次数点、货币与处境", input: {props: {cells: panelCells, open: "panel.money"}}},
            {id: "compare", label: "双章对比：幽灵刻度、用掉的次数点与差额", input: {props: {cells: panelCells, changes: panelChanges}}},
            {id: "mood", label: "没有数值的人物：态度、所在、目标", input: {props: {cells: moodCells}}},
            {id: "one", label: "只有一项有值", input: {props: {cells: moodCells.slice(1, 2)}}},
            {id: "panel-english", label: "英文、较长的标签与单位", input: {props: {cells: [cell("panel.mana", "Arcane reserve remaining", "gauge", "12,760", {suffix: "/ 18,080", ratio: 0.7}), cell("panel.rewind", "Rewinds", "pips", "2", {suffix: "/ 8", filled: 2, total: 8}), cell("panel.money", "Savings", "number", "24,500", {suffix: "federation credits"}), cell("person.where", "Whereabouts", "text", "The attic of the old clock tower in the south district")]}}},
        ],
        load: async () => (await import("./TelemetryBandFixture.vue")).default,
    }),
    defineLabFixture<typeof TimeCapsule>({
        component: "TimeCapsule",
        scenes: (() => {
            const lineOptions = [{id: "main", name: null, depth: 0}, {id: "l1", name: "重来的那个晚上", depth: 1}];
            const base = {chapters, controls: "lab-time", changes: 5, resolvedLine: "main"};
            return [
                {id: "sample", label: "第 2 章：下一章不可用", input: {props: base, model: {position: "2:end", open: false}}},
                {id: "open", label: "展开着", input: {props: base, model: {position: "1:end", open: true}}},
                {id: "initial", label: "在最初", input: {props: base, model: {position: "initial", open: false}}},
                {id: "branch", label: "看着一条分支线，还没出场", input: {props: {...base, lineOptions, line: "l1", notAppeared: true}, model: {position: "2:end", open: false}}},
                {id: "locked", label: "有没提交的主文字：两边不可用", input: {props: {...base, locked: "先提交或放弃正在写的主文字"}, model: {position: "1:end", open: false}}},
                {id: "sample-english", label: "英文、长线名", input: {props: {...base, lineOptions: [lineOptions[0]!, {id: "l1", name: "The Night Everything Was Undone Again", depth: 1}], line: "l1"}, model: {position: "2:end", open: false}}},
            ];
        })(),
        load: async () => (await import("./TimeCapsuleFixture.vue")).default,
    }),
    defineLabFixture<typeof EntryRail>({
        component: "EntryRail",
        scenes: (() => {
            const many = [
                {value: "all", label: "全部模块", iconClass: "i-lucide-layout-dashboard", segment: "own" as const},
                {value: "data:character", label: "人物", iconClass: "i-lucide-user-round", segment: "own" as const, removable: true},
                {value: "data:look", label: "形象", iconClass: "i-lucide-shirt", segment: "own" as const, removable: true},
                {value: "text", label: "文字", iconClass: "i-lucide-file-text", segment: "own" as const},
                {value: "data:panel", label: "数值", iconClass: "i-lucide-gauge", segment: "own" as const, removable: true},
                {value: "data:knowing", label: "知道什么", iconClass: "i-lucide-key-round", segment: "own" as const, removable: true},
                {value: "data:attitude", label: "目标与态度", iconClass: "i-lucide-target", segment: "own" as const, removable: true},
                {value: "data:realm", label: "境界", iconClass: "i-lucide-mountain", segment: "own" as const, removable: true},
                {value: "extra:experience", label: "经历", iconClass: "i-lucide-footprints", segment: "view" as const},
                {value: "plot", label: "涉及情节", iconClass: "i-lucide-git-commit-horizontal", segment: "view" as const, count: 12},
            ];
            const looks = entryLooks;
            const englishLooks = [
                {value: "card", label: "Reader", iconClass: "i-lucide-layout-panel-top"},
                {value: "agent", label: "AI", iconClass: "i-lucide-bot"},
                {value: "raw", label: "Raw", iconClass: "i-lucide-braces"},
            ];
            const menu = [{id: "properties", label: "条目属性…", iconClass: "i-lucide-sliders-horizontal"}, {id: "delete", label: "删除条目", iconClass: "i-lucide-trash-2", tone: "danger" as const}];
            const base = {tabs: many, panelId: "lab-panel", canManage: true, menu, looks};
            return [
                {id: "sample", label: "十个分页：放不下时横滑", input: {props: base, model: {modelValue: "all", look: "card"}}},
                {id: "few", label: "两个分页，这一页没有看法", input: {props: {...base, tabs: many.slice(2, 4), looks: []}, model: {modelValue: "text", look: ""}}},
                {id: "blocked", label: "写不了：管理模块不可用", input: {props: {...base, reason: "世界只读"}, model: {modelValue: "data:panel", look: "raw"}}},
                {id: "sample-english", label: "英文界面", input: {props: {...base, tabs: [{...many[0]!, label: "All modules"}, {...many[1]!, label: "Person"}, {...many[6]!, label: "Goals and attitudes"}, {...many[9]!, label: "Related plot"}], looks: englishLooks}, model: {modelValue: "all", look: "card"}}},
            ];
        })(),
        load: async () => (await import("./EntryRailFixture.vue")).default,
    }),
    ...(() => {
        type Group = "canon" | "plot" | "other";
        const item = (value: string, label: string, iconClass: string, group: Group, extra: {kinds?: string[]; present?: boolean; restore?: boolean} = {}) => ({value, label, iconClass, group, kinds: extra.kinds ?? [], present: extra.present ?? false, restore: extra.restore ?? false});
        const PERSON = ["人物"];
        // 人物条目：人物、形象已经有了，数值去掉过；适用于人物的排在最前。
        const person = [
            item("nbook.canon.person", "人物", "i-lucide-user-round", "canon", {kinds: PERSON, present: true}),
            item("nbook.canon.look", "形象", "i-lucide-shirt", "canon", {kinds: PERSON, present: true}),
            item("nbook.canon.skills", "技能", "i-lucide-sparkles", "canon", {kinds: PERSON}),
            item("nbook.canon.panel", "数值", "i-lucide-gauge", "canon", {restore: true}),
            item("nbook.canon.inventory", "物品栏", "i-lucide-backpack", "canon"),
            item("nbook.canon.place", "地点", "i-lucide-map-pin", "canon"),
            item("nbook.canon.rel", "关系", "i-lucide-users-round", "canon", {kinds: PERSON}),
            item("nbook.plot.knowing", "知道什么", "i-lucide-key-round", "plot", {kinds: PERSON}),
            item("a.test.badge", "徽章", "i-lucide-award", "other"),
        ];
        const presets = [
            {id: "basic", label: "基本", components: ["nbook.canon.person", "nbook.canon.look"]},
            {id: "main", label: "主要角色", components: ["nbook.canon.person", "nbook.canon.look", "nbook.canon.panel", "nbook.canon.rel", "nbook.plot.knowing"]},
        ];
        // 三十多个类型：列表封顶，在里面滚，搜索框与模板留在上面。
        const many = [
            ...person,
            ...[["关系", "i-lucide-users"], ["组织架构", "i-lucide-network"], ["势力范围", "i-lucide-flag"], ["地理", "i-lucide-mountain"], ["气候", "i-lucide-cloud-sun"], ["历史", "i-lucide-scroll"], ["货币", "i-lucide-coins"], ["魔法体系", "i-lucide-wand-sparkles"], ["咒语", "i-lucide-book-open"], ["契约", "i-lucide-file-signature"], ["职业", "i-lucide-briefcase"], ["称号", "i-lucide-crown"], ["病症", "i-lucide-heart-pulse"], ["饮食", "i-lucide-utensils"], ["服饰规范", "i-lucide-shirt"], ["节日", "i-lucide-party-popper"], ["语言", "i-lucide-languages"]].map(([label, icon], index) => item(`nbook.canon.extra${String(index)}`, label!, icon!, "canon")),
            ...[["伏笔", "i-lucide-bookmark"], ["秘密", "i-lucide-lock"], ["誓言", "i-lucide-hand"]].map(([label, icon], index) => item(`nbook.plot.extra${String(index)}`, label!, icon!, "plot")),
            ...[["好感度", "i-lucide-heart"], ["战斗力", "i-lucide-swords"], ["日程", "i-lucide-calendar"], ["相册", "i-lucide-images"]].map(([label, icon], index) => item(`a.test.extra${String(index)}`, label!, icon!, "other")),
        ];
        const english = [
            item("nbook.canon.person", "Person", "i-lucide-user-round", "canon", {kinds: ["Person"], present: true}),
            item("nbook.canon.skills", "Skills", "i-lucide-sparkles", "canon", {kinds: ["Person"]}),
            item("nbook.canon.panel", "Stats", "i-lucide-gauge", "canon", {restore: true}),
            item("nbook.canon.inventory", "Inventory", "i-lucide-backpack", "canon"),
            item("nbook.plot.knowing", "What they know", "i-lucide-key-round", "plot", {kinds: ["Person"]}),
            item("a.test.badge", "Badges", "i-lucide-award", "other"),
        ];
        const englishPresets = [{id: "main", label: "Main character", components: ["nbook.canon.person", "nbook.canon.panel", "nbook.plot.knowing"]}];
        return [
            defineLabFixture<typeof ComponentChecklist>({
                component: "ComponentChecklist",
                scenes: [
                    {id: "person", label: "人物条目：模板一排，适用的在最前，已添加的勾着，去掉过的写“恢复”", input: {props: {items: person, kind: "人物", presets}, model: {modelValue: []}}},
                    {id: "checked", label: "勾了两个模块", input: {props: {items: person, kind: "人物", presets}, model: {modelValue: ["nbook.canon.skills", "nbook.plot.knowing"]}}},
                    {id: "no-kind", label: "没有种类：没有“适用于”与模板", input: {props: {items: person, kind: ""}, model: {modelValue: []}}},
                    {id: "many", label: "三十多个模块：列表封顶、在里面滚", input: {props: {items: many, kind: "人物", presets, maxHeight: "22rem"}, model: {modelValue: []}}},
                    {id: "person-english", label: "英文界面", input: {props: {items: english, kind: "Person", presets: englishPresets}, model: {modelValue: []}}},
                ],
                load: async () => (await import("./ComponentChecklistFixture.vue")).default,
            }),
            (() => {
                const from = {parent: "e2", parentName: "学院", folder: "人物", kind: "人物", order: "keep" as const, appears: null, sameAs: null, sameAsName: ""};
                const base = {entry: {id: "e1", name: "星瑕"}, from, items: person, kindPresets: {人物: presets}, kinds: ["人物", "组织", "地点", "物品", "物种"], chapters: [{id: "1", index: 1}, {id: "2", index: 2}]};
                const draft = (extra: Record<string, unknown> = {}) => ({place: {...from, ...((extra.place as object | undefined) ?? {})}, adding: (extra.adding as string[] | undefined) ?? [], removing: (extra.removing as string[] | undefined) ?? []});
                return defineLabFixture<typeof EntryPropertiesDialog>({
                    component: "EntryPropertiesDialog",
                    scenes: [
                        {id: "person", label: "人物条目：刚打开，人物、形象已有，数值去掉过", input: {props: base, model: {open: true, draft: draft()}}},
                        {id: "changed", label: "加技能、物品栏，去掉形象；页脚写这次会改什么", input: {props: base, model: {open: true, draft: draft({adding: ["nbook.canon.skills", "nbook.canon.inventory"], removing: ["nbook.canon.look"]})}}},
                        {id: "kind", label: "种类改成组织、上级改成无：模板与“适用于”跟着换；“在设定里的位置”一段每次打开都收起，这里也是收起的", input: {props: {...base, focus: "kind" as const}, model: {open: true, draft: draft({place: {kind: "组织", parent: null, parentName: ""}})}}},
                        {id: "modules", label: "从“＋”打开：焦点在模块的搜索框（窄时先看“模块”）", input: {props: {...base, focus: "modules" as const}, model: {open: true, draft: draft()}}},
                        {id: "saving", label: "保存中：按钮不可用、不能关", input: {props: {...base, saving: true}, model: {open: true, draft: draft({adding: ["nbook.canon.skills"], removing: ["nbook.canon.look"]})}}},
                        {id: "failed", label: "保存被拒：别处已经加上了其中一个模块", input: {props: {...base, error: "“技能”模块已经加上了"}, model: {open: true, draft: draft({adding: ["nbook.canon.skills"]})}}},
                        {id: "english", label: "英文界面", input: {props: {...base, entry: {id: "e1", name: "Xia"}, items: english, kindPresets: {Person: englishPresets}, kinds: ["Person", "Group"], from: {...from, kind: "Person", folder: "People", parentName: "Academy"}}, model: {open: true, draft: {place: {...from, kind: "Person", folder: "People", parentName: "Academy"}, adding: ["nbook.canon.skills"], removing: []}}}},
                    ],
                    load: async () => (await import("./EntryPropertiesDialogFixture.vue")).default,
                });
            })(),
        ];
    })(),
    defineLabFixture<typeof ViewPointPicker>({
        component: "ViewPointPicker",
        scenes: (() => {
            const titles = ["雨夜的来客", "妹妹的布丁", "学院开学", "旧校舍的钟", "第一次变身", "对策委员会", "哥哥的秘密", "失物招领", "夏日祭", "回不去的那天", "星瑕的信", "雨停以后"];
            const chapterOf = (n: number, title: string | null) => ({chapter: `c${String(n)}`, index: n, title, start: `c${String(n)}:start`, end: `c${String(n)}:end`});
            const three = [chapterOf(1, "好哥哥真难当"), chapterOf(2, "用钱说话"), chapterOf(3, null)];
            const many = Array.from({length: 60}, (_, index) => chapterOf(index + 1, titles[index % titles.length]!));
            const lines = [{id: "main", name: null, depth: 0}, {id: "l1", name: "重来的那个晚上", depth: 1}, {id: "l2", name: "梦里的那一天", depth: 2}];
            const english = [chapterOf(1, "The Visitor on a Rainy Night"), chapterOf(12, "The Long Road Home Begins")];
            return [
                {id: "sample", label: "第 3 章末尾，有分支线与计划", input: {props: {chapters: three, canPlan: true, lineOptions: lines, resolvedLine: "main"}, model: {position: "c3:end", planned: false, line: ""}}},
                {id: "main-only", label: "只有主线：不提线", input: {props: {chapters: three, canPlan: true}, model: {position: "c3:end", planned: false, line: ""}}},
                {id: "pinned", label: "固定看一条分支线", input: {props: {chapters: three, lineOptions: lines, resolvedLine: "l1"}, model: {position: "c2:end", planned: false, line: "l1"}}},
                {id: "many", label: "60 章：菜单里能搜、滚到当前章", input: {props: {chapters: many, canPlan: true, lineOptions: lines, resolvedLine: "main"}, model: {position: "c37:end", planned: false, line: ""}}},
                {id: "initial", label: "在“最初”：往前一步不可用", input: {props: {chapters: three}, model: {position: "initial", planned: false, line: ""}}},
                {id: "not-appeared", label: "到这里还没出场", input: {props: {chapters: three, notAppeared: true}, model: {position: "c1:end", planned: false, line: ""}}},
                {id: "gone", label: "原来选的那一章不在了", input: {props: {chapters: three, positionGone: true}, model: {position: "c3:end", planned: false, line: ""}}},
                {id: "locked", label: "有没提交的主文字：锁着", input: {props: {chapters: three, canPlan: true, lineOptions: lines, resolvedLine: "main", locked: "先提交或放弃正在写的主文字"}, model: {position: "c3:end", planned: true, line: ""}}},
                {id: "only-plans", label: "空作品里只有计划", input: {props: {chapters: [], canPlan: true}, model: {position: "initial", planned: false, line: ""}}},
                // 英文、长线名、还没出场：标记与结论截断，390 宽不撑出横向滚动。
                {id: "long-title-english", label: "英文、长线名、还没出场", input: {props: {chapters: english, notAppeared: true, lineOptions: [{id: "main", name: null, depth: 0}, {id: "l9", name: "The Night Everything Was Undone Again", depth: 1}], resolvedLine: "l9"}, model: {position: "c12:end", planned: false, line: "l9"}}},
            ];
        })(),
        load: async () => (await import("./ViewPointPickerFixture.vue")).default,
    }),
    defineLabFixture<typeof TimelineBand>({
        component: "TimelineBand",
        scenes: (() => {
            type Node = {value: string; chapter: string | null; label: string; note: string; count: number; planned: boolean; volume: number};
            const at = (index: number, count: number, note = "", volume = -1, planned = false): Node => ({value: `c${String(index)}:end`, chapter: `c${String(index)}`, label: `第 ${String(index)} 章`, note, count, planned, volume});
            const initial: Node = {value: "initial", chapter: null, label: "最初", note: "", count: 0, planned: false, volume: -1};
            const notes: Record<number, string> = {8: "钟楼停摆", 28: "拆穿假印泥", 42: "重开主钟"};
            const marks = [1, 3, 5, 8, 10, 12, 15, 19, 22, 25, 28, 31, 34, 36, 38, 40, 42];
            const volumeOf = (index: number): number => (index <= 15 ? 0 : index <= 31 ? 1 : 2);
            const long = [initial, ...marks.map((index) => at(index, index === 28 ? 10 : index === 8 ? 6 : index === 42 ? 4 : 1, notes[index] ?? "", volumeOf(index)))];
            const planned = [...long, ...[48, 55, 60, 74].map((index) => at(index, 1, index === 48 ? "夜探渡口茶棚" : "", 2, true))];
            const volumes = [{title: "卷一", first: "c1:end"}, {title: "卷二", first: "c19:end"}, {title: "卷三", first: "c34:end"}];
            const english = [{...initial, label: "Initial"}, ...[3, 12, 27].map((index) => ({...at(index, 2, "The clock tower stopped ringing at midnight"), label: `Chapter ${String(index)}`}))];
            return [
                {id: "sample", label: "长篇：18 个变动节点、三卷，选着第 42 章", input: {props: {nodes: long, volumes}, model: {modelValue: "c42:end"}}},
                {id: "compare", label: "双章对比：基准第 12 章、对照第 28 章，中间一段连着", input: {props: {nodes: long, volumes, base: "c12:end"}, model: {modelValue: "c28:end"}}},
                {id: "planned", label: "算上计划：后面多出 4 个计划里的章", input: {props: {nodes: planned, volumes}, model: {modelValue: "c48:end"}}},
                {id: "few", label: "短篇：放得下，两头的按钮不可用", input: {props: {nodes: long.slice(0, 4)}, model: {modelValue: "c5:end"}}},
                {id: "locked", label: "有没提交的主文字：锁着", input: {props: {nodes: long, volumes, locked: "先提交或放弃正在写的主文字"}, model: {modelValue: "c42:end"}}},
                {id: "long-english", label: "英文、长的一句", input: {props: {nodes: english}, model: {modelValue: "c12:end"}}},
            ];
        })(),
        load: async () => (await import("./TimelineBandFixture.vue")).default,
    }),
    defineLabFixture<typeof EntryCompare>({
        component: "EntryCompare",
        scenes: (() => {
            const value = (given: string, empty = false) => ({text: given, empty});
            const row = (path: string, label: string, before: ReturnType<typeof value> & {items?: readonly {key: string; text: string; mark: "same" | "gone" | "added" | "changed"}[]}, after: typeof before, note = "", trend: "up" | "down" | "none" = "none") => ({path, label, before, after, changed: note !== "", note, trend});
            const groups = [
                {namespace: "", type: "", label: "名字与简介", changed: 0, rows: [row("name", "名字", value("星瑕"), value("星瑕")), row("summary", "简介", value("空", true), value("空", true))]},
                {namespace: "person", type: "nbook.canon.person", label: "人物", changed: 2, rows: [row("person.where", "现在在哪", value("星家"), value("旧钟楼"), "变了"), row("person.state", "现在的状态", value("刚把煎蛋焦边切掉，为不会和妹妹相处发愁"), value("左腕旧伤发作，一边把门反锁，一边盘算怎么不让妹妹知道"), "变了"), row("person.age", "年龄", value("未知", true), value("未知", true))]},
                {namespace: "panel", type: "nbook.canon.panel", label: "数值", changed: 3, rows: [
                    row("panel.mana", "魔力", value("760"), value("1,080"), "+320", "up"),
                    row("panel.money", "存款", value("41,800 联邦币"), value("24,500 联邦币"), "−17,300 联邦币", "down"),
                    row("panel.items", "随身物品", {...value(""), items: [{key: "a", text: "替身魔偶", mark: "gone"}, {key: "b", text: "旧账本", mark: "changed"}]}, {...value(""), items: [{key: "b", text: "旧账本", mark: "changed"}, {key: "c", text: "《如何做个好哥哥》", mark: "added"}]}, "多了 1 项、少了 1 项"),
                ]},
            ];
            const places = [{value: "initial", label: "最初"}, ...Array.from({length: 42}, (_, index) => ({value: `c${String(index + 1)}:end`, label: `第 ${String(index + 1)} 章`}))];
            const props = {entry: "e1", anchors: {base: "c1:end", target: "c42:end"}, places, latestBase: "c40:end", failed: false, result: {groups, changed: 5, total: 8, textChanged: true}};
            return [
                {id: "sample", label: "只看有变动的：数、列表与文字各一种差别", input: {props, model: {onlyChanged: true}}},
                {id: "all", label: "看全部：没变的行没有差别", input: {props, model: {onlyChanged: false}}},
                {id: "same", label: "这两章之间没有变动", input: {props: {...props, result: {groups: groups.slice(0, 1), changed: 0, total: 2, textChanged: false}}, model: {onlyChanged: true}}},
                {id: "loading", label: "基准还没读到", input: {props: {...props, result: null}, model: {onlyChanged: true}}},
                {id: "failed", label: "基准没读出来", input: {props: {...props, result: null, failed: true}, model: {onlyChanged: true}}},
            ];
        })(),
        load: async () => (await import("./EntryCompareFixture.vue")).default,
    }),
    defineLabFixture<typeof PageNotices>({
        component: "PageNotices",
        scenes: [
            {id: "sample", label: "刚保存了一次就地改：记在第 3 章", input: {props: {notice: {revision: "r1", title: "改外观", where: "第 3 章"}}}},
            {id: "no-where", label: "改条目本身：没有位置", input: {props: {notice: {revision: "r1", title: "加上“形象”模块"}}}},
            {id: "with-agent", label: "Agent 也改了（之前还改过两次）", input: {props: {notice: {revision: "r1", title: "改外观", where: "第 3 章"}, agent: {revision: "r2", title: "给星瑕加别名小瑕", earlier: 2}}}},
            {id: "agent-undone", label: "Agent 那一次已还原", input: {props: {agent: {revision: "r2", title: "给星瑕加别名小瑕", earlier: 0, undone: true}}}},
            {id: "error", label: "页面自己的写入失败", input: {props: {error: "这个条目在你打开以后被别处改过，重读以后再试一次"}}},
            {id: "long", label: "很长的标题截断", input: {props: {notice: {revision: "r1", title: "记了一笔：在第三魔法学院门口被一个自称是星瑕远房表哥的人借走了三百块", where: "第 12 章"}}}},
            {id: "sample-english", label: "英文界面", input: {props: {notice: {revision: "r1", title: "Edit appearance", where: "Chapter 3"}, agent: {revision: "r2", title: "Add alias", earlier: 1}}}},
        ],
        load: async () => (await import("./PageNoticesFixture.vue")).default,
    }),
    defineLabFixture<typeof WorldStatus>({
        component: "WorldStatus",
        scenes: [
            {id: "normal", label: "没有要说的（只占位）", input: {props: {disconnected: false, readOnly: ""}}},
            {id: "disconnected", label: "世界已断开", input: {props: {disconnected: true}}},
            {id: "read-only", label: "世界只读", input: {props: {readOnly: "世界只读：日志的版本号重复了"}}},
        ],
        load: async () => (await import("./WorldStatusFixture.vue")).default,
    }),
];
