/**
 * 设置窗口的尺寸（docs/specs/settings/settings-window.md“副作用与数据”）：`nbook.settings` 的一条 user/local 记录，同一
 * 客户端的各个页面共用，只记用户调过的边，没调过的边继续跟页面取缺省尺寸。记录读不到或坏了时按没调过处理，不阻止打开。
 * 保存暂停（确定失败、结果未知）期间只改显示，尺寸不是要用户处理的数据，不重试也不提示。
 */

import {computed} from "@vue/reactivity";
import {Type} from "typebox";

import {defineRecord} from "nbook/shared/storage";
import {defineStore} from "nbook/shared/store/store";

import {MIN_SETTINGS_WINDOW_SIZE} from "./settings-window";
import type {RememberedSettingsWindowSize, SettingsWindowSizeStore} from "./settings-window";

/**
 * 两个字段各自可缺省：缺省的边没调过。版本仍是 1：放宽后旧记录（两个字段都有）照样合格，读出来就是两条边都调过；
 * 升版本会让旧记录变成 `unsupported-version`，调过的尺寸全丢。
 */
const SizeSchema = Type.Object({
    width: Type.Optional(Type.Integer({minimum: MIN_SETTINGS_WINDOW_SIZE.width})),
    height: Type.Optional(Type.Integer({minimum: MIN_SETTINGS_WINDOW_SIZE.height})),
}, {additionalProperties: false});

export const SETTINGS_WINDOW_SIZE_RECORD = defineRecord({key: "settings.window-size", scope: "user", locality: "local", version: 1, schema: SizeSchema});

/** 没有记录（或读不到、坏了）时显示的值：两条边都没调过。 */
const UNREMEMBERED: RememberedSettingsWindowSize = {};

export const settingsWindowSizeStore = defineStore("settings-window-size", ({persist}) => {
    const size = persist(SETTINGS_WINDOW_SIZE_RECORD, {initial: UNREMEMBERED});
    return {
        state: {size},
        actions: {
            /** 给出的边合并进当前值：缩放角手柄先后交回宽、高两次，第二次要叠在第一次上。 */
            remember: (edges: RememberedSettingsWindowSize): void => {
                if (size.save.state === "failed" || size.save.state === "unknown") size.show({...size.display, ...edges});
                else void size.commit((current) => ({...current, ...edges}));
            },
        },
    };
});

export type SettingsWindowSizeRecordStore = ReturnType<typeof settingsWindowSizeStore.create>;

/** 窗口模型要的尺寸端口：记住的边与写入。 */
export function sizeStorePort(store: SettingsWindowSizeRecordStore): SettingsWindowSizeStore {
    return {remembered: computed(() => store.state.size.display), remember: (edges) => store.actions.remember(edges)};
}
