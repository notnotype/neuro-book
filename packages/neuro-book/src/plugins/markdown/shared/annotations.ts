/**
 * 正文标记的贡献点 `markdown.annotations`（docs/specs/workbench/prose-marks.md）：声明的形状与校验、画得出的颜色名、
 * 自动标记所在的设置分区。
 *
 * 编辑器只会“在一段文字的一截上画标记”，不认识人物、对话这些业务：哪一段、哪一类、什么颜色都由贡献方交来。内置的对话着色与
 * 设定名词走的也是这个贡献点。实现的形状在 `../web/contracts.ts`。
 */

import {Type} from "typebox";
import type {Static, TBoolean} from "typebox";
import {Value} from "typebox/value";

import type {ContributionDeclaration, ContributionDescriptor} from "@notnotype/nb-runtime/plugins";

import {conventionCompleter} from "nbook/shared/convention-keys";
import type {Written} from "nbook/shared/convention-keys";
import {defineSetting} from "nbook/shared/settings";
import type {SettingDefinition, SettingItemOptions, SettingsService} from "nbook/shared/settings";
import {TextSchema} from "nbook/shared/text";

export const MARKDOWN_ANNOTATIONS_POINT = "markdown.annotations";

/** 设置窗口里的“正文标记”：每类标记的开关声明时指到这里，就自动多一行。 */
export const ANNOTATIONS_SECTION = "nbook.markdown.marks";

/**
 * 画得出的颜色。名字说的是用在哪：什么颜色由作者选的配色定（`mark-look.ts`），贡献方不知道、也不用知道。`person` 到 `thing` 四种
 * 只在按类分色时各是各的，平时都是 `name` 的颜色。
 */
const AnnotationToneSchema = Type.Union([
    Type.Literal("speech"), Type.Literal("name"), Type.Literal("person"), Type.Literal("place"),
    Type.Literal("organization"), Type.Literal("thing"), Type.Literal("quiet"), Type.Literal("caution"),
]);
export type AnnotationTone = Static<typeof AnnotationToneSchema>;
export const ANNOTATION_TONES: ReadonlyArray<AnnotationTone> = AnnotationToneSchema.anyOf.map((tone) => tone.const);

/**
 * 占哪一种画法：`speech` 是一句对话（命中连首尾的引号，至少两个字符），`name` 是一个名字：谁铺底、谁换字色由作者选的画法定，总是相反。
 * `wash` 是字下面的淡底，`ink` 只换字色，不跟着画法变。几种可以叠在同一截字上；两类标记用同一种画法又落在同一截字上时，只看得见其中
 * 一个颜色，是哪一个不保证。
 * `note` 是字下面一条细线、行下面一句小字：字的颜色与底不动，和前两种互不相干。每一处要交小字（`AnnotationHit.note`）；几处可以重叠，
 * 线只画最要紧的一条，小字各写各的。
 */
const AnnotationChannelSchema = Type.Union([Type.Literal("speech"), Type.Literal("name"), Type.Literal("wash"), Type.Literal("ink"), Type.Literal("note")]);
export type AnnotationChannel = Static<typeof AnnotationChannelSchema>;

export const AnnotationDeclarationSchema = Type.Object({
    /** 随手开关里的名字；省略时按约定键 `annotations.<本地 id>.title` 取。 */
    title: TextSchema,
    channel: AnnotationChannelSchema,
    /** 带说明的开关里怎么写（禅模式的“标记”弹层）：名字与一句“标在哪、有什么用”。省略时只写 `title`。 */
    described: Type.Optional(Type.Object({title: TextSchema, description: TextSchema}, {additionalProperties: false})),
    /** 只对 `note` 有用：`warning` 是写错了会出岔子的，画虚线、和别的线叠在一起时画它；省略是 `notice`，画实线。 */
    level: Type.Optional(Type.Union([Type.Literal("warning"), Type.Literal("notice")])),
    /** 控制它开不开的设置项的键：同一个插件声明的布尔项。 */
    setting: Type.String({minLength: 1}),
    /** 随手开关与设置里的先后，小的在前。 */
    order: Type.Integer(),
    /** 随手开关那一行的样例：`text` 画成标出来的样子，前后的字照常。 */
    sample: Type.Object({
        text: TextSchema,
        before: Type.Optional(TextSchema),
        after: Type.Optional(TextSchema),
        tone: AnnotationToneSchema,
    }, {additionalProperties: false}),
    /** 贡献方说“这部作品还没有可标的”（`open` 的 `empty`）时，随手开关下面写的一句与一个能点的去处。 */
    empty: Type.Optional(Type.Object({
        text: TextSchema,
        action: Type.Optional(Type.Object({title: TextSchema, command: Type.String({minLength: 1})}, {additionalProperties: false})),
    }, {additionalProperties: false})),
}, {additionalProperties: false});

export type AnnotationDeclaration = Static<typeof AnnotationDeclarationSchema>;

/**
 * 停在标记上的小卡片（`AnnotationProvider.describe` 的结果）。只有文字，摆法归编辑器：一项时最醒目的是 `lead`，下面几行很轻；几项时是
 * 同名的几个，一项一行。
 */
export const AnnotationCardSchema = Type.Object({
    items: Type.Array(Type.Object({
        title: TextSchema,
        tone: AnnotationToneSchema,
        /** 是什么，跟在名字后面，几个字。 */
        kind: Type.Optional(TextSchema),
        /** 一句话说清它；至多显示两行。没有就不写，卡片直接从下面几行开始。 */
        lead: Type.Optional(TextSchema),
        /**
         * 每行一条，写不下的截断；只画前三行。`warn` 是容易写错的那种，标题用提醒的颜色。`topic` 是这一行说的哪件事：行下的小字（`AnnotationHit.topics`）
         * 正写着同一件事时，这一行不画。
         */
        rows: Type.Array(Type.Object({label: TextSchema, text: TextSchema, warn: Type.Optional(Type.Boolean()), topic: Type.Optional(Type.String({minLength: 1}))}, {additionalProperties: false})),
        /** 看全部的去处。 */
        open: Type.Optional(Type.Object({title: TextSchema, command: Type.String({minLength: 1}), args: Type.Optional(Type.Record(Type.String(), Type.Unknown()))}, {additionalProperties: false})),
    }, {additionalProperties: false}), {minItems: 1, maxItems: 20}),
}, {additionalProperties: false});

export type AnnotationCard = Static<typeof AnnotationCardSchema>;
export type AnnotationCardItem = AnnotationCard["items"][number];
export type WrittenAnnotationDeclaration = Written<AnnotationDeclaration, "title">;

export const completeAnnotationDeclaration = conventionCompleter({name: "annotations", fields: ["title"]});

/** 只看这一条自己：设置项存不存在、是不是布尔，要等都登记完才查得到，由接收方在交付时核对（`web/parts/annotations/catalog.ts`）。 */
export function validateAnnotation(descriptor: ContributionDescriptor): string | null {
    if (descriptor.location !== "browser") return `${MARKDOWN_ANNOTATIONS_POINT} 只接受浏览器入口的贡献`;
    if (!Value.Check(AnnotationDeclarationSchema, descriptor.declaration)) {
        const first = [...Value.Errors(AnnotationDeclarationSchema, descriptor.declaration)][0];
        return `正文标记 ${descriptor.id} 的声明不合格：${first === undefined ? "" : `${first.instancePath === "" ? "/" : first.instancePath}：${first.message}`}`;
    }
    const {setting} = descriptor.declaration as AnnotationDeclaration;
    return setting.startsWith(`${descriptor.plugin}/`) ? null : `正文标记 ${descriptor.id} 的 setting 要是自己插件的设置项：${setting}`;
}

/** 打开一类标记的开关。这本书单独关着的写在这本书上：写用户层会被这本书的设置盖住，点了没反应。 */
export async function turnOnAnnotation(settings: Pick<SettingsService, "get" | "inspect" | "update">, setting: SettingDefinition<boolean>): Promise<boolean> {
    return switchAnnotation(settings, setting, true);
}

/** 关掉一类标记的开关，写在哪一层同 `turnOnAnnotation`。 */
export async function turnOffAnnotation(settings: Pick<SettingsService, "get" | "inspect" | "update">, setting: SettingDefinition<boolean>): Promise<boolean> {
    return switchAnnotation(settings, setting, false);
}

async function switchAnnotation(settings: Pick<SettingsService, "get" | "inspect" | "update">, setting: SettingDefinition<boolean>, on: boolean): Promise<boolean> {
    if (settings.get(setting) === on) return true;
    return (await settings.update(setting, on, settings.inspect(setting).source === "project" ? {layer: "project"} : {})).ok;
}

export interface AnnotationKindOptions extends Omit<WrittenAnnotationDeclaration, "setting"> {
    /** 贡献方的插件 id。 */
    readonly plugin: string;
    /** 本地名：贡献 id 是 `<plugin>.<name>`。 */
    readonly name: string;
    /** 开关那个设置项：名、缺省开不开，其余同 `defineSetting`。分区与先后缺省跟着这一类走。 */
    readonly toggle: {readonly name: string; readonly default: boolean} & Partial<Omit<SettingItemOptions<TBoolean>, "schema" | "default">>;
}

export interface AnnotationKind {
    readonly id: string;
    readonly setting: SettingDefinition<boolean>;
    /** 放进插件描述的顶层 `contributions`：设置窗口据此多一行开关。 */
    readonly settingContribution: SettingDefinition<boolean>["contribution"];
    /** 放进浏览器入口的 `contributions`，实现按 `id` 交。 */
    readonly contribution: ContributionDeclaration<WrittenAnnotationDeclaration>;
}

/** 从一份定义得出一类标记的开关与贡献：两处写的是同一个设置键，不会对不上。 */
export function defineAnnotationKind(options: AnnotationKindOptions): AnnotationKind {
    const {plugin, name, toggle, ...declaration} = options;
    const {name: settingName, ...rest} = toggle;
    const setting = defineSetting({section: ANNOTATIONS_SECTION, order: declaration.order, ...rest, plugin, name: settingName, schema: Type.Boolean()});
    const id = `${plugin}.${name}`;
    return {id, setting, settingContribution: setting.contribution, contribution: {capability: MARKDOWN_ANNOTATIONS_POINT, id, declaration: {...declaration, setting: setting.key}}};
}
