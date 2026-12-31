/**
 * 正文每行几个字（docs/specs/workbench/editor.md 输出 52）：稿纸两边拖出来的、“每行字数”里填的、设置里存的是同一个值。
 *
 * 值是 20 到 60 的整数或 `full`（铺满编辑区）。旧版存的四档（`compact`、`standard`、`wide`、`full`）照旧读得到，按下表换算。
 */

import {Type} from "typebox";

export const LINE_CHARS_MIN = 20;
export const LINE_CHARS_MAX = 60;
export const LINE_CHARS_STANDARD = 34;

export type LineChars = number | "full";

const LEGACY: Readonly<Record<string, number>> = {compact: 28, standard: LINE_CHARS_STANDARD, wide: 46};

/** 设置项的值：新值加旧的档名。 */
export const LineCharsSettingSchema = Type.Union([
    Type.Integer({minimum: LINE_CHARS_MIN, maximum: LINE_CHARS_MAX}),
    Type.Literal("full"),
    Type.Literal("compact"),
    Type.Literal("standard"),
    Type.Literal("wide"),
]);

export type LineCharsSetting = number | "full" | "compact" | "standard" | "wide";

export function lineCharsOf(value: LineCharsSetting): LineChars {
    return typeof value === "number" || value === "full" ? value : (LEGACY[value] ?? LINE_CHARS_STANDARD);
}

/** 超过上限就是铺满。 */
export function toLineChars(count: number): LineChars {
    if (count > LINE_CHARS_MAX) return "full";
    return Math.max(LINE_CHARS_MIN, Math.round(count));
}
