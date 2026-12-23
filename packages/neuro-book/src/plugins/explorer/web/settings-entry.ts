/**
 * `nbook.explorer` 的设置页入口（docs/specs/workbench/files-explorer.md 的“行的样子”）：设置窗口“作品”页里的“目录”。单独一个入口，
 * 第一次看到这一页时才激活，和侧栏的会话、控制器没有关系。
 */

import {defineEntry} from "@notnotype/nb-runtime/plugins";

import {SETTINGS_PAGES_POINT, settingsKey, settingsPageEvent} from "nbook/plugins/settings/shared/contracts";
import {settingsPage} from "nbook/ui/settings/settings-page";

import {EXPLORER_SECTION, EXPLORER_SECTION_DECLARATION} from "../shared/settings";

export const explorerSettingsEntry = defineEntry({
    id: "settings",
    location: "browser",
    dependencies: [{key: settingsKey}],
    activationEvents: [settingsPageEvent(EXPLORER_SECTION)],
    contributions: [{capability: SETTINGS_PAGES_POINT, id: EXPLORER_SECTION, declaration: EXPLORER_SECTION_DECLARATION}],
    activate: (context) => {
        const settings = context.services.require(settingsKey);
        return {contributions: {[SETTINGS_PAGES_POINT]: {
            [EXPLORER_SECTION]: settingsPage(() => import("./components/ExplorerSettingsPage.vue"), () => ({settings})),
        }}};
    },
});
