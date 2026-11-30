/**
 * 邀请条件给人读的说法（第 3 轮定稿：收起时的一行摘要“0.16.0 起，Windows、macOS，安装满 7 天”）。邀请条件卡片与发布前的确认框
 * 都写这一句，写法只有一份。
 */

import type {Audience, EnvironmentSchema} from "@notnotype/nb-site-feedback-contract/constants";
import type {TextParams} from "@notnotype/nb-ui/text";

import type {AdminTextKey} from "../text";
import type {AudienceList} from "./model";

type Translate = (key: AdminTextKey, params?: TextParams) => string;

/** 取值表里每个取值的说法；键写全，不拼，写错类型检查不过。 */
const VALUE_TEXT: Readonly<Record<AudienceList, Readonly<Record<string, AdminTextKey>>>> = {
    os: {windows: "admin.surveys.environment.oses.windows", macos: "admin.surveys.environment.oses.macos", linux: "admin.surveys.environment.oses.linux"},
    locale: {"zh-CN": "admin.surveys.environment.locales.zh-CN", "en-US": "admin.surveys.environment.locales.en-US", other: "admin.surveys.environment.locales.other"},
    channel: {canary: "admin.surveys.environment.channels.canary", preview: "admin.surveys.environment.channels.preview", stable: "admin.surveys.environment.channels.stable"},
};

/** 一个取值的说法；取值表以外的（别处写的）原样写。 */
export function audienceValueLabel(t: Translate, list: AudienceList, value: string): string {
    const key = Object.hasOwn(VALUE_TEXT[list], value) ? VALUE_TEXT[list][value] : undefined;
    return key === undefined ? value : t(key);
}

export function audienceListText(t: Translate, list: AudienceList, values: readonly string[]): string {
    return values.map((value) => audienceValueLabel(t, list, value)).join(t("admin.surveys.editor.audience.listJoin"));
}

/** 整份邀请条件的一行摘要；什么都没限时是“不限”。 */
export function audienceSummary(t: Translate, audience: Audience): string {
    const parts: string[] = [];
    const min = audience.appVersion?.min;
    const max = audience.appVersion?.max;
    if (min !== undefined && max !== undefined) parts.push(t("admin.surveys.editor.audience.range", {min, max}));
    else if (min !== undefined) parts.push(t("admin.surveys.editor.audience.from", {min}));
    else if (max !== undefined) parts.push(t("admin.surveys.editor.audience.until", {max}));
    for (const list of ["os", "locale", "channel"] as const) {
        const values = audience[list];
        if (values !== undefined && values.length > 0) parts.push(audienceListText(t, list, values));
    }
    if (audience.minInstallDays !== undefined && Number.isFinite(audience.minInstallDays)) parts.push(t("admin.surveys.editor.audience.installed", {days: audience.minInstallDays}));
    return parts.length === 0 ? t("admin.surveys.editor.audience.any") : parts.join(t("admin.surveys.editor.audience.join"));
}

/** 答卷附带的环境里各项的说法（结果页的逐份答卷）；与邀请条件的取值表分开：环境里的系统多一个“其他”，另有应用形态。 */
const ENVIRONMENT_TEXT = {
    os: {windows: "admin.surveys.environment.oses.windows", macos: "admin.surveys.environment.oses.macos", linux: "admin.surveys.environment.oses.linux", other: "admin.surveys.environment.oses.other"},
    form: {desktop: "admin.surveys.environment.forms.desktop", cli: "admin.surveys.environment.forms.cli"},
} as const satisfies Readonly<Record<string, Readonly<Record<string, AdminTextKey>>>>;

/** 一份答卷的环境写成几段：版本、渠道、形态、系统、界面语言（第 3 轮定稿的先后）。取值表以外的原样写。 */
export function environmentParts(t: Translate, environment: EnvironmentSchema): readonly string[] {
    const of = (table: Readonly<Record<string, AdminTextKey>>, value: string): string => {
        const key = Object.hasOwn(table, value) ? table[value] : undefined;
        return key === undefined ? value : t(key);
    };
    return [
        environment.appVersion,
        audienceValueLabel(t, "channel", environment.channel),
        of(ENVIRONMENT_TEXT.form, environment.form),
        of(ENVIRONMENT_TEXT.os, environment.os),
        audienceValueLabel(t, "locale", environment.locale),
    ];
}
