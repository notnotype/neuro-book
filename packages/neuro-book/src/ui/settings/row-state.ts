/**
 * 一行设置在某个标签下的样子（docs/specs/settings/settings-window.md 输出 10–13、18），由配置服务的 `inspect` 结果算出：
 * `SettingsRow` 据此画控件、沿用说明、已修改圆点、覆盖提示与停用。纯函数，不读配置服务。
 */

import type {LayerInspection, SettingDefinition, SettingInspection, SettingLayer, SettingsService, WrittenSettingDeclaration} from "nbook/shared/settings";
import {sameJson} from "nbook/shared/same-json";

/**
 * 一行标题后面的状态原因（输出 9）：色调按严重程度分，行只画一个图标，取最重的，提示逐条列出。
 * `announced`：控件自己已经经 `aria-describedby` 念过这条（例如 `bare` 的 `SchemaField` 带着自己的警告与状态），行只画
 * 图标与提示，不再写一份读屏文字，免得念两遍。
 */
export type SettingsRowReason = {readonly tone: "error" | "warning" | "muted"; readonly text: string; readonly announced?: boolean};

export type SettingsRowState =
    /** 这一层可以写：`value` 是控件显示的值（写了取这一层，没写取下一层），`modified` 即“已修改”。 */
    | {readonly kind: "edit"; readonly value: unknown; readonly modified: boolean; readonly blocked: boolean}
    /** 本作品标签、项目层没写：沿用下一层的值。 */
    | {readonly kind: "inherit"; readonly inherited: unknown; readonly blocked: boolean}
    /** 看着一本书、而这一项只有所有作品共用的一份：显示那一份的值，拨不动。 */
    | {readonly kind: "shared"; readonly value: unknown}
    /** 看着所有作品、而这一项只能给单本书设：没有值可看。 */
    | {readonly kind: "not-allowed"};

type Written = {readonly value: unknown} | null;

/** 这一层写了这个键：层无效时取上一份有效内容里的值（输出 13 的“显示上一份有效值”）。 */
export function writtenIn(layer: LayerInspection<unknown>): Written {
    if ((layer.status === "ok" || layer.status === "invalid") && Object.hasOwn(layer, "value")) return {value: layer.value};
    return null;
}

/**
 * 这一层改过没有（输出 12）。所有作品的范围里和默认值比：开关关了再开，值回到默认就不算改过，即使文件里还写着这个键。本作品的范围里
 * 写了就算，即使与所有作品用的一样：另设之后，所有作品的值再变它也不跟着变，用户要看得到这本书是单独设的。
 */
export function isModified(inspection: SettingInspection<unknown>, layer: SettingLayer): boolean {
    const written = writtenIn(inspection[layer]);
    return written !== null && (layer === "project" || !sameJson(written.value, inspection.default));
}

/**
 * `layers` 是声明允许的层。`blocked`：这一层无效、不可达或本窗口没有它，控件停用（输出 13）；没写的项在用户层下面是
 * 默认值，在项目层下面是用户层的值（用户层不可达时是默认值）。
 */
export function settingsRowState(inspection: SettingInspection<unknown>, layers: ReadonlyArray<SettingLayer>, layer: SettingLayer): SettingsRowState {
    if (!layers.includes(layer)) {
        if (layer === "user") return {kind: "not-allowed"};
        const everywhere = writtenIn(inspection.user);
        return {kind: "shared", value: everywhere === null ? inspection.default : everywhere.value};
    }
    const here = inspection[layer];
    const blocked = here.status !== "ok";
    const written = writtenIn(here);
    const below = layer === "project" && layers.includes("user") ? writtenIn(inspection.user) : null;
    const lower = below === null ? inspection.default : below.value;
    if (written === null && layer === "project") return {kind: "inherit", inherited: lower, blocked};
    return {kind: "edit", value: written === null ? lower : written.value, modified: isModified(inspection, layer), blocked};
}

/** 某个范围里这一项此刻的值：写了取这一层，没写取下一层，共用的取所有作品的。页面拿它画预览。 */
export function shownIn<T>(settings: Pick<SettingsService, "inspect">, setting: SettingDefinition<T>, layer: SettingLayer): T {
    const state = settingsRowState(settings.inspect(setting as SettingDefinition<unknown>), setting.declaration.layers ?? ["user", "project"], layer);
    return (state.kind === "inherit" ? state.inherited : state.kind === "not-allowed" ? setting.declaration.default : state.value) as T;
}

/** 用户标签里，本作品层写了的项（输出 11）：给出本作品的值；没有覆盖为 null。 */
export function projectOverride(inspection: SettingInspection<unknown>, layers: ReadonlyArray<SettingLayer>, layer: SettingLayer): Written {
    if (layer !== "user" || !layers.includes("project")) return null;
    return writtenIn(inspection.project);
}

/** schema 写了 `readOnly`（输出 9）：界面不画控件，只写当前值。 */
export function isReadOnlySetting(declaration: WrittenSettingDeclaration): boolean {
    return "readOnly" in declaration.schema && declaration.schema.readOnly === true;
}
