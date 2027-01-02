/**
 * 书籍信息窗口的“单独设置”（docs/specs/settings/settings-window.md 的“单独设置页”）：这本书另设了哪几项、能另设的有哪几类。写入与呈现
 * 复用设置窗口的模型（`settings-window.ts`）与通用列表，那一份模型从不打开，只固定在本作品这一层。
 *
 * 只收所有作品与单本书都能设的项：只能给单本书设的（故事时间）在书籍信息窗口里另有自己的一页。
 */

import {computed} from "@vue/reactivity";
import type {ComputedRef} from "@vue/reactivity";

import type {DisplayText} from "nbook/shared/localized-text";
import type {SettingsService} from "nbook/shared/settings";
import {isModified, isReadOnlySetting} from "nbook/ui/settings/row-state";

import {OTHER_SECTION_ID, resettable} from "./settings-window";
import type {SettingsWindow} from "./settings-window";
import type {SettingsWindowSource, WindowSetting} from "./window-source";

/** 一类设置：设置窗口里的一个分区中能给单本书另设的几项。 */
export interface BookSettingsCategory {
    readonly id: string;
    readonly title: string;
    readonly icon: string;
    /** 这一类管什么，分区自己写的一句；没写时为空。 */
    readonly description: string;
    readonly settings: ReadonlyArray<WindowSetting>;
    /** 其中这本书另设了的。 */
    readonly own: ReadonlyArray<WindowSetting>;
}

export interface BookSettings {
    /** 固定在本作品这一层、从不打开的窗口模型：通用列表经它读写。 */
    readonly window: SettingsWindow;
    /** 按设置窗口里的先后；没有可另设的项的分区不列。 */
    readonly categories: ComputedRef<ReadonlyArray<BookSettingsCategory>>;
    /** 这本书另设了的项，先后同 `categories`。 */
    readonly own: ComputedRef<ReadonlyArray<WindowSetting>>;
    /** 一次能还原的：值是列表或对象的是攒下的内容，不跟着一起删，只能逐项还原。 */
    resettable(settings: ReadonlyArray<WindowSetting>): ReadonlyArray<WindowSetting>;
    /** 删掉这本书写的值；没成的发通知（同设置行的“还原”）。 */
    restore(settings: ReadonlyArray<WindowSetting>): Promise<void>;
}

const FALLBACK_ICON = "i-lucide-sliders-horizontal";

export function createBookSettings(options: {readonly window: SettingsWindow; readonly source: SettingsWindowSource; readonly settings: SettingsService}): BookSettings {
    const {window, source, settings} = options;
    window.setLayer("project");
    const both = source.settings().filter(({definition: {declaration}}) => declaration.layers.includes("user") && declaration.layers.includes("project") && !isReadOnlySetting(declaration));
    const icons = new Map(source.sections().map((entry) => [entry.id, entry.declaration.icon]));
    const descriptions = new Map(source.sections().map((entry) => [entry.id, entry.declaration.description]));
    const byOrder = (left: WindowSetting, right: WindowSetting): number => (left.definition.declaration.order ?? 0) - (right.definition.declaration.order ?? 0) || (left.definition.key < right.definition.key ? -1 : 1);
    const changed = (setting: WindowSetting): boolean => isModified(settings.inspect(setting.definition), "project");

    const describe = (value: DisplayText | undefined): string => (value === undefined ? "" : window.text.t(value));

    const categories = computed<ReadonlyArray<BookSettingsCategory>>(() => {
        const {sections} = window.catalogView();
        const known = new Set(sections.map((section) => section.id));
        // 指着这个窗口里不列的分区（只给桌面应用的）：设置窗口也不列它，不归进“其它”。
        const home = ({definition: {declaration: {section}}}: WindowSetting): string | null => (section === undefined || !icons.has(section) ? OTHER_SECTION_ID : known.has(section) ? section : null);
        return sections.flatMap((section) => {
            const mine = both.filter((setting) => home(setting) === section.id).sort(byOrder);
            return mine.length === 0 ? [] : [{id: section.id, title: section.title, icon: icons.get(section.id) ?? FALLBACK_ICON, description: describe(descriptions.get(section.id)), settings: mine, own: mine.filter(changed)}];
        });
    });

    return {
        window,
        categories,
        own: computed(() => categories.value.flatMap((category) => category.own)),
        resettable: (list) => list.filter(resettable),
        restore: async (list) => {
            const results = await Promise.all(list.map(async (setting) => ({setting, result: await source.unset(setting.definition.key, "project")})));
            for (const {setting, result} of results) if (!result.ok) window.rowFailed(setting, result);
        },
    };
}
