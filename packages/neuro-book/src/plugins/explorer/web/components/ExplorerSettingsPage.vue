<script setup lang="ts">
/** 设置窗口“作品”页里的“目录”（同名 .md）：三项设置，右边一棵照当前设置画的小目录树。 */
import {computed} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import {shownIn} from "nbook/ui/settings/row-state";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {followConversationSetting, hideMarkdownExtensionSetting, indentGuidesSetting} from "../../shared/settings";
import {useExplorerText} from "../text";

defineOptions({name: "ExplorerSettingsPage"});

const props = defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
}>();

const text = useExplorerText();
const guides = computed(() => shownIn(props.settings, indentGuidesSetting, props.context.layer.value));
const hideMarkdown = computed(() => shownIn(props.settings, hideMarkdownExtensionSetting, props.context.layer.value));

const sample = (key: "root" | "volume1" | "chapter1" | "chapter2" | "chapter3" | "volume2" | "lore" | "outline"): string => text(`settingsPages.nbook.explorer.sample.${key}`);
const LINES = computed(() => ([
    {depth: 0, icon: "i-lucide-folder-open", name: sample("root")},
    {depth: 1, icon: "i-lucide-folder-open", name: sample("volume1")},
    {depth: 2, icon: "i-lucide-file-text", name: sample("chapter1"), file: true},
    {depth: 2, icon: "i-lucide-file-text", name: sample("chapter2"), file: true, on: true},
    {depth: 2, icon: "i-lucide-file-text", name: sample("chapter3"), file: true},
    {depth: 1, icon: "i-lucide-folder", name: sample("volume2")},
    {depth: 0, icon: "i-lucide-folder", name: sample("lore")},
    {depth: 0, icon: "i-lucide-file-text", name: sample("outline"), file: true},
] as ReadonlyArray<{readonly depth: number; readonly icon: string; readonly name: string; readonly file?: boolean; readonly on?: boolean}>));
</script>

<template>
    <SettingsGroup bare data-explorer-settings>
        <div class="explorer-settings">
            <div class="explorer-settings__rows">
                <SettingsFieldRow :context="context" :settings="settings" :setting="indentGuidesSetting" />
                <SettingsFieldRow :context="context" :settings="settings" :setting="hideMarkdownExtensionSetting" />
                <SettingsFieldRow :context="context" :settings="settings" :setting="followConversationSetting" />
            </div>
            <div class="explorer-settings__tree" :data-guides="guides" aria-hidden="true" data-explorer-sample>
                <div v-for="line in LINES" :key="line.name" class="explorer-settings__line" :data-on="line.on === true ? '' : undefined" :style="{'--depth': line.depth}">
                    <span v-for="level in line.depth" :key="level" class="explorer-settings__guide" :data-deep="line.on === true && level === line.depth ? '' : undefined" :style="{'--level': level - 1}"></span>
                    <i :class="line.icon"></i>
                    <span class="explorer-settings__name">{{ line.name }}<em v-if="line.file === true && !hideMarkdown">.md</em></span>
                </div>
            </div>
        </div>
    </SettingsGroup>
</template>

<style scoped>
.explorer-settings {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 236px;
}

.explorer-settings__rows {
    container-type: inline-size;
    min-width: 0;
    padding-inline: var(--space-6);
}

.explorer-settings__rows > * + * {
    border-top: var(--border-w) solid var(--divider);
}

.explorer-settings__tree {
    min-width: 0;
    padding: 12px;
    border-left: var(--border-w) solid var(--divider);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    user-select: none;
}

.explorer-settings__line {
    position: relative;
    display: flex;
    height: 24px;
    align-items: center;
    gap: var(--space-3);
    padding-left: calc(6px + var(--depth) * 14px);
    border-radius: var(--radius-control);
}

.explorer-settings__line[data-on] {
    background: color-mix(in srgb, var(--text-main) 8%, var(--bg-hover));
    color: var(--text-main);
}

.explorer-settings__line i {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--text-muted);
}

.explorer-settings__name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.explorer-settings__name em {
    color: var(--text-muted);
    font-style: normal;
}

.explorer-settings__guide {
    position: absolute;
    top: 0;
    bottom: 0;
    left: calc(12px + var(--level) * 14px);
    width: 1px;
    background: color-mix(in srgb, var(--text-main) 16%, transparent);
    opacity: 0;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.explorer-settings__guide[data-deep] {
    background: color-mix(in srgb, var(--text-main) 42%, transparent);
}

/* “指着时”在这棵小树上也要指着才有：照真的树那样演。 */
.explorer-settings__tree[data-guides="always"] .explorer-settings__guide,
.explorer-settings__tree[data-guides="hover"]:hover .explorer-settings__guide {
    opacity: 1;
}

@container (max-width: 600px) {
    .explorer-settings {
        grid-template-columns: minmax(0, 1fr);
    }

    .explorer-settings__tree {
        border-top: var(--border-w) solid var(--divider);
        border-left: 0;
    }
}
</style>
