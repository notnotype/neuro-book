import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type EntriesPanel from "nbook/plugins/canon/web/components/entries/EntriesPanel.vue";
import type GalleryPage from "nbook/plugins/canon/web/components/gallery/GalleryPage.vue";
import {GALLERY_LOOK} from "nbook/plugins/canon/web/components/gallery/gallery";
import {NO_FILTER} from "nbook/plugins/canon/web/entry-catalog";
import type EntryTree from "nbook/plugins/canon/web/components/entries/EntryTree.vue";
import type EntryPicker from "nbook/plugins/canon/web/components/entries/EntryPicker.vue";
import type NewEntryDialog from "nbook/plugins/canon/web/components/entries/NewEntryDialog.vue";

/** 条目选择器的场景只给占位的查找状态：夹具自己当宿主，按真实的去抖查找换掉它（`EntryPickerFixture.vue`）。 */
const IDLE = {kind: "idle"} as const;

/** 设定视图的组件（docs/specs/canon/author-ui.md）：场景用星瑕样本里的样子手写。 */
export const fixtures: LabFixture[] = [
    defineLabFixture<typeof EntriesPanel>({
        component: "EntriesPanel",
        scenes: (() => {
            const props = {kinds: [{kind: "人物", count: 6, iconClass: "i-lucide-user-round"}, {kind: "组织", count: 3, iconClass: "i-lucide-building-2"}, {kind: "地点", count: 2, iconClass: "i-lucide-map-pin"}, {kind: "", count: 1, iconClass: "i-lucide-inbox"}], volumes: [{title: "第一卷 伪装日常"}, {title: "第二卷 穹顶之下"}], hits: null as number | null, total: 12, linkable: true, creatable: true, gallery: {active: false}};
            const manyKinds = [
                {kind: "人物", count: 18, iconClass: "i-lucide-user-round"},
                {kind: "势力", count: 9, iconClass: "i-lucide-shield"},
                {kind: "地点", count: 7, iconClass: "i-lucide-map-pin"},
                {kind: "物品", count: 5, iconClass: "i-lucide-package"},
                {kind: "法则", count: 3, iconClass: "i-lucide-scale"},
                {kind: "境界", count: 4, iconClass: "i-lucide-sparkles"},
                {kind: "物种", count: 3, iconClass: "i-lucide-paw-print"},
                {kind: "", count: 1, iconClass: "i-lucide-inbox"},
            ];
            const model = {mode: "tree" as const, finding: false, query: "", filter: NO_FILTER};
            return [
                {id: "sample", label: "目录树：没有搜索与条件", input: {props, model}},
                {id: "many-kinds", label: "多分类与多分卷（筛选浮层验更多收纳与卷次下拉）", input: {props: {...props, kinds: manyKinds, volumes: [{title: "第一卷 · 沉星"}, {title: "第二卷 · 旧账"}, {title: "第三卷 · 听风"}], total: 50}, model}},
                {id: "finding", label: "搜索展开着，命中 3 份", input: {props: {...props, hits: 3}, model: {...model, mode: "kind" as const, finding: true, query: "星"}}},
                {id: "none", label: "筛得一份不剩", input: {props: {...props, hits: 0}, model: {...model, filter: {...NO_FILTER, kind: "地点", foreshadowed: true}}}},
                {id: "blocked", label: "写不了：新建不可用；图鉴墙在前台", input: {props: {...props, blockedReason: "世界只读：日志损坏", gallery: {active: true}}, model}},
                {id: "sample-english", label: "英文界面", input: {props, model}},
            ];
        })(),
        load: async () => (await import("./EntriesPanelFixture.vue")).default,
    }),
    defineLabFixture<typeof GalleryPage>({
        component: "GalleryPage",
        scenes: (() => {
            const item = (id: string, name: string, kind: string, summary: string, perVolume: readonly number[], extra: {first?: string; companions?: readonly string[]; appeared?: boolean} = {}) => ({id, name, kind, summary, perVolume, aliases: [], parent: null, appeared: extra.appeared ?? true, changes: perVolume.reduce((sum, count) => sum + count, 0), first: extra.first ?? null, latest: extra.first ?? null, companions: extra.companions ?? []});
            const items = [
                item("e1", "星瑕", "人物", "前蓝星最强的魔法少女，隐退后以哥哥的样子把妹妹接回家住", [18, 7], {first: "c1", companions: ["e2", "e4"]}),
                item("e2", "星瑾", "人物", "星瑕的妹妹，只认识“哥哥”，还在生他的气", [10, 4], {first: "c1", companions: ["e1"]}),
                item("e3", "彗", "人物", "星瑕的好友，做魔偶帮她逃出软禁", [2, 0], {first: "c2"}),
                item("e4", "对策委员会", "组织", "官方部门", [1, 3], {first: "c2"}),
                item("e5", "旧钟楼", "地点", "", [0, 0], {appeared: false}),
            ];
            const props = {status: "ready" as "loading" | "failed" | "ready", items, kinds: [{kind: "人物", count: 3, iconClass: "i-lucide-user-round"}, {kind: "组织", count: 1, iconClass: "i-lucide-building-2"}, {kind: "地点", count: 1, iconClass: "i-lucide-map-pin"}], volumes: ["第一卷", "第二卷"], chapters: [{id: "c1", index: 1, title: "早餐"}, {id: "c2", index: 2, title: "钟楼"}], counted: true, foreshadows: null, creatable: true};
            const richItems = [
                ...items,
                item("e6", "星盘残片", "物品", "遇星蚀之夜微微发烫的暗铜扇片", [3, 4], {first: "c1"}),
                item("e7", "听风鸦", "物种", "只在双月大潮前夜盘旋鸣叫的灰羽寒鸦", [1, 2], {first: "c2"}),
                item("e8", "星蚀回潮", "法则", "每隔七年出现一次的天象窗口", [2, 2], {first: "c1"}),
                item("e9", "听星境", "境界", "观星秘术初阶，可辨暗星偏移", [1, 1], {first: "c2"}),
                item("e10", "钟楼失火案", "事件", "七年前老钟停摆的起点", [4, 2], {first: "c1"}),
                item("e11", "守钟人", "称谓", "世代照看城西古钟的职衔", [1, 0], {first: "c1"}),
                item("e12", "无名石碑拓片", "", "尚未确定归属哪一类设定", [0, 1], {first: "c2"}),
            ];
            const richKinds = [
                {kind: "人物", count: 3, iconClass: "i-lucide-user-round"},
                {kind: "组织", count: 1, iconClass: "i-lucide-building-2"},
                {kind: "地点", count: 1, iconClass: "i-lucide-map-pin"},
                {kind: "物品", count: 1, iconClass: "i-lucide-package"},
                {kind: "物种", count: 1, iconClass: "i-lucide-paw-print"},
                {kind: "法则", count: 1, iconClass: "i-lucide-scale"},
                {kind: "境界", count: 1, iconClass: "i-lucide-sparkles"},
                {kind: "事件", count: 1, iconClass: "i-lucide-flame"},
                {kind: "称谓", count: 1, iconClass: "i-lucide-tag"},
                {kind: "", count: 1, iconClass: "i-lucide-inbox"},
                {kind: "民俗", count: 0, iconClass: "i-lucide-landmark"},
            ];
            const model = {look: GALLERY_LOOK};
            return [
                {id: "sample", label: "两枚展签加各类一段", input: {props, model}},
                {id: "many-kinds", label: "多类单行筛选（10 类 + 0 条类，超出收进更多）", input: {props: {...props, items: richItems, kinds: richKinds}, model}},
                {id: "kind", label: "只看人物：没有展签", input: {props, model: {look: {...GALLERY_LOOK, kind: "人物"}}}},
                {id: "none", label: "筛得一份不剩", input: {props, model: {look: {...GALLERY_LOOK, kind: "地点", foreshadowed: true}}}},
                {id: "empty", label: "还没有条目", input: {props: {...props, items: [], kinds: []}, model}},
                {id: "loading", label: "读取中", input: {props: {...props, status: "loading" as const, items: [], kinds: []}, model}},
                {id: "failed", label: "没读出来", input: {props: {...props, status: "failed" as const, items: [], kinds: []}, model}},
                {id: "sample-english", label: "英文界面", input: {props, model}},
            ];
        })(),
        load: async () => (await import("./GalleryPageFixture.vue")).default,
    }),
    defineLabFixture<typeof EntryTree>({
        component: "EntryTree",
        scenes: (() => {
            const item = (id: string, name: string, extra: Record<string, unknown> = {}) => ({id, name, type: "人物", folder: "", hasChildren: false, appeared: true, deleted: false, ...extra});
            const layer = (items: ReturnType<typeof item>[], remaining = 0, loading = false) => ({items, remaining, loading});
            const root = layer([
                item("xingxia", "星瑕", {folder: "人物", hasChildren: true}),
                item("baling", "白灵", {folder: "人物"}),
                item("hui", "彗", {folder: "人物", appeared: false}),
                item("federation", "联邦", {type: "组织"}),
                item("academy", "第三魔法学院", {type: "地点", folder: "地点"}),
                item("old", "被删掉的旧设定", {type: "地点", folder: "地点", deleted: true, hasChildren: true}),
            ], 12);
            const xingxia = layer([item("gege", "哥哥", {appeared: false}), item("girl", "做过魔法少女", {type: "知识点"})], 0);
            const sample = {props: {layers: {"": root, xingxia}, selected: "gege"}, model: {expanded: ["folder:人物", "folder:地点", "xingxia"]}};
            return [
                {id: "sample", label: "分组、未出场、已删除、还有 12 项", input: sample},
                {id: "loading-layer", label: "展开了还没读到的一层", input: {props: {layers: {"": root}}, model: {expanded: ["folder:人物", "xingxia"]}}},
                {id: "loading", label: "根这一层还没读到", input: {props: {layers: {} as Record<string, ReturnType<typeof layer>>}, model: {expanded: []}}},
                {id: "empty", label: "还没有条目", input: {props: {layers: {"": layer([])}}, model: {expanded: []}}},
                {id: "empty-creatable", label: "空着、可以新建：新建人物与新建条目", input: {props: {layers: {"": layer([])}, creatable: true}, model: {expanded: []}}},
                {id: "empty-blocked", label: "空着、世界只读：按钮禁用", input: {props: {layers: {"": layer([])}, creatable: true, blockedReason: "世界只读：日志损坏"}, model: {expanded: []}}},
                {id: "empty-creatable-english", label: "空状态（英文界面）", input: {props: {layers: {"": layer([])}, creatable: true}, model: {expanded: []}}},
                {id: "disconnected", label: "世界已断开", input: {props: {...sample.props, disconnected: true}, model: sample.model}},
                {id: "sample-english", label: "英文界面", input: sample},
                {id: "movable", label: "能拖：拖一个条目看落点与拖影，放下记 move", input: {props: {...sample.props, movable: true}, model: sample.model}},
                {id: "long", label: "两百个条目：滚动、能拖", input: {props: {layers: {"": layer(Array.from({length: 200}, (_, index) => item(`e${String(index)}`, `条目 ${String(index + 1)}`, {folder: index < 120 ? "人物" : "地点"})))}, movable: true}, model: {expanded: ["folder:人物", "folder:地点"]}}},
            ];
        })(),
        load: async () => (await import("./EntryTreeFixture.vue")).default,
    }),
    defineLabFixture<typeof EntryPicker>({
        component: "EntryPicker",
        scenes: [
            {id: "picked", label: "选了一个（当前值不在这一批结果里时显示给的名字）", input: {props: {results: IDLE, selectedName: "星瑕"}, model: {modelValue: "e1"}}},
            {id: "exclude", label: "已在列表里的灰掉", input: {props: {results: IDLE, exclude: ["e1", "e2"], excludeReason: "已在列表里"}, model: {modelValue: null}}},
            {id: "create", label: "可以就地新建知识点：打一个没有的名字", input: {props: {results: IDLE, createKind: "知识点"}, model: {modelValue: null}}},
            {id: "failed", label: "查找失败", input: {props: {results: IDLE}, model: {modelValue: null}}},
            {id: "picked-english", label: "英文界面", input: {props: {results: IDLE, selectedName: "星瑕", createKind: "知识点"}, model: {modelValue: "e1"}}},
        ],
        load: async () => (await import("./EntryPickerFixture.vue")).default,
    }),
    defineLabFixture<typeof NewEntryDialog>({
        component: "NewEntryDialog",
        scenes: (() => {
            const draft = {name: "", kind: "", kindChosen: "", folder: "", folderTouched: false, parent: null as string | null, parentName: "", types: [] as string[], typesTouched: false, sameAs: null as string | null, sameAsName: "", appears: null as string | null, startKind: ""};
            // 上级条目、是谁的马甲的查找结果（真实的是 `findEntries`）：两个候选，一个按别名命中。
            const found = {kind: "done" as const, query: "", items: [{id: "xingxia", name: "星瑕", kind: "人物", note: "别名：小瑕"}, {id: "academy", name: "第三魔法学院", kind: "组织"}]};
            // 种类的候选：登记的人物、组织、地点、物品在前，用过的“魔法”接在后面；点“人物”勾上人物与形象。
            const options = {kinds: ["人物", "组织", "地点", "物品", "魔法"], kindDefaults: {人物: ["nbook.canon.person", "nbook.canon.look"], 组织: [], 地点: [], 物品: []}, folders: ["人物", "组织", "地点"], parentResults: found, sameAsResults: found, items: [
                {value: "nbook.canon.person", label: "人物", iconClass: "i-lucide-user-round", group: "canon" as const, kinds: ["人物"], present: false, restore: false},
                {value: "nbook.canon.look", label: "形象", iconClass: "i-lucide-shirt", group: "canon" as const, kinds: ["人物"], present: false, restore: false},
                {value: "nbook.canon.panel", label: "数值", iconClass: "i-lucide-gauge", group: "canon" as const, kinds: [], present: false, restore: false},
                {value: "nbook.canon.rel", label: "关系", iconClass: "i-lucide-users-round", group: "canon" as const, kinds: ["人物"], present: false, restore: false},
                {value: "nbook.plot.knowing", label: "知道什么", iconClass: "i-lucide-key-round", group: "plot" as const, kinds: ["人物"], present: false, restore: false},
            ], kindPresets: {人物: [{id: "basic", label: "基本", components: ["nbook.canon.person", "nbook.canon.look"]}, {id: "main", label: "主要角色", components: ["nbook.canon.person", "nbook.canon.look", "nbook.canon.panel", "nbook.canon.rel", "nbook.plot.knowing"]}]}, chapters: [{id: "1", index: 1}, {id: "2", index: 2}]};
            return [
                {id: "empty", label: "空的：名字为空时不能新建", input: {props: options, model: {open: true, draft}}},
                {id: "person", label: "新建人物：勾上人物与形象，有人物的模板，标题写“新建人物”", input: {props: options, model: {open: true, draft: {...draft, name: "星瑾", kind: "人物", kindChosen: "人物", folder: "人物", types: ["nbook.canon.person", "nbook.canon.look"], startKind: "人物"}}}},
                {id: "customized", label: "动过勾选、与人物的默认不同：模块那一行右端有“恢复人物的默认”", input: {props: options, model: {open: true, draft: {...draft, name: "星瑾", kind: "人物", kindChosen: "人物", folder: "人物", types: ["nbook.canon.person"], typesTouched: true}}}},
                {id: "same-as", label: "是星瑕的马甲、第 2 章出场：段头写现在的值，展开后上级写“星瑕（跟着本体）”", input: {props: options, model: {open: true, draft: {...draft, name: "哥哥", kind: "人物", kindChosen: "人物", folder: "人物", types: ["nbook.canon.person", "nbook.canon.look"], sameAs: "xingxia", sameAsName: "星瑕", parent: "xingxia", parentName: "星瑕", appears: "2"}}}},
                {id: "failed", label: "没建成", input: {props: {...options, error: "这次改动没有成功"}, model: {open: true, draft: {...draft, name: "魔杖", kind: "物品", kindChosen: "物品", folder: "物品"}}}},
                {id: "empty-english", label: "英文界面", input: {props: options, model: {open: true, draft}}},
            ];
        })(),
        load: async () => (await import("./NewEntryDialogFixture.vue")).default,
    }),
];
