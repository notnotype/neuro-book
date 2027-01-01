/** “拆节拍”的设置（docs/specs/plot/split.md 输出 13）：用哪个模型、额外要求。和别的选模型的地方一样，所有作品共用一份。 */

import {Type} from "typebox";

import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import {defineSettings} from "nbook/shared/settings";

import {PLOT_PLUGIN_ID} from "./declarations";
import {plotText} from "./text";

/** 没单独选模型时用的角色。 */
export const SPLIT_ROLE = "main";
export const SPLIT_EXTRA_MAX = 2000;

export const SPLIT_SECTION = `${PLOT_PLUGIN_ID}.split`;
export const SPLIT_SECTION_DECLARATION: WrittenSettingsPageDeclaration = {
    icon: "i-lucide-list-tree",
    category: "app",
    place: "writing",
    order: 60,
    layers: ["user"],
    ownHeadings: true,
    settingRows: true,
    keywords: [plotText("settingsPages.split.keywords")],
};

export const splitSettings = defineSettings(PLOT_PLUGIN_ID, {
    /** `role:<角色>`、`<服务商>/<模型>`，或空串：跟着“主力”。 */
    "split.model": {schema: Type.String({maxLength: 400}), default: "", layers: ["user"], section: SPLIT_SECTION, order: 10},
    "split.extra": {schema: Type.String({maxLength: SPLIT_EXTRA_MAX}), default: "", layers: ["user"], section: SPLIT_SECTION, order: 20, ui: {widget: "multiline", rows: 4, placeholder: plotText("settings.split.extra.placeholder")}},
});

/** 一次拆分用的设置：问模型以前读一次。 */
export interface SplitChoices {
    readonly model: string;
    readonly extra: string;
}
