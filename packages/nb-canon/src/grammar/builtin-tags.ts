/**
 * 内置标签的属性（docs/specs/canon/rendering.md 输入一节的白名单表、输出 9）：作者能写的属性各是什么角色，程序加的装饰有哪些。
 * 单放一个模块：检查、去值、换条目 id、读取的收集与登记表都要用，放进其中任何一个都会让它们互相引用。
 */

/**
 * 属性的角色：`address` 是字段地址（写法同 `V` 的 `of`）；`entry` 是条目 id（`$代号` 与临时 id 会被换掉，记进读取与提到）；
 * `expression` 是式子（里面的 `ref('…')` 是条目 id）；`value` 是普通的值。
 */
export type AttributeRole = "address" | "entry" | "expression" | "value";

export interface BuiltinTagRule {
    /** 作者能写的属性与角色。 */
    readonly attributes: Readonly<Record<string, AttributeRole>>;
    /** 程序读的时候加的属性（输出 9），写进源文拒收，交回时去掉。 */
    readonly decorations: ReadonlySet<string>;
}

export const BUILTIN_TAG_RULES: Readonly<Record<string, BuiltinTagRule>> = {
    V: {attributes: {of: "address", entry: "entry", expr: "expression"}, decorations: new Set(["label", "incomplete", "unavailable"])},
    If: {attributes: {test: "expression"}, decorations: new Set(["value"])},
    ElseIf: {attributes: {test: "expression"}, decorations: new Set(["value"])},
    Else: {attributes: {}, decorations: new Set()},
    Ref: {attributes: {id: "entry"}, decorations: new Set(["name"])},
    Image: {attributes: {src: "value", of: "address", alt: "value"}, decorations: new Set(["path"])},
};

export const BUILTIN_TAGS: ReadonlySet<string> = new Set(Object.keys(BUILTIN_TAG_RULES));

/**
 * 按名字取一张表里的项，只认表自己的键。标签名、属性名来自作者写的主文字与插件的声明，普通的下标会读到原型上的
 * `constructor`、`toString`、`__proto__`，白名单因此形同虚设（w00055 t06 实现审查第 1 条）。
 */
export function ownEntry<T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
    return record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;
}

/** 内置标签的规则；不是内置标签时为 undefined。 */
export const builtinRule = (name: string): BuiltinTagRule | undefined => ownEntry(BUILTIN_TAG_RULES, name);
