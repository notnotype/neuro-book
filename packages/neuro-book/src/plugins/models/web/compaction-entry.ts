/**
 * `nbook.models` 的设置页入口之一：“服务商与模型”页里的“对话太长时”（docs/specs/models/service.md 输出 17）。它只读写一项设置，不要
 * 服务商那两段的数据模块，所以单独一个入口。
 */

import {defineEntry} from "@notnotype/nb-runtime/plugins";

import {SETTINGS_PAGES_POINT, settingsKey, settingsPageEvent} from "nbook/plugins/settings/shared/contracts";
import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import {settingsPage} from "nbook/ui/settings/settings-page";

import {COMPACTION_SECTION} from "../shared/settings";
import {modelsText} from "../shared/text";

// 排在 `nbook.agent` 的“花钱”“请求不顺时”（30）后面。
const COMPACTION_PAGE: WrittenSettingsPageDeclaration = {icon: "i-lucide-shrink", category: "ai", place: "models", order: 40, layers: ["user"], settingRows: true, description: modelsText("settingsPages.compaction.description"), keywords: [modelsText("keywords.compaction")]};

export const compactionEntry = defineEntry({
    id: "compaction",
    location: "browser",
    dependencies: [{key: settingsKey}],
    activationEvents: [settingsPageEvent(COMPACTION_SECTION)],
    contributions: [{capability: SETTINGS_PAGES_POINT, id: COMPACTION_SECTION, declaration: COMPACTION_PAGE}],
    activate: (context) => {
        const settings = context.services.require(settingsKey);
        return {contributions: {[SETTINGS_PAGES_POINT]: {
            [COMPACTION_SECTION]: settingsPage(() => import("./components/CompactionPage.vue"), () => ({settings})),
        }}};
    },
});
