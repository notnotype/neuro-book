/** “拆节拍”的设置（docs/specs/plot/split.md 输出 13）：额外要求。模型统一走默认模型里的“剧情整理”角色（`plot`）。 */

import {Type} from "typebox";

import {NBOOK_MODEL_ROLES} from "nbook/plugins/models/shared/contracts";
import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import {defineSettings} from "nbook/shared/settings";

import {PLOT_PLUGIN_ID} from "./declarations";
import {plotText} from "./text";

/** 拆节拍使用的模型角色：“剧情整理”（未绑定时自动跟随主力）。 */
export const SPLIT_ROLE = NBOOK_MODEL_ROLES.plot;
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
    "split.extra": {schema: Type.String({maxLength: SPLIT_EXTRA_MAX}), default: "", layers: ["user"], section: SPLIT_SECTION, order: 20, ui: {widget: "multiline", rows: 4, placeholder: plotText("settings.split.extra.placeholder")}},
});

/** 一次拆分用的设置：问模型以前读一次。 */
export interface SplitChoices {
    readonly extra: string;
}
