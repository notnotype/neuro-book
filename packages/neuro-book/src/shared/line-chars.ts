/**
 * 正文每行几个字（docs/specs/workbench/editor.md 输出 52）：稿纸两边拖出来的、“每行字数”里填的、设置里存的是同一个值。
 *
 * 值是 20 到 60 的整数或 `full`（铺满编辑区，只能明确选，拖不出来）。`default` 是没设过：稿纸按场合取缺省（写作景 34，其余 36）。
 * 旧版存的四档照旧读得到：`compact`、`wide` 换成字数，`standard` 就是没设过。
 */

import {Type} from "typebox";

export const LINE_CHARS_MIN = 20;
export const LINE_CHARS_MAX = 60;
/** 写作景的缺省。 */
export const LINE_CHARS_WRITING = 34;
/** 其余布局的缺省：17 像素字号下和原来固定的 720 像素版心一样，一行 36 字。 */
export const LINE_CHARS_IDE = 36;

export type LineChars = number | "full";

const LEGACY: Readonly<Record<string, number>> = {compact: 28, wide: 46};

/** 设置项的值：新值加旧的档名。 */
export const LineCharsSettingSchema = Type.Union([
    Type.Integer({minimum: LINE_CHARS_MIN, maximum: LINE_CHARS_MAX}),
    Type.Literal("full"),
    Type.Literal("default"),
    Type.Literal("compact"),
    Type.Literal("standard"),
    Type.Literal("wide"),
]);

export type LineCharsSetting = number | "full" | "default" | "compact" | "standard" | "wide";

/** null 是没设过。 */
export function lineCharsOf(value: LineCharsSetting): LineChars | null {
    return typeof value === "number" || value === "full" ? value : (LEGACY[value] ?? null);
}

/** 超过上限就是铺满。 */
export function toLineChars(count: number): LineChars {
    if (count > LINE_CHARS_MAX) return "full";
    return Math.max(LINE_CHARS_MIN, Math.round(count));
}
