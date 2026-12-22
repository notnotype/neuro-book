/**
 * 插件页的两项设置（自动检查、下载镜像）在 Lab 与组件测试里的来源：产品里同一个配置实例，用户层在内存里（设置场景的局部宿主）。
 */

import {ref} from "vue";

import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import type {SettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import type {SettingLayer, SettingsService} from "nbook/shared/settings";
import type {SettingFieldContext} from "nbook/ui/settings/setting-write";

import {autoCheckSetting, mirrorsSetting} from "../../shared/settings";

export interface PluginsSettingsHost {
    readonly settings: SettingsService;
    readonly context: SettingFieldContext;
    /** 用户层：读写过的值、让写入失败。 */
    readonly user: SettingsHost["user"];
    dispose(): void;
}

export function createPluginsSettings(values: Readonly<Record<string, unknown>> = {}, onWriteFailure: (subject: string, failure: {readonly reason: string}) => void = () => undefined): PluginsSettingsHost {
    const host = createSettingsHost({
        settings: [autoCheckSetting, mirrorsSetting].map((definition) => ({plugin: "nbook.plugins", definition})),
        sections: [],
        user: {values},
        notify: () => undefined,
        report: () => undefined,
    });
    return {
        settings: host.service("nbook.plugins"),
        context: {layer: ref<SettingLayer>("user"), projectTitle: ref(null), options: {}, reportWriteFailure: onWriteFailure},
        user: host.user,
        dispose: () => host.dispose(),
    };
}
