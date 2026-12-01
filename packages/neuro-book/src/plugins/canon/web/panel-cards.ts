/**
 * 数值分页（docs/specs/canon/author-ui.md 输出 14）的几样纯计算：值卡带上上限（成对的合成一张卡）、“添加数值”菜单里列哪些预设、
 * 自己写的一项交给 `context.fieldAdd` 的声明。都不读 `context`，由 `PanelDataView` 交进来。
 */

import {generateFieldId} from "@notnotype/nb-canon/schema";
import type {FieldDeclaration, FieldDraft, FieldState} from "@notnotype/nb-canon";

import type {FieldRow} from "./rows";

/** 一张值卡的上限：`path` 是上限那个字段的路径（流水可以切过去看）；上限写成常数时没有路径。 */
export interface PanelCap {
    readonly path: string | null;
    /** 上限那个字段的显示名（流水切过去时写“某某的流水”）；常数时为空串。 */
    readonly label: string;
    /** 上限的显示（带单位）；未知时是“未知”那一档的写法，由调用方给。 */
    readonly display: string;
    /** 当前值占上限的比例，限在 0 到 1；值或上限不是数、上限不大于 0 时为 null（不画细条）。 */
    readonly ratio: number | null;
}

export interface PanelCard extends FieldRow {
    /** 值本身（不带单位）：有上限时卡上写“值 / 上限”，单位跟在上限后面。 */
    readonly bare?: string;
    readonly cap?: PanelCap;
}

const isExact = (field: FieldDeclaration | undefined): boolean => field?.kind === "number" && field.precision !== "semantic";

/**
 * 值卡：有上限的那张带上 `cap`；被同一模块里别的字段当作上限、自己不再带指向字段的上限的不单列（成对的合成一张卡，pair-card 的决定）。
 * `bareOf` 把一个值写成不带单位的显示（同字段表的写法）。
 */
export function panelCards(namespace: string, rows: readonly FieldRow[], declarations: readonly FieldDeclaration[], fields: Readonly<Record<string, FieldState>>, bareOf: (value: unknown, declaration: FieldDeclaration) => string): PanelCard[] {
    const prefix = `${namespace}.`;
    const byId = new Map(declarations.map((field) => [field.id, field]));
    const shown = new Set(rows.map((row) => row.path.slice(prefix.length)));
    // 只合掉“末端”的上限：它自己不再指向别的字段（不是自己的上限）。Agent 能写出链、互指与自指，内核都收；这时链上的每一项照旧单列，
    // 不让一张卡连同它的上限从页上消失。
    const leaf = (id: string): boolean => typeof byId.get(id)?.max !== "string";
    const caps = new Set(declarations.flatMap((field) => (typeof field.max === "string" && field.max !== field.id && shown.has(field.id) && shown.has(field.max) && leaf(field.max) ? [field.max] : [])));
    return rows.flatMap((row): PanelCard[] => {
        const id = row.path.slice(prefix.length);
        if (caps.has(id)) return [];
        const declaration = byId.get(id);
        if (declaration === undefined || !isExact(declaration) || declaration.max === undefined) return [row];
        const value = fields[id]?.value;
        const capValue = typeof declaration.max === "number" ? declaration.max : fields[declaration.max]?.value;
        const capRow = typeof declaration.max === "string" ? rows.find((other) => other.path === `${prefix}${declaration.max as string}`) : undefined;
        if (typeof declaration.max === "string" && capRow === undefined) return [row];
        const ratio = typeof value === "number" && typeof capValue === "number" && capValue > 0 ? Math.min(1, Math.max(0, value / capValue)) : null;
        const display = capRow?.display ?? bareOf(capValue, {...declaration, max: undefined});
        return [{...row, bare: row.unknown ? row.display : bareOf(value, {...declaration, unit: undefined}), cap: {path: capRow?.path ?? null, label: capRow?.label ?? "", display, ratio}}];
    });
}

/** “添加数值”菜单的一项：预设（带不带上限）。 */
export interface PanelPresetItem {
    readonly id: string;
    readonly label: string;
    /** 一点就把这一项与它的上限一起加上（上限是另一个预设、条目上还没有）。 */
    readonly withCap: boolean;
    /** 带单位的预设不直接加：把名字与单位填进自己写的一栏，单位能改了再加（金钱，清单写“单位可改”）。 */
    readonly unit?: string;
}

/**
 * 菜单里列的预设：条目上还没有、也没去掉过的（去掉过的写“恢复”，另列）。被别的预设当作上限、那个预设也列着的不单列，
 * 本体旁写“含上限”。
 */
export function panelPresets(presets: readonly FieldDeclaration[], declarations: readonly FieldDeclaration[], removed: readonly {readonly id: string}[]): PanelPresetItem[] {
    const present = new Set([...declarations.map((field) => field.id), ...removed.map((field) => field.id)]);
    const open = presets.filter((preset) => !present.has(preset.id));
    const openIds = new Set(open.map((preset) => preset.id));
    const pairedCaps = new Set(open.flatMap((preset) => (typeof preset.max === "string" && openIds.has(preset.max) ? [preset.max] : [])));
    return open.filter((preset) => !pairedCaps.has(preset.id)).map((preset) => ({
        id: preset.id,
        label: preset.label,
        withCap: typeof preset.max === "string" && openIds.has(preset.max),
        ...(preset.unit === undefined ? {} : {unit: preset.unit}),
    }));
}

/** 加一个预设交给 `fieldAdd` 的声明：带上限时上限在前（本体的 `max` 要指向一个已经生效的字段）。 */
export function presetDrafts(presets: readonly FieldDeclaration[], id: string, withCap: boolean): FieldDraft[] {
    const preset = presets.find((item) => item.id === id);
    if (preset === undefined) return [];
    const cap = withCap && typeof preset.max === "string" ? presets.find((item) => item.id === preset.max) : undefined;
    return [...(cap === undefined ? [] : [cap as FieldDraft]), preset as FieldDraft];
}

/** 自己写的一项的上限：没有、新加一项“<名字>上限”、或这个模块里已有的一个精确档数字段。 */
export type OwnCap = {readonly kind: "none"} | {readonly kind: "new"} | {readonly kind: "field"; readonly id: string};

/** 上限能选的已有字段：这个模块里生效的精确档数字段。 */
export function capChoices(declarations: readonly FieldDeclaration[]): {readonly id: string; readonly label: string}[] {
    return declarations.filter(isExact).map((field) => ({id: field.id, label: field.label}));
}

/**
 * 自己写的一项交给 `fieldAdd` 的声明。“新加上限”时先加上限（显示名“<名字>上限”，单位同本体），它的 id 按内核同一条规则在已知的
 * id（生效的与去掉过的）之外取，本体的 `max` 指向它；内核那边还有别处占着这个 id 时整批拒收（`id-taken`），原因照常写出来。
 */
export function ownDrafts(input: {readonly label: string; readonly unit: string; readonly cap: OwnCap; readonly capLabel: string}, declarations: readonly FieldDeclaration[], removed: readonly {readonly id: string}[]): FieldDraft[] {
    const label = input.label.trim();
    const unit = input.unit.trim();
    const units = unit === "" ? {} : {unit};
    if (input.cap.kind === "none") return [{label, kind: "number", ...units}];
    if (input.cap.kind === "field") return [{label, kind: "number", ...units, max: input.cap.id}];
    // 已经有一项叫“<名字>上限”的精确档数（例如只去掉过本体）：直接拿它当上限，不再加一项撞名的（内核会以 label-taken 拒收）。
    const existing = declarations.find((field) => field.label === input.capLabel && isExact(field));
    if (existing !== undefined) return [{label, kind: "number", ...units, max: existing.id}];
    const taken = new Set([...declarations.map((field) => field.id), ...removed.map((field) => field.id)]);
    const capId = generateFieldId(input.capLabel, taken);
    return [{id: capId, label: input.capLabel, kind: "number", ...units}, {label, kind: "number", ...units, max: capId}];
}
