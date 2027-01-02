/**
 * 内置角色表与服务、kit 按 id 取角色的对应：少了哪一个，那条路径就取不到模型（审批、压缩、缺省的主模型）。
 */

import {describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {MODEL_ROLES} from "@notnotype/nb-harness/kit/shapes";

import {BUILTIN_ROLES, DEFAULT_ROLES, defaultRolesFor, MODEL_ROLE_IDS, RolesSchema} from "./shapes";
import {normalizeRoles} from "./normalize";

const builtinIds = new Set(BUILTIN_ROLES.map((role) => role.id));

describe("内置角色", () => {
    it("含服务按 id 取的每个角色", () => {
        for (const id of Object.values(MODEL_ROLE_IDS)) expect(builtinIds.has(id)).toBe(true);
    });

    it("含 nb-harness 的 kit 按角色取模型时用的每个 id", () => {
        for (const id of Object.values(MODEL_ROLES)) expect(builtinIds.has(id)).toBe(true);
    });

    it("缺省的角色设置是每个内置角色各一条、都未绑定，且符合设置形状", () => {
        expect(DEFAULT_ROLES.items.map((role) => role.id)).toEqual(BUILTIN_ROLES.map((role) => role.id));
        expect(DEFAULT_ROLES.items.every((role) => role.model === null)).toBe(true);
        expect(Value.Check(RolesSchema, DEFAULT_ROLES)).toBe(true);
    });

    it("旧设置补全应用声明的新内置专精角色：插在已有内置专精之后，不丢自建角色、不与同名自建角色冲突", () => {
        const appBuiltins = [...BUILTIN_ROLES, {id: "prose", axis: "specialist" as const}, {id: "plot", axis: "specialist" as const}];
        const legacy = {
            items: [
                ...defaultRolesFor(BUILTIN_ROLES).items.map((role) => (role.id === "main" ? {...role, model: "one/m"} : role)),
                {id: "custom-1", axis: "specialist" as const, name: "写正文", description: "用户自己建的", model: "one/custom"},
            ],
        };
        const upgraded = normalizeRoles(legacy, appBuiltins);
        expect(upgraded.items.map((role) => role.id)).toEqual(["tiny", "fast", "main", "deep", "compaction", "prose", "plot", "custom-1"]);
        expect(upgraded.items.find((role) => role.id === "main")?.model).toBe("one/m");
        expect(upgraded.items.find((role) => role.id === "prose")).toEqual({id: "prose", axis: "specialist", name: "", description: "", model: null});
        expect(upgraded.items.find((role) => role.id === "plot")).toEqual({id: "plot", axis: "specialist", name: "", description: "", model: null});
        expect(upgraded.items.find((role) => role.id === "custom-1")).toEqual({id: "custom-1", axis: "specialist", name: "写正文", description: "用户自己建的", model: "one/custom"});
    });
});
