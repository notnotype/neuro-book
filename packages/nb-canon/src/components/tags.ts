/**
 * `canon.tags` 的声明校验与建登记表（docs/specs/canon/tags.md 输出 1、2、4）。只在项目进程里建表、交给世界；贡献点的 `validate`
 * 用同一个单条校验。读法里要用的类型与属性角色在 `grammar/registry.ts`。
 */

import {Type} from "typebox";

import {BUILTIN_TAGS} from "../grammar/builtin-tags";
import {checkEntryText} from "../grammar/check";
import {parseAddress} from "../grammar/expression";
import {parseEntryText} from "../grammar/parse";
import {tagNameOf, type RegisteredTag, type TagAttributeSpec, type TagDeclaration, type TagRegistry, type TagRegistryDiagnostic} from "../grammar/registry";
import {HTML_NAMES} from "../grammar/tags";
import {schemaProblems} from "../core/schema";
import {stableStringify} from "../core/stable-json";
import {admitDeclarations, type PluginContribution} from "./declarations";
import {describeProblem} from "../render/describe";

const ATTRIBUTE_KINDS = ["address", "entry", "integer", "enum", "text"] as const;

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
        describe: Type.Optional(Type.Array(Type.Object({text: Type.String({minLength: 1}), when: Type.Optional(Type.String())}, {additionalProperties: false}))),
        usage: Type.String({minLength: 1}),
        looks: Type.String({minLength: 1}),
        example: Type.String({minLength: 1}),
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
        if (!parseAddress(address).ok) return `reads: "${address}" is not a field address`;
    }
    const describe = describeProblem(declaration);
    if (describe !== null) return describe;
    const alone = singleTagRegistry({id: declaration.id, plugin: declaration.id.slice(0, declaration.id.length - name.length - 1), name, declaration});
    const example = parseEntryText(declaration.example);
    const problems = checkEntryText(example, {tags: alone});
    if (problems.length > 0) return `example: ${problems[0]!.message}`;
    const [only, ...others] = example.tags;
    if (only === undefined || others.length > 0 || only.place !== "live" || only.kind !== "self" || only.name !== name) return `example must use <${name} … />`;
    return null;
}

/** 只登记一个标签的表：校验 `example` 用。 */
function singleTagRegistry(tag: RegisteredTag): TagRegistry {
    return {byName: new Map([[tag.name, tag]]), diagnostics: [], digest: ""};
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
        byName.set(name, [...(byName.get(name) ?? []), {id, plugin, name, declaration: rest}]);
    }
    const accepted = new Map<string, RegisteredTag>();
    for (const [name, list] of byName) {
        if (list.length === 1) accepted.set(name, list[0]!);
        else for (const item of list) diagnostics.push({code: "canon.tags.name-conflict", id: item.id, plugin: item.plugin, message: `tag <${name}> is declared by ${list.map((other) => other.id).join(", ")}`});
    }
    const sorted = [...accepted.values()].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
    // 稳定序列化会给对象的键排序，属性的声明先后却决定自动生成的描述（输出 5），所以另记一份先后。
    const digest = stableStringify({tags: sorted.map((tag) => [tag.id, tag.declaration, Object.keys(tag.declaration.attributes ?? {})]), diagnostics});
    return {byName: accepted, diagnostics, digest};
}

