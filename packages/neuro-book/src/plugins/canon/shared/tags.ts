/**
 * 登记的标签的两个贡献点（docs/specs/canon/tags.md 输入与前置条件）：`canon.tags` 交声明，只在项目入口收，世界建登记表；
 * `canon.tag-views` 交画它的界面，只在浏览器入口收，贡献 id 与一条 `canon.tags` 相同。内置的 `StatBar`、`Pips` 是插件清单的
 * 顶层声明，与第三方的走同一个贡献点（ADR 0027）。
 */

import type {ContributionDescriptor, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";
import type {TagDeclaration} from "@notnotype/nb-canon/grammar";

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

/** 界面的贡献：只收浏览器入口，声明不带东西（标题、图标都在 `canon.tags` 的声明里）。 */
export function tagViewContributionProblem(contribution: ContributionDescriptor): string | null {
    if (contribution.location !== "browser") return `${CANON_TAG_VIEWS_POINT} only accepts contributions from browser entries`;
    const declaration = contribution.declaration;
    if (declaration !== undefined && (typeof declaration !== "object" || declaration === null || Array.isArray(declaration) || Object.keys(declaration).length > 0)) return `Tag view ${contribution.id} takes no declaration`;
    return null;
}

export const tagViewsPoint: ContributionPointDefinition = {
    id: CANON_TAG_VIEWS_POINT,
    implementation: "required",
    idPrefix: "plugin",
    validate: tagViewContributionProblem,
};

/** 内置的进度条（tags.md 输出 7）。 */
export const STAT_BAR_TAG = "nbook.canon.StatBar";
/** 内置的次数点（tags.md 输出 7）。 */
export const PIPS_TAG = "nbook.canon.Pips";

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
