<script setup lang="ts">
/** 设置窗口“作品”页里的“新作品”（同名 .md）：先用哪种工作台、AI 助手出来多少，右边一张小样照着变。 */
import {computed} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import {shownIn} from "nbook/ui/settings/row-state";
import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {onboardingSettings} from "../../shared/contracts";
import {useOnboardingText} from "../text";

defineOptions({name: "NewWorkSettingsPage"});

const props = defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
}>();

const emit = defineEmits<{(event: "guide"): void}>();

const text = useOnboardingText();
const mode = computed(() => shownIn(props.settings, onboardingSettings.defaultMode, props.context.layer.value));
const assist = computed(() => shownIn(props.settings, onboardingSettings.aiAssist, props.context.layer.value));
</script>

<template>
    <SettingsGroup bare data-new-work-settings>
        <div class="new-work">
            <div class="new-work__rows">
                <SettingsFieldRow :context="context" :settings="settings" :setting="onboardingSettings.defaultMode" />
                <SettingsFieldRow :context="context" :settings="settings" :setting="onboardingSettings.aiAssist" />
            </div>
            <div class="new-work__sample" aria-hidden="true" :data-mode="mode" :data-assist="assist" data-new-work-sample>
                <div class="new-work__bar"><i></i><i></i><i></i></div>
                <div class="new-work__desk">
                    <span class="new-work__tree"></span>
                    <span class="new-work__page"><u></u><u></u><u></u><u></u></span>
                    <span class="new-work__chat"></span>
                    <span class="new-work__helper"><b></b></span>
                </div>
            </div>
        </div>
        <div class="new-work__guide">
            <SettingsActionRow v-slot="action" :title="text('settingsRow.title')">
                <Button size="sm" variant="secondary" :aria-describedby="action.describedby" data-open-onboarding @click="emit('guide')">{{ text("settingsRow.open") }}</Button>
            </SettingsActionRow>
        </div>
    </SettingsGroup>
</template>

<style scoped>
.new-work {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 212px;
}

.new-work__rows {
    container-type: inline-size;
    min-width: 0;
    padding-inline: var(--space-6);
}

.new-work__rows > * + * {
    border-top: var(--border-w) solid var(--divider);
}

.new-work__guide {
    padding-inline: var(--space-6);
    border-top: var(--border-w) solid var(--divider);
}

.new-work__sample {
    --sample-ink: color-mix(in srgb, var(--text-main) 20%, transparent);

    display: flex;
    min-height: 78px;
    flex-direction: column;
    margin: 14px 14px 14px 0;
    overflow: hidden;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 7%, var(--panel-surface));
    box-shadow: inset 0 0 0 var(--border-w) var(--divider);
}

.new-work__bar {
    display: flex;
    height: 14px;
    flex: none;
    align-items: center;
    gap: 3px;
    padding-inline: 6px;
}

.new-work__bar i {
    width: 14px;
    height: 4px;
    border-radius: 2px;
    background: var(--sample-ink);
}

.new-work__bar i:nth-child(2) {
    margin-left: auto;
}

.new-work__desk {
    position: relative;
    display: flex;
    flex: 1;
    padding: 0 5px 5px;
}

.new-work__tree,
.new-work__chat {
    width: 0;
    flex: none;
    border-radius: 5px;
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    opacity: 0;
    transition: width var(--motion-base) var(--ease-layout), opacity var(--motion-base) var(--ease-layout), margin var(--motion-base) var(--ease-layout);
}

.new-work__page {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    gap: 5px;
    padding: 11px 10px;
    border-radius: 5px;
    background: var(--panel-surface);
    box-shadow: 0 0 0 0.5px var(--divider);
}

.new-work__page u {
    height: 3px;
    border-radius: 2px;
    background: var(--sample-ink);
    text-decoration: none;
}

.new-work__page u:nth-child(3n) {
    width: 70%;
}

.new-work__sample[data-mode="ide"] .new-work__tree {
    width: 32px;
    margin-right: 4px;
    opacity: 1;
}

.new-work__sample[data-mode="ide"] .new-work__chat {
    width: 38px;
    margin-left: 4px;
    opacity: 1;
}

.new-work__helper {
    position: absolute;
    right: 11px;
    bottom: 10px;
    display: grid;
    width: 52px;
    height: 46px;
    place-items: center;
    border-radius: 8px;
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 3px 10px color-mix(in srgb, var(--shadow-color) 22%, transparent);
    transition: width var(--motion-base) var(--ease-layout), height var(--motion-base) var(--ease-layout), opacity var(--motion-base) var(--ease-layout), right var(--motion-base) var(--ease-layout), border-radius var(--motion-base) var(--ease-layout);
}

.new-work__helper b {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent-main);
}

.new-work__sample[data-mode="ide"] .new-work__helper {
    right: 54px;
}

.new-work__sample[data-assist="light"] .new-work__helper {
    width: 30px;
    height: 12px;
    border-radius: 6px;
}

.new-work__sample[data-assist="manual"] .new-work__helper {
    opacity: 0;
}

@container (max-width: 600px) {
    .new-work {
        grid-template-columns: minmax(0, 1fr);
    }

    .new-work__sample {
        margin-left: 14px;
    }
}
</style>
