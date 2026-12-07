import {Type, type TProperties, type TSchema, type TObject} from "typebox";

/** 严格对象：禁止未声明的多余属性，防止客户端静默传参或越权字段注入。 */
export function StrictObject<T extends TProperties>(properties: T): TObject<T> {
    return Type.Object(properties, {additionalProperties: false});
}

export function Nullable<T extends TSchema>(schema: T) {
    return Type.Union([schema, Type.Null()]);
}

export function LiteralUnion<const T extends readonly string[]>(values: T) {
    return Type.Union(values.map((value) => Type.Literal(value)) as [ReturnType<typeof Type.Literal<T[number]>>, ...ReturnType<typeof Type.Literal<T[number]>>[]]);
}

export const NonEmptyId = Type.String({minLength: 1, maxLength: 64});
export const PositiveInt = Type.Integer({minimum: 1});
export const NonNegativeInt = Type.Integer({minimum: 0});
export const IsoDateTime = Type.String({minLength: 10, maxLength: 64});
