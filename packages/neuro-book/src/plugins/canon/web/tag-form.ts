/**
 * 登记标签的属性浮层（author-ui.md 输出 48）按声明列哪些行、第一处问题是什么。属性值的判定与内核同一份（`integerValue`，tags.md
 * 输出 3）；这里只挑出作者在浮层里就能改掉的几类，其余（例如地址指向不存在的字段）应用时由写入检查报。
 */

import {integerValue} from "@notnotype/nb-canon/grammar";
import type {TagAttributeSpec, TagDeclaration} from "@notnotype/nb-canon/grammar";

/** 浮层的一行：声明了的按声明的先后，后面是声明里没有的旧属性（`spec` 为 null，只能去掉）。 */
export interface TagFormRow {
    readonly name: string;
    readonly spec: TagAttributeSpec | null;
    readonly value: string | undefined;
}

export function tagFormRows(declaration: TagDeclaration | undefined, attributes: ReadonlyArray<readonly [string, string]>): TagFormRow[] {
    const written = new Map(attributes);
    const declared = Object.entries(declaration?.attributes ?? {});
    const known = new Set(declared.map(([name]) => name));
    return [
        ...declared.map(([name, spec]) => ({name, spec, value: written.get(name)})),
        ...attributes.filter(([name]) => !known.has(name)).map(([name, value]) => ({name, spec: null, value})),
    ];
}

/** 一处问题：哪个属性、哪一类，界面按类写原因。 */
export type TagFormProblem =
    | {readonly attribute: string; readonly kind: "required"}
    | {readonly attribute: string; readonly kind: "integer"; readonly min?: number; readonly max?: number}
    | {readonly attribute: string; readonly kind: "option"}
    | {readonly attribute: string; readonly kind: "too-long"; readonly max: number}
    | {readonly attribute: string; readonly kind: "quote"};

/** 第一处问题（按行的先后）；能应用时为 null。没写的非必填属性不算问题。 */
export function tagFormProblem(rows: readonly TagFormRow[]): TagFormProblem | null {
    for (const {name, spec, value} of rows) {
        if (value === undefined || value === "") {
            if (spec?.required === true) return {attribute: name, kind: "required"};
            continue;
        }
        if (value.includes('"')) return {attribute: name, kind: "quote"};
        if (spec === null) continue;
        if (spec.kind === "integer") {
            const number = integerValue(value);
            if (number === null || (spec.min !== undefined && number < spec.min) || (spec.max !== undefined && number > spec.max)) return {attribute: name, kind: "integer", ...(spec.min === undefined ? {} : {min: spec.min}), ...(spec.max === undefined ? {} : {max: spec.max})};
        } else if (spec.kind === "enum" && !spec.options.includes(value)) {
            return {attribute: name, kind: "option"};
        } else if (spec.kind === "text" && spec.maxLength !== undefined && [...value].length > spec.maxLength) {
            return {attribute: name, kind: "too-long", max: spec.maxLength};
        }
    }
    return null;
}

/** 第一个必填属性的名字（新插入时焦点落在它上面）；没有必填的给第一个声明的属性。 */
export function firstAttribute(rows: readonly TagFormRow[]): string | null {
    return rows.find((row) => row.spec?.required === true)?.name ?? rows.find((row) => row.spec !== null)?.name ?? null;
}
