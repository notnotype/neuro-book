/**
 * 写入失败给作者看的一句（failures.ts，docs/specs/canon/author-ui.md 输出 14 与“失败与恢复”）：加字段、恢复字段常碰到的几种校验不过
 * 写成能照着改的话，别的校验不过照旧带服务的说明。
 */

import {describe, expect, it} from "bun:test";

import {failureText} from "./failures";

const validation = (code: string) => failureText({code: "validation-failed", problems: [{code, path: "ops[0]", message: "internal message"}]} as never).text;

describe("failureText", () => {
    it("同名、名字被占用、上限不在这个条目上各是一句；别的校验不过带服务的说明", () => {
        expect(validation("label-taken")).toMatchObject({key: "failure.labelTaken"});
        expect(validation("id-taken")).toMatchObject({key: "failure.idTaken"});
        expect(validation("field-referenced")).toMatchObject({key: "failure.fieldReferenced"});
        expect(validation("type-mismatch")).toMatchObject({key: "failure.validation", params: {reason: "internal message"}});
    });
});
