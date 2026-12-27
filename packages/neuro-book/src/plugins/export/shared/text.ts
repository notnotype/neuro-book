/**
 * `nbook.export` 的文字引用构造函数（docs/specs/ui/i18n.md 的“目录与键”）。
 * 放在 `shared/` 以供命令声明、菜单声明与浏览器侧共用类型检查，不引入 JSON 目录内容。
 */

import {pluginText} from "nbook/shared/plugin-text";
import type {CatalogKey} from "nbook/shared/plugin-text";

import type zhCN from "../locales/zh-CN.json";

export const EXPORT_TEXT_NAMESPACE = "nbook.export";
export const exportText = pluginText<typeof zhCN>(EXPORT_TEXT_NAMESPACE);

export type ExportTextKey = CatalogKey<typeof zhCN>;
