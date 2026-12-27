/**
 * `nbook.radar` 前端消息目录（随浏览器外壳打包并注册进翻译引擎）。
 */

import type {PluginCatalogs} from "nbook/shared/convention-keys";
import {usePluginText} from "nbook/shared/use-plugin-text";
import type {BoundText} from "nbook/shared/use-plugin-text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {RADAR_TEXT_NAMESPACE} from "../shared/text";

export const radarCatalogs: PluginCatalogs = {
    source: "zh-CN",
    catalogs: {"zh-CN": zhCN, "en-US": enUS},
};

export type RadarText = BoundText<typeof zhCN>;

export const useRadarText = (): RadarText => usePluginText<typeof zhCN>(RADAR_TEXT_NAMESPACE);
