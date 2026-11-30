/**
 * 本包写 schema 用的小工具，不从包入口转出（同 `nb-site-identity-contract/src/schema.ts`）。
 */

import {Type} from "typebox";
import type {TLiteral, TNull, TObject, TProperties, TSchema, TUnion} from "typebox";

/** 可空：Spec 里“没有时为 null”的字段都给 `null`，不省略键。 */
export function nullable<Schema extends TSchema>(schema: Schema): TUnion<[Schema, TNull]> {
    return Type.Union([schema, Type.Null()]);
}

/** 拒收多余键的对象：请求用它是合同，响应用它让合同测试拦下多带的字段。 */
export function strictObject<Properties extends TProperties>(properties: Properties, options: {readonly minProperties?: number} = {}): TObject<Properties> {
    return Type.Object(properties, {...options, additionalProperties: false});
}

type LiteralTuple<Values extends readonly string[]> = {-readonly [Index in keyof Values]: TLiteral<Values[Index]>};

/** 取值是一组字符串之一；`values` 要是元组（`as const`），TypeBox 才推得出 `Static`。 */
export function literalUnion<const Values extends readonly string[]>(values: Values): TUnion<LiteralTuple<Values>> {
    return Type.Union(values.map((value) => Type.Literal(value))) as TUnion<LiteralTuple<Values>>;
}

/**
 * 整个字符串长 `min` 到 `max` 个码点的 `pattern`。TypeBox 的 `minLength`、`maxLength` 数的是字素，不用它们；
 * TypeBox 以 `u` 标志编译 `pattern`，这时 `[\s\S]` 一次匹配一个码点（同账号合同包 `fields.ts` 的文件头）。
 */
export function codePointPattern(min: number, max: number): string {
    return `^[\\s\\S]{${min},${max}}$`;
}
