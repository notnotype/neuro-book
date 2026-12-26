/**
 * 单独摆一张设置页的场景（Lab 与页面的组件测试共用）：配置服务是产品里那一份、各层在内存里，页面收到的 `context` 与设置窗口给的
 * 同样形状。写入失败与通知交给调用方看。
 */

import {computed, readonly, ref} from "vue";
import type {Ref} from "vue";

import type {SettingDefinition, SettingLayer, SettingsService} from "nbook/shared/settings";

import type {SettingsPageContext, SettingsPageWriteFailure} from "../contracts";
import {createSettingsHost} from "./settings-host";
import type {HostLayer, SettingsHost} from "./settings-host";

export interface SettingsPageSceneOptions {
    /** 页面所属的插件：拿到的是它自己的配置服务。 */
    readonly plugin: string;
    readonly settings: ReadonlyArray<SettingDefinition<unknown>>;
    /** 正在看哪个范围；看着一本书时要给 `project`。 */
    readonly layer?: SettingLayer;
    readonly user?: HostLayer;
    readonly project?: HostLayer;
    readonly projectTitle?: string;
    readonly locale?: "zh-CN" | "en-US";
    readonly strict?: boolean;
    readonly onWriteFailure?: (subject: string, failure: SettingsPageWriteFailure) => void;
}

export interface SettingsPageScene {
    readonly host: SettingsHost;
    readonly settings: SettingsService;
    readonly context: SettingsPageContext;
    readonly layer: Ref<SettingLayer>;
}

export function createSettingsPageScene(options: SettingsPageSceneOptions): SettingsPageScene {
    const host = createSettingsHost({
        settings: options.settings.map((definition) => ({plugin: options.plugin, definition})),
        sections: [],
        ...(options.user === undefined ? {} : {user: options.user}),
        ...(options.project === undefined ? {} : {project: options.project}),
        ...(options.projectTitle === undefined ? {} : {projectTitle: options.projectTitle}),
        ...(options.locale === undefined ? {} : {locale: options.locale}),
        ...(options.strict === undefined ? {} : {strict: options.strict}),
        notify: () => undefined,
        report: () => undefined,
    });
    const settings = host.service(options.plugin);
    const layer = ref<SettingLayer>(options.layer ?? "user");
    const context: SettingsPageContext = {
        id: options.plugin,
        layer: readonly(layer),
        projectTitle: readonly(ref(options.project === undefined ? null : options.projectTitle ?? null)),
        writable: computed(() => {
            const first = options.settings[0];
            if (first === undefined) return true;
            const inspection = settings.inspect(first);
            return (layer.value === "user" ? inspection.user : inspection.project).status === "ok";
        }),
        options: {},
        dirty: () => undefined,
        reportWriteFailure: (subject, failure) => options.onWriteFailure?.(subject, failure),
        focus: readonly(ref(null)),
        takeFocus: () => null, leave: () => undefined,
    };
    return {host, settings, context, layer};
}
