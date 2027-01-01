<script setup lang="ts">
/** 设置“写作与编辑”里的“拆节拍”一组（同名 .md）：当前使用的“剧情整理”模型（点过去改）、额外要求、完整的提示词。 */
import {Button} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, watch} from "vue";

import {builtinRoleNameKey, modelsText} from "nbook/plugins/models/shared/contracts";
import type {SnapshotRole} from "nbook/plugins/models/shared/contracts";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import SettingsDisclosureRow from "nbook/ui/settings/SettingsDisclosureRow.vue";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {SPLIT_SYSTEM, splitUser, withExtra} from "../../../core/split/prompt";
import {SPLIT_ROLE, splitSettings} from "../../../shared/split-settings";
import type {SplitModels} from "../../split-models";
import {usePlotText} from "../../text";

defineOptions({name: "SplitSettingsPage"});

const props = withDefaults(defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
    models: SplitModels;
    /** 打开“默认模型”页并停在“剧情整理”那一行。 */
    openRole?: () => void;
}>(), {openRole: () => undefined});

const text = usePlotText();
const port = useText();
const {"split.extra": extraSetting} = splitSettings.settings;

props.models.start();

function roleLabel(role: SnapshotRole | undefined, fallback: string): string {
    if (role === undefined) return fallback;
    const key = builtinRoleNameKey(role);
    if (key !== null) return port.t(modelsText(key));
    return role.name === "" ? role.id : role.name;
}

const modelSummary = computed((): {readonly text: string; readonly warning: boolean} => {
    const snapshot = props.models.snapshot.value;
    if (snapshot === null) {
        return props.models.failed.value
            ? {text: text("splitSettings.model.serviceUnavailable"), warning: true}
            : {text: text("splitSettings.model.loading"), warning: false};
    }
    const lookup = props.models.rows.value.lookup;
    const nameOf = (reference: string): string => lookup.get(reference)?.name ?? reference;
    const plotRole = snapshot.roles.find((role) => role.id === SPLIT_ROLE);
    const mainRole = snapshot.roles.find((role) => role.id === "main");
    const role = roleLabel(plotRole, text("splitSettings.model.fallbackRole"));

    if (plotRole !== undefined && plotRole.model !== null) {
        const model = nameOf(plotRole.model);
        return plotRole.status === "ok"
            ? {text: text("splitSettings.model.bound", {role, model}), warning: false}
            : {text: text("splitSettings.model.boundBroken", {role, model}), warning: true};
    }
    if (mainRole !== undefined && mainRole.model !== null) {
        const model = nameOf(mainRole.model);
        return (plotRole?.status ?? mainRole.status) === "ok"
            ? {text: text("splitSettings.model.followMain", {role, model}), warning: false}
            : {text: text("splitSettings.model.followMainBroken", {role, model}), warning: true};
    }
    return {text: text("splitSettings.model.unbound", {role}), warning: true};
});

/** 和真正发出去的同一份写法，只是材料换成写着“这里放什么”的占位。 */
const user = computed(() => withExtra(splitUser({
    world: [text("splitSettings.slot.world")],
    earlier: [text("splitSettings.slot.earlier")],
    own: [text("splitSettings.slot.own")],
    draft: [text("splitSettings.slot.draft")],
    scope: text("splitSettings.slot.scope"),
}), props.settings.get(extraSetting)));
const parts = computed(() => [
    {key: "system", title: text("splitSettings.prompt.system"), body: SPLIT_SYSTEM},
    {key: "user", title: text("splitSettings.prompt.user"), body: user.value},
]);

const open = ref(false);
const copied = ref(false);
watch(parts, () => void (copied.value = false));
async function copy(): Promise<void> {
    // 浏览器没给剪贴板时按钮不变成“已复制”。
    copied.value = await navigator.clipboard.writeText(parts.value.map((part) => part.body).join("\n\n")).then(() => true, () => false);
}
</script>

<template>
    <SettingsGroup :title="text('settingsPages.split.title')" data-split-settings>
        <div class="split-settings__role-wrap">
            <button type="button" class="split-settings__role-row nb-ui-focus-ring-inset" data-split-model-link @click="props.openRole()">
                <span class="split-settings__role-text">
                    <span class="split-settings__role-title">{{ text("splitSettings.model.title") }}</span>
                    <span
                        class="split-settings__role-summary"
                        :class="{'split-settings__role-summary--warning': modelSummary.warning}"
                        data-split-model-summary
                    >
                        <span v-if="modelSummary.warning" class="i-lucide-triangle-alert split-settings__warn-icon" aria-hidden="true" />
                        <span>{{ modelSummary.text }}</span>
                    </span>
                </span>
                <span class="split-settings__role-action">
                    <span>{{ text("splitSettings.model.change") }}</span>
                    <span class="i-lucide-chevron-right split-settings__chevron" aria-hidden="true" />
                </span>
            </button>
        </div>
        <SettingsFieldRow :context="context" :settings="settings" :setting="extraSetting" data-split-extra />
        <SettingsDisclosureRow :title="text('splitSettings.prompt.title')" :open="open" :toggle-attrs="{'data-split-prompt-toggle': ''}" @toggle="open = !open">
            <template #actions>
                <Button size="sm" variant="ghost" data-split-prompt-copy @click="copy"><span :class="copied ? 'i-lucide-check' : 'i-lucide-copy'" aria-hidden="true" />{{ text(copied ? "splitSettings.prompt.copied" : "splitSettings.prompt.copy") }}</Button>
            </template>
            <div class="split-settings__prompt" tabindex="0" role="region" :aria-label="text('splitSettings.prompt.title')" data-split-prompt>
                <section v-for="part in parts" :key="part.key" :data-split-prompt-part="part.key">
                    <h4>{{ part.title }}</h4>
                    <pre>{{ part.body }}</pre>
                </section>
            </div>
        </SettingsDisclosureRow>
    </SettingsGroup>
</template>

<style scoped>
.split-settings__role-wrap {
    margin-inline: calc(-1 * var(--space-6));
}

.split-settings__role-row {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: 14px var(--space-6);
    border: 0;
    background: transparent;
    color: var(--text-main);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.split-settings__role-row:hover {
    background: color-mix(in srgb, var(--text-main) 3.5%, transparent);
}

.split-settings__role-text {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    gap: var(--space-1);
}

.split-settings__role-title {
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
    color: var(--text-main);
}

.split-settings__role-summary {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-1);
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
}

.split-settings__role-summary--warning {
    color: var(--status-warning);
}

.split-settings__warn-icon {
    width: 13px;
    height: 13px;
    flex: none;
}

.split-settings__role-action {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    transition: color var(--motion-fast) var(--ease-layout);
}

.split-settings__role-row:hover .split-settings__role-action {
    color: var(--text-main);
}

.split-settings__chevron {
    width: 14px;
    height: 14px;
}

/* 提示词有几十行：在自己的框里滚，不把下面的设置推到几屏以外。 */
.split-settings__prompt {
    overflow-y: auto;
    max-height: 420px;
    padding: 0 var(--space-6) var(--space-5);
    overscroll-behavior: contain;
}

.split-settings__prompt:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
}

.split-settings__prompt section + section {
    margin-top: var(--space-5);
}

.split-settings__prompt h4 {
    margin: 0 0 var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 18px;
    user-select: none;
}

.split-settings__prompt pre {
    margin: 0;
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: 12.5px;
    line-height: 1.7;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
}
</style>
