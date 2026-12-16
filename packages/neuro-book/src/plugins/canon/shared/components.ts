/**
 * 贡献点 `canon.components`（docs/specs/canon/components.md 输入与前置条件、输出 1）：贡献 id 是类型 id
 * （`<插件 id>.<名>`，由 `idPrefix` 核对），声明是除 id 以外的部分。声明只看它自己（内核的单条校验）：命名空间撞名
 * 要看全部登记，由接收方建登记表时判断（输出 2）。
 */

import type {ContributionDescriptor, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";
import {buildRegistry} from "@notnotype/nb-canon/schema";
import type {ComponentDeclaration} from "@notnotype/nb-canon/schema";

import {ENTRY_KINDS} from "./entry-kinds";
import type {EntryKindDeclaration} from "./entry-kinds";

export const CANON_COMPONENTS_POINT = "canon.components";
/** 标注种类与诊断的贡献点（声明的校验在项目入口，`backend/points.ts`）；名字放在这里，插件的描述符引用它不带进后端代码。 */
export const CANON_MARKS_POINT = "canon.marks";
export const CANON_DIAGNOSTICS_POINT = "canon.diagnostics";
/** 插件记录种类的贡献点（canon/components.md 输出 26，声明的校验同标注种类）。 */
export const CANON_RECORDS_POINT = "canon.records";

export type ComponentContribution = Omit<ComponentDeclaration, "id">;

/** 一条声明连同贡献 id 交给 nb-canon 的登记校验；不过时返回原因。 */
export function componentDeclarationProblem(contribution: ContributionDescriptor): string | null {
    const declaration = contribution.declaration;
    if (typeof declaration !== "object" || declaration === null || Array.isArray(declaration)) return `Component 类型 ${contribution.id} 的声明必须是对象`;
    if ("id" in declaration) return `Component 类型 ${contribution.id} 的声明里不写 id，id 就是贡献 id`;
    const [problem] = buildRegistry([{...(declaration as ComponentContribution), id: contribution.id}]).diagnostics;
    if (problem === undefined) return null;
    return problem.code === "component-declaration-invalid" ? `${problem.path}：${problem.message}` : problem.code;
}

export const componentsPoint: ContributionPointDefinition<ComponentContribution> = {
    id: CANON_COMPONENTS_POINT,
    implementation: "none",
    idPrefix: "plugin",
    validate: componentDeclarationProblem,
};

/** 内置人物的类型 id（别的插件的附加分页按它 `requires`）。 */
export const PERSON_COMPONENT = "nbook.canon.person";
/** 内置形象的类型 id（人物的界面读它的立绘）。 */
export const LOOK_COMPONENT = "nbook.canon.look";
export const PANEL_COMPONENT = "nbook.canon.panel";
/** 第二期的三个人物模块（w00039 t47）：各只有一个列表字段，界面是各自的视图标签。 */
export const SKILL_COMPONENT = "nbook.canon.skill";
export const BAG_COMPONENT = "nbook.canon.bag";
export const REL_COMPONENT = "nbook.canon.rel";
/** 第三期（w00039 t49）：组织、地点、物品、物种各一个，带资料卡；人物上的境界用通用字段表。 */
export const ORG_COMPONENT = "nbook.canon.org";
export const PLACE_COMPONENT = "nbook.canon.place";
export const ITEM_COMPONENT = "nbook.canon.item";
export const SPECIES_COMPONENT = "nbook.canon.species";
export const REALM_COMPONENT = "nbook.canon.realm";
/** 剧情线（w00039 t48，author-ui.md 输出 58）。 */
export const PLOTLINE_COMPONENT = "nbook.canon.plotline";

/** 文字的预设项（一点就加，components.md 输出 24）。 */
const textPresets = (names: readonly string[]) => names.map((name) => ({id: name, label: name, kind: "text" as const}));
/** 一个小标题加一个字段的值：成段的文字照人物的写法放进版式，作者能删能挪（author-ui.md 输出 49、59）。 */
const passages = (namespace: string, fields: readonly string[]): string[] => fields.map((field) => `### ${field}\n\n<V of="${namespace}.${field}" />`);

/**
 * 内置的类型（w00039 t10 的清单第一期与 t47 的第二期）：人物只放每本书都用得上的，长什么样单独成组，会什么、带着什么、和谁什么关系各成一组。
 * 字段的 id 就是显示名。人物的 id 除“性格”外不沿用重整之前的（外观、状态、态度、身体、样子）：类型版本没有升，沿用的话
 * 旧数据里的值与补丁会按新的意思回来（例如旧的普通文字“状态”变成语义档的起点）。
 */
export const BUILTIN_COMPONENTS: readonly ComponentDeclaration[] = [
    {
        id: PERSON_COMPONENT,
        label: "人物",
        namespace: "character",
        version: 1,
        instanceFields: true,
        kinds: [ENTRY_KINDS.person],
        fields: [
            {id: "性别", label: "性别", kind: "text", suggestions: ["男", "女", "不明"]},
            {id: "年龄", label: "年龄", kind: "text"},
            {id: "身份", label: "身份", kind: "text"},
            {id: "所属", label: "所属", kind: "ref", targets: [ENTRY_KINDS.organization]},
            {id: "性格", label: "性格", kind: "text", retold: true, hint: "遇事怎么反应，最在意什么"},
            {id: "背景", label: "背景", kind: "text", hint: "从哪里来，经历过什么"},
            {id: "说话方式", label: "说话方式", kind: "text", retold: true, hint: "口头禅、语气、对不同的人怎么称呼"},
            {id: "现在的状态", label: "现在的状态", kind: "text", precision: "semantic"},
            {id: "现在在哪", label: "现在在哪", kind: "ref", targets: [ENTRY_KINDS.place]},
            {id: "生死", label: "生死", kind: "text", suggestions: ["活着", "已故", "失踪"]},
        ],
        presets: ["种族", "生日", "身高", "喜好", "弱点", "动机", "初次登场"].map((name) => ({id: name, label: name, kind: "text"})),
        icon: "i-lucide-user-round",
        // 资料卡（立绘、短资料、现在的状态）加三段文字：作者能删段、加段、调顺序（w00055 t08 第 1 轮评审板选乙）。
        layout: ["<PersonFacts />", ...["性格", "说话方式", "背景"].map((field) => `### ${field}\n\n<V of="character.${field}" />`)].join("\n\n"),
    },
    {
        id: LOOK_COMPONENT,
        label: "形象",
        namespace: "look",
        version: 1,
        instanceFields: true,
        kinds: [ENTRY_KINDS.person],
        fields: [
            {id: "立绘", label: "立绘", kind: "image"},
            {id: "外貌", label: "外貌", kind: "text", retold: true},
            // 衣柜：一套一个元素，名字用元素自带的 `label`。
            {id: "服装", label: "服装", kind: "list", item: [{id: "样子", label: "样子", kind: "text"}, {id: "图片", label: "图片", kind: "image"}]},
            {id: "现在穿的", label: "现在穿的", kind: "text"},
        ],
        icon: "i-lucide-shirt",
        layout: "<LookFacts />\n\n### 衣柜\n\n<Wardrobe />",
    },
    {
        id: PANEL_COMPONENT,
        label: "数值",
        namespace: "panel",
        version: 1,
        instanceFields: true,
        kinds: [ENTRY_KINDS.person, ENTRY_KINDS.organization, ENTRY_KINDS.place, ENTRY_KINDS.item],
        icon: "i-lucide-gauge",
        layout: "<PanelBoard />",
        // 一点就加的数值项（清单第三节第 3 组）。上限指向另一个预设（components.md 输出 24），界面把这一对一次加上。
        presets: [
            ...[["体力", "体力上限"], ["魔力", "魔力上限"]].flatMap(([value, cap]) => [
                {id: cap!, label: cap!, kind: "number" as const},
                {id: value!, label: value!, kind: "number" as const, max: cap!},
            ]),
            {id: "等级", label: "等级", kind: "number"},
            {id: "经验", label: "经验", kind: "number"},
            {id: "金钱", label: "金钱", kind: "number", unit: "元"},
            {id: "声望", label: "声望", kind: "number"},
        ],
    },
    {
        id: SKILL_COMPONENT,
        label: "技能",
        namespace: "skill",
        version: 1,
        kinds: [ENTRY_KINDS.person, ENTRY_KINDS.item, ENTRY_KINDS.species],
        // 等级用普通文字，不用语义档：元素对话框里语义档的子字段改一项时只读，“入门”“熟练”这类短词直接改（t47 待确认第 2 条）。
        fields: [{id: "技能", label: "技能", kind: "list", item: [{id: "说明", label: "说明", kind: "text"}, {id: "等级", label: "等级", kind: "text"}, {id: "消耗", label: "消耗", kind: "text"}]}],
        icon: "i-lucide-sparkles",
        layout: "<Skills />",
    },
    {
        id: BAG_COMPONENT,
        label: "物品栏",
        namespace: "bag",
        version: 1,
        // 人物与组织都能“持有”物品（物品的“持有者”），所以只放宽到这两种：默认版式里的“名下物品”对两者都说得通（t49 设计审查 F2）。
        kinds: [ENTRY_KINDS.person, ENTRY_KINDS.organization],
        // 不值得单独建条目的东西；重要物品是条目，谁拿着记在物品上，这里查出来列（清单第三节第 5 组）。
        fields: [{id: "物品", label: "物品", kind: "list", item: [{id: "说明", label: "说明", kind: "text"}, {id: "数量", label: "数量", kind: "number"}]}],
        icon: "i-lucide-backpack",
        layout: "<Inventory />\n\n### 名下物品\n\n<HeldItems />",
    },
    {
        id: REL_COMPONENT,
        label: "关系",
        namespace: "rel",
        version: 1,
        kinds: [ENTRY_KINDS.person, ENTRY_KINDS.organization],
        // 以对象条目为键：同一对象只记一行；目标种类不限，合入态度/起因/称呼子字段（author-ui.md 输出 58，开发期破坏性切口）。
        fields: [{
            id: "关系",
            label: "关系",
            kind: "list",
            keyedBy: "ref",
            item: [
                {id: "关系", label: "关系", kind: "text"},
                {id: "备注", label: "备注", kind: "text"},
                {id: "态度", label: "态度", kind: "text", precision: "semantic"},
                {id: "起因", label: "起因", kind: "ref", targets: ["知识点"]},
                {id: "称呼", label: "称呼", kind: "text"},
            ],
        }],
        icon: "i-lucide-users-round",
        layout: "<Relations />",
    },
    {
        id: ORG_COMPONENT,
        label: "组织",
        namespace: "org",
        version: 1,
        instanceFields: true,
        kinds: [ENTRY_KINDS.organization],
        // 字段照清单第三节第 7 组，加了简介与存续（Gemini 顾问，t49 README）。成员记在这里；人物的“所属”是另一处，两处的关系交开发者定。
        fields: [
            {id: "性质", label: "性质", kind: "text", suggestions: ["国家", "门派", "公司", "帮派", "学校", "军队", "秘密结社"]},
            {id: "徽记", label: "徽记", kind: "image"},
            {id: "简介", label: "简介", kind: "text", hint: "一句话：做什么的、图什么"},
            {id: "首领", label: "首领", kind: "ref", targets: [ENTRY_KINDS.person]},
            {id: "据点", label: "据点", kind: "ref", targets: [ENTRY_KINDS.place]},
            {id: "成员", label: "成员", kind: "list", keyedBy: "ref", targets: [ENTRY_KINDS.person], item: [{id: "职位", label: "职位", kind: "text"}]},
            {id: "存续", label: "存续", kind: "text", suggestions: ["活跃", "潜伏", "分裂", "覆灭", "解散"]},
            {id: "现状", label: "现状", kind: "text", precision: "semantic", hint: "此刻的处境：扩张、内斗、被围剿……"},
        ],
        presets: textPresets(["规模", "实力", "公开程度", "规矩"]),
        icon: "i-lucide-building-2",
        layout: ["<OrgFacts />", ...passages("org", ["简介"]), "### 成员\n\n<Members />", "### 地盘\n\n<Territory />"].join("\n\n"),
    },
    {
        id: PLACE_COMPONENT,
        label: "地点",
        namespace: "place",
        version: 1,
        instanceFields: true,
        kinds: [ENTRY_KINDS.place],
        // 上下级（城里的街、街上的店）用条目树表达，不设字段（清单第三节第 8 组）。
        fields: [
            {id: "性质", label: "性质", kind: "text", suggestions: ["国家或地区", "城镇", "建筑", "房间", "野外", "秘境", "星球或设施"]},
            {id: "图片", label: "图片", kind: "image"},
            {id: "风貌", label: "风貌", kind: "text", retold: true, hint: "看到、听到、闻到什么"},
            {id: "归属", label: "归属", kind: "ref", targets: [ENTRY_KINDS.organization, ENTRY_KINDS.person]},
            {id: "现状", label: "现状", kind: "text", precision: "semantic", hint: "此刻的样子：被占领、在办庙会、封锁着……"},
        ],
        presets: textPresets(["相对位置", "进入条件", "内部布局", "特产", "气候", "旧称"]),
        icon: "i-lucide-map-pin",
        layout: ["<PlaceFacts />", ...passages("place", ["风貌"]), "### 在这里的人\n\n<PeopleHere />", "### 放在这里的东西\n\n<ItemsHere />"].join("\n\n"),
    },
    {
        id: ITEM_COMPONENT,
        label: "物品",
        namespace: "item",
        version: 1,
        instanceFields: true,
        kinds: [ENTRY_KINDS.item],
        // “存放地”的本意是只在没人随身带着时填（藏、寄放、丢在哪），随持有者走时空着，免得持有者一走就要改一遍。这只是填法：
        // 引用字段不能挂提示（registry 只许文字字段写 hint），界面与给模型的说明里都看不到这一句，系统也不拦两项都填。
        fields: [
            {id: "性质", label: "性质", kind: "text", suggestions: ["武器", "装备", "法宝", "信物", "文书", "消耗品", "载具", "证物"]},
            {id: "图片", label: "图片", kind: "image"},
            {id: "样子", label: "样子", kind: "text", retold: true},
            {id: "作用", label: "作用", kind: "text"},
            {id: "持有者", label: "持有者", kind: "ref", targets: [ENTRY_KINDS.person, ENTRY_KINDS.organization]},
            {id: "存放地", label: "存放地", kind: "ref", targets: [ENTRY_KINDS.place]},
            {id: "状态", label: "状态", kind: "text", precision: "semantic", hint: "此刻的状态：完好、封印、受损、用完了、毁了……"},
        ],
        presets: [{id: "余量", label: "余量", kind: "number"}, ...textPresets(["使用条件", "品阶", "来历"])],
        icon: "i-lucide-package",
        layout: ["<ItemFacts />", ...passages("item", ["样子", "作用"])].join("\n\n"),
    },
    {
        id: SPECIES_COMPONENT,
        label: "物种",
        namespace: "species",
        version: 1,
        instanceFields: true,
        kinds: [ENTRY_KINDS.species],
        fields: [
            {id: "类别", label: "类别", kind: "text", suggestions: ["智慧种族", "魔物", "异兽", "机械体"]},
            {id: "图片", label: "图片", kind: "image"},
            {id: "外貌", label: "外貌", kind: "text", retold: true},
            {id: "习性与能力", label: "习性与能力", kind: "text"},
            {id: "弱点", label: "弱点", kind: "text"},
            {id: "栖息地", label: "栖息地", kind: "ref", targets: [ENTRY_KINDS.place]},
            {id: "族群现状", label: "族群现状", kind: "text", precision: "semantic", hint: "繁盛、衰落、濒临灭绝、刚刚复苏……"},
        ],
        icon: "i-lucide-paw-print",
        layout: ["<SpeciesFacts />", ...passages("species", ["外貌", "习性与能力", "弱点"])].join("\n\n"),
    },
    {
        id: REALM_COMPONENT,
        label: "境界",
        namespace: "realm",
        version: 1,
        kinds: [ENTRY_KINDS.person],
        // 修炼或能力体系落在一个人身上（仙侠、玄幻、西幻、系统文）；体系总规则写在世界观条目的主文字里。境界用普通文字，理由同技能的等级。
        fields: [
            {id: "体系", label: "体系", kind: "text"},
            {id: "境界", label: "境界", kind: "text"},
            {id: "天赋", label: "天赋", kind: "text"},
            {id: "特性", label: "特性", kind: "text"},
            {id: "瓶颈", label: "瓶颈", kind: "text", precision: "semantic"},
        ],
        icon: "i-lucide-mountain",
    },
    {
        id: PLOTLINE_COMPONENT,
        label: "剧情线",
        namespace: "plotline",
        version: 1,
        kinds: [ENTRY_KINDS.plotline],
        fields: [
            {id: "层级", label: "层级", kind: "enum", options: ["main", "side"]},
            {id: "状态", label: "状态", kind: "enum", options: ["active", "paused", "resolved", "abandoned"]},
            {id: "主题", label: "主题", kind: "text"},
            {id: "核心人物", label: "核心人物", kind: "list", keyedBy: "ref", targets: [ENTRY_KINDS.person, ENTRY_KINDS.organization], item: [{id: "角色", label: "角色", kind: "text"}]},
            {id: "简介", label: "简介", kind: "text", precision: "semantic"},
        ],
        icon: "i-lucide-git-branch",
        layout: "<PlotlineCard />",
    },
];

/**
 * 没写默认版式（或写得超长）的类型（第三方的、以后加的）用的默认版式：通用字段表（`Fields`，canon 自己登记的视图标签）。宿主把声明交给世界之前补上
 * （`backend/world-host.ts`），所以世界里每个带数据的类型都有默认版式，内核本身不认识 `Fields`。命名空间是标识符，写进属性不用转义。
 */
export function withDefaultLayout(declaration: ComponentDeclaration): ComponentDeclaration {
    if (declaration.namespace === undefined) return declaration;
    // 写了但超过一段版式的上限（同存下的版式）的也换成通用的：类型照常可用，读取与加模块不为插件写的超长默认付解析的代价。
    if (declaration.layout !== undefined && declaration.layout.length <= LAYOUT_MAX) return declaration;
    return {...declaration, layout: `<Fields module="${declaration.namespace}" />`};
}

/** 一段默认版式的长度上限：同内核存下的版式（nb-canon 的 `MAX_BLOCK_LENGTH`；`./schema` 子路径不带渲染、不导出它，这里另写一份）。 */
const LAYOUT_MAX = 50_000;

/** 人物的“主要角色”模板的 id：别的插件往里追加模块时写它。 */
export const PERSON_MAIN_PRESET = "main";
/** 组织的“主要势力”模板的 id（剧情插件往里追加“知道什么”）。 */
export const ORG_MAIN_PRESET = "main";

/**
 * 内置的五个种类（`canon.entry-kinds`，author-ui.md 输入一节）：新建人物默认带人物与形象；人物另有三种模板，“龙套”只有人物，“基本”同默认，
 * “主要角色”再加数值、技能、物品栏与关系（剧情插件往它里面追加知情与态度，`plot/plugin.ts`）。组织、地点、物品、物种默认各带同名的模块，
 * 模板按 Gemini 顾问的分法（w00039 t49 README）。顶层声明，插件描述里登记。
 */
export const BUILTIN_ENTRY_KINDS: readonly {readonly id: string; readonly declaration: EntryKindDeclaration}[] = [
    {id: "nbook.canon.person", declaration: {kind: ENTRY_KINDS.person, components: [PERSON_COMPONENT, LOOK_COMPONENT], order: 0, icon: "i-lucide-user-round", presets: [
        {id: "minor", label: "龙套", components: [PERSON_COMPONENT]},
        {id: "basic", label: "基本", components: [PERSON_COMPONENT, LOOK_COMPONENT]},
        {id: PERSON_MAIN_PRESET, label: "主要角色", components: [PERSON_COMPONENT, LOOK_COMPONENT, PANEL_COMPONENT, SKILL_COMPONENT, BAG_COMPONENT, REL_COMPONENT]},
    ]}},
    {id: "nbook.canon.plotline", declaration: {kind: ENTRY_KINDS.plotline, components: [PLOTLINE_COMPONENT], order: 0.5, icon: "i-lucide-git-branch"}},
    {id: "nbook.canon.organization", declaration: {kind: ENTRY_KINDS.organization, components: [ORG_COMPONENT], order: 1, icon: "i-lucide-building-2", presets: [
        {id: "basic", label: "一般", components: [ORG_COMPONENT, REL_COMPONENT]},
        {id: ORG_MAIN_PRESET, label: "主要势力", components: [ORG_COMPONENT, REL_COMPONENT]},
        {id: "territorial", label: "领地势力", components: [ORG_COMPONENT, REL_COMPONENT, PANEL_COMPONENT, BAG_COMPONENT]},
    ]}},
    {id: "nbook.canon.place", declaration: {kind: ENTRY_KINDS.place, components: [PLACE_COMPONENT], order: 2, icon: "i-lucide-map-pin", presets: [
        {id: "basic", label: "一般", components: [PLACE_COMPONENT]},
        {id: "base", label: "据点", components: [PLACE_COMPONENT, PANEL_COMPONENT]},
    ]}},
    {id: "nbook.canon.item", declaration: {kind: ENTRY_KINDS.item, components: [ITEM_COMPONENT], order: 3, icon: "i-lucide-package", presets: [
        {id: "basic", label: "一般", components: [ITEM_COMPONENT]},
        {id: "artifact", label: "法宝装备", components: [ITEM_COMPONENT, SKILL_COMPONENT, PANEL_COMPONENT]},
    ]}},
    {id: "nbook.canon.species", declaration: {kind: ENTRY_KINDS.species, components: [SPECIES_COMPONENT], order: 4, icon: "i-lucide-paw-print", presets: [
        {id: "basic", label: "一般", components: [SPECIES_COMPONENT]},
        {id: "monster", label: "魔物", components: [SPECIES_COMPONENT, SKILL_COMPONENT]},
    ]}},
];
