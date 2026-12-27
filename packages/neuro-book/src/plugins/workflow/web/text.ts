/** `nbook.workflow` 的消息目录与组件里取文字的函数（docs/specs/ui/i18n.md 的“目录与键”）；引用的构造函数在 `shared/text.ts`。 */

import type {PluginCatalogs} from "nbook/shared/convention-keys";
import {usePluginText} from "nbook/shared/use-plugin-text";
import type {BoundText} from "nbook/shared/use-plugin-text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {WORKFLOW_TEXT_NAMESPACE} from "../shared/text";

export const workflowCatalogs: PluginCatalogs = {source: "zh-CN", catalogs: {"zh-CN": zhCN, "en-US": enUS}};

export const useWorkflowRunText = (): BoundText<typeof zhCN> => usePluginText<typeof zhCN>(WORKFLOW_TEXT_NAMESPACE);
