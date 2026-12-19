/**
 * `nbook.onboarding` 的文字引用构造函数（docs/specs/ui/i18n.md 的“目录与键”）。命名空间写字面量而不取 `descriptor.id`：`plugin.ts`
 * 经 `shared/contracts.ts` 引到这里，取 `descriptor` 会成环；与插件 id 的一致由 `locales.test.ts` 核对。
 */

import {pluginText} from "nbook/shared/plugin-text";
import type {CatalogKey} from "nbook/shared/plugin-text";

import type zhCN from "../locales/zh-CN.json";

export const ONBOARDING_TEXT_NAMESPACE = "nbook.onboarding";
export const onboardingText = pluginText<typeof zhCN>(ONBOARDING_TEXT_NAMESPACE);

export type OnboardingTextKey = CatalogKey<typeof zhCN>;
