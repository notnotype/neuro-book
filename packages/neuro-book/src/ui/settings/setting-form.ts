/**
 * 配置项声明到表单的映射（docs/specs/ui/forms.md“给下游的映射”的设置，docs/specs/settings/settings-window.md 输出 9）：
 * 通用列表每一项用 `SchemaField` 画，schema 原样交出，声明里给界面的字段转成 `x-form` 的提示。控件选择、草稿与提交时机
 * 都由表单定；这里只做字段改名，以及按选出的控件决定这一行的排法与宽度。
 */

import {resolveForm, validateForm} from "@notnotype/nb-form";
import type {FieldKind, FormHints, FormIssue, FormModel} from "@notnotype/nb-form";
import {widgetLayout} from "@notnotype/nb-form/vue";
import type {WidgetLayout} from "@notnotype/nb-form/vue";
import type {TSchema} from "typebox";

import type {DisplayLocale, TextResolver} from "nbook/shared/localized-text";
import type {SettingDeclaration, SettingLiteral} from "nbook/shared/settings";

/**
 * `choices` → `x-form.choices`（`title` 改名 `label`），动态选项 `{from}` → `x-form.options`；设置窗口还没有把选项来源
 * 交给表单，这样的项按来源不可用显示（docs/specs/ui/forms.md 输出 11）。
 * `ui` 的各项与 `x-form` 同名，照抄（文字引用由表单经翻译端口翻译）。标题与说明由 `SettingsRow` 画，不进提示。选项的
 * 文字经 `text` 翻成当前语言再交给表单：这一行的排法按选出的控件定（`widgetLayout`），选项名短时才排成分段控件，表单的
 * 核心量不出文字引用的长度，会一律当作长名字。
 */
export function settingHints(declaration: SettingDeclaration, text: TextResolver): FormHints {
    const {choices, ui} = declaration;
    if (choices === undefined) return {...ui};
    if ("from" in choices) return {...ui, options: choices.from};
    return {...ui, choices: choices.filter((choice) => choice.replacedBy === undefined).map((choice) => ({value: choice.value, label: text.t(choice.title), ...(choice.description === undefined ? {} : {description: text.t(choice.description)})}))};
}

/**
 * 结构字段（列表、对象、JSON）的一步编辑常常还不是合法的值（刚加的一项还没填），合格了才写，在那之前留在行里
 * （docs/specs/settings/settings-window.md 输出 14，开发者 2026-10-21 定）。单个值照旧：写入被拒就通知、回到实际值。
 */
const STAGED_KINDS: ReadonlySet<FieldKind> = new Set(["string-list", "object", "object-list", "json"]);

export interface SettingForm {
    /** 交给表单的 schema：声明的原样，去掉不再提供的旧值（`choices[].replacedBy`）。写入仍按声明的 schema 核对。 */
    readonly schema: TSchema;
    /** 存着的值在控件里显示成什么：旧值显示成取代它的选项，其余原样。 */
    readonly shown: (value: unknown) => unknown;
    readonly hints: FormHints;
    readonly model: FormModel;
    /** 值不合 schema 时先留在行里、不写。 */
    readonly staged: boolean;
    /** 宽排法：控件另起一行（输出 9）。 */
    readonly wide: boolean;
    /** 标签列加控件列时控件的宽度档位。 */
    readonly width: WidgetLayout["width"];
}

/**
 * 声明是冻结的、登记后不变：按声明与语言记住结果，提示每次渲染是同一个对象，表单不必重算描述。提示里的选项文字随语言
 * 变，所以按语言各记一份；同一语言下翻译结果不变，因为窗口的目录在挂载前登记、之后不换（在线替换随热插拔）。
 */
const forms = new WeakMap<SettingDeclaration, Map<DisplayLocale, SettingForm>>();

function offeredSchema({schema, choices}: SettingDeclaration): Pick<SettingForm, "schema" | "shown"> {
    const replaced = new Map((Array.isArray(choices) ? choices : []).flatMap((choice) => (choice.replacedBy === undefined ? [] : [[choice.value, choice.replacedBy] as const])));
    if (replaced.size === 0) return {schema, shown: (value) => value};
    const members = (schema as unknown as {readonly anyOf: ReadonlyArray<{readonly const: SettingLiteral}>}).anyOf;
    return {
        schema: {...schema, anyOf: members.filter((member) => !replaced.has(member.const))} as TSchema,
        shown: (value) => replaced.get(value as SettingLiteral) ?? value,
    };
}

export function settingForm(declaration: SettingDeclaration, locale: DisplayLocale, text: TextResolver): SettingForm {
    let byLocale = forms.get(declaration);
    if (byLocale === undefined) {
        byLocale = new Map();
        forms.set(declaration, byLocale);
    }
    let form = byLocale.get(locale);
    if (form === undefined) {
        const hints = settingHints(declaration, text);
        const {schema, shown} = offeredSchema(declaration);
        const layout = widgetLayout(schema, hints);
        const model = resolveForm(schema);
        form = {schema, shown, hints, model, staged: STAGED_KINDS.has(model.root.kind), wide: layout.block, width: layout.width};
        byLocale.set(locale, form);
    }
    return form;
}

/** 值里的错误（警告不挡写入）。 */
export function settingErrors(form: SettingForm, value: unknown): FormIssue[] {
    return validateForm(form.model, value).filter((issue) => issue.severity === "error");
}
