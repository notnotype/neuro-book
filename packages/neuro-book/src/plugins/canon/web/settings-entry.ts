/**
 * `nbook.canon` 的设置页入口（docs/specs/canon/time.md 输入表）：设置窗口“作品”页里的“故事时间”。单独一个入口，第一次看到这一页时
 * 才激活，和读取层、侧栏视图没有关系。
 */

import {defineEntry} from "@notnotype/nb-runtime/plugins";

import {SETTINGS_PAGES_POINT, settingsKey, settingsPageEvent} from "nbook/plugins/settings/shared/contracts";
import {settingsPage} from "nbook/ui/settings/settings-page";

import {STORY_TIME_SECTION, STORY_TIME_SECTION_DECLARATION} from "../shared/settings";

export const canonSettingsEntry = defineEntry({
    id: "settings",
    location: "browser",
    dependencies: [{key: settingsKey}],
    activationEvents: [settingsPageEvent(STORY_TIME_SECTION)],
    contributions: [{capability: SETTINGS_PAGES_POINT, id: STORY_TIME_SECTION, declaration: STORY_TIME_SECTION_DECLARATION}],
    activate: (context) => {
        const settings = context.services.require(settingsKey);
        return {contributions: {[SETTINGS_PAGES_POINT]: {
            [STORY_TIME_SECTION]: settingsPage(() => import("./components/settings/StoryTimePage.vue"), () => ({settings})),
        }}};
    },
});
