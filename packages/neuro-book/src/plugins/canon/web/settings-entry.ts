/**
 * `nbook.canon` 的设置页入口（docs/specs/canon/time.md 输入表）：设置窗口“作品”页里的“故事时间”。单独一个入口，第一次看到这一页时
 * 才激活，和读取层、侧栏视图没有关系。
 */

import {defineEntry} from "@notnotype/nb-runtime/plugins";

import {SETTINGS_PAGES_POINT, settingsKey, settingsPageEvent} from "nbook/plugins/settings/shared/contracts";
import {settingsPage} from "nbook/ui/settings/settings-page";

import {canonClientKey} from "../shared/contracts";
import {STORY_TIME_SECTION, STORY_TIME_SECTION_DECLARATION} from "../shared/settings";
import {createCalendarWorld} from "./calendar-world";

export const canonSettingsEntry = defineEntry({
    id: "settings",
    location: "browser",
    dependencies: [{key: settingsKey}, {key: canonClientKey, required: false}],
    activationEvents: [settingsPageEvent(STORY_TIME_SECTION)],
    contributions: [{capability: SETTINGS_PAGES_POINT, id: STORY_TIME_SECTION, declaration: STORY_TIME_SECTION_DECLARATION}],
    activate: async (context) => {
        const settings = context.services.require(settingsKey);
        // 改历法时要看会影响哪几句话；世界连不上也能改，只是不算影响。
        const client = await context.services.resolve(canonClientKey);
        const world = client.status === "resolved" ? createCalendarWorld(client.instance.call) : null;
        return {contributions: {[SETTINGS_PAGES_POINT]: {
            [STORY_TIME_SECTION]: settingsPage(() => import("./components/settings/StoryTimePage.vue"), () => ({settings, world})),
        }}};
    },
});
