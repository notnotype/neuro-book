/**
 * NeuroBook 内置模型角色（docs/specs/models/service.md）：在 `@notnotype/nb-models/config` 的通用五角色之外，
 * 补上“写正文”（`prose`）与“剧情整理”（`plot`）两个内置专门用途角色，均不可删除，缺省跟随主力。
 */

import {BUILTIN_ROLES, defaultRolesFor} from "@notnotype/nb-models/config";
import type {BuiltinRoleSpec, RolesConfig} from "@notnotype/nb-models/config";

/** 应用专有的内置角色 id：写整章/照某一版改用 `prose`，拆节拍/对上正文/记账用 `plot`。 */
export const NBOOK_MODEL_ROLES = {prose: "prose", plot: "plot"} as const;

export const NBOOK_BUILTIN_ROLES: ReadonlyArray<BuiltinRoleSpec> = [
    ...BUILTIN_ROLES,
    {id: NBOOK_MODEL_ROLES.prose, axis: "specialist"},
    {id: NBOOK_MODEL_ROLES.plot, axis: "specialist"},
];

export const NBOOK_DEFAULT_ROLES: RolesConfig = defaultRolesFor(NBOOK_BUILTIN_ROLES);
