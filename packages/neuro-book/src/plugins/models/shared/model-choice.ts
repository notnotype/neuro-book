/**
 * 设置里“用哪个模型”的那个下拉（docs/specs/models/settings-pages.md 的“别处选模型”）：岗位页、拆节拍这类“缺省跟着一项用途、也能单独指定”
 * 的地方共用同一份选项与说明，控件是 nb-ui 的 `SearchSelect`。这里只算要显示什么；值怎么存由调用方定。
 */

import {roleOfReference, roleReference} from "@notnotype/nb-models/config";
import type {ModelRow, ModelsSnapshot, SnapshotRole} from "@notnotype/nb-models/contract";

import type {TextResolver} from "nbook/shared/localized-text";

import type {SelectionRow} from "./selection";
import {builtinRoleNameKey, modelsText} from "./text";

/** 跟随默认：下拉与存下来的值都用空串。 */
export const FOLLOW_MODEL = "";

export interface ModelChoiceOption {
    readonly value: string;
    readonly label: string;
    readonly description?: string;
    readonly iconClass?: string;
    readonly disabled?: boolean;
}

export interface ModelChoiceField {
    readonly value: string;
    readonly options: readonly ModelChoiceOption[];
    readonly disabled: boolean;
    /** 说明行：有问题时换成问题。 */
    readonly hint: string;
    readonly warning: boolean;
}

/** 选用数据：能选的模型与按引用取到的行（含用不了的，没有这个模型时为 null）。 */
export interface ModelChoiceRows {
    readonly rows: readonly SelectionRow[];
    readonly lookup: ReadonlyMap<string, ModelRow | null>;
}

/** 显示一个选择要按引用取的模型：各用途绑着的，加上它直接指名的那个。 */
export function modelChoiceReferences(snapshot: ModelsSnapshot, value: string): string[] {
    const bound = snapshot.roles.flatMap((role) => (role.model === null ? [] : [role.model]));
    return [...new Set(value === FOLLOW_MODEL || roleOfReference(value) !== null ? bound : [...bound, value])];
}

function roleName(role: SnapshotRole, text: TextResolver): string {
    const key = builtinRoleNameKey(role);
    if (key !== null) return text.t(modelsText(key));
    return role.name === "" ? role.id : role.name;
}

export function modelChoiceField(input: {
    /** `FOLLOW_MODEL`、`role:<用途>` 或 `<服务商>/<模型>`。 */
    readonly value: string;
    /** 跟随默认时用的那项用途。 */
    readonly role: string;
    /** null 是还在取，或模型服务不在（`failed`）。 */
    readonly snapshot: ModelsSnapshot | null;
    readonly models: ModelChoiceRows;
    readonly failed: boolean;
    readonly text: TextResolver;
    /** 选中的模型用得了、但缺这里要的能力时的一句话；不缺时为 null。 */
    readonly gaps?: (model: ModelRow) => string | null;
}): ModelChoiceField {
    const {value, snapshot, models: selection, text} = input;
    const follow: ModelChoiceOption = {value: FOLLOW_MODEL, label: text.t(modelsText("choice.follow"))};
    if (snapshot === null) {
        // 下拉只有当前值，不能选。
        return {
            value,
            options: value === FOLLOW_MODEL ? [follow] : [follow, {value, label: roleOfReference(value) ?? value}],
            disabled: true,
            hint: input.failed ? text.t(modelsText("choice.serviceUnavailable")) : "",
            warning: input.failed,
        };
    }
    const followRole = snapshot.roles.find((role) => role.id === input.role);
    const followName = followRole === undefined ? input.role : roleName(followRole, text);
    /** 按引用取到的行；`undefined` 是还在取（这时不报“模型不在了”，免得一闪而过的误报），null 是确认没有。 */
    const findModel = (reference: string): ModelRow | null | undefined => selection.lookup.get(reference);
    const providerName = new Map(snapshot.providers.map((provider) => [provider.id, provider.name] as const));
    const modelName = (reference: string | null): string | undefined => (reference === null ? undefined : findModel(reference)?.name ?? reference);
    const mainRole = snapshot.roles.find((role) => role.id === "main");
    const mainModelName = modelName(mainRole?.model ?? null);
    const builtinNames = new Set(snapshot.roles.filter((role) => role.builtin).map((role) => roleName(role, text).trim()).filter((name) => name !== ""));
    const collidingNames = new Set(snapshot.roles.filter((role) => !role.builtin).map((role) => roleName(role, text).trim()).filter((name) => name !== "" && builtinNames.has(name)));
    const roleDescription = (role: SnapshotRole): string => {
        const base = role.model !== null
            ? modelName(role.model)!
            : role.id === "main"
                ? text.t(modelsText("choice.unbound"))
                : mainModelName === undefined
                    ? text.t(modelsText("choice.followMain"))
                    : text.t(modelsText("choice.followMainModel", {model: mainModelName}));
        if (!collidingNames.has(roleName(role, text).trim())) return base;
        const tag = text.t(modelsText(role.builtin ? "roles.builtinTag" : "roles.customTag"));
        return `${tag} · ${base}`;
    };
    const roles = snapshot.roles.map((role): ModelChoiceOption => ({
        value: roleReference(role.id),
        label: roleName(role, text),
        description: roleDescription(role),
        iconClass: "i-lucide-layers",
    }));
    const models = selection.rows.map((row): ModelChoiceOption => ({value: `${row.provider}/${row.id}`, label: row.name, description: providerName.get(row.provider) ?? row.provider}));
    const options: ModelChoiceOption[] = [{...follow, ...(followRole === undefined ? {} : {description: followName})}, ...roles, ...models];

    // 解析顺序同服务端：指名的模型，否则选的用途，都没有时用缺省的用途。用不了的只说用不了，不说缺什么。
    const problem = ((): string | null => {
        const gaps = (found: ModelRow | null | undefined): string | null => (found === null || found === undefined ? null : input.gaps?.(found) ?? null);
        const chosen = roleOfReference(value);
        if (value !== FOLLOW_MODEL && chosen === null) {
            const found = findModel(value);
            if (found === undefined) return null;
            return found !== null && found.usable ? gaps(found) : text.t(modelsText("choice.modelGone"));
        }
        const id = chosen ?? input.role;
        const role = snapshot.roles.find((candidate) => candidate.id === id);
        if (role === undefined) return text.t(modelsText("choice.roleGone"));
        const effectiveRef = role.model ?? (role.id === "main" ? null : mainRole?.model ?? null);
        if (role.status === "ok") return gaps(effectiveRef === null ? null : findModel(effectiveRef));
        // 未绑定的非主力角色跟着主力失败时，指出是主力没选或不可用。
        const blamed = role.model === null && role.id !== "main" && mainRole !== undefined ? mainRole : role;
        return text.t(modelsText(role.status === "unbound" ? "choice.roleUnbound" : "choice.roleBroken", {role: roleName(blamed, text)}));
    })();
    // 选着的现在选不到时补一个停用的项：下拉里还看得到选的是谁，同模型角色页。
    if (value !== FOLLOW_MODEL && !options.some((option) => option.value === value)) {
        options.push({value, label: roleOfReference(value) ?? value, description: text.t(modelsText("choice.unavailable")), disabled: true});
    }
    return {value, options, disabled: false, hint: problem ?? text.t(modelsText("choice.followHint", {role: followName})), warning: problem !== null};
}
