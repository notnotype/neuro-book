/** `nbook.roleplay` 的文字引用（docs/specs/ui/i18n.md 的“目录与键”）：场景与命令的声明里的文字要登记，所以放在 `shared/`。 */

import {pluginText} from "nbook/shared/plugin-text";

import type zhCN from "../locales/zh-CN.json";

/** 命名空间 = 插件 id；写字面量是因为取 `descriptor` 会成环。 */
export const ROLEPLAY_TEXT_NAMESPACE = "nbook.roleplay";
export const roleplayText = pluginText<typeof zhCN>(ROLEPLAY_TEXT_NAMESPACE);
