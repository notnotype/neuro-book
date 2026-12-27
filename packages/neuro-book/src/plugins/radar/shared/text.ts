/**
 * `nbook.radar` 的文字引用构造函数（docs/specs/ui/i18n.md）。
 */

import {pluginText} from "nbook/shared/plugin-text";
import type {CatalogKey} from "nbook/shared/plugin-text";

import type zhCN from "../locales/zh-CN.json";

export const RADAR_TEXT_NAMESPACE = "nbook.radar";

export const radarText = pluginText<typeof zhCN>(RADAR_TEXT_NAMESPACE);

export type RadarTextKey = CatalogKey<typeof zhCN>;
