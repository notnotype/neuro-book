/**
 * `nbook.onboarding` 的设置页入口（docs/specs/onboarding/first-run.md）：设置窗口“作品”页里的“新作品”。单独一个入口，第一次看到这一页
 * 时才激活；引导本身由主入口的命令打开。
 */

import {defineEntry} from "@notnotype/nb-runtime/plugins";

import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import {SETTINGS_PAGES_POINT, settingsKey, settingsPageEvent} from "nbook/plugins/settings/shared/contracts";
import {settingsPage} from "nbook/ui/settings/settings-page";

import {ONBOARDING_COMMAND, ONBOARDING_SECTION, ONBOARDING_SECTION_DECLARATION} from "../shared/contracts";

export const newWorkSettingsEntry = defineEntry({
    id: "settings",
    location: "browser",
    dependencies: [{key: settingsKey}, {key: commandServiceKey}],
    activationEvents: [settingsPageEvent(ONBOARDING_SECTION)],
    contributions: [{capability: SETTINGS_PAGES_POINT, id: ONBOARDING_SECTION, declaration: ONBOARDING_SECTION_DECLARATION}],
    activate: (context) => {
        const settings = context.services.require(settingsKey);
        const commands = context.services.require(commandServiceKey);
        return {contributions: {[SETTINGS_PAGES_POINT]: {
            [ONBOARDING_SECTION]: settingsPage(() => import("./components/NewWorkSettingsPage.vue"), () => ({settings, onGuide: () => void commands.execute(ONBOARDING_COMMAND)})),
        }}};
    },
});
