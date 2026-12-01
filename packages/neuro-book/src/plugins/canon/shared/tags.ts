/**
 * 登记的标签的两个贡献点（docs/specs/canon/tags.md 输入与前置条件）：`canon.tags` 交声明，只在项目入口收，世界建登记表；
 * `canon.tag-views` 交画它的界面，只在浏览器入口收，贡献 id 与一条 `canon.tags` 相同。内置的 `StatBar`、`Pips` 是插件清单的
 * 顶层声明，与第三方的走同一个贡献点（ADR 0027）。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import type {ContributionDescriptor, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";
import type {TagDeclaration} from "@notnotype/nb-canon/grammar";

import {conventionCompleter} from "nbook/shared/convention-keys";
import {TextSchema} from "nbook/shared/text";

import {BAG_COMPONENT, LOOK_COMPONENT, PANEL_COMPONENT, PERSON_COMPONENT, REL_COMPONENT, SKILL_COMPONENT} from "./components";

export const CANON_TAGS_POINT = "canon.tags";
export const CANON_TAG_VIEWS_POINT = "canon.tag-views";

export type TagContribution = TagDeclaration;

/**
 * 贡献点只查身份：声明是对象、里面不写 id。声明合不合规则由世界建登记表时查（tags.md 输出 1）：在这里拒收的声明进不了世界，
 * 作者与插件作者在世界的诊断里就看不到它为什么没登记。
 */
export function tagContributionProblem(contribution: ContributionDescriptor): string | null {
    const declaration = contribution.declaration;
    if (typeof declaration !== "object" || declaration === null || Array.isArray(declaration)) return `标签 ${contribution.id} 的声明必须是对象`;
    if ("id" in declaration) return `标签 ${contribution.id} 的声明里不写 id，id 就是贡献 id`;
    return null;
}

export const tagsPoint: ContributionPointDefinition<TagContribution> = {
    id: CANON_TAGS_POINT,
    implementation: "none",
    idPrefix: "plugin",
    validate: tagContributionProblem,
};

/**
 * 界面的声明：作者界面里按语言取的标题与属性名（tags.md 的“给模型的文字”只有一份中文，作者看到的另按语言取）。`title` 不写时
 * 补约定键 `tagViews.<本地 id>.title`；属性名可选，没写的属性用 `canon.tags` 声明里的 `label`。
 */
export const TagViewDeclarationSchema = Type.Object({
    title: Type.Optional(TextSchema),
    attributes: Type.Optional(Type.Record(Type.String({minLength: 1}), Type.Object({label: TextSchema}, {additionalProperties: false}))),
}, {additionalProperties: false});

export type TagViewDeclaration = Static<typeof TagViewDeclarationSchema>;

/** 界面的贡献：只收浏览器入口，声明只带作者界面的文字（图标、属性的规则都在 `canon.tags` 的声明里）。 */
export function tagViewContributionProblem(contribution: ContributionDescriptor): string | null {
    if (contribution.location !== "browser") return `${CANON_TAG_VIEWS_POINT} only accepts contributions from browser entries`;
    if (!Value.Check(TagViewDeclarationSchema, contribution.declaration)) {
        const first = [...Value.Errors(TagViewDeclarationSchema, contribution.declaration)][0];
        return `Tag view ${contribution.id} has an invalid declaration: ${first === undefined ? "" : `${first.instancePath === "" ? "/" : first.instancePath}: ${first.message}`}`;
    }
    return null;
}

export const tagViewsPoint: ContributionPointDefinition = {
    id: CANON_TAG_VIEWS_POINT,
    implementation: "required",
    idPrefix: "plugin",
    complete: conventionCompleter({name: "tagViews", fields: ["title"]}),
    validate: tagViewContributionProblem,
};

/** 内置的进度条（tags.md 输出 7）。 */
export const STAT_BAR_TAG = "nbook.canon.StatBar";
/** 内置的次数点（tags.md 输出 7）。 */
export const PIPS_TAG = "nbook.canon.Pips";

/** 内置的视图标签（tags.md 的视图标签，w00055 t08）：内置模块的默认版式摆它们（`shared/components.ts`）。 */
export const PERSON_FACTS_TAG = "nbook.canon.PersonFacts";
export const LOOK_FACTS_TAG = "nbook.canon.LookFacts";
export const WARDROBE_TAG = "nbook.canon.Wardrobe";
export const PANEL_BOARD_TAG = "nbook.canon.PanelBoard";
export const SKILLS_TAG = "nbook.canon.Skills";
export const INVENTORY_TAG = "nbook.canon.Inventory";
export const RELATIONS_TAG = "nbook.canon.Relations";
/** 通用字段表：没写默认版式的模块用它（`withDefaultLayout`）；按 `module` 属性找模块，不写 `component`。 */
export const FIELDS_TAG = "nbook.canon.Fields";

/** 一个视图标签的声明：整块、不带属性，描述只写静态的一句（视图读整个模块，不写 `reads`）。 */
const view = (name: string, title: string, component: string, describe: string, looks: string, uses?: readonly string[]): {readonly id: string; readonly declaration: TagDeclaration} => ({
    id: `nbook.canon.${name}`,
    declaration: {title, display: "block", component, ...(uses === undefined ? {} : {uses}), describe: [{text: describe}], usage: `${title}：${describe}。摆在模块的版式里。`, looks, example: `<${name} />`},
});

/** 内置的视图标签。人物资料读同一条目上的形象模块（立绘）。 */
export const BUILTIN_VIEW_TAGS: readonly {readonly id: string; readonly declaration: TagDeclaration}[] = [
    view("PersonFacts", "人物资料", PERSON_COMPONENT, "人物的立绘、短资料与现在的状态", "左边立绘，右边一行一项的资料，下面是现在的状态。", [LOOK_COMPONENT]),
    view("LookFacts", "形象", LOOK_COMPONENT, "立绘、外貌与现在穿的", "大的立绘，旁边是外貌与现在穿的。"),
    view("Wardrobe", "衣柜", LOOK_COMPONENT, "衣柜里的各套服装", "一套一张卡：图、名字与样子。"),
    view("PanelBoard", "数值", PANEL_COMPONENT, "数值模块的各个值与流水", "一列值卡，旁边是选中的那个值的流水。"),
    view("Skills", "技能", SKILL_COMPONENT, "会的各项技能", "一行一项：名字、等级与消耗，下面是说明。"),
    view("Inventory", "物品栏", BAG_COMPONENT, "随身带的东西", "一行一件：名字、说明与数量。"),
    view("Relations", "关系", REL_COMPONENT, "和谁是什么关系", "一行一个对象：名字、关系，下面是备注。"),
    {
        id: FIELDS_TAG,
        declaration: {
            title: "字段表",
            display: "block",
            attributes: {module: {label: "模块", kind: "text", required: true, maxLength: 40, doc: "模块的命名空间（例如 character）。"}},
            describe: [{text: '“<V expr="$module" />”模块的字段表'}],
            usage: "把一个模块的全部字段画成一张表，每行一个字段与值。没写默认版式的模块用它。",
            looks: "一张字段表，一行一个字段。",
            example: '<Fields module="character" />',
        },
    },
];

/**
 * 内置的两个标签。次数点亮着的个数取整、限在 0 到总数之间，描述与界面按同一条规则（字段的值会随故事位置变，可能越界）。
 */
export const BUILTIN_TAG_DECLARATIONS: readonly {readonly id: string; readonly declaration: TagDeclaration}[] = [
    {
        id: STAT_BAR_TAG,
        declaration: {
            title: "进度条",
            icon: "i-lucide-gauge",
            attributes: {
                of: {label: "当前值", kind: "address", required: true, doc: "本条目的一个数值字段。"},
                max: {label: "上限", kind: "address", doc: "上限所在的字段；不写时只写当前值。"},
                label: {label: "名字", kind: "text", maxLength: 40, doc: "画在进度条旁边的名字，只影响画面。"},
            },
            describe: [{text: '一条“<Label of="$of" />”进度条，<V of="$of" />'}, {when: "max", text: '/<V of="$max" />（<V expr="percent($of, $max)" />）'}],
            usage: "把一个数和它的上限画成一条进度条，适合血量、魔力、进度这类有上限的数。",
            looks: "一条横向的进度条，旁边写着当前值与上限。",
            example: '<StatBar of="panel.魔力" max="panel.魔力上限" />',
        },
    },
    {
        id: PIPS_TAG,
        declaration: {
            title: "次数点",
            icon: "i-lucide-circle-dot",
            attributes: {
                of: {label: "亮着几个", kind: "address", required: true, doc: "本条目的一个数值字段。"},
                count: {label: "一共几个", kind: "integer", min: 1, max: 12, default: 3},
                label: {label: "名字", kind: "text", maxLength: 40, doc: "画在圆点旁边的名字，只影响画面。"},
            },
            describe: [{text: '“<Label of="$of" />”一排 <V expr="$count" /> 个圆点，亮着 <V expr="min(max(floor($of), 0), $count)" /> 个'}],
            usage: "把一个不超过十二的小整数画成一排圆点，适合剩余次数、行动点这类数。",
            looks: "一排圆点，亮着的个数是字段的值（取整，限在 0 到总数之间）。",
            example: '<Pips of="panel.行动点" count="3" />',
        },
    },
];
