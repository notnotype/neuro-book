<script setup lang="ts">
/** 设置窗口“外观”页的主题一段（同名 .md）：每套主题一张纸样，点哪张换哪张；右端选明暗，下面是主题编辑器的入口。 */
import {RadioGroupItem, RadioGroupRoot} from "reka-ui";
import {computed} from "vue";

import {Button, ChoiceGroup} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import {shownIn} from "nbook/ui/settings/row-state";
import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";
import {baseColors} from "nbook/ui/theme/product-themes";

import {appearanceSetting, themeSetting} from "../../../shared/contracts";
import {USER_THEME_PLUGIN} from "../../../shared/user-themes";
import {useWorkbenchText} from "../../text";
import type {ThemeEntry} from "../../themes";
import {themeGlyph, themeOrder, themeSwatch} from "./theme-swatch";
import type {ThemeSwatch} from "./theme-swatch";

defineOptions({name: "ThemeSettingsPage"});

const props = defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
    themes: ReadonlyArray<ThemeEntry>;
    /** 现在生效的主题 id（设置里的值，找不到时已退回缺省）。 */
    currentId: string;
}>();
const emit = defineEmits<{(event: "open", where: "tab" | "floating"): void}>();

const text = useWorkbenchText();
const resolver = useText();
const titleOf = (entry: ThemeEntry): string => resolver.t(entry.declaration.title);

type Appearance = "light" | "dark" | "system";
const appearance = computed(() => shownIn(props.settings, appearanceSetting, props.context.layer.value));
const appearanceOptions = computed(() => (["light", "dark", "system"] as const).map((value) => ({value, label: text(`settings.appearance.choices.${value}.title`)})));

const styleOf = (swatch: ThemeSwatch): Record<string, string> => Object.fromEntries(Object.entries({
    "--swatch-main": swatch.background,
    "--swatch-side": swatch.sidebar,
    "--swatch-panel": swatch.panel,
    "--swatch-text": swatch.text,
    "--swatch-accent": swatch.accent,
}).filter((entry): entry is [string, string] => entry[1] !== null));

const tiles = computed(() => themeOrder(props.themes).map((entry) => {
    const title = titleOf(entry);
    const at = (which: "light" | "dark") => ({appearance: which, style: styleOf(themeSwatch(entry, which, baseColors))});
    return {
        id: entry.id,
        title,
        glyph: themeGlyph(entry.id, title),
        mine: entry.plugin === USER_THEME_PLUGIN,
        // 跟随系统时斜着各画一半：上面一层是深色的那半。
        layers: appearance.value === "system" ? [at("light"), at("dark")] : [at(appearance.value)],
    };
}));
/** 选着的那套不在了（插件卸了、我的主题删了）：没有一张是选中的，说明现在用的是哪套。 */
const chosen = computed(() => shownIn(props.settings, themeSetting, props.context.layer.value));
const missing = computed(() => (props.themes.some((entry) => entry.id === chosen.value) ? null : props.themes.find((entry) => entry.id === props.currentId) ?? null));
</script>

<template>
    <div class="theme-settings-page" data-theme-settings-page>
        <SettingsFieldRow :context="context" :settings="settings" :setting="themeSetting" variant="heading" wide>
            <template #aside>
                <SettingsFieldRow :context="context" :settings="settings" :setting="appearanceSetting" variant="cell">
                    <template #default="row">
                        <ChoiceGroup
                            :model-value="row.value"
                            :options="appearanceOptions"
                            size="sm"
                            :aria-label="row.label"
                            :describedby="row.describedby"
                            :disabled="row.disabled"
                            @update:model-value="(value) => row.write(value as Appearance)"
                        />
                    </template>
                </SettingsFieldRow>
            </template>
            <template #default="row">
                <RadioGroupRoot
                    class="theme-settings-page__tiles"
                    :model-value="row.value"
                    :disabled="row.disabled"
                    :aria-labelledby="row.labelId"
                    :aria-describedby="row.describedby"
                    @update:model-value="(value) => row.write(value as string)"
                >
                    <RadioGroupItem
                        v-for="tile in tiles"
                        :key="tile.id"
                        :value="tile.id"
                        class="theme-settings-page__tile"
                        :aria-label="tile.title"
                        :data-theme-tile="tile.id"
                        :data-my-theme="tile.mine ? tile.id : undefined"
                        :data-current-theme="tile.id === currentId ? '' : undefined"
                    >
                        <span class="theme-settings-page__ring" aria-hidden="true">
                            <span class="theme-settings-page__swatch">
                                <span v-for="layer in tile.layers" :key="layer.appearance" class="theme-settings-page__layer" :data-appearance="layer.appearance" :style="layer.style">
                                    <span class="theme-settings-page__side"></span>
                                    <span class="theme-settings-page__sheet">{{ tile.glyph }}</span>
                                    <span class="theme-settings-page__seal"></span>
                                </span>
                            </span>
                        </span>
                        <span class="theme-settings-page__name">{{ tile.title }}</span>
                    </RadioGroupItem>
                </RadioGroupRoot>
                <p v-if="missing !== null" class="theme-settings-page__missing" data-theme-missing>{{ text("themeEditor.entry.missing", {title: titleOf(missing)}) }}</p>
            </template>
        </SettingsFieldRow>

        <SettingsGroup class="theme-settings-page__own">
            <SettingsActionRow v-slot="action" :title="text('themeEditor.entry.heroTitle')">
                <Button variant="secondary" icon-class="i-lucide-panel-top" :aria-describedby="action.describedby" data-open-tab @click="emit('open', 'tab')">{{ text("themeEditor.entry.openTab") }}</Button>
                <Button variant="secondary" icon-class="i-lucide-app-window" :aria-describedby="action.describedby" data-open-floating @click="emit('open', 'floating')">{{ text("themeEditor.entry.openFloating") }}</Button>
            </SettingsActionRow>
        </SettingsGroup>
    </div>
</template>

<style scoped>
.theme-settings-page {
    container-type: inline-size;
}

.theme-settings-page__tiles {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 14px;
}

@container (max-width: 600px) {
    .theme-settings-page__tiles {
        grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    }
}

.theme-settings-page__tile {
    display: block;
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-secondary);
    text-align: center;
    cursor: pointer;
}

.theme-settings-page__tile:disabled {
    cursor: not-allowed;
}

.theme-settings-page__tile:focus-visible {
    outline: none;
}

/* 选中的圈画在纸样外面 3px，圆角由浏览器跟着放大，和纸样同心；用 outline 不占位，靠边的一张也不会撑出横向滚动。 */
.theme-settings-page__ring {
    display: block;
    border-radius: 14px;
    outline: 2px solid transparent;
    outline-offset: 3px;
    transition: outline-color var(--motion-fast) var(--ease-layout);
}

.theme-settings-page__tile:hover:not(:disabled) .theme-settings-page__ring {
    outline-color: color-mix(in srgb, var(--text-main) 14%, transparent);
}

.theme-settings-page__tile[data-state="checked"] .theme-settings-page__ring {
    outline-color: var(--accent-main);
}

/* 已选中的再拿到键盘焦点时把圈推远一点，看得出焦点在这里。 */
.theme-settings-page__tile:focus-visible .theme-settings-page__ring {
    outline-color: var(--accent-main);
    outline-offset: 5px;
}

.theme-settings-page__swatch {
    position: relative;
    display: block;
    height: 84px;
    overflow: hidden;
    border-radius: 14px;
    transition: scale var(--motion-move) var(--ease-layout);
}

.theme-settings-page__tile:active:not(:disabled) .theme-settings-page__swatch {
    scale: 0.975;
}

/* 纸样的颜色全由那套主题自己的取值给，不取设置窗口的 token。 */
.theme-settings-page__layer {
    position: absolute;
    inset: 0;
    background: var(--swatch-main);
}

.theme-settings-page__layer + .theme-settings-page__layer {
    clip-path: polygon(100% 0, 100% 100%, 0 100%);
}

/* 浅色主题的底和窗口很近，贴边描一圈它自己的文字色。 */
.theme-settings-page__layer::after {
    position: absolute;
    inset: 0;
    border-radius: 14px;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--swatch-text) 9%, transparent);
    content: "";
}

.theme-settings-page__side {
    position: absolute;
    inset: 11px -10px -14px 12px;
    border-radius: 9px;
    background: var(--swatch-side);
}

.theme-settings-page__sheet {
    position: absolute;
    inset: 20px -10px -14px 24px;
    padding-left: 15px;
    border-radius: 8px;
    background: var(--swatch-panel);
    box-shadow: 0 1px 5px color-mix(in srgb, var(--shadow-color) 13%, transparent);
    color: var(--swatch-text);
    font-family: var(--font-display);
    font-size: 35px;
    font-weight: 600;
    line-height: 58px;
    text-align: left;
}

.theme-settings-page__seal {
    position: absolute;
    right: 12px;
    bottom: 12px;
    width: 9px;
    height: 9px;
    border-radius: 3px;
    background: var(--swatch-accent);
}

.theme-settings-page__name {
    display: block;
    overflow: hidden;
    margin-top: 8px;
    font-size: var(--text-sm);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.theme-settings-page__tile[data-state="checked"] .theme-settings-page__name {
    color: var(--text-main);
    font-weight: var(--weight-strong);
}

.theme-settings-page__missing {
    margin: var(--space-4) 0 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.theme-settings-page__own {
    margin-top: 14px;
}
</style>
