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
        kinds: [ENTRY_KINDS.person],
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
        kinds: [ENTRY_KINDS.person],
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
        kinds: [ENTRY_KINDS.person],
        // 不值得单独建条目的东西；重要物品是条目（清单第三节第 5 组）。
        fields: [{id: "物品", label: "物品", kind: "list", item: [{id: "说明", label: "说明", kind: "text"}, {id: "数量", label: "数量", kind: "number"}]}],
        icon: "i-lucide-backpack",
        layout: "<Inventory />",
    },
    {
        id: REL_COMPONENT,
        label: "关系",
        namespace: "rel",
        version: 1,
        kinds: [ENTRY_KINDS.person],
        // 以对象条目为键：同一个人只记一行。“现在怎么看他”在剧情插件的态度里，两边合一行放到 w00039 t48。
        fields: [{id: "关系", label: "关系", kind: "list", keyedBy: "ref", targets: [ENTRY_KINDS.person, ENTRY_KINDS.organization], item: [{id: "关系", label: "关系", kind: "text"}, {id: "备注", label: "备注", kind: "text"}]}],
        icon: "i-lucide-users-round",
        layout: "<Relations />",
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

/**
 * 内置的四个种类（`canon.entry-kinds`，author-ui.md 输入一节）：新建人物默认带人物与形象；人物另有两种模板，“基本”同默认，
 * “主要角色”再加数值、技能、物品栏与关系（剧情插件往它里面追加知情与态度，`plot/plugin.ts`）。组织、地点、物品现在没有默认的模块与模板
 * （内置模块清单的第三期补）。顶层声明，插件描述里登记。
 */
export const BUILTIN_ENTRY_KINDS: readonly {readonly id: string; readonly declaration: EntryKindDeclaration}[] = [
    {id: "nbook.canon.person", declaration: {kind: ENTRY_KINDS.person, components: [PERSON_COMPONENT, LOOK_COMPONENT], order: 0, icon: "i-lucide-user-round", presets: [
        {id: "basic", label: "基本", components: [PERSON_COMPONENT, LOOK_COMPONENT]},
        {id: PERSON_MAIN_PRESET, label: "主要角色", components: [PERSON_COMPONENT, LOOK_COMPONENT, PANEL_COMPONENT, SKILL_COMPONENT, BAG_COMPONENT, REL_COMPONENT]},
    ]}},
    {id: "nbook.canon.organization", declaration: {kind: ENTRY_KINDS.organization, order: 1, icon: "i-lucide-building-2"}},
    {id: "nbook.canon.place", declaration: {kind: ENTRY_KINDS.place, order: 2, icon: "i-lucide-map-pin"}},
    {id: "nbook.canon.item", declaration: {kind: ENTRY_KINDS.item, order: 3, icon: "i-lucide-package"}},
];
