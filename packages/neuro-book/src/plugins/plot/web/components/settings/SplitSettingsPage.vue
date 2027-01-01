<script setup lang="ts">
/** 设置“写作与编辑”里的“拆节拍”一组（同名 .md）：用哪个模型、额外要求、完整的提示词。 */
import {Button, SearchSelect} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, watch} from "vue";

import {FOLLOW_MODEL, modelChoiceField} from "nbook/plugins/models/shared/contracts";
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

const props = defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
    models: SplitModels;
}>();

const text = usePlotText();
const port = useText();
const {"split.model": modelSetting, "split.extra": extraSetting} = splitSettings.settings;

props.models.start();
watch(() => props.settings.get(modelSetting), (value) => props.models.want(value), {immediate: true});
const fieldOf = (value: string) => modelChoiceField({value, role: SPLIT_ROLE, snapshot: props.models.snapshot.value, models: props.models.rows.value, failed: props.models.failed.value, text: port});
const model = computed(() => fieldOf(props.settings.get(modelSetting)));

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
        <SettingsFieldRow v-slot="field" :context="context" :settings="settings" :setting="modelSetting">
            <div class="split-settings__model">
                <SearchSelect
                    :id="field.id"
                    size="sm"
                    :model-value="fieldOf(field.value).value"
                    :options="fieldOf(field.value).options"
                    :disabled="field.disabled || model.disabled"
                    :aria-describedby="field.describedby"
                    data-split-model
                    @update:model-value="(value: string) => field.write(value)"
                />
                <small v-if="model.warning" class="split-settings__note split-settings__note--warning" role="status" data-split-model-warning><span class="i-lucide-triangle-alert" aria-hidden="true" />{{ model.hint }}</small>
                <small v-else-if="model.value === FOLLOW_MODEL && model.hint !== ''" class="split-settings__note" data-split-model-follow>{{ model.hint }}</small>
            </div>
        </SettingsFieldRow>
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
.split-settings__model {
    display: grid;
    width: 260px;
    max-width: 100%;
    gap: var(--space-2);
}

.split-settings__note {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
}

.split-settings__note--warning {
    color: var(--status-warning);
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
