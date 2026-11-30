/**
 * `canon.tags` 的声明校验与建登记表（docs/specs/canon/tags.md 输出 1、2、4）。只在项目进程里建表、交给世界；贡献点的 `validate`
 * 用同一个单条校验。读法里要用的类型与属性角色在 `grammar/registry.ts`。
 */

import {Type} from "typebox";

import {BUILTIN_TAGS} from "../grammar/builtin-tags";
import {parseAddress} from "../grammar/expression";
import {parseEntryText} from "../grammar/parse";
import {tagNameOf, tagRegistryDigest, type RegisteredTag, type TagAttributeSpec, type TagDeclaration, type TagRegistry, type TagRegistryDiagnostic} from "../grammar/registry";
import {HTML_NAMES, tagText} from "../grammar/tags";
import {blockProblem} from "../render/syntax";
import {deepFreeze} from "../core/freeze";
import {schemaProblems} from "../core/schema";
import {admitDeclarations, type PluginContribution} from "./declarations";
import {describeProblem} from "../render/describe";

const ATTRIBUTE_KINDS = ["address", "entry", "integer", "enum", "text"] as const;

/** 一段描述模板、一个例子最长这么多个字符。 */
const MAX_TEMPLATE_LENGTH = 1000;

const AttributeSchema = Type.Object(
    {
        label: Type.String({minLength: 1}),
        doc: Type.Optional(Type.String()),
        required: Type.Optional(Type.Boolean()),
        kind: Type.Union(ATTRIBUTE_KINDS.map((kind) => Type.Literal(kind))),
        min: Type.Optional(Type.Integer()),
        max: Type.Optional(Type.Integer()),
        default: Type.Optional(Type.Union([Type.Integer(), Type.String()])),
        options: Type.Optional(Type.Array(Type.String({minLength: 1}))),
        maxLength: Type.Optional(Type.Integer({minimum: 1})),
    },
    {additionalProperties: false},
);

/** 一条 `canon.tags` 声明的形状（带贡献 id，同 `canon.marks`）。 */
export const TagDeclarationSchema = Type.Object(
    {
        id: Type.String({minLength: 1}),
        title: Type.String({minLength: 1}),
        icon: Type.Optional(Type.String({pattern: "^i-lucide-[a-z0-9-]+$"})),
        display: Type.Optional(Type.Union([Type.Literal("inline"), Type.Literal("block")])),
        attributes: Type.Optional(Type.Record(Type.String(), AttributeSchema)),
        reads: Type.Optional(Type.Array(Type.String())),
        // 模板与例子要解析：给个上限，几万层嵌套的引用解析时会撑爆调用栈（w00055 t06 实现审查）。
        describe: Type.Optional(Type.Array(Type.Object({text: Type.String({minLength: 1, maxLength: MAX_TEMPLATE_LENGTH}), when: Type.Optional(Type.String())}, {additionalProperties: false}))),
        usage: Type.String({minLength: 1}),
        looks: Type.String({minLength: 1}),
        example: Type.String({minLength: 1, maxLength: MAX_TEMPLATE_LENGTH}),
        component: Type.Optional(Type.String({minLength: 1})),
        uses: Type.Optional(Type.Array(Type.String({minLength: 1}))),
    },
    {additionalProperties: false},
);

const TAG_NAME = /^[A-Z][A-Za-z0-9]*$/u;
const ATTRIBUTE_NAME = /^[a-z][A-Za-z0-9]*$/u;
/** 描述模板专用的标签（tags.md 输出 5），也不能拿来登记。 */
const DESCRIBE_ONLY = new Set(["Label"]);

/** 一个属性自己的问题：种类专属的字段只能写在那个种类上，缺省值要合种类与范围。 */
function attributeProblem(name: string, attribute: TagAttributeSpec): string | null {
    if (!ATTRIBUTE_NAME.test(name)) return `attribute name "${name}" must be a lowercase letter followed by letters or digits`;
    const loose = attribute as TagAttributeSpec & {min?: number; max?: number; default?: unknown; options?: readonly string[]; maxLength?: number};
    const only = (field: string, kind: string): string | null => ((loose as Record<string, unknown>)[field] !== undefined && attribute.kind !== kind ? `attribute ${name}: ${field} only goes with kind ${kind}` : null);
    const misplaced = only("min", "integer") ?? only("max", "integer") ?? only("options", "enum") ?? only("maxLength", "text");
    if (misplaced !== null) return misplaced;
    if (loose.default !== undefined && attribute.kind !== "integer" && attribute.kind !== "enum") return `attribute ${name}: default only goes with kind integer or enum`;
    if (loose.default !== undefined && attribute.required === true) return `attribute ${name}: a required attribute has no default`;
    if (attribute.kind === "integer") {
        // 源文里的整数按 `integerValue` 读成安全整数（tags.md 输出 3），界限与缺省也要在这个范围里，否则比较时已经不精确。
        for (const [field, bound] of [["min", attribute.min], ["max", attribute.max], ["default", loose.default]] as const) {
            if (typeof bound === "number" && !Number.isSafeInteger(bound)) return `attribute ${name}: ${field} must be a safe integer`;
        }
        if (attribute.min !== undefined && attribute.max !== undefined && attribute.min > attribute.max) return `attribute ${name}: min is greater than max`;
        if (loose.default !== undefined) {
            if (typeof loose.default !== "number") return `attribute ${name}: default must be an integer`;
            if ((attribute.min !== undefined && loose.default < attribute.min) || (attribute.max !== undefined && loose.default > attribute.max)) return `attribute ${name}: default is out of range`;
        }
    }
    if (attribute.kind === "enum") {
        // 形状只按宽的属性表核对（种类专属的字段都可选），选项要在这里补查。
        if (!Array.isArray(loose.options)) return `attribute ${name}: options is required for kind enum`;
        if (attribute.options.length === 0) return `attribute ${name}: options must not be empty`;
        if (new Set(attribute.options).size !== attribute.options.length) return `attribute ${name}: options are repeated`;
        // 选项要能原样写进属性值（词法见 grammar/tags.ts 的 `ATTRIBUTE`）：作者表单选中哪一个都写得出合法的标签。
        const unwritable = attribute.options.find((option) => /["\r\n]/u.test(option));
        if (unwritable !== undefined) return `attribute ${name}: option ${JSON.stringify(unwritable)} cannot be written in an attribute (no " or line breaks)`;
        if (loose.default !== undefined && (typeof loose.default !== "string" || !attribute.options.includes(loose.default))) return `attribute ${name}: default is not one of the options`;
    }
    return null;
}

/**
 * 一条声明的单条校验（tags.md 输出 1）：不看别的声明（撞名由 `buildTagRegistry` 判）。合格返回 null，否则返回原因。
 * 贡献点的 `validate` 与建表共用这一个函数。
 */
export function tagDeclarationProblem(value: unknown): string | null {
    const shape = schemaProblems(TagDeclarationSchema, value);
    if (shape !== null) return shape.map((problem) => `${problem.path} ${problem.message}`).join("; ");
    const declaration = value as TagDeclaration & {readonly id: string};
    const name = tagNameOf(declaration.id);
    if (!TAG_NAME.test(name)) return `tag name "${name}" must start with an uppercase letter followed by letters or digits`;
    if (BUILTIN_TAGS.has(name) || DESCRIBE_ONLY.has(name)) return `tag name "${name}" is built in`;
    if (HTML_NAMES.has(name.toLowerCase())) return `tag name "${name}" is an HTML emphasis or line break`;
    for (const [attribute, spec] of Object.entries(declaration.attributes ?? {})) {
        const problem = attributeProblem(attribute, spec);
        if (problem !== null) return problem;
    }
    for (const address of declaration.reads ?? []) {
        const parsed = parseAddress(address);
        if (!parsed.ok || parsed.path.startsWith("text[")) return `reads: "${address}" is not a field address`;
    }
    if (declaration.component !== undefined) {
        if (declaration.display !== "block") return "a component view must be display: \"block\"";
        if (declaration.reads !== undefined) return "a component view reads its whole component; leave out reads";
    } else if (declaration.uses !== undefined) return "uses only goes with component";
    const describe = describeProblem(declaration);
    if (describe !== null) return describe;
    const alone = singleTagRegistry({id: declaration.id, plugin: declaration.id.slice(0, declaration.id.length - name.length - 1), name, declaration});
    // 例子就是一个规范写法的自闭合标签（输出 1）：过写入的块级检查（长度、嵌套、按声明），前后没有别的文字。
    const problem = blockProblem(declaration.example, {tags: alone});
    if (problem !== null) return `example: ${problem.message}`;
    const [only, ...others] = parseEntryText(declaration.example).tags;
    const canonical = only === undefined ? null : tagText(name, only.attributes.map((attribute) => [attribute.name, attribute.value] as const), "self");
    if (only === undefined || others.length > 0 || only.kind !== "self" || only.name !== name || declaration.example !== canonical) return `example must be one self-closing <${name} … /> written canonically`;
    return null;
}

/** 只登记一个标签的表：校验 `example` 用。 */
function singleTagRegistry(tag: RegisteredTag): TagRegistry {
    return {byName: new Map([[tag.name, tag]]), diagnostics: [], digest: tagRegistryDigest([tag], [])};
}

/**
 * 建登记表（tags.md 输出 1、2）：先按 id 去重（同 `canon.marks`，`admitDeclarations`），再逐条校验，最后同名的几条都不登记。
 * `declaration` 里带贡献 id。
 */
export function buildTagRegistry(contributions: readonly PluginContribution<unknown>[]): TagRegistry {
    const diagnostics: TagRegistryDiagnostic[] = [];
    const {admitted, rejected} = admitDeclarations(contributions);
    for (const item of rejected) diagnostics.push({code: "canon.tags.declaration-invalid", id: item.id, plugin: item.plugin, message: item.message});
    const byName = new Map<string, RegisteredTag[]>();
    for (const {id, plugin, declaration} of admitted) {
        const problem = tagDeclarationProblem(declaration);
        if (problem !== null) {
            diagnostics.push({code: "canon.tags.declaration-invalid", id, plugin, message: problem});
            continue;
        }
        const {id: _id, ...rest} = declaration as TagDeclaration & {readonly id: string};
        const name = tagNameOf(id);
        // 贡献 id 恰好是“插件 id.标签名”（输出 1）：前缀核对只保证以插件 id 开头，`a.sub.Gauge` 会让同一个 id 有两种归属。
        if (id !== `${plugin}.${name}`) {
            diagnostics.push({code: "canon.tags.declaration-invalid", id, plugin, message: `id must be ${plugin}.<TagName>`});
            continue;
        }
        // 视图标签拿到模块的写入入口：只有类型的主人能给它做视图（同原来 canon.component-views 的 idPrefix: "plugin"）。
        if (rest.component !== undefined && !rest.component.startsWith(`${plugin}.`)) {
            diagnostics.push({code: "canon.tags.declaration-invalid", id, plugin, message: `component must be a type of plugin ${plugin}`});
            continue;
        }
        // 复制再冻结：登记表按摘要复用绑定与描述，交进来的声明对象之后被改了，内容就与摘要对不上（w00055 t06 实现审查）。
        byName.set(name, [...(byName.get(name) ?? []), deepFreeze({id, plugin, name, declaration: structuredClone(rest)})]);
    }
    const accepted = new Map<string, RegisteredTag>();
    for (const [name, list] of byName) {
        if (list.length === 1) accepted.set(name, list[0]!);
        else {
            const ids = list.map((other) => other.id).sort();
            for (const item of list) diagnostics.push({code: "canon.tags.name-conflict", id: item.id, plugin: item.plugin, message: `tag <${name}> is declared by ${ids.join(", ")}`});
        }
    }
    // 诊断按 id 与码排：交进来的先后不同、内容相同时摘要相同（输出 4）。
    diagnostics.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : left.code < right.code ? -1 : left.code > right.code ? 1 : 0));
    return {byName: accepted, diagnostics, digest: tagRegistryDigest(accepted.values(), diagnostics)};
}

