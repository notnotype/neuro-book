/**
 * 登记标签的属性浮层（author-ui.md 输出 48）按声明列哪些行、第一处问题是什么，与世界指出的写法问题怎样说给作者。属性值的
 * 判定照内核的 `registeredProblems`（nb-canon `grammar/check.ts`：整数用同一个 `integerValue`，长度按 UTF-16 计，条目属性只写空格
 * 算没写，tags.md 输出 3）；这里只挑出作者在浮层里就能改掉的几类，其余（例如地址指向不存在的字段）应用时由写入检查报。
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
    | {readonly attribute: string; readonly kind: "quote"}
    /** 声明外的旧属性：原样的旧写法放行（基线，canon.rendering 输出 19），改了别处以后的新写法里带着它就拒收，要先去掉。 */
    | {readonly attribute: string; readonly kind: "stale"};

/** 第一处问题（按行的先后）；能应用时为 null。没写的非必填属性不算问题。`changed` 是浮层里改过（写回的不再是原样的旧写法）。 */
export function tagFormProblem(rows: readonly TagFormRow[], changed: boolean): TagFormProblem | null {
    for (const {name, spec, value} of rows) {
        // 条目属性只写空格，内核同样当没写（`value.trim()`）；别的种类的空值在写回时去掉了属性，只有没写这一种。
        if (value === undefined || value === "" || (spec?.kind === "entry" && value.trim() === "")) {
            if (spec?.required === true || (spec?.kind === "entry" && value !== undefined && value !== "")) return {attribute: name, kind: "required"};
            continue;
        }
        if (value.includes('"')) return {attribute: name, kind: "quote"};
        if (spec === null) {
            if (changed) return {attribute: name, kind: "stale"};
            continue;
        }
        if (spec.kind === "integer") {
            const number = integerValue(value);
            if (number === null || (spec.min !== undefined && number < spec.min) || (spec.max !== undefined && number > spec.max)) return {attribute: name, kind: "integer", ...(spec.min === undefined ? {} : {min: spec.min}), ...(spec.max === undefined ? {} : {max: spec.max})};
        } else if (spec.kind === "enum" && !spec.options.includes(value)) {
            return {attribute: name, kind: "option"};
        } else if (spec.kind === "text" && spec.maxLength !== undefined && value.length > spec.maxLength) {
            return {attribute: name, kind: "too-long", max: spec.maxLength};
        }
    }
    return null;
}

/** 世界指出的写法问题（内核的 `RegisteredMismatch`，值项 `invalid` 里带着）。 */
export interface TagMismatch {
    readonly reason?: "has-content" | "not-self-closing" | "duplicate-attribute" | "unknown-attribute" | "bad-value" | "missing-attribute";
    readonly attribute?: string;
}

/** 写法问题说给作者的文案键与参数：按问题码，不用内核写给模型的英文原句。`label` 把属性换成作者界面里的属性名。 */
export function tagMismatchWords(mismatch: TagMismatch, label: (attribute: string) => string): {readonly key: "chipEdit.tagRequired" | "chipEdit.tagBadValue" | "chipEdit.tagUnknownAttribute" | "chipEdit.tagTwice" | "chipEdit.tagShape" | "chipEdit.stateInvalid"; readonly params: {readonly label: string}} {
    const params = {label: mismatch.attribute === undefined ? "" : label(mismatch.attribute)};
    switch (mismatch.reason) {
        case "missing-attribute":
            return {key: "chipEdit.tagRequired", params};
        case "bad-value":
            return {key: "chipEdit.tagBadValue", params};
        case "unknown-attribute":
            // 声明外的属性没有作者界面的名字，写原文的属性名。
            return {key: "chipEdit.tagUnknownAttribute", params: {label: mismatch.attribute ?? ""}};
        case "duplicate-attribute":
            return {key: "chipEdit.tagTwice", params};
        case "has-content":
        case "not-self-closing":
            return {key: "chipEdit.tagShape", params};
        case undefined:
            return {key: "chipEdit.stateInvalid", params};
    }
}
