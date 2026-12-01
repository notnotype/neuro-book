/**
 * 登记的标签（docs/specs/canon/tags.md）在读法里要用的部分：声明与登记表的类型、整数属性的写法，以及“一个标签的某个属性是什么”的
 * 唯一查询。声明的校验与建表在 `components/tags.ts`：登记表只由项目进程建、交给世界，别处经世界的 `tags` 读取拿到同一张
 * （tags.md 输出 4），不各自从声明建表（各建一份时，几个进程拿到声明的时刻不同，同一段文字会被判得不一样）。
 */

import {stableStringify} from "../core/stable-json";
import {builtinRule, ownEntry, type AttributeRole} from "./builtin-tags";

/** 一个属性（tags.md 输入与前置条件）。文字是给模型的中文；作者界面另按语言取。 */
export type TagAttributeSpec = {
    readonly label: string;
    readonly doc?: string;
    readonly required?: boolean;
} & (
    | {readonly kind: "address"}
    | {readonly kind: "entry"}
    | {readonly kind: "integer"; readonly min?: number; readonly max?: number; readonly default?: number}
    | {readonly kind: "enum"; readonly options: readonly string[]; readonly default?: string}
    | {readonly kind: "text"; readonly maxLength?: number}
);

export interface TagDescribeSegment {
    readonly text: string;
    /** 一个属性名：作者没写这个属性时整段不出。 */
    readonly when?: string;
}

export interface TagDeclaration {
    readonly title: string;
    readonly icon?: string;
    readonly display?: "inline" | "block";
    readonly attributes?: Readonly<Record<string, TagAttributeSpec>>;
    readonly reads?: readonly string[];
    readonly describe?: readonly TagDescribeSegment[];
    readonly usage: string;
    readonly looks: string;
    readonly example: string;
    /**
     * 这个标签是哪个模块类型的视图（tags.md 的视图标签，w00055 t08）：界面拿到同一条目上这个模块的读写入口，所以只放给类型的主人
     * （类型 id 以登记它的插件 id 开头，建表时查），而且只能整块（`display: "block"`）、不写 `reads`（读的是整个模块）。
     */
    readonly component?: string;
    /** 视图还会读同一条目上的哪些模块（类型 id）：只是依赖的声明，不是权限。 */
    readonly uses?: readonly string[];
}

export interface RegisteredTag {
    /** 贡献 id，形如 `<插件 id>.<标签名>`。 */
    readonly id: string;
    readonly plugin: string;
    readonly name: string;
    readonly declaration: TagDeclaration;
}

export interface TagRegistryDiagnostic {
    readonly code: "canon.tags.declaration-invalid" | "canon.tags.name-conflict";
    readonly id: string;
    readonly plugin: string;
    readonly message: string;
}

export interface TagRegistry {
    readonly byName: ReadonlyMap<string, RegisteredTag>;
    readonly diagnostics: readonly TagRegistryDiagnostic[];
    /** 声明与诊断的稳定序列化：读取输入的摘要用（model.md 输出 36），内容相同的两张表摘要相同。 */
    readonly digest: string;
}

/** 整数属性的写法（tags.md 输出 3）：作者表单与写入检查用同一个判定，规范写法里不会有两种等值的写法。 */
export const INTEGER_PATTERN = /^-?(0|[1-9][0-9]*)$/u;

/** 整数属性的值；不合写法时为 null。 */
export function integerValue(text: string): number | null {
    if (!INTEGER_PATTERN.test(text)) return null;
    const value = Number(text);
    return Number.isSafeInteger(value) ? value : null;
}

/** 贡献 id 的最后一段就是标签名（tags.md 术语）。 */
export const tagNameOf = (id: string): string => id.slice(id.lastIndexOf(".") + 1);

/**
 * 登记表的摘要（tags.md 输出 4）：按 id 排的声明与诊断的稳定序列化，另记各标签属性的声明先后（稳定序列化给对象的键排序，自动生成
 * 的描述却按先后写）。绑定缓存与读取输入都按它分代，所以每张登记表都要用它算，不能手写。
 */
export function tagRegistryDigest(tags: Iterable<RegisteredTag>, diagnostics: readonly TagRegistryDiagnostic[]): string {
    const sorted = [...tags].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
    return stableStringify({tags: sorted.map((tag) => [tag.id, tag.declaration, Object.keys(tag.declaration.attributes ?? {})]), diagnostics});
}

/** 空的登记表：还没有声明交进来、或调用方不带登记表时用；摘要与交进来一张空表时相同。 */
export const EMPTY_TAG_REGISTRY: TagRegistry = {byName: new Map(), diagnostics: [], digest: tagRegistryDigest([], [])};

/**
 * 世界的 `tags` 读取交回的那张表按名字索引回登记表（Agent 工具用；浏览器的 `tag-kit.ts` 在首屏加载、不引 grammar 主入口，就地写了同样的几行）：不重新校验、不重算摘要，判定与世界是同一张表
 * （tags.md 输出 4 的“同一次渲染、检查只读一张登记表”）。
 */
export function tagRegistryFromRead(read: {readonly items: readonly RegisteredTag[]; readonly diagnostics: readonly TagRegistryDiagnostic[]; readonly digest: string}): TagRegistry {
    return {byName: new Map(read.items.map((tag) => [tag.name, tag])), diagnostics: read.diagnostics, digest: read.digest};
}

/**
 * 一个属性在一个标签上的角色；不是这个标签能写的属性时为 null。主文字里凡是要知道“哪个属性是地址、哪个是条目 id”的地方
 * （检查、读取的收集、换条目 id、去值）都经这里，不各自写死属性名。
 */
export function attributeRole(tagName: string, attribute: string, tags: TagRegistry | null): AttributeRole | null {
    const builtin = builtinRule(tagName);
    if (builtin !== undefined) return ownEntry(builtin.attributes, attribute) ?? null;
    const spec = ownEntry(tags?.byName.get(tagName)?.declaration.attributes, attribute);
    if (spec === undefined) return null;
    return spec.kind === "address" ? "address" : spec.kind === "entry" ? "entry" : "value";
}
