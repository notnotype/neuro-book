/**
 * “Bot”页的包装（docs/specs/bots/bots.md 输出 14–18、26）：页面组件只吃页面模型与几个入口，能在 Lab 里直接摆；这里按设置窗口给的 `context`
 * 建模型、接上远程与头像路由，卸载时 `dispose`（没提交的名字按失去焦点提交）。做法同 `agent` 的 `profile-page.ts`。
 *
 * 这个文件也由不带 DOM 类型的 tsc 检查（`bots.test.ts` 经入口导入），所以不导入 `.vue`，组件由入口交进来。
 */

import {defineComponent, h, onBeforeUnmount} from "vue";
import type {Component, PropType} from "vue";

import type {SettingsPageContext, SettingsPageWriteFailure} from "nbook/plugins/settings/web/contracts";
import type {NotificationInput} from "nbook/plugins/workbench/shared/contracts";

import {avatarUrl, presetAvatarUrl} from "../shared/contracts";
import type {BotItem} from "../shared/contracts";
import type {AvatarHttp} from "./avatar-http";
import {loadAvatarSource} from "./avatar-image";
import {failureText} from "./failure-text";
import type {BotMemoryActions} from "./memory-actions";
import {createBotSettingsModel} from "./settings-page";
import type {BotSettingsDeps} from "./settings-page";
import type {BotsStore} from "./store";
import {useBotsPageText} from "./text";

export interface BotsPageDeps {
    readonly store: BotsStore;
    readonly rename: BotSettingsDeps["rename"];
    readonly http: AvatarHttp;
    readonly profiles: BotSettingsDeps["profiles"];
    readonly onProfilesChanged: BotSettingsDeps["onProfilesChanged"];
    readonly setProfile: BotSettingsDeps["setProfile"];
    readonly approvalControl: BotSettingsDeps["approvalControl"];
    /** “在 Profile 中打开”：执行 `nbook.settings.open`。 */
    readonly openProfile: (key: string) => void;
    readonly report: BotSettingsDeps["report"];
    /** 人设与记忆一组的动作；没有绑定作品的窗口里为 null（入口按 `windowProjectKey` 定）。 */
    readonly memory: BotMemoryActions | null;
    readonly presets: BotSettingsDeps["presets"];
    readonly create: BotSettingsDeps["create"];
    readonly remove: BotSettingsDeps["remove"];
    /** 工作台通知：删别的行失败时发（输出 26），书房窗口里同样有；这个窗口取不到通知服务时为 null，只写诊断。 */
    readonly notify: ((input: NotificationInput) => void) | null;
}

/** 头像地址：路由给不出图（版本为 null）时不取，直接画首字。 */
export const botAvatarSource = (bot: BotItem): string | null => (bot.avatar.version === null ? null : avatarUrl(bot.id, bot.avatar.version));

export function botsPage(component: Component, deps: BotsPageDeps): Component {
    return defineComponent({
        name: "BotSettingsPageHost",
        props: {context: {type: Object as PropType<SettingsPageContext>, required: true}},
        setup: (props) => {
            const t = useBotsPageText();
            const model = createBotSettingsModel({
                items: deps.store.items,
                listState: deps.store.listState,
                reload: () => deps.store.reload(),
                ensureMain: (botId) => deps.store.ensureMain(botId),
                rename: deps.rename,
                uploadAvatar: (botId, image) => deps.http.upload(botId, image),
                resetAvatar: (botId) => deps.http.reset(botId),
                profiles: deps.profiles,
                onProfilesChanged: deps.onProfilesChanged,
                setProfile: deps.setProfile,
                approvalControl: deps.approvalControl,
                report: deps.report,
                presets: deps.presets,
                create: deps.create,
                remove: deps.remove,
                notifyFailure: (botId, line) => {
                    const message = failureText(line, t);
                    if (deps.notify === null) {
                        deps.report("remove-notify-unavailable", `通知服务不可用：${botId} ${message}`);
                        return;
                    }
                    const name = deps.store.items.value.find((item) => item.id === botId)?.name;
                    deps.notify({tone: "warning", ...(name === undefined ? {} : {title: name}), message});
                },
            });
            onBeforeUnmount(() => model.dispose());
            return () => h(component, {
                model,
                avatarSource: botAvatarSource,
                loadImage: loadAvatarSource,
                presetAvatar: presetAvatarUrl,
                ...(deps.memory === null ? {} : {memory: deps.memory}),
                reportWriteFailure: (subject: string, failure: SettingsPageWriteFailure) => props.context.reportWriteFailure(subject, failure),
                onOpenProfile: (key: string) => deps.openProfile(key),
                onLeave: () => props.context.leave(),
            });
        },
    });
}
