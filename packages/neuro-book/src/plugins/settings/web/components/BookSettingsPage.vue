<script setup lang="ts">
/**
 * 书籍信息窗口的“单独设置”（同名 .md）：第一级列这本书另设了的项与能另设的几类，点一类进到它的设置行。读写都经 `book-settings.ts`。
 */
import {Button} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, provide, toValue, watch} from "vue";

import type {BookPageHost} from "nbook/plugins/projects/shared/contracts";
import BookGroup from "nbook/ui/book-dialog/BookGroup.vue";
import BookRow from "nbook/ui/book-dialog/BookRow.vue";
import {createPageChrome, SETTINGS_PAGE_CHROME} from "nbook/ui/settings/page-chrome";
import {settingsRowState} from "nbook/ui/settings/row-state";
import {settingValueText} from "nbook/ui/settings/setting-text";
import type {SettingOptionLabel} from "nbook/ui/settings/setting-text";

import type {BookSettings, BookSettingsCategory} from "../book-settings";
import type {SettingsListView} from "../settings-window";
import {useSettingsText} from "../text";
import type {WindowSetting} from "../window-source";
import SettingsListSection from "./SettingsListSection.vue";

defineOptions({name: "BookSettingsPage"});

const props = defineProps<{
    host: BookPageHost;
    model: BookSettings;
    /** 打开设置窗口的“所有作品”。 */
    openApp: () => void;
    /** 打开这本书的设置文件。 */
    openFile: () => void;
}>();

const {host, model} = props;
const text = useSettingsText();
const port = useText();

/** 一类里先举几项的名字当说明。 */
const LISTED_TITLES = 5;
/** 各类图标的颜色，按先后取：只帮着扫读，不表示什么。亮暗两色下都够清楚，不跟主题的强调色走。 */
const CATEGORY_COLORS = ["#3b6ea5", "#6c5f53", "#2f7a5b", "#9b6432", "#5a6d85", "#6b5b95"] as const;

const optionLabel: SettingOptionLabel = (provider, value) => {
    const source = toValue(model.window.options()[provider]);
    const item = source?.status === "ready" ? source.items.find((candidate) => candidate.value === value) : undefined;
    return item === undefined ? null : port.t(item.label);
};
provide(SETTINGS_PAGE_CHROME, createPageChrome(model.window.writable, null, optionLabel));

const titleOf = (setting: WindowSetting): string => port.t(setting.definition.declaration.title);
const describe = (category: BookSettingsCategory): string => category.settings.slice(0, LISTED_TITLES).map(titleOf).join(text("window.listSeparator"));

const own = computed(() => model.categories.value.flatMap((category) => category.own.map((setting) => {
    const {declaration} = setting.definition;
    const inspected = model.window.editing.inspect(setting.definition);
    const say = (value: unknown): string => settingValueText(declaration, value, model.window.text, optionLabel);
    const here = settingsRowState(inspected, declaration.layers, "project");
    const everywhere = settingsRowState(inspected, declaration.layers, "user");
    return {
        setting,
        category,
        title: titleOf(setting),
        value: here.kind === "edit" ? say(here.value) : "",
        everywhere: everywhere.kind === "edit" ? say(everywhere.value) : "",
    };
})));
const resettable = computed(() => model.resettable(model.own.value));

const category = computed(() => model.categories.value.find((candidate) => candidate.id === host.sub.value) ?? null);
const categoryResettable = computed(() => model.resettable(category.value?.own ?? []));
const list = computed((): SettingsListView => ({
    kind: "list", id: category.value?.id ?? "", title: null, shared: false, excluded: [],
    groups: [{id: null, title: null, settings: category.value?.settings ?? []}],
}));

const notice = computed(() => {
    const layer = model.window.layerNotice.value;
    return layer === null ? null : {text: text(layer.kind === "invalid" ? "book.invalid" : "book.unavailable"), file: layer.kind === "invalid"};
});

// 写成了：这本书存着的值变了。
watch(() => JSON.stringify(own.value.map(({setting}) => [setting.definition.key, model.window.editing.get(setting.definition)])), () => host.saved());
</script>

<template>
    <div class="book-settings" :data-book-settings="category === null ? 'categories' : category.id">
        <p v-if="notice !== null" class="book-settings__notice" role="alert">
            {{ notice.text }}
            <Button v-if="notice.file" size="sm" variant="paper" @click="host.leave(openFile)">{{ text('book.openFile') }}</Button>
        </p>
        <template v-if="category === null">
            <div class="book-settings__scope">
                <span>{{ text('book.scope', {title: host.title.value}) }}</span>
                <button type="button" class="book-settings__link nb-ui-focus-ring" data-book-settings-open-app @click="host.leave(openApp)">{{ text('book.openApp') }}<span aria-hidden="true"> ›</span></button>
            </div>
            <BookGroup v-if="own.length > 0" :title="text('book.own', {count: own.length})" data-book-settings-own>
                <template v-if="resettable.length > 0" #actions><button type="button" class="book-settings__link nb-ui-focus-ring" :disabled="notice !== null" data-book-settings-restore-all @click="model.restore(resettable)">{{ text('book.restoreAll') }}</button></template>
                <BookRow v-for="row in own" :key="row.setting.definition.key" marked accent :title="row.title" :description="text('book.default', {value: row.everywhere})" :value="row.value" :data-book-settings-item="row.setting.definition.key">
                    <Button size="sm" variant="ghost" :aria-label="`${text('book.edit')} ${row.title}`" @click="host.openSub(row.category.id, row.category.title)">{{ text('book.edit') }}</Button>
                    <Button size="sm" variant="paper" :disabled="notice !== null" :aria-label="`${text('book.restore')} ${row.title}`" data-book-settings-restore @click="model.restore([row.setting])">{{ text('book.restore') }}</Button>
                </BookRow>
            </BookGroup>
            <BookGroup :title="text('book.byCategory')" :note="own.length === 0 ? text('book.same') : text('book.countNote', {count: own.length})">
                <BookRow v-for="(entry, index) in model.categories.value" :key="entry.id" link :icon="entry.icon" :icon-color="CATEGORY_COLORS[index % CATEGORY_COLORS.length]" :title="entry.title" :description="describe(entry)" :value="entry.own.length === 0 ? text('book.follow') : text('book.categoryOwn', {count: entry.own.length})" :accent="entry.own.length > 0" :data-book-settings-category="entry.id" @open="host.openSub(entry.id, entry.title)" />
            </BookGroup>
        </template>
        <template v-else>
            <div class="book-settings__scope">
                <span>{{ text('book.subScope', {title: host.title.value}) }}</span>
                <button v-if="categoryResettable.length > 0" type="button" class="book-settings__link nb-ui-focus-ring" :disabled="notice !== null" data-book-settings-restore-group @click="model.restore(categoryResettable)">{{ text('book.restoreGroup', {count: categoryResettable.length}) }}</button>
            </div>
            <SettingsListSection :window="model.window" :view="list" />
        </template>
    </div>
</template>

<style scoped>
.book-settings__scope,
.book-settings__notice {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin: 0;
    padding: 2px 4px 12px;
    color: var(--text-muted);
    font-size: 12.5px;
}

.book-settings__scope + .book-group {
    margin-top: 16px;
}

.book-settings__notice {
    color: var(--status-danger);
}

.book-settings__link {
    flex: none;
    padding: 2px 4px;
    border: 0;
    border-radius: 5px;
    background: none;
    color: var(--accent-text);
    font: inherit;
    font-size: 12.5px;
    cursor: pointer;
}

.book-settings__link:hover:not(:disabled) {
    text-decoration: underline;
    text-underline-offset: 3px;
}

.book-settings__link:disabled {
    cursor: default;
    opacity: 0.45;
}

/* 设置行放进这扇窗的卡片：圆角、描边与边距同 `BookGroup`。 */
.book-settings :deep(.settings-group__card) {
    padding-inline: 16px;
    border-radius: 11px;
    background: var(--bg-panel);
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 6.5%, transparent),
        0 1px 2px color-mix(in srgb, var(--shadow-color) 4%, transparent);
}
</style>
