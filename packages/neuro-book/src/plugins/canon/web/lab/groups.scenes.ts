import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type CharacterCard from "nbook/plugins/canon/web/components/groups/CharacterCard.vue";
import type LookCard from "nbook/plugins/canon/web/components/groups/LookCard.vue";
import type ModuleList from "nbook/plugins/canon/web/components/groups/ModuleList.vue";
import type FieldCitations from "nbook/plugins/canon/web/components/groups/FieldCitations.vue";
import type ReferrerList from "nbook/plugins/canon/web/components/groups/ReferrerList.vue";
import {moduleListRows} from "nbook/plugins/canon/web/components/groups/module-list";
import type CanonImage from "nbook/plugins/canon/web/components/groups/CanonImage.vue";
import type OriginList from "nbook/plugins/canon/web/components/groups/OriginList.vue";
import type FieldTable from "nbook/plugins/canon/web/components/groups/FieldTable.vue";
import type PanelView from "nbook/plugins/canon/web/components/groups/PanelView.vue";
import type PanelAdd from "nbook/plugins/canon/web/components/groups/PanelAdd.vue";
import type PlotList from "nbook/plugins/canon/web/components/groups/PlotList.vue";
import type ComponentAgentView from "nbook/plugins/canon/web/components/groups/ComponentAgentView.vue";
import type ComponentRawView from "nbook/plugins/canon/web/components/groups/ComponentRawView.vue";

const origins = [
    {key: "p3", where: "第 3 章", what: "被扒手偷了", basis: {text: "估计：大概三百", estimate: true, kind: "estimate", label: "估计", note: "大概三百"}, delta: "−300", result: "2,400 元", change: "c3"},
    {key: "k2", where: "第 2 章", what: "核对：正文写 2,800，对不上", result: "", check: "mismatch" as const},
    {key: "p2", where: "第 2 章", what: "领了打工的工资", basis: {text: "原文：“店长塞给她三千”", estimate: false, kind: "quote", label: "原文引用", quote: "店长塞给她三千"}, delta: "+3,000", result: "2,700 元", change: "c2"},
    {key: "p1", where: "第 1 章", what: "交了学费", basis: {text: "作者给的", estimate: false, kind: "author", label: "作者给的"}, delta: "−800", result: "−300 元", change: "c1"},
    {key: "init", where: "", what: "初值", result: "500 元"},
];
const row = (path: string, label: string, display: string, extra: Record<string, unknown> = {}) => ({path, label, display, unknown: false, incomplete: false, mark: null as string | null, ...extra});
const fields = [
    row("character.外观", "外观", "黑发，左眼下有颗痣", {mark: "前史改过"}),
    row("character.状态", "状态", "未知", {unknown: true}),
    row("character.态度", "现在的态度", "对学院长提防，对白灵信任", {mark: "第 2 章改过", notes: [{where: "第 1 章", text: "起点：谁也不信"}, {where: "第 2 章", text: "白灵替她挡了一次"}], notReduced: true}),
    row("panel.物品", "随身物品", "", {items: ["魔杖", "旧课本", "半块面包"], elementIds: ["i1", "i2", "i3"]}),
];
const value = (path: string, label: string, display: string, extra: Record<string, unknown> = {}) => ({path, entry: null, label, raw: display, display, ...extra});
const cards = [
    row("panel.存款", "存款", "2,400 元", {mark: "第 3 章改过"}),
    row("panel.魔力", "魔力", "3,110", {incomplete: true}),
    row("panel.物品", "随身物品", "", {items: ["魔杖", "旧课本"]}),
];
const plot = [
    {id: "c5", where: "「她也许会回来」", text: "她也许会回来", flags: ["idea" as const], patches: []},
    {id: "c4", where: "第 4 章", text: "她会离开学院", flags: ["unbooked" as const], patches: []},
    {id: "c3", where: "第 3 章", text: "被扒手偷了", flags: [] as ("idea" | "unbooked" | "held" | "undone")[], patches: ["存款 −300"]},
    {id: "c2", where: "第 2 章", text: "领了打工的工资", flags: ["held" as const], patches: ["存款 +3,000"]},
    {id: "c1", where: "第 1 章", text: "交了学费", flags: ["undone" as const], patches: ["存款 −800", "状态 → 入学"]},
];

/** 模块的界面与看法（docs/specs/canon/author-ui.md）：场景用星瑕样本里的样子手写。 */
export const fixtures: LabFixture[] = [
    defineLabFixture<typeof CharacterCard>({
        component: "CharacterCard",
        scenes: (() => {
            const facts = [
                {id: "性别", label: "性别", text: "女"},
                {id: "年龄", label: "年龄", text: "17 岁"},
                {id: "身份", label: "身份", text: "隐退的魔法少女"},
                {id: "所属", label: "所属", text: "对策委员会魔法少女部", link: true},
                {id: "现在在哪", label: "现在在哪", text: "星家老宅", link: true, mark: "第 2 章改过"},
                {id: "生死", label: "生死", text: "活着"},
                {id: "种族", label: "种族", text: "人类", own: true},
                {id: "喜好", label: "喜好", text: "甜食，尤其是妹妹做的布丁", own: true},
            ];
            const blank = facts.slice(0, 6).map(({mark: _mark, ...fact}) => ({...fact, text: null}));
            const condition = {id: "现在的状态", label: "现在的状态", text: "以哥哥的样子和妹妹同住，魔力还没恢复到能变身的程度", hint: "受伤、被通缉、刚搬家……此刻的处境", mark: "第 2 章改过"};
            const passages = [
                {id: "性格", label: "性格", text: "迟钝，情商不高，做事认真。想对妹妹好，常常用错方法，过后才知道搞砸了。", hint: "遇事怎么反应，最在意什么"},
                {id: "说话方式", label: "说话方式", text: null, hint: "口头禅、语气、对不同的人怎么称呼"},
                {id: "背景", label: "背景", text: "六岁那年的城市大灾难里失去了父母。之后觉醒了时间系的天赋，被对策委员会带进魔法少女部，几年里成了蓝星最强；灾难平息后，官方给她安了罪名，她顺势隐退。", hint: "从哪里来，经历过什么"},
            ];
            const filled = {facts, condition, passages, canAdd: true, presets: [{id: "生日", label: "生日"}, {id: "弱点", label: "弱点"}, {id: "动机", label: "动机"}, {id: "初次登场", label: "初次登场"}], removed: [{id: "身高", label: "身高"}]};
            const empty = {...filled, facts: blank, condition: {...condition, text: null}, passages: passages.map((passage) => ({...passage, text: null})), removed: []};
            const org = (extra: Record<string, unknown>) => ({
                facts: [{id: "性质", label: "性质", text: "秘密结社"}, {id: "首领", label: "首领", text: null, link: true}, {id: "据点", label: "据点", text: null, link: true}, {id: "存续", label: "存续", text: "活跃"}],
                condition: {id: "现状", label: "现状", text: "人手不够，正在找新人", hint: "此刻的处境：扩张、内斗、被围剿……"},
                namespace: "org",
                variant: "facts" as const,
                canAdd: true,
                presets: [{id: "规模", label: "规模"}, {id: "实力", label: "实力"}, {id: "公开程度", label: "公开程度"}, {id: "规矩", label: "规矩"}],
                ...extra,
            });
            return [
                {id: "filled", label: "填好的人物", input: {props: filled, model: {addOpen: false}}},
                {id: "empty", label: "刚新建的人物", input: {props: empty, model: {addOpen: false}}},
                {id: "add-field", label: "添加一项资料", input: {props: filled, model: {addOpen: true}}},
                {id: "add-refused", label: "自己写的名字被拒", input: {props: {...filled, addError: "这个模块里已经有叫“喜好”的一项"}, model: {addOpen: true}}},
                {id: "condition-open", label: "现在的状态展开着", input: {props: {...filled, conditionOpen: true}, model: {addOpen: false}}},
                {id: "blocked", label: "写不了：值按钮不可用", input: {props: {...filled, editReason: "先不算还没发生的情节"}, model: {addOpen: false}}},
                {id: "filled-english", label: "英文界面", input: {props: filled, model: {addOpen: false}}},
                // 组织、地点、物品、物种的资料卡（author-ui 输出 59）：图在本模块里，没有图时只有“添加图片”。
                {id: "org-empty", label: "刚新建的组织：没有徽记", input: {props: org({image: {status: "empty" as const, field: "徽记", label: "徽记"}}), model: {addOpen: false}}},
                {id: "org-filled", label: "有徽记的组织（方形）", input: {props: org({image: {status: "image" as const, field: "徽记", label: "徽记", path: "插图/星瑾-立绘.png", alt: "徽记", mark: "第 2 章改过"}}), model: {addOpen: false}}},
                {id: "place-wide", label: "有图的地点（横版）", input: {props: {...org({image: {status: "image" as const, field: "图片", label: "图片", path: "插图/星瑕-便服.png", alt: "星家"}}), namespace: "place", imageShape: "wide" as const, facts: [{id: "性质", label: "性质", text: "建筑"}, {id: "归属", label: "归属", text: "星瑕", link: true}], condition: {id: "现状", label: "现状", text: null, hint: "此刻的样子：被占领、在办庙会、封锁着……"}}, model: {addOpen: false}}},
                {id: "org-blocked", label: "写不了：“添加图片”不可用", input: {props: {...org({image: {status: "empty" as const, field: "徽记", label: "徽记"}}), editReason: "先不算还没发生的情节"}, model: {addOpen: false}}},
                {id: "species-english", label: "物种：英文界面、标签较长", input: {props: {...org({image: {status: "empty" as const, field: "图片", label: "图片"}}), namespace: "species", facts: [{id: "类别", label: "类别", text: "智慧种族"}, {id: "栖息地", label: "栖息地", text: null, link: true}], condition: {id: "族群现状", label: "族群现状", text: null, hint: "繁盛、衰落、濒临灭绝、刚刚复苏……"}}, model: {addOpen: false}}},
            ];
        })(),
        load: async () => (await import("./CharacterCardFixture.vue")).default,
    }),
    defineLabFixture<typeof FieldCitations>({
        component: "FieldCitations",
        scenes: [
            {id: "one", label: "一处原文", input: {props: {path: "one"}}},
            {id: "many", label: "四处：先排两枚，其余收进最后一枚", input: {props: {path: "many"}}},
            {id: "compact", label: "短资料的一行里：只占一个图标", input: {props: {path: "many", compact: true}}},
            {id: "many-english", label: "英文界面", input: {props: {path: "many"}}},
        ],
        load: async () => (await import("./FieldCitationsFixture.vue")).default,
    }),
    defineLabFixture<typeof ReferrerList>({
        component: "ReferrerList",
        scenes: (() => {
            const people = [{id: "xia", name: "星瑕", detail: "高中生，隐退的魔法少女"}, {id: "jin", name: "星瑾", detail: "妹妹，第三魔法学院一年级"}, {id: "spirit", name: "魔法精灵（名字未定）"}];
            return [
                {id: "filled", label: "在这里的人（带身份）", input: {props: {items: people, state: "ready" as const}}},
                {id: "more", label: "后面还有页", input: {props: {items: people, state: "ready" as const, more: true}}},
                {id: "empty", label: "空着", input: {props: {items: [], state: "ready" as const}}},
                {id: "loading", label: "读到之前", input: {props: {items: [], state: "loading" as const}}},
                {id: "failed", label: "读失败", input: {props: {items: [], state: "failed" as const, reason: "世界没有打开"}}},
                {id: "failed-with-items", label: "读到过的项留着时又失败", input: {props: {items: people, state: "ready" as const, more: true, reason: "世界没有打开"}}},
                {id: "filled-english", label: "英文界面", input: {props: {items: people, state: "ready" as const, more: true}}},
            ];
        })(),
        load: async () => (await import("./ReferrerListFixture.vue")).default,
    }),
    defineLabFixture<typeof LookCard>({
        component: "LookCard",
        scenes: (() => {
            const filled = {
                portrait: {path: "插图/星瑕-立绘.png", alt: "淡金长发的少女侧身回头"},
                appearance: {id: "外貌", label: "外貌", text: "淡金色长发及腰，浅灰蓝的眼睛，个子娇小。左手腕内侧有一道回溯留下的细痕。", hint: "发色、眼睛、体型，一眼认得出来的地方"},
                wearing: {id: "现在穿的", label: "现在穿的", text: "哥哥的便装", mark: "第 2 章改过"},
                outfits: [
                    {id: "i1", name: "哥哥的便装", look: "深灰连帽衫、牛仔裤，认知滤镜下看上去是个高个子男生", image: "插图/星瑕-便服.png", wearing: true},
                    {id: "i2", name: "学院制服", look: "第三魔法学院的冬季制服，藏青外套配格子裙", image: "插图/星瑕-学院制服.png", wearing: false},
                    {id: "i3", name: "睡衣", look: "妹妹挑的兔子睡衣，袖子长了一截", image: null, wearing: false},
                ],
            };
            const empty = {portrait: null, appearance: {...filled.appearance, text: null}, wearing: {id: "现在穿的", label: "现在穿的", text: null}, outfits: []};
            return [
                {id: "filled", label: "填好的形象", input: {props: filled}},
                {id: "empty", label: "刚加上、还空着", input: {props: empty}},
                {id: "blocked", label: "写不了", input: {props: {...filled, editReason: "先不算还没发生的情节"}}},
                {id: "filled-english", label: "英文界面", input: {props: filled}},
                // 版式里的两个视图标签各画一部分（`<LookFacts />`、`<Wardrobe />`）。
                {id: "part-facts", label: "只画立绘与外貌、现在穿的（<LookFacts />）", input: {props: {...filled, part: "facts" as const}}},
                {id: "part-wardrobe", label: "只画衣柜（<Wardrobe />）：不写“衣柜”标题、顶上没有分隔线", input: {props: {...filled, part: "wardrobe" as const}}},
            ];
        })(),
        load: async () => (await import("./LookCardFixture.vue")).default,
    }),
    defineLabFixture<typeof ModuleList>({
        component: "ModuleList",
        scenes: (() => {
            const skills = moduleListRows("skill", [
                {id: "s1", label: "回溯", 说明: "把自己身上的时间倒回去，最多几秒；伤口与疲劳一起退回", 等级: "蓝星第一", 消耗: "魔力 1000"},
                {id: "s2", label: "时停", 说明: "让周围的时间停住一瞬，只有自己能动", 等级: "生疏", 消耗: "魔力 3000"},
                {id: "s3", label: "认知滤镜", 说明: "别人看她时看到的是“哥哥”的样子", 消耗: "常驻，不耗魔力"},
                {id: "s4", label: "做饭", 说明: "只会煮面，煮得还行", 等级: "入门"},
            ]);
            const bag = moduleListRows("bag", [
                {id: "b1", label: "魔杖", 说明: "折叠起来像一支笔，平时别在衣服内袋", 数量: 1},
                {id: "b2", label: "魔力结晶", 说明: "打工换来的，捏碎能回一点魔力", 数量: 3},
                {id: "b3", label: "旧课本", 说明: "第三魔法学院一年级的教材，写满了妹妹的批注，边角都卷起来了，封面上还有她画的小兔子", 数量: 2},
                {id: "b4", label: "半块面包", 数量: null},
            ]);
            const relations = moduleListRows("rel", [
                {id: "jin", label: "星瑾", 关系: "妹妹", 备注: "相依为命；不知道哥哥就是魔法少女"},
                {id: "spirit", label: "魔法精灵（名字未定）", 关系: "契约精灵", 备注: "嘴碎，总想让她复出"},
                {id: "relative", label: "刻薄的亲戚", 关系: null},
                {id: "division", label: "魔法少女部（暂名）", 关系: "前成员", 备注: "被安了罪名后隐退"},
            ]);
            return [
                {id: "skill", label: "技能", input: {props: {shape: "skill" as const, rows: skills}}},
                {id: "members", label: "组织的成员：名字是链接、后面是职位", input: {props: {shape: "members" as const, rows: moduleListRows("members", [{id: "xia", label: "星瑕", 职位: "前成员（已隐退）"}, {id: "new", label: "新人", 职位: null}])}}},
                {id: "bag", label: "物品栏：数量 1 与未知不写，指着那一行时淡出", input: {props: {shape: "bag" as const, rows: bag}}},
                {id: "rel", label: "关系：对象是链接，关系空着写“什么关系”", input: {props: {shape: "rel" as const, rows: relations}}},
                {id: "empty", label: "还空着", input: {props: {shape: "skill" as const, rows: []}}},
                {id: "blocked", label: "写不了：按钮不可用，对象链接照旧能点", input: {props: {shape: "rel" as const, rows: relations, editReason: "先不算还没发生的情节"}}},
                {id: "bag-english", label: "英文界面", input: {props: {shape: "bag" as const, rows: bag}}},
            ];
        })(),
        load: async () => (await import("./ModuleListFixture.vue")).default,
    }),
    defineLabFixture<typeof CanonImage>({
        component: "CanonImage",
        scenes: [
            {id: "found", label: "读到了", input: {props: {path: "插图/星瑕-立绘.png", alt: "星瑕的立绘"}}},
            {id: "missing", label: "图片找不到", input: {props: {path: "插图/没有这张.png"}}},
            {id: "missing-english", label: "英文界面", input: {props: {path: "插图/没有这张.png"}}},
        ],
        load: async () => (await import("./CanonImageFixture.vue")).default,
    }),
    defineLabFixture<typeof OriginList>({
        component: "OriginList",
        scenes: [
            {id: "sample", label: "估计、核对对不上、初值", input: {props: {rows: origins, caption: "存款是怎么来的"}}},
            {id: "loading", label: "读取中", input: {props: {rows: [], loading: true}}},
            {id: "failed", label: "读取失败", input: {props: {rows: [], failed: true}}},
            {id: "sample-english", label: "英文界面", input: {props: {rows: origins, remaining: 3}}},
        ],
        load: async () => (await import("./OriginListFixture.vue")).default,
    }),
    defineLabFixture<typeof FieldTable>({
        component: "FieldTable",
        scenes: [
            {id: "sample", label: "人物：改过、未知、语义档的各句、列表", input: {props: {rows: fields}}},
            {id: "open", label: "展开着一个字段", input: {props: {rows: fields, open: "character.外观"}}},
            {id: "editing", label: "能改：可改的行有“改”，列表的各项有改、去掉与添加", input: {props: {rows: fields, editing: true}}},
            {id: "empty", label: "没有字段", input: {props: {rows: []}}},
            {id: "sample-english", label: "英文界面", input: {props: {rows: fields}}},
        ],
        load: async () => (await import("./FieldTableFixture.vue")).default,
    }),
    defineLabFixture<typeof PanelView>({
        component: "PanelView",
        scenes: (() => {
            const editable = cards.map((card, index) => ({...card, editable: index !== 2}));
            // 成对的数值合成一张卡：魔力写“值 / 上限”，下面一条细条；上限那一项不单列。
            const capped = [
                {...row("panel.魔力", "魔力", "3,110"), bare: "3,110", cap: {path: "panel.魔力上限", label: "魔力上限", display: "12,000", ratio: 3110 / 12000}, mark: "第 3 章改过", editable: true},
                {...row("panel.体力", "体力", "130"), bare: "130", cap: {path: "panel.体力上限", label: "体力上限", display: "100", ratio: 1}, editable: true},
                {...row("panel.存款", "存款", "2,400 联邦币"), editable: true},
            ];
            const model = {ledgerOn: "value" as const};
            return [
                {id: "sample", label: "选中存款，旁边是流水", input: {props: {cards, selected: "panel.存款", ledger: origins, ledgerRemaining: 12}, model}},
                {id: "empty", label: "面板还没有内容", input: {props: {cards: []}, model}},
                // 能改：可改的卡里右边有“改”，随身物品不能改、没有；英文的 Edit 比“改”宽，看值是否钻到按钮底下。
                {id: "editing", label: "能改：可改的卡里有“改”", input: {props: {cards: editable, selected: "panel.存款", ledger: origins, editing: true}, model}},
                {id: "editing-english", label: "能改（英文界面）", input: {props: {cards: editable, selected: "panel.存款", ledger: origins, editing: true}, model}},
                {id: "capped", label: "成对的合成一张卡：值 / 上限与细条（超过上限画满）", input: {props: {cards: capped, selected: "panel.魔力", ledger: origins, editing: true}, model}},
                {id: "capped-max", label: "流水切到上限：标题写上限的名字，旁边有“改”", input: {props: {cards: capped, selected: "panel.魔力", ledger: origins, editing: true}, model: {ledgerOn: "max" as const}}},
            ];
        })(),
        load: async () => (await import("./PanelViewFixture.vue")).default,
    }),
    defineLabFixture<typeof PanelAdd>({
        component: "PanelAdd",
        scenes: (() => {
            const presets = [{id: "体力", label: "体力", withCap: true}, {id: "等级", label: "等级", withCap: false}, {id: "经验", label: "经验", withCap: false}, {id: "金钱", label: "金钱", withCap: false, unit: "元"}, {id: "声望", label: "声望", withCap: false}];
            const caps = [{id: "魔力", label: "魔力"}, {id: "存款", label: "存款"}];
            return [
                {id: "menu", label: "菜单开着：预设、含上限、带单位的、恢复去掉过的", input: {props: {presets, removed: [{id: "回溯", label: "回溯"}], caps}, model: {open: true}}},
                {id: "refused", label: "被拒：原因写在自己写的一栏下面", input: {props: {presets, caps, error: "这个模块里已经有同名的一项，换个名字，或者用已有的那一项"}, model: {open: true}}},
                {id: "closed", label: "关着；写不了时按钮不可用", input: {props: {presets, caps, editReason: "先不算还没发生的情节"}, model: {open: false}}},
                {id: "menu-english", label: "英文界面", input: {props: {presets, caps}, model: {open: true}}},
            ];
        })(),
        load: async () => (await import("./PanelAddFixture.vue")).default,
    }),
    defineLabFixture<typeof PlotList>({
        component: "PlotList",
        scenes: [
            {id: "sample", label: "设想、未发生、待定、已撤销与改动", input: {props: {rows: plot, remaining: 8}}},
            {id: "loading", label: "读取中", input: {props: {rows: [], loading: true}}},
            {id: "empty", label: "还没有情节", input: {props: {rows: []}}},
            {id: "sample-english", label: "英文界面", input: {props: {rows: plot}}},
        ],
        load: async () => (await import("./PlotListFixture.vue")).default,
    }),
    defineLabFixture<typeof ComponentAgentView>({
        component: "ComponentAgentView",
        scenes: [
            {id: "panel", label: "数值：给模型的那一节", input: {props: {position: "第 2 章末尾", text: "【数值】（模块 panel，可以加字段）\n- 存款 = 900｜数｜单位 元\n- 魔力上限 = 3000｜数\n- 魔力 = 未知｜数（语义档：改起点或记一句）\n- 物品｜列表｜2 项\n  - [wand] 魔杖｜数量=1\n  - [cape] 斗篷｜数量=1"}}},
            {id: "long-line", label: "很长的一行折行", input: {props: {position: "最初", text: "【人物】（模块 character）\n- 性格 = 黑发，左眼下有颗痣，平时话少，遇到和妹妹有关的事会突然变得很固执，打工的地方没人知道她是魔法少女，也没人知道她其实是男生变的｜文字"}}},
            {id: "loading", label: "模块类型还在读", input: {props: {position: "第 2 章末尾", text: "", loading: true}}},
            {id: "failed", label: "模块类型读失败", input: {props: {position: "第 2 章末尾", text: "", failed: "世界已断开"}}},
        ],
        load: async () => (await import("./ComponentAgentViewFixture.vue")).default,
    }),
    defineLabFixture<typeof ComponentRawView>({
        component: "ComponentRawView",
        scenes: (() => {
            const initial = {type: "nbook.canon.panel", version: 1, enabled: true, fields: {存款: 1000}, declared: [{id: "存款", label: "存款", kind: "number", unit: "元"}]};
            const step = (id: string, chapter: string, text: string, value: number) => ({id, booked: true, text, at: `a${chapter}`, told: [{source: "chapter", chapter}], status: "active", patches: [{op: "add", at: {entry: "xingxia", path: "panel.存款"}, value}]});
            const changes = [step("c1", "1", "领了工资", 200), step("c2", "2", "买了书", -300)];
            return [
                {id: "panel", label: "数值：初值与两条变更", input: {props: {initial, changes, total: 2, remaining: 0, initialLoading: false, changesLoading: false, failed: null}}},
                {id: "more", label: "变更多于一页：再显示", input: {props: {initial, changes, total: 45, remaining: 43, initialLoading: false, changesLoading: false, failed: null}}},
                {id: "added-by-change", label: "初值里没有、也没有变更", input: {props: {changes: [], total: 0, remaining: 0, initialLoading: false, changesLoading: false, failed: null}}},
                {id: "loading", label: "读取中", input: {props: {changes: [], total: 0, remaining: 0, initialLoading: true, changesLoading: true, failed: null}}},
                {id: "failed", label: "读失败", input: {props: {initial, changes, total: 2, remaining: 0, initialLoading: false, changesLoading: false, failed: "世界已断开"}}},
            ];
        })(),
        load: async () => (await import("./ComponentRawViewFixture.vue")).default,
    }),
];
