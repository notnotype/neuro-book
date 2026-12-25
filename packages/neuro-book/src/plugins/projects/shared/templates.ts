/**
 * 作品模板的两个贡献点（docs/specs/runtime/projects.md 输出 30 到 34）：
 * - `projects.templates`：只有声明（`implementation: "none"`）：一个模板的展示信息、题材分组、封面预设、开箱预览、
 *   由哪几段初始化组成、起始场景与选项。内置模板、第三方插件和以后的社区模板都只写这份数据，不写代码；
 * - `projects.template-sections`：命名的初始化段，要有实现（`implementation: "required"`）：一段把作品目录里的一类东西
 *   （世界、示例书……）初始化好。段由拥有那类数据的插件提供，模板只按段 id 引用。
 *
 * 两个点分开的理由：模板是给人挑的数据，要能低门槛声明、随时列出；段是会写盘的代码，必须与它依赖的插件一起装、一起停。
 * 模板引用的段缺实现时这个模板不可选，而不是半成功（`availableTemplates`）。纯数据与纯函数，不碰 Node API。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import type {ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";

import {LocalizedTextSchema} from "nbook/shared/localized-text";

export const PROJECT_TEMPLATES_POINT = "projects.templates";
export const PROJECT_TEMPLATE_SECTIONS_POINT = "projects.template-sections";
/**
 * 提供初始化段的插件入口把它写进 `activationEvents`；`nbook.projects` 在列模板与新建作品前触发它，这样提供段的入口
 * 不必随启动激活（第三方插件的入口按需激活）。前缀归 `nbook.projects`，只有它能触发。
 */
export const PROJECT_TEMPLATE_SECTIONS_PREFIX = "onProjectTemplateSections";
export const ON_PROJECT_TEMPLATE_SECTIONS = `${PROJECT_TEMPLATE_SECTIONS_PREFIX}:use`;

const Id = Type.String({minLength: 1, pattern: "^[a-z0-9][a-z0-9._-]*$"});

/** 模板选项的一项：给界面画控件、给段读值。值只有文字、开关与几选一，复杂配置放在段自己的静态选项里。 */
const OptionSchema = Type.Union([
    Type.Object({kind: Type.Literal("text"), title: LocalizedTextSchema, default: Type.Optional(Type.String())}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("boolean"), title: LocalizedTextSchema, default: Type.Optional(Type.Boolean())}, {additionalProperties: false}),
    Type.Object({
        kind: Type.Literal("choice"),
        title: LocalizedTextSchema,
        choices: Type.Array(Type.Object({value: Type.String({minLength: 1}), title: LocalizedTextSchema}, {additionalProperties: false}), {minItems: 1, maxItems: 12}),
        default: Type.Optional(Type.String()),
    }, {additionalProperties: false}),
]);

export type TemplateOption = Static<typeof OptionSchema>;
/** 用户给的、或缺省补出的选项值。 */
export type TemplateOptionValues = Readonly<Record<string, string | boolean>>;

/** 分组顺序即列表顺序；与声明里 `group` 的候选一致（TypeBox 的联合要写成字面量元组才推得出类型）。 */
export const TEMPLATE_GROUPS = ["novel", "sample", "extension"] as const;
export type TemplateGroup = typeof TEMPLATE_GROUPS[number];

/** 新建后打开作品时先落在哪个场景；缺省 `writing`。界面按它决定打开哪个视图，后端只原样交出。 */
export const TEMPLATE_SCENES = ["writing", "world", "plot"] as const;

export const TemplateDeclarationSchema = Type.Object({
    title: LocalizedTextSchema,
    summary: LocalizedTextSchema,
    /** 一键装入时写进作品信息的简介（示例书用）；`summary` 说的是模板带什么，不是这本书讲什么。 */
    description: Type.Optional(LocalizedTextSchema),
    group: Type.Union([Type.Literal("novel"), Type.Literal("sample"), Type.Literal("extension")]),
    /** 封面预设：主题色（`#rrggbb` 小写，也写进身份文件）与一句气质。 */
    accent: Type.Object({color: Type.String({pattern: "^#[0-9a-f]{6}$"}), mood: LocalizedTextSchema}, {additionalProperties: false}),
    /** 开箱预览：这个模板会给你带什么，几条短句。 */
    preview: Type.Array(LocalizedTextSchema, {maxItems: 8}),
    /** 按顺序执行的初始化段；`options` 是这个模板给段的固定选项。 */
    sections: Type.Array(Type.Object({id: Id, options: Type.Optional(Type.Record(Type.String(), Type.Union([Type.String(), Type.Boolean()])))}, {additionalProperties: false}), {maxItems: 8}),
    initialScene: Type.Optional(Type.Union([Type.Literal("writing"), Type.Literal("world"), Type.Literal("plot")])),
    /** 用户可选的选项；键是选项名，值合进段的选项（用户的值覆盖模板固定的）。 */
    options: Type.Optional(Type.Record(Type.String({minLength: 1}), OptionSchema)),
}, {additionalProperties: false});

export type TemplateDeclaration = Static<typeof TemplateDeclarationSchema>;

/** 新建时在模板之外再跑的一段（docs/specs/runtime/projects.md 输出 35）：选项由发起新建的一方给，段自己核对。 */
export const ExtraSectionSchema = Type.Object({id: Id, options: Type.Optional(Type.Record(Type.String(), Type.Union([Type.String(), Type.Boolean()])))}, {additionalProperties: false});
export type ExtraSection = Static<typeof ExtraSectionSchema>;

/** 段声明：说明只给开发者与诊断看。 */
export const SectionDeclarationSchema = Type.Object({description: Type.String({minLength: 1})}, {additionalProperties: false});
export type SectionDeclaration = Static<typeof SectionDeclarationSchema>;

export const templatesPoint: ContributionPointDefinition<TemplateDeclaration> = {id: PROJECT_TEMPLATES_POINT, implementation: "none", idPrefix: "plugin", schema: TemplateDeclarationSchema};

/** 一段执行时看到的：刚建好的作品目录（已有身份文件）、书名、这一段合并后的选项与取消信号。抛错即失败。 */
export interface SectionContext {
    readonly root: string;
    readonly title: string;
    readonly options: TemplateOptionValues;
    readonly signal: AbortSignal | undefined;
}

export interface SectionImplementation {
    run(context: SectionContext): Promise<void>;
}

export const sectionsPoint: ContributionPointDefinition<SectionDeclaration> = {id: PROJECT_TEMPLATE_SECTIONS_POINT, implementation: "required", idPrefix: "plugin", schema: SectionDeclarationSchema};

/** 模板连同它的贡献 id（`<插件 id>.<名>`）。 */
export interface TemplateEntry {
    readonly id: string;
    readonly declaration: TemplateDeclaration;
}

/** 只留每一段都有实现的模板，按分组（长篇、示例、扩展）再按 id 排；顺序不随插件登记顺序变。 */
export function availableTemplates(templates: ReadonlyArray<TemplateEntry>, sections: ReadonlySet<string>): TemplateEntry[] {
    const rank = (entry: TemplateEntry): number => TEMPLATE_GROUPS.indexOf(entry.declaration.group);
    return templates
        .filter((entry) => entry.declaration.sections.every((section) => sections.has(section.id)))
        .sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
}

export type TemplateOptionProblem = {readonly key: string; readonly reason: "unknown-option" | "invalid-value"};

/**
 * 用户给的选项与声明比：不认识的键与类型不对、不在候选里的值逐项报出；通过时返回补上缺省值后的选项
 * （没缺省值又没给的键不出现）。
 */
export function resolveTemplateOptions(declaration: TemplateDeclaration, given: Readonly<Record<string, unknown>> | undefined): {readonly ok: true; readonly values: TemplateOptionValues} | {readonly ok: false; readonly problems: readonly TemplateOptionProblem[]} {
    const declared = declaration.options ?? {};
    const problems: TemplateOptionProblem[] = [];
    const values: Record<string, string | boolean> = {};
    for (const [key, option] of Object.entries(declared)) if (option.default !== undefined) values[key] = option.default;
    for (const [key, value] of Object.entries(given ?? {})) {
        const option = declared[key];
        if (option === undefined) {
            problems.push({key, reason: "unknown-option"});
            continue;
        }
        const valid = option.kind === "boolean" ? typeof value === "boolean"
            : option.kind === "text" ? typeof value === "string"
            : typeof value === "string" && option.choices.some((choice) => choice.value === value);
        if (!valid) problems.push({key, reason: "invalid-value"});
        else values[key] = value as string | boolean;
    }
    return problems.length > 0 ? {ok: false, problems} : {ok: true, values};
}
