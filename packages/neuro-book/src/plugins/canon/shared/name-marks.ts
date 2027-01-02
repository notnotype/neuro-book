/**
 * 设定名词的正文标记（docs/specs/workbench/prose-marks.md 的“设定名词”）：这一类标记的声明与它的几项设置。认名字的规则在
 * `../web/names/`。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {ANNOTATIONS_SECTION, defineAnnotationKind} from "nbook/plugins/markdown/shared/contracts";
import type {AnnotationTone} from "nbook/plugins/markdown/shared/contracts";
import {defineSettings} from "nbook/shared/settings";

import {ENTRY_KINDS} from "./entry-kinds";
import {canonText} from "./text";

const PLUGIN = "nbook.canon";

/** 名字分几类，作者打开“按类分色”时各有各的颜色；`other` 是内置五种之外的全部（作者自己起的种类、别的插件登记的）。 */
const NameKindSchema = Type.Union([
    Type.Literal("person"), Type.Literal("place"), Type.Literal("organization"), Type.Literal("item"), Type.Literal("species"), Type.Literal("other"),
]);
export type NameKind = Static<typeof NameKindSchema>;
export const NAME_KINDS: ReadonlyArray<NameKind> = NameKindSchema.anyOf.map((kind) => kind.const);

export const NAME_TONES: Readonly<Record<NameKind, AnnotationTone>> = {person: "person", place: "place", organization: "organization", item: "thing", species: "thing", other: "thing"};
/** 同名的几个不是一类时用的：不替作者猜是哪一个。 */
export const MIXED_TONE: AnnotationTone = "name";

/** 条目的种类（存在条目上的那个词）归到哪一类。 */
export function nameKindOf(kind: string): NameKind {
    return NAME_KINDS.find((name) => name !== "other" && ENTRY_KINDS[name] === kind) ?? "other";
}

export const nameMarks = defineAnnotationKind({
    plugin: PLUGIN,
    name: "names",
    channel: "name",
    order: 100,
    described: {title: canonText("annotations.names.switchTitle"), description: canonText("annotations.names.switchHint")},
    sample: {text: canonText("annotations.names.sample"), tone: "person"},
    empty: {text: canonText("annotations.names.empty"), action: {title: canonText("annotations.names.create"), command: `${PLUGIN}.new-entry`}},
    toggle: {name: "names.enabled", default: true},
});

const Words = Type.Array(Type.String({minLength: 1, maxLength: 100}), {maxItems: 500});

export const nameSettings = defineSettings(PLUGIN, {
    "names.aliases": {schema: Type.Boolean(), default: true, section: ANNOTATIONS_SECTION, order: 101},
    "names.kinds": {
        schema: Type.Array(NameKindSchema, {uniqueItems: true}),
        default: [...NAME_KINDS],
        section: ANNOTATIONS_SECTION,
        order: 102,
        choices: NAME_KINDS.map((value) => ({value})),
    },
    "names.skipCommon": {schema: Type.Boolean(), default: true, section: ANNOTATIONS_SECTION, order: 103},
    // 哪些词算名字是一本书自己的事。
    "names.always": {schema: Words, default: [], layers: ["project"], section: ANNOTATIONS_SECTION, order: 104, ui: {placeholder: canonText("settings.names.always.placeholder")}},
    "names.never": {schema: Words, default: [], layers: ["project"], section: ANNOTATIONS_SECTION, order: 105},
});
