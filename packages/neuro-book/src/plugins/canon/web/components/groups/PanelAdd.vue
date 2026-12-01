<script setup lang="ts">
/**
 * 数值分页的“添加数值”（同名 .md，docs/specs/canon/author-ui.md 输出 14）：预设、恢复去掉过的、自己写一项（名字、单位、上限）。
 * 只发事件，写入在 `PanelDataView`。
 */
import {computed, nextTick, shallowRef, useTemplateRef, watch} from "vue";

import {Button, Input, Popover, Select} from "@notnotype/nb-ui/components";

import type {OwnCap, PanelPresetItem} from "../../panel-cards";
import {useCanonText} from "../../text";

const props = withDefaults(defineProps<{
    presets: readonly PanelPresetItem[];
    removed?: readonly {readonly id: string; readonly label: string}[];
    caps?: readonly {readonly id: string; readonly label: string}[];
    open?: boolean;
    adding?: boolean;
    error?: string;
    editReason?: string;
}>(), {removed: () => [], caps: () => [], open: false, adding: false, error: "", editReason: ""});

const emit = defineEmits<{
    (event: "update:open", open: boolean): void;
    (event: "add-preset", id: string): void;
    (event: "restore", id: string): void;
    (event: "add-own", input: {label: string; unit: string; cap: OwnCap}): void;
}>();

const text = useCanonText();
const label = shallowRef("");
const unit = shallowRef("");
/** 上限的选择：`none`、`new`，或已有字段的 id 前面加 `field:`（与两个固定值分开）。 */
const cap = shallowRef("none");
const unitInput = useTemplateRef<{focus?: () => void; $el?: HTMLElement}>("unit");
// 关上就清空：下次打开是一份新的。
watch(() => props.open, (open) => {
    if (open) return;
    label.value = "";
    unit.value = "";
    cap.value = "none";
});
const capOptions = computed(() => [
    {value: "none", label: text("panel.noCap")},
    {value: "new", label: text("panel.newCap")},
    ...props.caps.map((field) => ({value: `field:${field.id}`, label: field.label})),
]);
const pick = (preset: PanelPresetItem): void => {
    if (preset.unit === undefined) {
        emit("add-preset", preset.id);
        return;
    }
    // 带单位的预设：名字与单位填进下面一栏，焦点给单位（单位能改，清单的“金钱（单位可改）”）。
    label.value = preset.label;
    unit.value = preset.unit;
    void nextTick(() => unitInput.value?.$el?.querySelector?.("input")?.focus());
};
const submit = (): void => {
    if (props.adding || label.value.trim() === "") return;
    const chosen: OwnCap = cap.value === "none" ? {kind: "none"} : cap.value === "new" ? {kind: "new"} : {kind: "field", id: cap.value.slice("field:".length)};
    emit("add-own", {label: label.value.trim(), unit: unit.value.trim(), cap: chosen});
};
</script>

<template>
    <Popover :open="props.open" side="bottom" align="start" content-class="w-[19rem]" @update:open="(next: boolean) => emit('update:open', next)">
        <template #trigger>
            <Button size="sm" variant="ghost" class="self-start" :disabled="props.editReason !== ''" :title="props.editReason || undefined" data-add-number>
                <span class="i-lucide-plus size-3.5" aria-hidden="true" />{{ text("panel.add") }}
            </Button>
        </template>
        <div class="flex flex-col gap-2" data-add-number-panel>
            <ul v-if="props.presets.length + props.removed.length > 0" class="m-0 max-h-56 list-none overflow-y-auto p-0">
                <li v-for="preset in props.presets" :key="preset.id">
                    <button type="button" class="nb-ui-menu-item w-full justify-between" :disabled="props.adding" :data-preset="preset.id" @click="pick(preset)">
                        <span>{{ preset.label }}</span>
                        <span v-if="preset.withCap || preset.unit !== undefined" class="text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ preset.withCap ? text("panel.withCap") : preset.unit }}</span>
                    </button>
                </li>
                <li v-for="item in props.removed" :key="item.id">
                    <button type="button" class="nb-ui-menu-item w-full" :disabled="props.adding" :data-restore="item.id" @click="emit('restore', item.id)">
                        <span class="i-lucide-rotate-ccw size-3.5 text-[var(--text-secondary)]" aria-hidden="true" />{{ text("card.restore", {name: item.label}) }}
                    </button>
                </li>
            </ul>
            <form class="panel-add__own" data-own-number @submit.prevent="submit">
                <Input v-model="label" size="sm" :placeholder="text('card.ownPlaceholder')" :aria-label="text('panel.ownName')" :invalid="props.error !== ''" data-own-name />
                <div class="flex gap-2">
                    <Input ref="unit" v-model="unit" class="min-w-0 flex-1" size="sm" :placeholder="text('panel.ownUnit')" :aria-label="text('panel.ownUnit')" data-own-unit />
                    <Select v-model="cap" class="min-w-0 flex-1" size="sm" :options="capOptions" :aria-label="text('panel.ownCap')" data-own-max />
                </div>
                <Button size="sm" variant="secondary" type="submit" class="self-end" :disabled="props.adding || label.trim() === ''">{{ text("card.add") }}</Button>
            </form>
            <Transition name="nb-ui-switch">
                <p v-if="props.error !== ''" role="alert" class="text-[length:var(--text-xs)] text-[var(--status-danger)]">{{ props.error }}</p>
            </Transition>
        </div>
    </Popover>
</template>

<style scoped>
.panel-add__own {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
}
/* 菜单与自己写的一栏之间一条发丝线（同人物的“添加一项资料”）；没有菜单时不画。 */
ul + .panel-add__own {
    padding-top: 0.5rem;
    border-top: var(--border-w) solid var(--divider);
}
</style>
