/**
 * 本包写看板 schema 用的小工具，不从包入口转出（同 `nb-site-feedback-contract/src/schema.ts`）。
 */

import {Type} from "typebox";
import type {TLiteral, TNull, TObject, TProperties, TSchema, TUnion} from "typebox";

/** 可空：Spec 里“没有时为 null”的字段都给 `null`，不省略键。 */
export function nullable<Schema extends TSchema>(schema: Schema): TUnion<[Schema, TNull]> {
    return Type.Union([schema, Type.Null()]);
}

/** 拒收多余键的对象：查询串用它是合同，响应用它让合同测试拦下多带的字段。 */
export function strictObject<Properties extends TProperties>(properties: Properties): TObject<Properties> {
    return Type.Object(properties, {additionalProperties: false});
}

type LiteralTuple<Values extends readonly string[]> = {-readonly [Index in keyof Values]: TLiteral<Values[Index]>};

/** 取值是一组字符串之一；`values` 要是元组（`as const`），TypeBox 才推得出 `Static`。 */
export function literalUnion<const Values extends readonly string[]>(values: Values): TUnion<LiteralTuple<Values>> {
    return Type.Union(values.map((value) => Type.Literal(value))) as TUnion<LiteralTuple<Values>>;
}
