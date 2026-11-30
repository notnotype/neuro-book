/**
 * 设置窗口的尺寸（docs/specs/settings/settings-window.md“副作用与数据”）：`nbook.settings` 的一条 user/local 记录，同一
 * 客户端的各个页面共用，只记用户调过的尺寸。记录读不到或坏了时按没调过处理（窗口按页面大小取缺省尺寸），不阻止打开。保存暂停（确定失败、结果未知）期间只改显示，
 * 尺寸不是要用户处理的数据，不重试也不提示。
 */

import {computed, toRaw} from "@vue/reactivity";
import {Type} from "typebox";

import {defineRecord} from "nbook/shared/storage";
import {defineStore} from "nbook/shared/store/store";

import {MIN_SETTINGS_WINDOW_SIZE} from "./settings-window";
import type {SettingsWindowSize, SettingsWindowSizeStore} from "./settings-window";

const SizeSchema = Type.Object({
    width: Type.Integer({minimum: MIN_SETTINGS_WINDOW_SIZE.width}),
    height: Type.Integer({minimum: MIN_SETTINGS_WINDOW_SIZE.height}),
}, {additionalProperties: false});

export const SETTINGS_WINDOW_SIZE_RECORD = defineRecord({key: "settings.window-size", scope: "user", locality: "local", version: 1, schema: SizeSchema});

/**
 * 记录还没有值（或读到的不合格式）时字段显示的值：只用来按对象身份认出“没调过”，不显示、不写入。缺省尺寸跟页面大小走，
 * 不是一个常量，没法当 `initial` 给出。字段在没有值时原样交回 `initial` 这个对象（store 的 `persisted.ts`）。
 */
const UNREMEMBERED: SettingsWindowSize = Object.freeze({...MIN_SETTINGS_WINDOW_SIZE});

export const settingsWindowSizeStore = defineStore("settings-window-size", ({persist}) => {
    const size = persist(SETTINGS_WINDOW_SIZE_RECORD, {initial: UNREMEMBERED});
    return {
        state: {size},
        actions: {
            remember: (next: SettingsWindowSize): void => {
                if (size.save.state === "failed" || size.save.state === "unknown") size.show(next);
                else void size.commit(() => next);
            },
        },
    };
});

export type SettingsWindowSizeRecordStore = ReturnType<typeof settingsWindowSizeStore.create>;

/** 窗口模型要的尺寸端口：记住的尺寸（没记过为 null）与写入。 */
export function sizeStorePort(store: SettingsWindowSizeRecordStore): SettingsWindowSizeStore {
    const remembered = computed(() => {
        const shown = store.state.size.display;
        return toRaw(shown) === UNREMEMBERED ? null : shown;
    });
    return {remembered, remember: (next) => store.actions.remember(next)};
}
