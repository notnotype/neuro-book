/**
 * 插件设置页写一项设置：落在窗口当前的范围，没写成时经窗口发通知（docs/specs/settings/settings-window.md 输出 14）。
 * `SettingsFieldRow` 与页面里不在行上的操作（拖预览图里的工具栏）共用，两边写同一层、说同一句话。
 */

import type {FormOptionSources} from "@notnotype/nb-form/vue";
import type {TextPort} from "@notnotype/nb-ui/text-port";
import type {Ref} from "vue";

import type {SettingDefinition, SettingLayer, SettingsFailure, SettingsService} from "nbook/shared/settings";
import {settingsFailureRef} from "nbook/shared/settings-failure-text";

/** 设置窗口给页面的上下文里，写设置用到的两样（`SettingsPageContext` 满足它）。 */
export interface SettingWriteContext {
    readonly layer: Readonly<Ref<SettingLayer>>;
    reportWriteFailure(subject: string, failure: {readonly reason: string; readonly detail?: string; readonly uncertain?: boolean}): void;
}

/** `SettingsFieldRow` 另要的两样：按声明画控件时的选项，与“《书名》用 X”里的书名。 */
export interface SettingFieldContext extends SettingWriteContext {
    readonly projectTitle: Readonly<Ref<string | null>>;
    readonly options: FormOptionSources;
}

export interface SettingWriter {
    /** 写当前范围那一层；交回写成了没有，没写成时已经通知过。 */
    write<T>(setting: SettingDefinition<T>, value: T): Promise<boolean>;
    /** 别处发起、没写成的一次（行自己的“还原”）：发同样的通知。 */
    failed(setting: SettingDefinition<unknown>, failure: {readonly code: SettingsFailure; readonly detail: string}): void;
}

export function settingWriter(context: SettingWriteContext, settings: SettingsService, port: TextPort): SettingWriter {
    const failed: SettingWriter["failed"] = (setting, failure) => {
        // 省略的标题只在登记补全过的声明里有；没被接受时写键，和行里一样。
        const title = (settings.declaration(setting) ?? setting.declaration).title;
        context.reportWriteFailure(title === undefined ? setting.key : port.t(title), {reason: port.t(settingsFailureRef(failure.code)), detail: failure.detail, uncertain: failure.code === "unknown-outcome"});
    };
    return {
        failed,
        write: async <T>(setting: SettingDefinition<T>, value: T): Promise<boolean> => {
            const result = await settings.update<T>(setting, value, {layer: context.layer.value});
            if (!result.ok) failed(setting as SettingDefinition<unknown>, result);
            return result.ok;
        },
    };
}
