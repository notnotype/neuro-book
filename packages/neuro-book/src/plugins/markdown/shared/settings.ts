/**
 * 正文标记的设置（docs/specs/workbench/prose-marks.md 的“设置”）：分区“正文标记”、编辑器自己的几项，以及对话着色的两项。
 * 别的插件的标记把自己的开关指到同一个分区（`defineAnnotationKind`），设置窗口照声明多一行。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import type {WrittenSettingsPageDeclaration, WrittenSettingsSectionDeclaration} from "nbook/plugins/settings/shared/sections";
import {defineSettings} from "nbook/shared/settings";
import type {SettingDefinition, SettingsService} from "nbook/shared/settings";

import {ANNOTATIONS_SECTION, defineAnnotationKind} from "./annotations";
import {DEFAULT_LOOK, MARK_METHODS, MARK_RESTS, MARK_SLOTS, MAX_OWN_SCHEMES, MAX_SCHEME_NAME, STRENGTH_MAX, STRENGTH_MIN} from "./mark-look";
import type {MarkMethod, MarkRest, MarkSlot} from "./mark-look";
import {markdownRef} from "./text";

export const ANNOTATIONS_SECTION_DECLARATION: WrittenSettingsSectionDeclaration = {
    description: markdownRef("settingsSections.marks.description"),
    icon: "i-lucide-highlighter",
    category: "app",
    place: "writing",
    order: 20,
    keywords: [markdownRef("settingsSections.marks.keywords")],
};

/** 设置窗口里的“正文配色”：自己占左栏固定的一页，下面与颜色有关的几项都指到这里。 */
export const PALETTE_SECTION = "nbook.markdown.palette";
export const PALETTE_SECTION_DECLARATION: WrittenSettingsPageDeclaration = {
    icon: "i-lucide-palette",
    category: "app",
    place: "palette",
    layers: ["user"],
    ownHeadings: true,
    keywords: [markdownRef("settingsPages.palette.keywords")],
};

const Hex = Type.String({pattern: "^#[0-9a-f]{6}$"});
const slots = <Value,>(value: (slot: MarkSlot) => Value): Record<MarkSlot, Value> => Object.fromEntries(MARK_SLOTS.map((slot) => [slot, value(slot)])) as Record<MarkSlot, Value>;
const ColorsSchema = Type.Object(slots(() => Hex), {additionalProperties: false});
const Percent = Type.Integer({minimum: STRENGTH_MIN, maximum: STRENGTH_MAX});
const StrengthPairSchema = Type.Object({speech: Percent, name: Percent}, {additionalProperties: false});
const TweakSchema = Type.Object(slots(() => Type.Optional(Hex)), {additionalProperties: false});
const SchemeId = Type.String({minLength: 1, maxLength: 40});
/**
 * 浓淡的百分数。以前这两项存的是“轻”“标准”两个词：照旧收下，读的时候换成数（`strengthOf`），免得作者自己选过的“标准”在升级后被当成写错的值丢掉。
 */
const Strength = Type.Union([Percent, Type.Literal("light"), Type.Literal("standard")]);
export const strengthOf = (value: Static<typeof Strength>): number => (value === "light" ? 100 : value === "standard" ? 120 : value);

const CardPlaceSchema = Type.Union([Type.Literal("beside"), Type.Literal("right"), Type.Literal("left")]);

const PLUGIN = "nbook.markdown";

/** 看着舒服不舒服是作者自己的事，不跟着某一本书走，所以这几项只有用户层。 */
export const annotationSettings = defineSettings(PLUGIN, {
    "marks.enabled": {schema: Type.Boolean(), default: true, layers: ["user"], section: ANNOTATIONS_SECTION, order: 10},
    "marks.cardPlace": {schema: CardPlaceSchema, default: "right", layers: ["user"], section: ANNOTATIONS_SECTION, order: 30, choices: [{value: "right"}, {value: "beside"}, {value: "left"}]},
    "marks.comments": {schema: Type.Boolean(), default: true, layers: ["user"], section: ANNOTATIONS_SECTION, order: 400},
    "marks.straightQuotes": {schema: Type.Boolean(), default: true, section: ANNOTATIONS_SECTION, order: 95},
});

const MethodSchema = Type.Unsafe<MarkMethod>(Type.Union(MARK_METHODS.map((method) => Type.Literal(method))));
const RestSchema = Type.Unsafe<MarkRest>(Type.Union(MARK_RESTS.map((rest) => Type.Literal(rest))));
const PALETTE = {layers: ["user"], section: PALETTE_SECTION} as const;

/** 画法与配色：`mark-look.ts` 的 `MarkLook` 一格一项。 */
export const lookSettings = defineSettings(PLUGIN, {
    "marks.method": {...PALETTE, schema: MethodSchema, default: DEFAULT_LOOK.method, order: 10, choices: MARK_METHODS.map((value) => ({value}))},
    "marks.scheme": {...PALETTE, schema: SchemeId, default: DEFAULT_LOOK.scheme, order: 20},
    "marks.colors": {...PALETTE, schema: Type.Record(SchemeId, Type.Object({light: Type.Optional(TweakSchema), dark: Type.Optional(TweakSchema), strength: Type.Optional(StrengthPairSchema)}, {additionalProperties: false})), default: {}, order: 30},
    "marks.schemes": {...PALETTE, schema: Type.Array(Type.Object({id: SchemeId, name: Type.String({minLength: 1, maxLength: MAX_SCHEME_NAME * 2}), light: ColorsSchema, dark: ColorsSchema, strength: Type.Optional(StrengthPairSchema)}, {additionalProperties: false}), {maxItems: MAX_OWN_SCHEMES}), default: [], order: 40},
    "marks.ink": {...PALETTE, schema: Strength, default: DEFAULT_LOOK.speech, order: 50},
    "marks.wash": {...PALETTE, schema: Strength, default: DEFAULT_LOOK.name, order: 60},
    "marks.byKind": {...PALETTE, description: markdownRef("settings.marks.byKind.description"), schema: Type.Boolean(), default: DEFAULT_LOOK.byKind, order: 70},
    "marks.rest": {...PALETTE, description: markdownRef("settings.marks.rest.description"), schema: RestSchema, default: DEFAULT_LOOK.rest, order: 80, choices: MARK_RESTS.map((value) => ({value}))},
});

/** 引号里的对话。只看成对的引号，不分是谁说的。 */
export const dialogueKind = defineAnnotationKind({
    plugin: PLUGIN,
    name: "dialogue",
    channel: "speech",
    // 排在设定名词（100 起）前面：对话是正文里最多的一种。
    order: 90,
    described: {title: markdownRef("annotations.dialogue.switchTitle"), description: markdownRef("annotations.dialogue.switchHint")},
    sample: {text: markdownRef("annotations.dialogue.sample"), tone: "speech"},
    toggle: {name: "marks.dialogue", default: true},
});

/** 这一类标记此刻会不会画在正文里：总开关与它自己的都开着。只看设置，标签页里临时藏起来的不算。 */
export function annotationShown(settings: Pick<SettingsService, "get">, setting: SettingDefinition<boolean>): boolean {
    return settings.get(annotationSettings.settings["marks.enabled"]) && settings.get(setting);
}
