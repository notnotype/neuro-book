/**
 * `nbook.radar` 的用户级配置项与设置分区声明（docs/specs/radar/data-layer.md、dashboard-ui.md）。
 *
 * 扫榜属于跨作品应用级能力，全部配置仅在 `user` 层生效，禁止作品目录层改写 CDP 回环端口、代理选路或请求限速。
 */

import {Type} from "typebox";

import type {WrittenSettingsSectionDeclaration} from "nbook/plugins/settings/shared/contracts";
import {defineSettings} from "nbook/shared/settings";

import {radarText} from "./text";

export const RADAR_PLUGIN_ID = "nbook.radar";
export const RADAR_SETTINGS_SECTION = "nbook.radar.config";

export const RADAR_SETTINGS_SECTION_DECLARATION: WrittenSettingsSectionDeclaration = {
    description: radarText("settingsSections.config.description"),
    icon: "i-lucide-radar",
    category: "ai",
    place: "skills",
    order: 40,
    groups: [{id: "cdp"}, {id: "acquisition"}],
    keywords: [
        radarText("keywords.radar"),
        radarText("keywords.cdp"),
        radarText("keywords.fanqie"),
        radarText("keywords.qidian"),
        radarText("keywords.jjwxc"),
        radarText("keywords.qimao"),
        radarText("keywords.ciweimao"),
    ],
};

export const radarSettings = defineSettings(RADAR_PLUGIN_ID, {
    cdpEndpoint: {
        schema: Type.String({maxLength: 128}),
        default: "",
        layers: ["user"],
        section: RADAR_SETTINGS_SECTION,
        group: "cdp",
        order: 10,
        description: radarText("settings.cdpEndpoint.description"),
    },
    cdpAutoLaunch: {
        schema: Type.Boolean(),
        default: false,
        layers: ["user"],
        section: RADAR_SETTINGS_SECTION,
        group: "cdp",
        order: 20,
        description: radarText("settings.cdpAutoLaunch.description"),
    },
    allowExternalVipSampling: {
        schema: Type.Boolean(),
        default: false,
        layers: ["user"],
        section: RADAR_SETTINGS_SECTION,
        group: "acquisition",
        order: 5,
        description: radarText("settings.allowExternalVipSampling.description"),
    },
    requestIntervalMs: {
        schema: Type.Integer({minimum: 200, maximum: 10_000}),
        default: 800,
        layers: ["user"],
        section: RADAR_SETTINGS_SECTION,
        group: "acquisition",
        order: 10,
        ui: {unit: "ms"},
        description: radarText("settings.requestIntervalMs.description"),
    },
    snapshotRetentionDays: {
        schema: Type.Integer({minimum: 7, maximum: 3650}),
        default: 180,
        layers: ["user"],
        section: RADAR_SETTINGS_SECTION,
        group: "acquisition",
        order: 20,
        description: radarText("settings.snapshotRetentionDays.description"),
    },
});
