/**
 * 正文标记的设置（docs/specs/workbench/prose-marks.md 的“设置”）：分区“正文标记”、编辑器自己的几项，以及对话着色的两项。
 * 别的插件的标记把自己的开关指到同一个分区（`defineAnnotationKind`），设置窗口照声明多一行。
 */

import {Type} from "typebox";

import type {WrittenSettingsSectionDeclaration} from "nbook/plugins/settings/shared/sections";
import {defineSettings} from "nbook/shared/settings";
import type {SettingDefinition, SettingsService} from "nbook/shared/settings";

import {ANNOTATIONS_SECTION, defineAnnotationKind} from "./annotations";
import {markdownRef} from "./text";

export const ANNOTATIONS_SECTION_DECLARATION: WrittenSettingsSectionDeclaration = {
    description: markdownRef("settingsSections.marks.description"),
    icon: "i-lucide-highlighter",
    category: "app",
    place: "writing",
    order: 20,
    keywords: [markdownRef("settingsSections.marks.keywords")],
};

const Level = Type.Union([Type.Literal("light"), Type.Literal("standard")]);
const LEVELS = [{value: "light"}, {value: "standard"}] as const;

const CardPlaceSchema = Type.Union([Type.Literal("beside"), Type.Literal("right"), Type.Literal("left")]);

const PLUGIN = "nbook.markdown";

/** 看着舒服不舒服是作者自己的事，不跟着某一本书走，所以这几项只有用户层。 */
export const annotationSettings = defineSettings(PLUGIN, {
    "marks.enabled": {schema: Type.Boolean(), default: true, layers: ["user"], section: ANNOTATIONS_SECTION, order: 10},
    "marks.wash": {schema: Level, default: "light", layers: ["user"], section: ANNOTATIONS_SECTION, order: 20, choices: LEVELS},
    "marks.cardPlace": {schema: CardPlaceSchema, default: "right", layers: ["user"], section: ANNOTATIONS_SECTION, order: 30, choices: [{value: "right"}, {value: "beside"}, {value: "left"}]},
    "marks.comments": {schema: Type.Boolean(), default: true, layers: ["user"], section: ANNOTATIONS_SECTION, order: 400},
    "marks.ink": {schema: Level, default: "light", layers: ["user"], section: ANNOTATIONS_SECTION, order: 210, choices: LEVELS},
    "marks.straightQuotes": {schema: Type.Boolean(), default: true, section: ANNOTATIONS_SECTION, order: 220},
});

/** 引号里的对话。只看成对的引号，不分是谁说的。 */
export const dialogueKind = defineAnnotationKind({
    plugin: PLUGIN,
    name: "dialogue",
    channel: "ink",
    order: 200,
    described: {title: markdownRef("annotations.dialogue.switchTitle"), description: markdownRef("annotations.dialogue.switchHint")},
    sample: {before: "“", text: markdownRef("annotations.dialogue.sample"), after: "”", tone: "pine"},
    toggle: {name: "marks.dialogue", default: true},
});

/** 这一类标记此刻会不会画在正文里：总开关与它自己的都开着。只看设置，标签页里临时藏起来的不算。 */
export function annotationShown(settings: Pick<SettingsService, "get">, setting: SettingDefinition<boolean>): boolean {
    return settings.get(annotationSettings.settings["marks.enabled"]) && settings.get(setting);
}
